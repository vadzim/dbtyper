import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ErrorAt, ErrorUpTo, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, Errors, FormatError, TokenPlace } from "../dbtyper-error.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { ExpectedWordError } from "./unexpected-word.ts"

/**
 * SEL-44: the locking clauses after ORDER BY and paging, `FOR {UPDATE | NO KEY UPDATE | SHARE | KEY SHARE}
 * [OF item, …] [NOWAIT | SKIP LOCKED]`, any number of them; they never change the row type. `Ban` names the
 * construct of the SELECT that PostgreSQL rejects a lock with ("" for none): 3418. A name after OF must be a FROM
 * item of this SELECT (`Scope`), written as its alias when it has one: 2200. On SQLite every lock is 1900 (SQLT-53).
 * Result `[rest, null]`, `[rest, true]` when at least one clause was read, or `[rest, error]`.
 */
export type ParseLockingClauses<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Ban extends string,
	Found extends null | true = null,
> =
	Word<PeekToken<Tokens>> extends "for"
		? LockStrength<SkipToken<Tokens>> extends [infer R1 extends ParserMonad, infer Strength]
			? Strength extends DbtyperErrorShape
				? DbDialectOnlyError<Db, "pg-locking-clause", "update"> extends infer OnlyErr extends DbtyperErrorShape
					? SkipFailedExpression<R1, ErrorUpTo<OnlyErr, PeekToken<Tokens, "place">, PeekToken<R1, "place">>> // ERR-18 (#393)
					: SkipFailedExpression<R1, Strength>
				: Strength extends string
					? DbDialectOnlyError<Db, "pg-locking-clause", Strength> extends infer OnlyErr extends
							DbtyperErrorShape
						? SkipFailedExpression<
								R1,
								ErrorUpTo<OnlyErr, PeekToken<Tokens, "place">, PeekToken<R1, "place">>
							>
						: Ban extends ""
							? LockOf<R1, Scope> extends [infer R2 extends ParserMonad, infer OfErr]
								? OfErr extends DbtyperErrorShape
									? SkipFailedExpression<R2, OfErr>
									: LockWait<R2> extends [infer R3 extends ParserMonad, infer WaitErr]
										? WaitErr extends DbtyperErrorShape
											? SkipFailedExpression<R3, WaitErr>
											: ParseLockingClauses<R3, Db, Scope, Ban, true>
										: never
								: never
							: SkipFailedExpression<
									R1,
									// ERR-14 (#393): at the clause, `▶for update◀`
									ErrorUpTo<
										FormatError<
											Errors["LOCKING_CLAUSE_NOT_ALLOWED"],
											[`FOR ${Uppercase<Strength>}`, Ban]
										>,
										PeekToken<Tokens, "place">,
										PeekToken<R1, "place">
									>
								>
					: never
			: never
		: [Tokens, Found]

/** A keyword or identifier token, lower-cased; "" for any other token. */
type Word<T> = T extends { kind: "key" | "ident"; value: infer V extends string } ? Lowercase<V> : ""

/** The lock strength after FOR: `[rest, "update" | "no key update" | "share" | "key share"]` or `[rest, 1126]`. */
type LockStrength<Tokens extends ParserMonad> =
	Word<PeekToken<Tokens>> extends infer W
		? W extends "update" | "share"
			? [SkipToken<Tokens>, W]
			: W extends "no"
				? SkipToken<Tokens> extends infer R1 extends ParserMonad
					? Word<PeekToken<R1>> extends "key"
						? SkipToken<R1> extends infer R2 extends ParserMonad
							? Word<PeekToken<R2>> extends "update"
								? [SkipToken<R2>, "no key update"]
								: [R2, StrengthError]
							: never
						: [R1, StrengthError]
					: never
				: W extends "key"
					? SkipToken<Tokens> extends infer R1 extends ParserMonad
						? Word<PeekToken<R1>> extends "share"
							? [SkipToken<R1>, "key share"]
							: [R1, StrengthError]
						: never
					: [
							Tokens,
							// ERR-23: `for updat` names the word, with UPDATE suggested
							ExpectedWordError<
								PeekToken<Tokens>,
								PeekToken<Tokens, "place">,
								["update", "share"],
								StrengthError
							>,
						]
		: never

type StrengthError = FormatError<
	Errors["EXPECTED_LOCK_STRENGTH_AFTER_FOR"],
	["UPDATE, NO KEY UPDATE, SHARE or KEY SHARE", "FOR"]
>

/** Optional `OF item[, …]`: each a FROM item of this SELECT (not of an outer one, not a CTE that is not in FROM). */
type LockOf<Tokens extends ParserMonad, Scope extends ScopeMap> =
	Word<PeekToken<Tokens>> extends "of" ? LockOfNames<SkipToken<Tokens>, Scope> : [Tokens, null]

type LockOfNames<Tokens extends ParserMonad, Scope extends ScopeMap> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<infer N extends string>
		? N extends keyof Scope
			? Scope[N] extends { outerDepth: unknown } | { schema: "__cte__" }
				? [Tokens, UnknownLockTable<N, PeekToken<Tokens, "place">>]
				: SkipToken<Tokens> extends infer R1 extends ParserMonad
					? PeekToken<R1> extends TokenKey<",">
						? LockOfNames<SkipToken<R1>, Scope>
						: [R1, null]
					: never
			: [Tokens, UnknownLockTable<N, PeekToken<Tokens, "place">>]
		: [Tokens, FormatError<Errors["EXPECTED_LOCK_STRENGTH_AFTER_FOR"], ["a table name", "OF"]>]

/** 2200 at the name (#389, ERR-14). */
type UnknownLockTable<N extends string, At extends TokenPlace> = ErrorAt<
	FormatError<Errors["UNKNOWN_TABLE"], [N, "FOR UPDATE OF"]>,
	At
>

/** Optional `NOWAIT` or `SKIP LOCKED`. */
type LockWait<Tokens extends ParserMonad> =
	Word<PeekToken<Tokens>> extends "nowait"
		? [SkipToken<Tokens>, null]
		: Word<PeekToken<Tokens>> extends "skip"
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? Word<PeekToken<R1>> extends "locked"
					? [SkipToken<R1>, null]
					: [R1, FormatError<Errors["EXPECTED_LOCK_STRENGTH_AFTER_FOR"], ["LOCKED", "SKIP"]>]
				: never
			: [Tokens, null]

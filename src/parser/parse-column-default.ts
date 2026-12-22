import type { AstString } from "./parse-expression-ast.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ErrorUpTo, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenString } from "../lexer/sql-lexer.ts"
import type { IntegerDateNames } from "../core/dialect-types.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { EnumAssignmentCheck, WithEnumCheck } from "./parse-enum-checks.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { ValueMismatchError } from "../core/dialect-types.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { EmptyExpressionParams, ParseExpressionAST, ScalarExprAst } from "./parse-expression.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { AssignmentFits, ValueErrorAt } from "./parser-validate-mutation-value.ts"
import type { ColumnFail, ColumnStateWith } from "./parse-column-constraint-clauses.ts"
import type { ColumnCtx, ColumnState, ParseColumnConstraints } from "./parse-column-constraints.ts"

/**
 * After `DEFAULT`: the expression is typed like an INSERT value (DML-16) and must fit the column (CORE-15, CORE-16).
 * An unknown function is not checked: function catalogs are the dialects' (PGT-18, SQLT-19).
 * The value is checked by {@link ParseDefaultValue}, which knows nothing of the table being built: the rest of the
 * CREATE TABLE goes on from its small result, not from inside the expression parser's branches (a DEFAULT expression
 * made every later column dearer, quadratic in the column count, #175).
 */
export type ParseColumnDefault<Tokens extends ParserMonad, C extends ColumnCtx, S extends ColumnState> =
	TextDefaultOfIntegerDate<C, PeekToken<Tokens>> extends infer C2 extends ColumnCtx
		? ParseDefaultValue<Tokens, C["db"], C["type"], C["name"]> extends [infer R extends ParserMonad, infer Err]
			? Err extends DbtyperErrorShape
				? ColumnFail<R, C2, Err>
				: ParseColumnConstraints<R, C2, ColumnStateWith<S, { def: true; afterDefault: true }>>
			: never
		: never

/**
 * SQLT-79: with `dateStorage: "integer"` a DATE / DATETIME / TIMESTAMP column whose DEFAULT is text (`CURRENT_TIMESTAMP`,
 * a string) holds text in the rows that took the default, so it reads as SQLite's NUMERIC: `number | string`.
 */
type TextDefaultOfIntegerDate<C extends ColumnCtx, T> = [C["declared"], C["db"], T] extends [
	IntegerDateNames,
	{ dateStorage: "integer" },
	TokenKey<"current_timestamp" | "current_date" | "current_time"> | TokenString<string>,
]
	? {
			[K in keyof C]: K extends "type"
				? { [P in keyof C["type"]]: P extends "type" ? "numeric" : C["type"][P] }
				: C[K]
		}
	: C

/**
 * A DEFAULT value for a column of type `Type` (CREATE TABLE, ALTER COLUMN … SET DEFAULT): `[rest, null]` when it fits,
 * else `[rest, error]`; `Tokens` is at the token after `DEFAULT`.
 */
export type ParseDefaultValue<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Type extends SqlTypeShape,
	Name extends string,
> =
	PeekToken<Tokens> extends TokenKey<"," | ")" | ";"> | TokenEot
		? [Tokens, FormatError<Errors["EXPECTED_DEFAULT_VALUE"], []>]
		: PeekToken<Tokens> extends TokenKey<"current_timestamp" | "current_date" | "current_time">
			? [SkipToken<Tokens>, DefaultFits<DateTimeKeywordType<PeekToken<Tokens>["value"], Db>, Db, Type, Name>]
			: ParseExpressionAST<
						Tokens,
						{ db: Db; params: EmptyExpressionParams; outerScope: {}; noPostfixNot: true }
				  > extends [infer R extends ParserMonad, infer Ast, infer _Env]
				? Ast extends DbtyperErrorShape
					? [R, Ast]
					: [PeekToken<Tokens>, Ast] extends [TokenKey<"(">, unknown] | [unknown, DefaultLiteral]
						? DefaultValueFits<R, Ast, Db, Type, Name>
						: [Ast, DialectFact<Db, "bareNameDefault">] extends [
									{ kind: "col"; parts: readonly [infer N extends string] },
									true,
							  ]
							? // #195, SQLite: `DEFAULT standard` is the text 'standard'
								DefaultValueFits<R, AstString<N>, Db, Type, Name>
							: // SQLite: an expression other than a literal must be in parentheses (`DEFAULT (now())`)
								DbDialectOnlyError<Db, "pg-default-expression"> extends infer OnlyErr extends
										DbtyperErrorShape
								? [R, ErrorUpTo<OnlyErr, PeekToken<Tokens, "place">, PeekToken<R, "place">>] // ERR-18 (#393)
								: DefaultValueFits<R, Ast, Db, Type, Name>
				: never

/** A DEFAULT that every dialect takes without parentheses: a literal or a signed number. */
type DefaultLiteral =
	{ kind: "true" | "false" | "sql_null" | "string" | "number" | "blob" } | { kind: "neg"; inner: { kind: "number" } }

type DefaultValueFits<
	R extends ParserMonad,
	Ast,
	Db extends JsqlDatabaseShape,
	Type extends SqlTypeShape,
	Name extends string,
> = Ast extends ScalarExprAst
	? DefaultFits<ResolveExpressionAST<Ast, Db, {}, EmptyExpressionParams>, Db, Type, Name, Ast> extends infer Err
		? Err extends DbtyperErrorShape
			? [R, DefaultSyntaxError<Ast, Err>]
			: [R, null]
		: never
	: never

/** The type of `CURRENT_TIMESTAMP`, `CURRENT_DATE`, `CURRENT_TIME` (the expression parser has no such keywords). */
type DateTimeKeywordType<K extends string, Db extends JsqlDatabaseShape> = {
	// SQLite (SQLT-19): the CURRENT_* values are text, and any column may default to them
	type: DialectFact<Db, "currentDatetimeType"> extends "any"
		? "any"
		: K extends "current_date"
			? "date"
			: K extends "current_time"
				? "time"
				: "timestamp"
	arg: null
	nullable: false
}

/**
 * A column name inside a function call of a DEFAULT (`now( invalid)`) keeps its old error (SCHEMA-15):
 * a DEFAULT has no columns in scope, so an unknown name in a call is a broken call.
 */
type DefaultSyntaxError<Ast, Err extends DbtyperErrorShape> = Err extends {
	__sql_parser_error_code__: Errors["UNKNOWN_COLUMN"]["code"]
}
	? Ast extends { kind: "function_call" }
		? FormatError<Errors["EXPECTED_CLOSE_PAREN_AFTER_FUNCTION_NAME_IN_DEFAULT"], []>
		: Err
	: Err

/**
 * A string literal (or SQLite's bare-name default, SQLT-19) whose text is no number (`'x'`, `standard`): SQLT-77's
 * leniency is for text SQLite converts by affinity (`strftime('%s', 'now')`, `'1.5'`); a literal that can never
 * convert stays CORE-16's error, as Checks CORE-16 and SQLT-19 have it (SPEC-Q SQLT-77, #259).
 */
type NonNumericTextLiteral<Ast> =
	Ast extends AstString<infer S extends string> ? (S extends `${number}` ? false : true) : false

/** `null` when the resolved DEFAULT expression fits the column, else the error. */
type DefaultFits<V, Db, Type extends SqlTypeShape, Name extends string, Ast = never> = V extends {
	__sql_parser_error_code__: Errors["UNKNOWN_FUNCTION"]["code"]
}
	? null
	: V extends DbtyperErrorShape
		? V
		: V extends SqlTypeShape
			? V["type"] extends "null"
				? null
				: [V["type"], Type["type"], NonNumericTextLiteral<Ast>] extends [
							"text",
							DialectFact<Db, "textDefaultTypes">,
							false,
					  ]
					? null // SQLT-77: SQLite converts a text default by the column's affinity
					: WithEnumCheck<
								EnumAssignmentCheck<Db, Type, Ast>,
								AssignmentFits<Db, V, Type, Ast>
						  > extends infer Fit
						? Fit extends DbtyperErrorShape
							? Fit
							: Fit extends true
								? null
								: // CORE-16: the dialect's value-mismatch code, as for an INSERT value (DML-16, SQLT-43)
									ValueErrorAt<ValueMismatchError<Db, Name, Type["type"]>, Ast>
						: never
			: never

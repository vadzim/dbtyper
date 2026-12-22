import type { FormatErrorOf } from "../dbtyper-error.ts"
import type { LexerFeatures } from "../lexer/sql-lexer.ts"
import type { DialectConstruct, DialectOnlyConstructs } from "./dialect-constructs.ts"
import type { DialectName, Dialects } from "./dialect.ts"

/**
 * The readers of the dialect facts of {@link Dialects} (src/core/dialect.ts re-exports them), #51:
 * - The check runs in the token stream, not in the parsers: the lexer tags one-token constructs (`$1`, `$$…$$`,
 *   backticks), the parser monad matches keyword phrases of {@link DialectPhrases} (`::`, `INSERT OR …`) when it
 *   reads their first word. The first other-dialect error is recorded in the monad, the token is still read
 *   normally (parsing goes on, so the error is not lost in parser recovery, STMT-Q3), and the end-of-text token
 *   carries the error to `ApplyStatements`, which reports it before any parser error: it is the root cause.
 *   No parser file needs a dialect condition for this, and later rows cost nothing to the parsers.
 *   A construct that only context can recognise (a type name, `DISTINCT ON`) is checked by its parser with
 *   {@link DialectOnlyError} on `Syntax` and returns the error directly.
 * - Without a dialect flag (low-level parser tests that call `CreateParserMonad`/`ApplyStatements` directly), or with
 *   both flags, nothing is gated: that is dialect-neutral parsing, never reachable through `sqlMigrations`, which
 *   requires a driver with exactly one declared dialect.
 */

/** The dialect a chain without a dialect flag or a state without one is read as: what the parser did before dialects. */
type DefaultDialect = "postgres"

/** The `Syntax` flag that names a chain's dialect. */
type DialectFlag<D extends DialectName> = `dialect:${D}`

type DialectFlags = DialectFlag<DialectName>

/** The lexer `Syntax` flag of a database state's dialect: to read a text (a declared type name, FN-37; a DO body, PGT-42) as the chain does. */
export type DbDialectSyntax<Db> = DialectFlag<DialectOf<Db>>

/** The dialect a lexer `Syntax` names; without a dialect flag (low-level tests) the lexer reads PostgreSQL. */
type LexerDialectOf<Syntax extends string> = [Extract<Syntax, DialectFlags>] extends [never]
	? DefaultDialect
	: Extract<Syntax, DialectFlags> extends DialectFlag<infer D>
		? D
		: never

/** One lexer fact (see {@link Dialects}) of the dialect named by `Syntax`. The only place the lexer reads a dialect. */
export type LexerFact<
	Syntax extends string,
	K extends keyof Dialects["postgres"]["lexer"],
> = Dialects[LexerDialectOf<Syntax>]["lexer"][K]

/** `Syntax` without the flags of the dialects whose lexer fact `K` is true (to read a text as another dialect would). */
export type SyntaxWithoutLexerFact<Syntax extends string, K extends keyof Dialects["postgres"]["lexer"]> = Exclude<
	Syntax,
	DialectFlag<{ [D in DialectName]: Dialects[D]["lexer"][K] extends true ? D : never }[DialectName]>
>

/** `single-statement`: the driver runs only the first statement of a text, so a second statement is an error (STMT-Q5, #156). */
export type SingleStatementFlag = "single-statement"

/** `effect-only`: the text is the declared effect of an untyped migration step, so a row or data statement is an error (SCHEMA-35). */
export type EffectOnlyFlag = "effect-only"
/**
 * `place-names`: the text is parsed again for the place of an error found after parsing (#384, ERR-Q10 A): only then
 * does a name node of the parsed statement keep where it is written (`AstCol`, src/parser/parse-expression-ast.ts).
 * A node with its place is a node of that one text, so a valid query never carries it: equal names of other queries
 * share their parse and their resolution (ERR-21; with the place kept always, +9% per query, bench:query).
 */
export type PlaceNamesFlag = "place-names"
/** Everything the lexer/parser `Syntax` union may hold: driver lexer features plus the dialect flag. */
export type ParserSyntax = LexerFeatures | DialectFlags | SingleStatementFlag | EffectOnlyFlag | PlaceNamesFlag

/**
 * The parser syntax of a driver config: its lexer features plus its dialect flag (DSEL-1, DSEL-3).
 *
 * The union is built inside a tuple and handed out through `infer`, so it carries no alias. A union that is the body of
 * an alias is tagged with the alias and its arguments, and the tag is part of the union's identity: the same flags of
 * two configs were two types, and every parse they keyed (one per config) was a cache miss. A `query` call that fails
 * makes a new config per overload pass (its `{ … }` parameter values are a new object type each time), so an erroring
 * query was parsed three times (#340).
 */
export type ParserSyntaxOf<
	Config extends { syntax: LexerFeatures; dialect: DialectName; singleStatement?: true | undefined },
> = [
	| Exclude<
			Config["syntax"],
			Dialects[Config["dialect"]]["lexer"]["questionParams"] extends true ? never : "question-params"
	  >
	| DialectFlag<Config["dialect"]>
	| (Config extends { singleStatement: true } ? SingleStatementFlag : never),
] extends [infer Syntax extends ParserSyntax]
	? Syntax
	: never

/** The dialect(s) `Syntax` names: one name, a union of both, or `never` for none. */
type SyntaxDialect<Syntax extends string> =
	Extract<Syntax, DialectFlags> extends `dialect:${infer D extends DialectName}` ? D : never

/** One fact of the dialect a `Syntax` names (the default dialect's when it names none or several). */
export type SyntaxDialectFact<Syntax extends string, Fact extends keyof Dialects[DialectName]> = Dialects[IsSingle<
	SyntaxDialect<Syntax>
> extends true
	? SyntaxDialect<Syntax>
	: DefaultDialect][Fact]

/**
 * The `comparisonClasses` fact of a database state's dialect (see {@link Dialects}); `{}` for no state (`never`), so a
 * caller without a database compares by the shared table.
 */
export type ComparisonClassesOf<Db> = [Db] extends [never] ? {} : DialectFact<Db, "comparisonClasses">

/** A dialect's `numericOrder` and `numericChoices` facts: what the common-type rule reads (CORE-21). */
export type NumberFacts = { numericOrder: readonly string[]; numericChoices: object }

/** No dialect's number facts: no numeric order, no choices (a caller without a database). */
export type NoNumberFacts = { numericOrder: readonly []; numericChoices: {} }

/** The number facts of a database state's dialect (CORE-21); {@link NoNumberFacts} for no state, as {@link ComparisonClassesOf}. */
export type NumberFactsOf<Db> = [Db] extends [never]
	? NoNumberFacts
	: { numericOrder: DialectFact<Db, "numericOrder">; numericChoices: DialectFact<Db, "numericChoices"> }

/** The dialect of a database state; the default dialect when the state names none (see {@link DialectFact}). */
type DialectOf<Db> = Db extends { dialect: infer D extends DialectName } ? D : DefaultDialect

/**
 * One fact of the dialect row (see {@link Dialects}) of a database state: the state of a chain carries its dialect
 * (`dialect` of {@link JsqlDatabaseShape}), which every parser already receives; the parser monad's own state is
 * not readable by parsers (monad checker). A state without one (PostgreSQL chains, dialect-neutral low-level
 * parsing) answers with the PostgreSQL row, which is what the parser did before dialects.
 */
export type DialectFact<Db, Fact extends keyof Dialects[DialectName]> = Dialects[DialectOf<Db>][Fact]

/**
 * DSEL-7: the other-dialect error for a statement form (`CREATE SEQUENCE` in a SQLite chain, `PRAGMA` in a PostgreSQL
 * one) that only the dialect `owner` of the row `otherDialectForms` has; `Phrase` names the form.
 */
export type OtherDialectFormError<Db, Phrase extends string> = FormatErrorOf<
	Dialects[DialectFact<Db, "otherDialectForms">["owner"]]["onlyError"],
	[
		Phrase,
		DialectFact<Db, "title">,
		Phrase extends keyof DialectFact<Db, "otherDialectForms">["hints"]
			? FormatHint<DialectFact<Db, "otherDialectForms">["hints"][Phrase] & string, "">
			: "",
	]
>

/** `true` for exactly one member, `false` for `never` or a union. */
export type IsSingle<U, All = U> = [U] extends [never]
	? false
	: U extends unknown
		? [All] extends [U]
			? true
			: false
		: never

/**
 * `null` when `Construct` may be used under `Syntax`, otherwise the other-dialect error (DSEL-5, DSEL-6, DSEL-7).
 * `NextWord` fills `<next>` in the name and the hint.
 */
export type DialectOnlyError<Syntax extends string, Construct extends DialectConstruct, NextWord extends string = ""> =
	SyntaxDialect<Syntax> extends infer Current extends DialectName
		? IsSingle<Current> extends true
			? DialectOnlyConstructs[Construct] extends {
					only: infer Owner extends DialectName
					name: infer Name extends string
					hint: infer Hint extends string
				}
				? Owner extends Current
					? null
					: Dialects[Owner]["onlyError"] extends infer OnlyError extends OtherDialectErrors
						? FormatErrorOf<
								OnlyError,
								[FormatName<Name, NextWord>, Dialects[Current]["title"], FormatHint<Hint, NextWord>]
							>
						: null
				: null
			: null
		: null

/**
 * {@link DialectOnlyError} for a parser that has the database state, not `Syntax`: the chain's dialect is the state's
 * (see {@link DialectOf}).
 */
export type DbDialectOnlyError<Db, Construct extends DialectConstruct, NextWord extends string = ""> = DialectOnlyError<
	DialectFlag<DialectOf<Db>>,
	Construct,
	NextWord
>

/** All other-dialect error descriptions; they share one message shape: construct, this chain's dialect, hint. */
type OtherDialectErrors = Dialects[DialectName]["onlyError"]

/** `<next>` in a construct's name is the word as written, upper-cased (SQLT-17: `BIGSERIAL is PostgreSQL-only`). */
type FormatName<Name extends string, NextWord extends string> = Name extends `${infer Before}<next>${infer After}`
	? `${Before}${Uppercase<NextWord>}${After}`
	: Name

type FormatHint<Hint extends string, NextWord extends string> = Hint extends ""
	? ""
	: Hint extends `${infer Before}<next>${infer After}`
		? `. ${Before}${NextWord extends "" ? "type" : Uppercase<NextWord>}${After}`
		: `. ${Hint}`

/** How messages name the other engine(s) of a chain: every dialect but the state's own (SQLT-52, PGT-34). */
export type OtherDialectTitle<Db> = Dialects[Exclude<DialectName, DialectOf<Db>>]["title"]

/** #253: every word some dialect marks as a name or as no name (the lexer facts `nameKeywords`, `reservedNames`). */
export type NameMarkWords = {
	[D in DialectName]: Dialects[D]["lexer"]["nameKeywords"] | Dialects[D]["lexer"]["reservedNames"]
}[DialectName]

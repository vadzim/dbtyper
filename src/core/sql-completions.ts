// SPIKE (feat/spike-completions, never merged): editor completions without a plugin.
// When a query fails with "expected a table name", "unknown table" or "unknown column", the type of the `statement`
// parameter is the error text plus a union of string literals: the whole statement with each valid name in the
// place of the missing or unknown one. TypeScript offers the string literals of a parameter's type as completions,
// so the editor lists them with no plugin. Nothing here runs for a valid query: `SqlCompletions` is only reached
// from the error branch of `CheckSqlValid` / `CheckSqlValidForStream`, and it reads the statement as text (no parser).
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"

/** The relations of the default schema, name -> relation. */
type DefaultSets<Db extends JsqlDatabaseShape> = Db["schemas"] extends infer S
	? Db["defaultSchema"] extends keyof S
		? S[Db["defaultSchema"]] extends { sets: infer Sets }
			? Sets
			: never
		: never
	: never

type TableNames<Db extends JsqlDatabaseShape> = keyof DefaultSets<Db> & string

type ColumnNames<Db extends JsqlDatabaseShape, Table extends string> =
	DefaultSets<Db> extends infer Sets
		? Table extends keyof Sets
			? Sets[Table] extends { columns: infer C }
				? keyof C & string
				: never
			: never
		: never

type Space = " " | "\n" | "\t" | "\r"
/** What may stand right before or right after a name. */
type Delimiter = Space | "," | "(" | ")" | "." | ";" | "=" | "<" | ">"

type TrimEnd<S extends string> = S extends `${infer H}${Space}` ? TrimEnd<H> : S
type TrimStart<S extends string> = S extends `${Space}${infer T}` ? TrimStart<T> : S

/** The first word of `S` (up to a delimiter). */
type FirstWord<S extends string, Acc extends string = ""> = S extends `${infer C}${infer Rest}`
	? C extends Delimiter
		? Acc
		: FirstWord<Rest, `${Acc}${C}`>
	: Acc

/** What follows the first whole-word occurrence of `Word` in `S`; `never` without one. */
type AfterWord<
	S extends string,
	Word extends string,
	Before extends string = "",
> = S extends `${infer Head}${Word}${infer Tail}`
	? `${Before}${Head}` extends "" | `${string}${Delimiter}`
		? Tail extends "" | `${Delimiter}${string}`
			? Tail
			: AfterWord<Tail, Word, `${Before}${Head}${Word}`>
		: AfterWord<Tail, Word, `${Before}${Head}${Word}`>
	: never

/**
 * The table after the first FROM of the statement: the one table whose columns the spike offers. Read from the
 * lower-cased text, so a quoted mixed-case name is not found (fine for a spike).
 */
type FromTable<Stmt extends string> = FirstWord<TrimStart<AfterWord<Lowercase<Stmt>, "from">>>

/**
 * `Stmt` with the first whole-word occurrence of `Word` replaced by each of `Names`. An occurrence inside a longer
 * word (`na` in `name`) is skipped.
 */
type ReplaceWord<
	Stmt extends string,
	Word extends string,
	Names extends string,
	Acc extends string = "",
> = Stmt extends `${infer Head}${Word}${infer Tail}`
	? `${Acc}${Head}` extends "" | `${string}${Delimiter}`
		? Tail extends "" | `${Delimiter}${string}`
			? `${Acc}${Head}${Names}${Tail}`
			: ReplaceWord<Tail, Word, Names, `${Acc}${Head}${Word}`>
		: ReplaceWord<Tail, Word, Names, `${Acc}${Head}${Word}`>
	: never

/** The statement ends where a name is expected: after the keyword `Keyword` and spaces (or right after it). */
type EndsWithKeyword<Stmt extends string, Keyword extends string> =
	Lowercase<TrimEnd<Stmt>> extends `${string}${Space}${Keyword}` ? true : false

/** `Stmt` plus each name, with one space between when the statement does not end with one. */
type Append<Stmt extends string, Names extends string> = Stmt extends `${string}${Space}`
	? `${Stmt}${Names}`
	: `${Stmt} ${Names}`

/**
 * The completions of a failed statement, by the code and message of its error; `never` when there is nothing to offer.
 * 1121: a table name is expected in FROM (also after JOIN). 2200: unknown table. 2300: unknown column.
 * 1007: unexpected end, offered only when the text ends with WHERE / AND / OR.
 */
export type SqlCompletions<
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Code extends number,
	Msg extends string,
> = string extends Stmt
	? never
	: Code extends 1121
		? EndsWithKeyword<Stmt, "from" | "join"> extends true
			? Append<Stmt, TableNames<Db>>
			: never
		: Code extends 2200
			? Msg extends `Unknown table ${infer Name} in ${string}`
				? ReplaceWord<Stmt, Name, TableNames<Db>>
				: never
			: Code extends 2300
				? Msg extends `Unknown column ${infer Name} in ${string}`
					? ReplaceWord<Stmt, Name, ColumnNames<Db, FromTable<Stmt>>>
					: never
				: Code extends 1007
					? EndsWithKeyword<Stmt, "where" | "and" | "or"> extends true
						? Append<Stmt, ColumnNames<Db, FromTable<Stmt>>>
						: never
					: never

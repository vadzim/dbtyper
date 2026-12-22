import type { LexerFact } from "./dialect.ts"
import type { LastOf } from "./type-utils.ts"
import type { ViewUse } from "./jsql-view-reads.ts"
import type { SkipSpaces } from "../lexer/sql-lexer-chars.ts"
import type { ReadTokenFromString } from "../lexer/sql-lexer.ts"

/**
 * SQLT-84, #408, #426: an unaliased expression's text (its name, SQLT-67) as SQLite rewrites it at RENAME COLUMN and
 * RENAME TO. SQLite resolves the names before it rewrites them, so the text is kept as the parser resolved it: a list
 * of {@link TextSegment}s, the text between the names and the names that resolved to a table's column or name. A
 * rename rewrites the names whose table (and column) it changes; the text between them, string literals, comments,
 * aliases and function names stay as written. The names come from the parse of the CREATE VIEW (#426: no second
 * reading of the text, which got a subquery's scope wrong in four ways), each as a {@link TextMark} at its place.
 */
type TextSegment = string | ColumnName | TableName

/**
 * A name that resolved to column `col` of table `tab` (`schema.table`, folded), written `w`. An object type, not an
 * interface: a view's state holds it, and a declaration file must be able to write it out (#312).
 */
type ColumnName<Tab = string, Col = string, W = string> = { k: "c"; tab: Tab; col: Col; w: W }

/** A name of table `tab` (`schema.table`, folded): a FROM item of a subquery, a qualifier that names it; written `w`. */
type TableName<Tab = string, W = string> = { k: "t"; tab: Tab; w: W }

/**
 * The mark of a name in the SELECT of a SQLite CREATE VIEW. It travels in the channel that visits every clause,
 * subquery and CTE (the user types, src/parser/parse-select-user-types.ts) as
 * `${TextMark}${kind}\u0004${schema.table}\u0004${column}\u0004${text before}`: the text before is the view's
 * text (`viewFrom`) up to the whitespace before the name, so a mark says where its name is without the name's
 * position in any one expression. `kind` names its tokens ({@link Roles}).
 */
export type TextMark = `${ViewUse}$`

/**
 * The tokens of a name by its mark's kind: `c` the column, `t` the table, `-` a token kept as written. `1`: `col`;
 * `2`: `alias.col`; `2t`: `table.col`; `3`: `schema.table.col`; `T`: a FROM item's table.
 */
type Roles = {
	"1": ["c"]
	"2": ["-", "-", "c"]
	"2t": ["t", "-", "c"]
	"3": ["-", "-", "t", "-", "c"]
	T: ["t"]
}

/** A name's mark (see {@link TextMark}); `Before`: the view's text before it (and before the whitespace before it). */
export type NameMark<
	Kind extends keyof Roles,
	Tab extends string,
	Col extends string,
	Before extends string,
> = `${TextMark}${Kind}\u0004${Tab}\u0004${Col}\u0004${Before}`

/**
 * The segments of an expression's text `Text` (trimmed), read from `ItemFrom` (the view's text from the expression
 * on, its leading whitespace included) of the view's text `ViewFrom`, with the names `Marks` (any of the view: the
 * ones outside the expression are left out). `Syntax`: the lexer that reads each name's tokens.
 */
export type TextSegments<
	Marks,
	Text extends string,
	ItemFrom,
	ViewFrom,
	Syntax extends string,
> = ViewFrom extends `${infer Pi}${ItemFrom & string}`
	? ItemFrom extends `${infer Lead}${Text}${string}`
		? Built<Placed<Marks, Pi, Lead, Text>, Text, Syntax>
		: [Text]
	: [Text]

/** Each mark inside `Text` as `[text before it in Text, kind, table, column]`. */
type Placed<
	Marks,
	Pi extends string,
	Lead extends string,
	Text extends string,
> = Marks extends `${TextMark}${infer K extends keyof Roles}\u0004${infer Tab}\u0004${infer Col}\u0004${Pi}${infer Rel}`
	? (Rel extends `${Lead}${infer B}` ? B : Rel extends "" ? "" : never) extends infer B extends string
		? Text extends `${B}${infer After}`
			? After extends ""
				? never
				: readonly [B, K, Tab, Col]
			: never
		: never
	: never

type Place = readonly [string, keyof Roles, string, string]

/**
 * The segments, the names in text order: `Done` is the part of `Text` already in `Acc` and `Ch`, `Ch` the text since
 * the last name. A name that starts inside one already read (the same name marked twice) is dropped.
 */
type Built<
	P extends Place,
	Text extends string,
	Syntax extends string,
	Done extends string = "",
	Acc extends readonly TextSegment[] = [],
	Ch extends string = "",
> = [P] extends [never]
	? Text extends `${Done}${infer Tail}`
		? [...Acc, `${Ch}${Tail}`]
		: [...Acc, Ch]
	: LastOf<Earliest<P>> extends infer E extends Place
		? E[0] extends `${Done}${infer Gap}`
			? Text extends `${E[0]}${infer After}`
				? Spans<Roles[E[1]], After, E[2], E[3], Syntax, `${Ch}${Gap}`, Acc> extends [
						infer Acc2 extends readonly TextSegment[],
						infer Ch2 extends string,
						infer Used extends string,
					]
					? Built<Exclude<P, E>, Text, Syntax, `${E[0]}${Used}`, Acc2, Ch2>
					: never
				: never
			: Built<Exclude<P, E>, Text, Syntax, Done, Acc, Ch>
		: never

/** The places that no other place comes before (every text before is a start of `Text`, so one is a start of the other). */
type Earliest<P, All = P> = P extends Place ? ([Precedes<P[0], All>] extends [never] ? P : never) : never

type Precedes<B extends string, All> = All extends Place
	? B extends `${All[0]}${infer X}`
		? X extends ""
			? never
			: 1
		: never
	: never

/** The tokens of one name by its roles, from `S` (its leading whitespace first): `[segments, text since, text read]`. */
type Spans<
	R extends readonly string[],
	S extends string,
	Tab extends string,
	Col extends string,
	Syntax extends string,
	Ch extends string,
	Acc extends readonly TextSegment[],
	Used extends string = "",
> = R extends readonly [infer H, ...infer Rest extends readonly string[]]
	? Token<S, Syntax> extends [infer Ws extends string, infer X extends string, infer After extends string]
		? H extends "-"
			? Spans<Rest, After, Tab, Col, Syntax, `${Ch}${Ws}${X}`, Acc, `${Used}${Ws}${X}`>
			: Spans<
					Rest,
					After,
					Tab,
					Col,
					Syntax,
					"",
					[...Acc, `${Ch}${Ws}`, H extends "t" ? TableName<Tab, X> : ColumnName<Tab, Col, X>],
					`${Used}${Ws}${X}`
				>
		: [Acc, Ch, Used]
	: [Acc, Ch, Used]

/**
 * The next token of `S` read by the lexer: `[whitespace and comments before it, its text, the text after it]`. The
 * lexer reads a word up to the space after it and drops that space (`ReadIdentWord`), which stays in the text after.
 */
type Token<S extends string, Syntax extends string> =
	ReadTokenFromString<S, Syntax> extends readonly [unknown, infer After extends string, ...unknown[]]
		? SkipSpaces<S, LexerFact<Syntax, "nestedComments">> extends infer Start extends string
			? Start extends `${infer X}${After}`
				? S extends `${infer Ws}${Start}`
					? X extends `${infer W} `
						? [Ws, W, ` ${After}`]
						: [Ws, X, After]
					: never
				: never
			: never
		: never

/** The text of the segments. Tail-recursive (#192). */
export type SegmentsText<S, Acc extends string = ""> = S extends readonly [infer H, ...infer R]
	? SegmentsText<R, `${Acc}${H extends string ? H : H extends { w: infer W extends string } ? W : ""}`>
	: Acc

/**
 * RENAME COLUMN `Old` of table `Tab` to `New` (folded), written `Out`: each name of that column is written `Out`, or
 * `"Out"` when it was quoted or `Quoted` (the new name was written quoted), as SQLite writes it.
 */
export type SegmentsRenamedColumn<
	S,
	Tab extends string,
	Old extends string,
	New extends string,
	Out extends string,
	Quoted extends boolean,
> = {
	[I in keyof S]: S[I] extends ColumnName<Tab, Old, infer W>
		? ColumnName<
				Tab,
				New,
				[Quoted, W] extends [false, `${"`" | '"' | "["}${string}`] | [true, unknown] ? `"${Out}"` : Out
			>
		: S[I]
}

/** RENAME TO of table `Tab` to `NewTab` (`schema.table`), written `Out`: each name of the table is written `"Out"`. */
export type SegmentsRenamedTable<S, Tab extends string, NewTab extends string, Out extends string> = {
	[I in keyof S]: S[I] extends TableName<Tab>
		? TableName<NewTab, `"${Out}"`>
		: S[I] extends ColumnName<Tab, infer C, infer W>
			? ColumnName<NewTab, C, W>
			: S[I]
}

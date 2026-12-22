import type { AsciiChar, Digit, FoldAsciiCase, IdentChar, Whitespace } from "../lexer/sql-lexer-chars.ts"

/**
 * SQLT-84, #408: an expression's text (its name, SQLT-67) as SQLite rewrites it. `column`: RENAME COLUMN of `old`
 * (folded) of the table `tn` (folded) to `out`: each reference that resolves to that table's column; a quoted
 * reference, or a quoted new name, is written `"new"`. `table`: RENAME TO of the table `old` to `out`: the table of a
 * subquery's FROM or JOIN and each qualifier that names it are written `"out"`. Words before `(` (functions), string
 * literals and comments stay. Runs only when the folded text holds `old` (one test otherwise).
 *
 * #423: names resolve by scope, as SQLite resolves them before it rewrites (checked on 3.54): inside a subquery
 * `(select …)` its own FROM items (read from the text ahead, {@link SubScope}) come first, then the enclosing ones.
 * A qualified `q.old` is the table that `q` names in the innermost subquery that has `q`; outside every subquery
 * (the view's own FROM, which the text does not hold) one of `qual` or `tn` itself. An unqualified `old` is the
 * innermost subquery's FROM table that has a column `old`, where `has` (the tables the expression names a column
 * `old` of) says which have one; at the top, the table when the expression names it there itself (`top`); a name a
 * subquery passes up to the top (a correlated reference) is the table when no other table has a column `old`.
 */
type TextRule =
	| { kind: "column"; old: string; out: string; quoted: boolean; qual: string; tn: string; has: string; top: boolean }
	| { kind: "table"; old: string; out: string }

export type RewrittenText<Text extends string, R extends TextRule> =
	FoldAsciiCase<Text> extends `${string}${R["old"]}${string}` ? Scan<Text, R> : Text

/**
 * One enclosing `(`: `[scope, in FROM]`; the scope of a subquery is its FROM items (`[alias, table]`, folded; `never`:
 * none), of any other paren {@link Plain}. The stack is empty at the top.
 */
type Frame = readonly [unknown, boolean]

/** Where the next word is: a table name (`true`), the alias after one (#423: `from u a`, `from u as a`), else `false`. */
type Pos = boolean | "alias"
type Plain = "\u0000"

/**
 * `Last`: the folded word just read (a qualifier when `.` follows); `Q`: the qualifier of the next word; `TP`: the
 * next word names a table (after FROM, JOIN, a FROM list's `,`, or a schema's `.` there) or its alias ({@link Pos});
 * `St`: the open parens.
 */
type Scan<
	S extends string,
	R extends TextRule,
	Acc extends string = "",
	Last = false,
	Q = false,
	TP extends Pos = false,
	St extends readonly Frame[] = [],
> = S extends `${infer C}${infer Rest}`
	? C extends "'"
		? Rest extends `${infer Body}'${infer After}`
			? Scan<After, R, `${Acc}'${Body}'`, false, false, false, St>
			: `${Acc}${S}`
		: C extends '"' | "`"
			? Rest extends `${infer Body}${C}${infer After}`
				? Name<Body, `${C}${Body}${C}`, true, After, R, Acc, Q, TP, St>
				: `${Acc}${S}`
			: C extends "["
				? Rest extends `${infer Body}]${infer After}`
					? Name<Body, `[${Body}]`, true, After, R, Acc, Q, TP, St>
					: `${Acc}${S}`
				: C extends Digit
					? Word<Rest, C, R, Acc, Q, true, TP, St>
					: C extends IdentChar
						? Word<Rest, C, R, Acc, Q, false, TP, St>
						: C extends AsciiChar
							? C extends "/" | "-"
								? Rest extends `${C extends "/" ? "*" : "-"}${string}`
									? Comment<S, R, Acc, Last, Q, TP, St>
									: Scan<Rest, R, `${Acc}${C}`, false, false, false, St>
								: C extends "."
									? Scan<Rest, R, `${Acc}.`, false, Last, TP, St>
									: C extends Whitespace
										? Scan<Rest, R, `${Acc}${C}`, Last, Q, TP, St>
										: C extends "("
											? Scan<Rest, R, `${Acc}(`, false, false, false, [...St, Opened<Rest>]>
											: C extends ")"
												? Scan<Rest, R, `${Acc})`, false, false, false, Closed<St>>
												: C extends ","
													? Scan<Rest, R, `${Acc},`, false, false, InFrom<St>, St>
													: Scan<Rest, R, `${Acc}${C}`, false, false, false, St>
							: Word<Rest, C, R, Acc, Q, false, TP, St>
	: Acc

type Word<
	S extends string,
	W extends string,
	R extends TextRule,
	Acc extends string,
	Q,
	Num extends boolean,
	TP extends Pos,
	St extends readonly Frame[],
> = S extends `${infer C}${infer Rest}`
	? C extends IdentChar
		? Word<Rest, `${W}${C}`, R, Acc, Q, Num, TP, St>
		: C extends AsciiChar
			? Num extends true
				? Scan<S, R, `${Acc}${W}`, false, false, false, St>
				: Name<W, W, false, S, R, Acc, Q, TP, St>
			: Word<Rest, `${W}${C}`, R, Acc, Q, Num, TP, St>
	: Num extends true
		? `${Acc}${W}`
		: Name<W, W, false, "", R, Acc, Q, TP, St>

/** A comment, copied as it is (SQLite does not rewrite names in it). */
type Comment<
	S extends string,
	R extends TextRule,
	Acc extends string,
	Last,
	Q,
	TP extends Pos,
	St extends readonly Frame[],
> = S extends `/*${infer Body}*/${infer After}`
	? Scan<After, R, `${Acc}/*${Body}*/`, Last, Q, TP, St>
	: S extends `--${infer Body}\n${infer After}`
		? Scan<After, R, `${Acc}--${Body}\n`, Last, Q, TP, St>
		: `${Acc}${S}`

/** A name `N` (written `Orig`) followed by `After`. */
type Name<
	N extends string,
	Orig extends string,
	Quoted extends boolean,
	After extends string,
	R extends TextRule,
	Acc extends string,
	Q,
	TP extends Pos,
	St extends readonly Frame[],
> =
	FoldAsciiCase<N> extends infer F extends string
		? Scan<
				After,
				R,
				`${Acc}${F extends R["old"] ? NewName<Orig, Quoted, Next<After>, R, Q, TP, St> : Orig}`,
				F,
				false,
				F extends "from" | "join"
					? true
					: Next<After> extends "."
						? TP
						: TP extends true
							? "alias"
							: TP extends "alias"
								? F extends "as"
									? "alias"
									: false
								: false,
				F extends "from" | Ender ? WithFrom<St, F extends "from" ? true : false> : St
			>
		: never

type NewName<
	Orig extends string,
	Quoted extends boolean,
	Next,
	R extends TextRule,
	Q,
	TP extends Pos,
	St extends readonly Frame[],
> = R extends { kind: "column"; out: infer Out extends string }
	? Next extends "(" | "."
		? Orig
		: TP extends true | "alias"
			? Orig
			: ColumnIs<R, Q, St> extends true
				? [Quoted, R["quoted"]] extends [false, false]
					? Out
					: `"${Out}"`
				: Orig
	: Next extends "."
		? AliasTable<St, R["old"]> extends infer T
			? [T] extends [false]
				? `"${R["out"]}"`
				: T extends R["old"]
					? `"${R["out"]}"`
					: Orig
			: Orig
		: TP extends true
			? `"${R["out"]}"`
			: Orig

/** Whether the column reference (qualified by `Q`, or `false`) resolves to the renamed table's column. */
type ColumnIs<R, Q, St extends readonly Frame[]> = R extends {
	qual: infer Qual
	tn: infer Tn
	has: infer Has
	top: infer Top
}
	? [Q] extends [false]
		? OwnerTable<St, Has> extends infer T
			? [T] extends [false]
				? InSubquery<St> extends true
					? Top extends true
						? true
						: [Has] extends [Tn]
							? true
							: false
					: Top
				: Tn extends T
					? true
					: false
			: false
		: AliasTable<St, Q> extends infer T
			? [T] extends [false]
				? Q extends Qual | Tn
					? true
					: false
				: Tn extends T
					? true
					: false
			: false
	: false

/** The table the alias `Q` names in the innermost subquery that has it; `false`: none. */
type AliasTable<St extends readonly Frame[], Q> = St extends readonly [
	...infer Up extends readonly Frame[],
	readonly [infer Sc, boolean],
]
	? [Sc] extends [Plain]
		? AliasTable<Up, Q>
		: Extract<Sc, readonly [Q, unknown]> extends infer Hit
			? [Hit] extends [never]
				? AliasTable<Up, Q>
				: Hit extends readonly [unknown, infer T]
					? T
					: false
			: false
	: false

/** The innermost subquery's FROM table (folded) among `Has`; `false`: none. */
type OwnerTable<St extends readonly Frame[], Has> = St extends readonly [
	...infer Up extends readonly Frame[],
	readonly [infer Sc, boolean],
]
	? [Sc] extends [Plain]
		? OwnerTable<Up, Has>
		: Extract<Sc, readonly [unknown, Has]> extends infer Hit
			? [Hit] extends [never]
				? OwnerTable<Up, Has>
				: Hit extends readonly [unknown, infer T]
					? T
					: false
			: false
	: false

type InSubquery<St extends readonly Frame[]> = St extends readonly [
	...infer Up extends readonly Frame[],
	readonly [infer Sc, boolean],
]
	? [Sc] extends [Plain]
		? InSubquery<Up>
		: true
	: false

type InFrom<St extends readonly Frame[]> = St extends readonly [...unknown[], readonly [unknown, infer F]] ? F : false

type WithFrom<St extends readonly Frame[], F extends boolean> = St extends readonly [
	...infer Up extends readonly Frame[],
	readonly [infer Sc, boolean],
]
	? [...Up, readonly [Sc, F]]
	: St

type Closed<St extends readonly Frame[]> = St extends readonly [...infer Up extends readonly Frame[], Frame] ? Up : St

/** The frame a `(` opens (`S`: the text after it): a subquery's, with its FROM items, or {@link Plain}. */
type Opened<S extends string> =
	Trimmed<S> extends `${infer A}${infer B}${infer C}${infer D}${infer E}${infer F}${infer G}${string}`
		? FoldAsciiCase<`${A}${B}${C}${D}${E}${F}`> extends "select"
			? G extends IdentChar
				? readonly [Plain, false]
				: readonly [SubScope<S>, false]
			: readonly [Plain, false]
		: readonly [Plain, false]

type Trimmed<S extends string> = S extends `${Whitespace}${infer R}` ? Trimmed<R> : S

/** The first character after the spaces. */
type Next<S extends string> = S extends `${infer C}${infer Rest}` ? (C extends Whitespace ? Next<Rest> : C) : ""

/** The words that end a FROM clause. */
type Ender = "where" | "group" | "having" | "order" | "limit" | "window" | "union" | "intersect" | "except"

/** The words that are not an alias after a FROM item. */
type NotAlias = Ender | "on" | "using" | "join" | "left" | "right" | "inner" | "outer" | "cross" | "natural" | "full"

/** The tokens that are not words (see {@link FromTokens}). */
type Punct = "." | "," | "()" | "?" | "'"

/** The FROM items (`[alias, table]`, folded; a subquery or function: table `?`) of the subquery whose text follows `S`. */
type SubScope<S extends string> = Items<FromTokens<S>>

/**
 * The tokens after the first FROM of the subquery's own level, up to its closing `)`: words (folded, quotes off),
 * `.`, `,`, `()` for a whole paren, `'` for a string, `?` for any other character. Tail-recursive (#192); `W`: the
 * word being read.
 */
type FromTokens<
	S extends string,
	D extends readonly 1[] = [],
	Seen extends boolean = false,
	Acc extends readonly string[] = [],
	W extends string = "",
> = S extends `${infer C}${infer Rest}`
	? C extends IdentChar
		? FromTokens<Rest, D, Seen, Acc, `${W}${C}`>
		: W extends ""
			? C extends Whitespace
				? FromTokens<Rest, D, Seen, Acc>
				: C extends "'"
					? Rest extends `${string}'${infer After}`
						? FromTokens<After, D, Seen, Pushed<Acc, D, Seen, "'">>
						: Acc
					: C extends '"' | "`" | "["
						? Rest extends `${infer Body}${C extends "[" ? "]" : C}${infer After}`
							? FromTokens<After, D, Seen, Pushed<Acc, D, Seen, FoldAsciiCase<Body>>>
							: Acc
						: C extends "("
							? FromTokens<Rest, [...D, 1], Seen, Pushed<Acc, D, Seen, "()">>
							: C extends ")"
								? D extends readonly [1, ...infer Up extends readonly 1[]]
									? FromTokens<Rest, Up, Seen, Acc>
									: Acc
								: C extends "." | ","
									? FromTokens<Rest, D, Seen, Pushed<Acc, D, Seen, C>>
									: C extends AsciiChar
										? FromTokens<Rest, D, Seen, Pushed<Acc, D, Seen, "?">>
										: FromTokens<Rest, D, Seen, Acc, C>
			: FoldAsciiCase<W> extends infer F extends string
				? D extends []
					? Seen extends true
						? FromTokens<S, D, true, [...Acc, F]>
						: FromTokens<S, D, F extends "from" ? true : false, Acc>
					: FromTokens<S, D, Seen, Acc>
				: never
	: Acc

type Pushed<Acc extends readonly string[], D extends readonly 1[], Seen extends boolean, T extends string> = [
	D,
	Seen,
] extends [[], true]
	? [...Acc, T]
	: Acc

/** The FROM items of the tokens, from one item on. Tail-recursive (#192). */
type Items<T extends readonly string[], Acc = never> = T extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? H extends "()"
		? Alias<R, "?", Acc>
		: H extends Punct | NotAlias
			? Rest<R, Acc>
			: R extends readonly [".", infer W extends string, ...infer R2 extends readonly string[]]
				? Alias<Called<R2>, W, Acc>
				: Alias<Called<R>, H, Acc>
	: Acc

/** After an item: on to the next item (after `,` or JOIN), up to the end of the FROM clause. */
type Rest<T extends readonly string[], Acc> = T extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? H extends "," | "join"
		? Items<R, Acc>
		: H extends Ender
			? Acc
			: Rest<R, Acc>
	: Acc

/** A table-valued function's arguments are skipped. */
type Called<T extends readonly string[]> = T extends readonly ["()", ...infer R extends readonly string[]] ? R : T

type Alias<T extends readonly string[], Tab extends string, Acc> = T extends readonly [
	"as",
	infer A extends string,
	...infer R extends readonly string[],
]
	? Rest<R, Acc | readonly [A, Tab]>
	: T extends readonly [infer A extends string, ...infer R extends readonly string[]]
		? A extends Punct | NotAlias | "as"
			? Rest<T, Acc | readonly [Tab, Tab]>
			: Rest<R, Acc | readonly [A, Tab]>
		: Acc | readonly [Tab, Tab]

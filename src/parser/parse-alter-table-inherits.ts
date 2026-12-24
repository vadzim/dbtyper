import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { JsqlDbRenameColumn } from "../core/jsql-columns-db.ts"
import type { SqlTypeOf, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ErrorUpTo, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { Acc, AddColumns, ChildrenOf, Inherited } from "./parse-create-table-inherits.ts"
import type { WithProp } from "./parse-create-table-partition.ts"
import type { ParseAlterActions, SkipUntilCommaOrSemi } from "./parse-alter-table.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { KeepAsOwn, TableNames } from "./inherits-links.ts"

/**
 * PGT-73: an ALTER TABLE of a table with INHERITS `children` reaches each child and its children. RENAME COLUMN
 * follows at once (`RenameInChildren`); ADD, DROP and ALTER TYPE follow at the end of the statement, from the
 * parent's columns before and after it and the names its DROP COLUMN actions named (`FollowChildren`): an added
 * column merges into the child's column of that name (3219 when the types differ), a dropped one leaves the child
 * unless the child declared it itself (it is not in the child's `inherited_columns`) or another of its `parents`
 * still has it, a retyped one takes the new type and keeps the child's NOT NULL. A name dropped and added again in
 * one statement is a new column, not a retype (#463).
 * `ALTER TABLE ONLY` (#463): ADD COLUMN, RENAME COLUMN and ALTER COLUMN TYPE are 3221, as in PostgreSQL; DROP COLUMN
 * leaves each child's column its own; other actions change the parent only.
 * Only tables with children are scanned (`ParseAlterFollowed`, src/parser/parse-alter-table-partition.ts).
 */
export type ParseAlterInherited<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Only extends boolean,
	Before extends { children: readonly string[] },
> =
	ScanActions<Tokens, Only, never> extends infer S
		? [S] extends [string] // the dropped names (`never`: none)
			? ParseAlterActions<Tokens, Db, Sch, Tab> extends [
					infer Rest extends ParserMonad,
					infer Db1 extends JsqlDatabaseShape,
					infer Err,
				]
				? Err extends null
					? Only extends true
						? [Rest, KeepAsOwn<Db1, Before["children"], S>, null]
						: FollowChildren<
									Db1,
									Before,
									JsqlDbGetData<Db1, Sch, Tab>,
									Tab,
									S,
									`${Sch}.${Tab}`
							  > extends infer Db2
							? Db2 extends JsqlDatabaseShape
								? [Rest, Db2, null]
								: [Rest, Db, Db2]
							: never
					: [Rest, Db1, Err]
				: never
			: S extends readonly [infer Act extends string, infer At extends ParserMonad, infer End extends ParserMonad]
				? SkipFailedStatement<
						At,
						Db,
						ErrorUpTo<
							FormatError<
								Errors["ALTER_ONLY_MUST_REACH_CHILDREN"],
								[Tab, Act, TableNames<Before["children"]>]
							>,
							PeekToken<At, "place">,
							PeekToken<End, "place">
						>
					>
				: never
		: never

type ConstraintKw =
	| TokenKey<"constraint">
	| TokenKey<"primary">
	| TokenKey<"unique">
	| TokenKey<"foreign">
	| TokenKey<"check">
	| TokenIdent<"exclude">
type TypeKw = TokenKey<"type"> | TokenIdent<"type"> | TokenKey<"set">

/** After the optional `COLUMN` keyword. */
type NoColumnKw<T extends ParserMonad> = PeekToken<T> extends TokenKey<"column"> ? SkipToken<T> : T

/**
 * The action list from `T`: the names DROP COLUMN drops (a union), or with `Only` the first action that must reach the
 * children, `[its text, its start, its end]`.
 */
type ScanActions<T extends ParserMonad, Only extends boolean, Dropped extends string> =
	SkipToken<T> extends infer R1 extends ParserMonad
		? PeekToken<T> extends TokenKey<"add">
			? PeekToken<R1> extends ConstraintKw
				? NextAction<T, Only, Dropped>
				: Must<T, Only, Dropped, `ADD COLUMN ${NameAt<NoColumnKw<R1>>}`>
			: PeekToken<T> extends TokenKey<"rename">
				? PeekToken<R1> extends TokenKey<"to"> | TokenKey<"constraint">
					? NextAction<T, Only, Dropped>
					: Must<T, Only, Dropped, `RENAME COLUMN ${NameAt<NoColumnKw<R1>>}`>
				: PeekToken<T> extends TokenKey<"alter">
					? Only extends true
						? PeekToken<SkipToken<NoColumnKw<R1>>> extends TypeKw
							? PeekToken<SkipToken<NoColumnKw<R1>>> extends TokenKey<"set">
								? PeekToken<SkipToken<SkipToken<NoColumnKw<R1>>>> extends
										TokenKey<"data"> | TokenIdent<"data">
									? Must<T, Only, Dropped, `ALTER COLUMN ${NameAt<NoColumnKw<R1>>} TYPE`>
									: NextAction<T, Only, Dropped>
								: Must<T, Only, Dropped, `ALTER COLUMN ${NameAt<NoColumnKw<R1>>} TYPE`>
							: NextAction<T, Only, Dropped>
						: NextAction<T, Only, Dropped>
					: PeekToken<T> extends TokenKey<"drop">
						? NoColumnKw<R1> extends infer R2 extends ParserMonad
							? PeekToken<R2> extends TokenKey<"constraint">
								? NextAction<T, Only, Dropped>
								: NextAction<T, Only, Dropped | NameAt<R2>>
							: never
						: NextAction<T, Only, Dropped>
		: never

/** The column name at `T`, after `IF [NOT] EXISTS`. */
type NameAt<T extends ParserMonad> =
	PeekToken<T> extends TokenKey<"if" | "not" | "exists">
		? NameAt<SkipToken<T>>
		: AsIdent<PeekToken<T>> extends TokenIdent<infer N extends string>
			? N
			: never

type Must<T extends ParserMonad, Only extends boolean, Dropped extends string, Act extends string> = Only extends true
	? SkipUntilCommaOrSemi<T> extends [infer R extends ParserMonad, unknown]
		? [Act, T, R]
		: never
	: NextAction<T, Only, Dropped>

type NextAction<T extends ParserMonad, Only extends boolean, Dropped extends string> =
	SkipUntilCommaOrSemi<T> extends [infer R extends ParserMonad, unknown]
		? PeekToken<R> extends TokenKey<",">
			? ScanActions<SkipToken<R>, Only, Dropped>
			: Dropped
		: never

/** `FollowChildren` of each child: `Db`, or the first error. */
type FollowChildren<
	Db extends JsqlDatabaseShape,
	Before,
	After,
	PTab extends string,
	Dropped,
	PKey extends string,
> = Before extends {
	children: infer L extends readonly string[]
}
	? Before extends JsqlDataShape<"table">
		? After extends JsqlDataShape<"table">
			? Walk<Db, Before, After, L, PTab, Dropped, PKey>
			: Db
		: Db
	: Db

/** `Db` with each child of `L` following the parent's change from `B` to `A`, or the first error. */
type Walk<
	Db extends JsqlDatabaseShape,
	B extends JsqlDataShape<"table">,
	A extends JsqlDataShape<"table">,
	L extends readonly string[],
	PTab extends string,
	Dropped,
	PKey extends string,
> = L extends readonly [`${infer S}.${infer N}`, ...infer T extends readonly string[]]
	? JsqlDbGetData<Db, S, N> extends infer C extends JsqlDataShape<"table">
		? ChildFollows<C, B, A, N, PTab, Supplied<Db, C, PKey>, Dropped> extends infer NewC
			? NewC extends JsqlDataShape<"table">
				? JsqlDbReplaceData<Db, S, N, NewC> extends infer Db2 extends JsqlDatabaseShape
					? // the child's own drop: the inherited names it lost
						FollowChildren<
							Db2,
							C,
							NewC,
							N,
							Exclude<Dropped & InheritedOf<C>, Supplied<Db, C, PKey>>,
							`${S}.${N}`
						> extends infer Db3
						? Db3 extends JsqlDatabaseShape
							? Walk<Db3, B, A, T, PTab, Dropped, PKey>
							: Db3
						: never
					: never
				: NewC
			: never
		: Walk<Db, B, A, T, PTab, Dropped, PKey>
	: Db

/** The columns the other parents of `C` (not `PKey`) have: a column another parent still has stays in `C`. */
type Supplied<Db extends JsqlDatabaseShape, C, PKey extends string> = C extends {
	parents: infer Ps extends readonly string[]
}
	? {
			[I in keyof Ps]: Ps[I] extends PKey
				? never
				: Ps[I] extends `${infer S}.${infer N}`
					? JsqlDbGetData<Db, S, N> extends { columns: infer Cs }
						? keyof Cs
						: never
					: never
		}[number]
	: never
type InheritedOf<C> = C extends { inherited_columns: infer I } ? I : never
type FactsOf<T extends JsqlDataShape> = T["column_facts"] extends infer F extends Record<string, unknown> ? F : {}
type OrderOf<T extends JsqlDataShape> = T["order"] extends infer O extends readonly string[] ? O : []
type Keep<O extends readonly string[], U, R extends readonly string[] = []> = O extends readonly [
	infer H extends string,
	...infer T extends readonly string[],
]
	? Keep<T, U, H extends U ? [...R, H] : R>
	: R

/** The child `C` (named `CTab`) after its parent went from `B` to `A` (and dropped `Dropped`), or 3219. */
type ChildFollows<
	C extends JsqlDataShape<"table">,
	B extends JsqlDataShape<"table">,
	A extends JsqlDataShape<"table">,
	CTab extends string,
	PTab extends string,
	Still,
	Dropped,
> = AddFrom<
	Exclude<
		keyof C["columns"],
		Exclude<(Exclude<keyof B["columns"], keyof A["columns"]> | Dropped) & InheritedOf<C>, Still>
	> extends infer Kept
		? {
				columns: {
					[K in keyof C["columns"] as K extends Kept ? K : never]: K extends Dropped
						? C["columns"][K]
						: Retyped<C["columns"][K], K, B, A>
				}
				facts: { [K in keyof FactsOf<C> as K extends Kept ? K : never]: FactsOf<C>[K] }
				order: Keep<OrderOf<C>, Kept>
				from: { [K in keyof C["columns"]]: CTab }
			}
		: never,
	C,
	A,
	Exclude<keyof A["columns"], keyof B["columns"]> | (Dropped & keyof A["columns"]),
	CTab,
	PTab
>

/** A column of the child: the parent's new type when the parent retyped it, with the child's nullability. */
type Retyped<T, K, B extends JsqlDataShape<"table">, A extends JsqlDataShape<"table">> = T extends SqlTypeShape
	? K extends keyof B["columns"] & keyof A["columns"]
		? [B["columns"][K]["type"], B["columns"][K]["arg"]] extends [A["columns"][K]["type"], A["columns"][K]["arg"]]
			? T
			: SqlTypeOf<A["columns"][K]["type"], A["columns"][K]["arg"], T["nullable"]>
		: T
	: never

/** The columns `Added` of the parent `A` added to the child, merged with its own (AddColumns), or 3219. */
type AddFrom<
	M extends Acc,
	C extends JsqlDataShape<"table">,
	A extends JsqlDataShape<"table">,
	Added,
	CTab extends string,
	PTab extends string,
> =
	AddColumns<
		M,
		{
			columns: { [K in keyof A["columns"] as K extends Added ? K : never]: A["columns"][K] }
			facts: {
				[K in keyof Inherited<A>["facts"] as K extends Added ? K : never]: Inherited<A>["facts"][K]
			}
			order: Keep<OrderOf<A>, Added>
		},
		CTab,
		PTab,
		true
	> extends infer R
		? R extends Acc
			? WithProp<
					WithProp<
						WithProp<WithProp<C, "columns", R["columns"]>, "column_facts", R["facts"]>,
						"order",
						R["order"]
					>,
					"inherited_columns",
					(InheritedOf<C> & keyof R["columns"]) | Exclude<Added, keyof M["columns"]>
				>
			: R & DbtyperErrorShape
		: never

/** `Db` after column `Old` of `Sch.Tab` was renamed to `New`: each child (and its children) renames it too. */
export type RenameInChildren<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Old extends string,
	New extends string,
> = RenameEach<Db, ChildrenOf<JsqlDbGetData<Db, Sch, Tab>>, Old, New>

type RenameEach<
	Db extends JsqlDatabaseShape,
	L extends readonly string[],
	Old extends string,
	New extends string,
> = L extends readonly [`${infer S}.${infer N}`, ...infer T extends readonly string[]]
	? JsqlDbGetData<Db, S, N> extends infer C extends JsqlDataShape<"table">
		? Old extends keyof C["columns"]
			? JsqlDbRenameColumn<Db, S, N, Old, New> extends infer Db1 extends JsqlDatabaseShape
				? JsqlDbGetData<Db1, S, N> extends infer C1 extends JsqlDataShape<"table">
					? JsqlDbReplaceData<
							Db1,
							S,
							N,
							Old extends InheritedOf<C>
								? WithProp<C1, "inherited_columns", Exclude<InheritedOf<C>, Old> | New>
								: C1
						> extends infer Db2 extends JsqlDatabaseShape
						? RenameEach<RenameEach<Db2, ChildrenOf<C>, Old, New>, T, Old, New>
						: never
					: never
				: never
			: RenameEach<Db, T, Old, New>
		: RenameEach<Db, T, Old, New>
	: Db

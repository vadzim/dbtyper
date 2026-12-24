import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { NonNull, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { ReplaceProp } from "../core/type-utils.ts"
import type { ErrorAt, ErrorUpTo, PeekToken, SkipToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { ParseAlterActions, ParseAlterSkipAction, SkipUntilCommaOrSemi } from "./parse-alter-table.ts"
import type { PartitionsOf, SkipGroup, WithProp, WithoutProp } from "./parse-create-table-partition.ts"
import type { ParseAlterInherited } from "./parse-alter-table-inherits.ts"
import type { TableNames } from "./inherits-links.ts"

/**
 * ALTER TABLE on partitioned tables and storage options (PGT-49, PGT-50): the checks 3217 / 3218 on the column actions
 * (`PartitionGuard`, called by the action parsers), the column changes of a parent reaching every partition
 * (`ParseAlterFollowed`), ATTACH / DETACH PARTITION, `SET (…)` / `RESET (…)` / `SET TABLESPACE`.
 */

type Inherited<Col extends string, Tab extends string> = FormatError<
	Errors["PARTITION_INHERITED_COLUMN_CHANGE"],
	[Col, Tab]
>

/**
 * The error of changing the existing column `Col` of `Sch.Tab` by `Kind` (`add`, `drop`, `rename`, `type`,
 * `drop-not-null`), else `null` (PGT-49): 3217 on a partition (a nullable parent column's DROP NOT NULL is allowed),
 * 3218 on a key column of a partitioned table dropped or retyped, 3221 on a parent under `ALTER TABLE ONLY` (PGT-73,
 * `alter_only`: `ParseAlterInherited`).
 */
export type PartitionGuard<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Col extends string,
	Kind extends "add" | "drop" | "rename" | "type" | "drop-not-null",
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer D
		? D extends { partition_of: infer P extends string }
			? Kind extends "drop-not-null"
				? ParentColumnNotNull<Db, P, Col> extends true
					? Inherited<Col, Tab>
					: null
				: Inherited<Col, Tab>
			: D extends { partition_key: infer K extends string }
				? Kind extends "drop" | "type"
					? Col extends K
						? FormatError<Errors["PARTITION_KEY_COLUMN_CHANGE"], [Col, Tab]>
						: null
					: null
				: D extends { alter_only: true; children: infer L extends readonly string[] }
					? Kind extends "add" | "rename" | "type"
						? FormatError<
								Errors["ALTER_ONLY_MUST_REACH_CHILDREN"],
								[
									Tab,
									Kind extends "add"
										? `ADD COLUMN ${Col}`
										: Kind extends "rename"
											? `RENAME COLUMN ${Col}`
											: `ALTER COLUMN ${Col} TYPE`,
									TableNames<L>,
								]
							>
						: null
					: null
		: null

/**
 * PGT-49: `Db` after column `Old` of `Sch.Tab` was renamed to `New`: the partition key of the table and of its
 * partitions (sub-partitioned ones) names `New`. The key is stored by column name.
 */
export type RenamePartitionKeyColumn<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Old extends string,
	New extends string,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer D extends JsqlDataShape<"table">
		? RenameKeyIn<D, Old, New> extends infer D2 extends JsqlDataShape<"table">
			? JsqlDbReplaceData<Db, Sch, Tab, D2> extends infer Db2 extends JsqlDatabaseShape
				? RenameKeyInChildren<Db2, PartitionsOf<D>, Old, New>
				: Db
			: Db
		: Db

type RenameKeyIn<D extends JsqlDataShape<"table">, Old extends string, New extends string> = D extends {
	partition_key: infer K
}
	? WithProp<D, "partition_key", K extends Old ? New : K>
	: D

type RenameKeyInChildren<
	Db extends JsqlDatabaseShape,
	Children extends readonly string[],
	Old extends string,
	New extends string,
> = Children extends readonly [infer H extends string, ...infer T extends readonly string[]]
	? H extends `${infer S}.${infer N}`
		? RenamePartitionKeyColumn<Db, S, N, Old, New> extends infer Db2 extends JsqlDatabaseShape
			? RenameKeyInChildren<Db2, T, Old, New>
			: Db
		: RenameKeyInChildren<Db, T, Old, New>
	: Db

type ParentColumnNotNull<
	Db extends JsqlDatabaseShape,
	Parent extends string,
	Col extends string,
> = Parent extends `${infer PS}.${infer PT}`
	? JsqlDbGetData<Db, PS, PT> extends { columns: infer Cols }
		? Col extends keyof Cols
			? Cols[Col] extends { nullable: false }
				? true
				: false
			: false
		: false
	: false

/**
 * The actions of `ALTER TABLE [ONLY] Sch.Tab`, then (when the table has partitions, PGT-49) what they did to the table
 * carried to each partition and its partitions, as PostgreSQL does: the partition takes the parent's columns, keeping
 * its own NOT NULL and DEFAULT. A table with INHERITS children (PGT-73) has no partitions: `ParseAlterInherited`.
 */
export type ParseAlterFollowed<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Only extends boolean,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer Before
		? Before extends JsqlDataShape<"table"> & { children: readonly [string, ...string[]] }
			? ParseAlterInherited<Tokens, Db, Sch, Tab, Only, Before>
			: ParseAlterActions<Tokens, Db, Sch, Tab> extends [
						infer Rest extends ParserMonad,
						infer Db1 extends JsqlDatabaseShape,
						infer Err,
				  ]
				? Err extends null
					? [Rest, FollowPartitions<Db1, Before, JsqlDbGetData<Db1, Sch, Tab>>, null]
					: [Rest, Db1, Err]
				: never
		: never

/** `Db` with every partition of `Before` that is still one of `After` made to follow the table's change. */
type FollowPartitions<Db extends JsqlDatabaseShape, Before, After> = Before extends {
	partitions: infer L extends readonly string[]
}
	? After extends JsqlDataShape<"table">
		? Before extends JsqlDataShape<"table">
			? Follow<Db, Before, After, L>
			: Db
		: Db
	: Db

type Follow<
	Db extends JsqlDatabaseShape,
	Before extends JsqlDataShape<"table">,
	After extends JsqlDataShape<"table">,
	Children extends readonly string[],
> = Children extends readonly [infer H extends string, ...infer T extends readonly string[]]
	? H extends `${infer S}.${infer N}`
		? H extends PartitionsOf<After>[number]
			? JsqlDbGetData<Db, S, N> extends infer C extends JsqlDataShape<"table">
				? ChildFollows<C, Before, After, N> extends infer NewC extends JsqlDataShape<"table">
					? JsqlDbReplaceData<Db, S, N, NewC> extends infer Db2 extends JsqlDatabaseShape
						? Follow<Follow<Db2, C, NewC, PartitionsOf<C>>, Before, After, T>
						: never
					: never
				: Follow<Db, Before, After, T>
			: Follow<Db, Before, After, T>
		: Follow<Db, Before, After, T>
	: Db

/** The partition `C` after its parent went from `B` to `A`: the parent's shape, the partition's own facts and local overrides. */
type ChildFollows<
	C extends JsqlDataShape<"table">,
	B extends JsqlDataShape<"table">,
	A extends JsqlDataShape<"table">,
	Name extends string,
> =
	WithProp<
		WithProp<
			WithProp<
				WithProp<
					WithProp<
						WithoutProp<WithoutProp<WithoutProp<A, "partitions">, "partition_key">, "indexes">,
						"partition_of",
						ChildOf<C>
					>,
					"columns",
					{ [K in keyof A["columns"]]: FollowedColumn<K, C, B, A> }
				>,
				"column_facts",
				FollowedFacts<C, B, A>
			>,
			"partitions",
			PartitionsOf<C>
		>,
		"partition_key",
		C extends { partition_key: infer K } ? K : never
	> extends infer R extends JsqlDataShape<"table">
		? R extends { primary_key: { columns: infer Pk extends string } }
			? WithProp<R, "primary_key", { columns: Pk; name: `${Name}_pkey` }>
			: R
		: never

type ChildOf<C> = C extends { partition_of: infer P } ? P : never

/** The column `K` of the partition: the parent's new type, NOT NULL when the partition set it itself. */
type FollowedColumn<
	K,
	C extends JsqlDataShape<"table">,
	B extends JsqlDataShape<"table">,
	A extends JsqlDataShape<"table">,
> = K extends keyof A["columns"]
	? A["columns"][K] extends infer T extends SqlTypeShape
		? K extends keyof C["columns"]
			? C["columns"][K] extends { nullable: false }
				? K extends keyof B["columns"]
					? B["columns"][K] extends { nullable: false }
						? T
						: NonNull<T>
					: T
				: T
			: T
		: never
	: never

/** The facts of the parent's columns, plus a DEFAULT the partition set itself. */
type FollowedFacts<
	C extends JsqlDataShape<"table">,
	B extends JsqlDataShape<"table">,
	A extends JsqlDataShape<"table">,
> = {
	[
		K in keyof A["columns"] as K extends keyof FactsOf<A> ? K : LocalDefault<K, C, B> extends true ? K : never
	]: LocalDefault<K, C, B> extends true
		? ReplaceProp<K extends keyof FactsOf<A> ? FactsOf<A>[K] : {}, "default", true>
		: K extends keyof FactsOf<A>
			? FactsOf<A>[K]
			: never
}

type FactsOf<T extends JsqlDataShape> = T["column_facts"] extends Record<string, unknown> ? T["column_facts"] : {}

type LocalDefault<K, C extends JsqlDataShape<"table">, B extends JsqlDataShape<"table">> = K extends keyof FactsOf<C>
	? FactsOf<C>[K] extends { default: true }
		? K extends keyof FactsOf<B>
			? FactsOf<B>[K] extends { default: true }
				? false
				: true
			: true
		: false
	: false

type PartitionNameRow = {
	name: FormatError<Errors["EXPECTED_TABLE_NAME"], ["after PARTITION in ALTER TABLE"]>
	afterDot: FormatError<Errors["EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME"], []>
	ends: never
	plain: null
	qualified: null
	skip: true
	home: "default"
	changes: false
}

/** `ATTACH PARTITION c {FOR VALUES … | DEFAULT}` / `DETACH PARTITION c [CONCURRENTLY | FINALIZE]`: no type changes. */
export type ParseAlterPartitionMove<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	DbDialectOnlyError<Db, "pg-attach-partition"> extends infer OnlyErr extends DbtyperErrorShape
		? SkipToken<Tokens> extends infer R0 extends ParserMonad // ERR-18 (#393): `▶attach partition◀`
			? SkipFailedStatement<R0, Db, ErrorAt<OnlyErr, PeekToken<Tokens, "place">, PeekToken<R0, "place">>>
			: never
		: SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"partition">
				? SkipToken<R1> extends infer RName extends ParserMonad
					? ParseNameParts<RName, Db, PartitionNameRow> extends [
							infer R extends ParserMonad,
							infer E,
							infer CSch extends string,
							infer CTab extends string,
						]
						? E extends DbtyperErrorShape
							? [R, Db, E]
							: JsqlDbGetData<Db, CSch, CTab> extends infer Child extends JsqlDataShape<"table">
								? MoveRegistered<
										R,
										Db,
										Sch,
										Tab,
										CSch,
										CTab,
										Child,
										PeekToken<Tokens> extends TokenIdent<"attach"> ? true : false
									>
								: SkipFailedStatement<
										R,
										Db,
										ErrorUpTo<
											FormatError<Errors["UNKNOWN_TABLE"], [CTab, "ALTER TABLE PARTITION"]>,
											PeekToken<RName, "place">,
											PeekToken<R, "place">
										>
									>
						: never
					: never
				: SkipFailedStatement<
						R1,
						Db,
						FormatError<
							Errors["UNEXPECTED_TOKEN"],
							[PeekToken<R1> extends { value: infer V extends string } ? V : "end of text"]
						>
					>
			: never

/** The parent lists (ATTACH) or no longer lists (DETACH) the partition, which knows (or forgets) its parent. */
type MoveRegistered<
	R extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	CSch extends string,
	CTab extends string,
	Child extends JsqlDataShape<"table">,
	Attach extends boolean,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer P extends JsqlDataShape<"table">
		? JsqlDbReplaceData<
				Db,
				CSch,
				CTab,
				Attach extends true
					? WithProp<Child, "partition_of", `${Sch}.${Tab}`>
					: WithoutProp<Child, "partition_of">
			> extends infer D1 extends JsqlDatabaseShape
			? JsqlDbReplaceData<
					D1,
					Sch,
					Tab,
					WithProp<
						P,
						"partitions",
						Attach extends true
							? [...Without<PartitionsOf<P>, `${CSch}.${CTab}`>, `${CSch}.${CTab}`]
							: Without<PartitionsOf<P>, `${CSch}.${CTab}`>
					>
				> extends infer D2 extends JsqlDatabaseShape
				? SkipUntilCommaOrSemi<R> extends [infer R2 extends ParserMonad, unknown]
					? ParseAlterActions<R2, D2, Sch, Tab>
					: never
				: never
			: never
		: never

type Without<
	L extends readonly string[],
	Name extends string,
	Acc extends readonly string[] = [],
> = L extends readonly [infer H extends string, ...infer T extends readonly string[]]
	? Without<T, Name, H extends Name ? Acc : [...Acc, H]>
	: Acc

/** After `SET` / `RESET`: `(…)` or `TABLESPACE t` change no type (PGT-50); SQLite: 1900 (SQLT-53). */
export type ParseAlterStorageOptions<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	PeekToken<Tokens> extends TokenKey<"("> | TokenIdent<"tablespace">
		? DbDialectOnlyError<Db, "pg-alter-table-set-options"> extends infer OnlyErr extends DbtyperErrorShape
			? SkipFailedStatement<Tokens, Db, ErrorAt<OnlyErr, PeekToken<Tokens, "place">>> // ERR-18 (#393)
			: PeekToken<Tokens> extends TokenKey<"(">
				? SkipGroup<Tokens> extends [infer R extends ParserMonad, infer E]
					? E extends DbtyperErrorShape
						? SkipFailedStatement<R, Db, E> // `()` has no option
						: ParseAlterSkipAction<R, Db, Sch, Tab>
					: never
				: SkipToken<Tokens> extends infer R1 extends ParserMonad
					? AsIdent<PeekToken<R1>> extends TokenIdent<string>
						? ParseAlterSkipAction<R1, Db, Sch, Tab>
						: SkipFailedStatement<R1, Db, FormatError<Errors["EXPECTED_NAME"], []>> // TABLESPACE without a name
					: never
		: SkipFailedStatement<Tokens, Db, FormatError<Errors["UNSUPPORTED_ALTER_TABLE_ACTION"], []>>

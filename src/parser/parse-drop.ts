import type { JsqlDatabaseShape, JsqlDataShape, JsqlTypeShape } from "../core/jsql-shapes.ts"
import type {
	JsqlConstraintNames,
	JsqlDbGetData,
	JsqlDbGetType,
	JsqlDbReferencingConstraints,
	JsqlDbReplaceData,
	JsqlDbDropReferencingConstraints,
	JsqlDbDropTypeUsers,
	JsqlDbTypeColumnRefs,
	JsqlDbTypeInUse,
	JsqlDbReplaceType,
	UnqualifiedSchema,
} from "../core/jsql-utils.ts"
import type { ErrorAt, ErrorAtName, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { LastOf } from "../core/type-utils.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { JsqlDbViewsSourceDropped } from "../core/jsql-view-walk.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { TableNames, UnlinkDropped } from "./inherits-links.ts"

/**
 * The one parser of `DROP TABLE | VIEW | TYPE | DOMAIN [IF EXISTS] [schema.]name [, …] [CASCADE | RESTRICT];` (CORE-19,
 * review #146, #175).
 * What differs between the kinds is data: the error row of {@link DropKinds} and the lookup in {@link DropTarget}.
 * Tables, views, types and domains are never reached through different grammars, so a clause added here exists for all of them.
 */
export type ParseDropTable<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = ParseDrop<Tokens, Db, "table">
export type ParseDropType<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = ParseDrop<Tokens, Db, "type">
export type ParseDropView<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = ParseDrop<Tokens, Db, "view">
/** `DROP DOMAIN` (#158): removes a domain of CREATE DOMAIN (PGT-22). */
export type ParseDropDomain<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = ParseDrop<Tokens, Db, "domain">

type DropKind = keyof DropKinds

/**
 * One row per kind. `ifExists`: no `exists` after `IF`; `name` / `afterDot`: no name; `plainTail` / `qualifiedTail`:
 * garbage after the name (the codes 1703 and 4002 are kept for the unqualified table and type names); `end`: garbage
 * after CASCADE / RESTRICT; `missing`: the name is unknown; `wrongKind`: the name is another kind of relation.
 */
type DropKinds = {
	table: {
		ifExists: FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_IN_DROP_TABLE"], []>
		name: FormatError<Errors["EXPECTED_TABLE_NAME"], ["in DROP TABLE"]>
		afterDot: FormatError<Errors["EXPECTED_TABLE_NAME"], ["after `.` in DROP TABLE"]>
		plainTail: FormatError<Errors["EXPECTED_DOT_OR_END_OF_TABLE_NAME_IN_DROP_TABLE"], []>
		qualifiedTail: FormatError<Errors["EXPECTED_SEMICOLON"], ["qualified table name in DROP TABLE"]>
		end: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP TABLE"]>
		missing: FormatError<Errors["TABLE_DOES_NOT_EXIST_USE_IF_EXISTS"], []>
		wrongKind: FormatError<Errors["DROP_TABLE_TARGETS_A_VIEW_USE_DROP_VIEW"], []>
	}
	view: {
		ifExists: FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_IN_DROP_VIEW"], []>
		name: FormatError<Errors["EXPECTED_VIEW_NAME_IN_DROP_VIEW"], []>
		afterDot: FormatError<Errors["EXPECTED_VIEW_NAME_IN_DROP_VIEW"], []>
		plainTail: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP VIEW"]>
		qualifiedTail: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP VIEW"]>
		end: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP VIEW"]>
		missing: FormatError<Errors["VIEW_DOES_NOT_EXIST_USE_IF_EXISTS"], []>
		wrongKind: FormatError<Errors["DROP_VIEW_TARGETS_A_TABLE_USE_DROP_TABLE"], []>
	}
	domain: {
		ifExists: FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_IN_DROP_TYPE"], []>
		name: FormatError<Errors["EXPECTED_TYPE_NAME"], ["in DROP DOMAIN"]>
		afterDot: FormatError<Errors["EXPECTED_TYPE_NAME"], ["after `.` in DROP DOMAIN"]>
		plainTail: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP DOMAIN"]>
		qualifiedTail: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP DOMAIN"]>
		end: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP DOMAIN"]>
		missing: FormatError<Errors["TYPE_DOES_NOT_EXIST_USE_IF_EXISTS"], []>
		wrongKind: FormatError<Errors["TYPE_IS_NOT_A_DOMAIN"], []>
	}
	type: {
		ifExists: FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_IN_DROP_TYPE"], []>
		name: FormatError<Errors["EXPECTED_TYPE_NAME"], ["in DROP TYPE"]>
		afterDot: FormatError<Errors["EXPECTED_TYPE_NAME"], ["after `.` in DROP TYPE"]>
		plainTail: FormatError<Errors["EXPECTED_DOT_OR_SEMICOLON_AFTER_TYPE_NAME_IN_DROP_TYPE"], []>
		qualifiedTail: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP TYPE"]>
		end: FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP TYPE"]>
		missing: FormatError<Errors["TYPE_DOES_NOT_EXIST_USE_IF_EXISTS"], []>
		wrongKind: never
	}
}

type ParseDrop<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, K extends DropKind> =
	PeekToken<Tokens> extends TokenKey<"if">
		? SkipToken<Tokens> extends infer A0 extends ParserMonad
			? PeekToken<A0> extends TokenKey<"exists">
				? ParseDropName<SkipToken<A0>, Db, K, true, readonly []>
				: SkipFailedStatement<A0, Db, DropKinds[K]["ifExists"]>
			: never
		: ParseDropName<Tokens, Db, K, false, readonly []>

/**
 * One `[schema, name, at, tokens]` of the name list: `at` is the text after the name's first token and `tokens` its
 * token count, where an error about the name points (ERR-14, #391; read on the error path only).
 */
type DropName = readonly [string, string, string, number]

type DropNameRow<K extends DropKind> = {
	name: DropKinds[K]["name"]
	afterDot: DropKinds[K]["afterDot"]
	ends: never
	plain: null
	qualified: null
	skip: false
	home: "none"
	changes: true
}

type ParseDropName<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	K extends DropKind,
	IfExists extends boolean,
	Acc extends readonly DropName[],
> =
	ParseNameParts<Tokens, Db, DropNameRow<K>> extends [infer R extends ParserMonad, infer E, infer Sch, infer Name]
		? E extends DbtyperErrorShape
			? SkipFailedStatement<R, Db, E>
			: Name extends string
				? Sch extends string
					? DropAfterName<
							R,
							Db,
							K,
							IfExists,
							readonly [...Acc, readonly [Sch, Name, PeekToken<Tokens, "after">, 3]],
							"qualifiedTail"
						>
					: DropAfterName<
							R,
							Db,
							K,
							IfExists,
							readonly [
								...Acc,
								readonly [
									K extends "type" | "domain" ? Db["defaultSchema"] : UnqualifiedSchema<Db, Name>,
									Name,
									PeekToken<Tokens, "after">,
									1,
								],
							],
							"plainTail"
						>
				: never
		: never

/**
 * `, name …` (PostgreSQL: a name list), `[CASCADE | RESTRICT] ;` (PostgreSQL, SCHEMA-29), then the lookups. The tail
 * is checked before the lookups, as a syntax error comes first. Neither the list nor the keywords exist in SQLite.
 */
type DropAfterName<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	K extends DropKind,
	IfExists extends boolean,
	Names extends readonly DropName[],
	Tail extends "plainTail" | "qualifiedTail",
> =
	PeekToken<Tokens> extends TokenKey<",">
		? DbDialectOnlyError<Db, "pg-drop-list"> extends infer OnlyErr extends DbtyperErrorShape
			? SkipFailedStatement<Tokens, Db, ErrorAt<OnlyErr, PeekToken<Tokens, "place">>> // ERR-18 (#393)
			: ParseDropName<SkipToken<Tokens>, Db, K, IfExists, Names>
		: PeekToken<Tokens> extends TokenIdent<"cascade" | "restrict">
			? DbDialectOnlyError<Db, "pg-drop-cascade"> extends infer OnlyErr extends DbtyperErrorShape
				? SkipFailedStatement<Tokens, Db, ErrorAt<OnlyErr, PeekToken<Tokens, "place">>> // ERR-18 (#393)
				: SkipToken<Tokens> extends infer R extends ParserMonad
					? PeekToken<R> extends TokenKey<";"> | TokenEot
						? DropTargets<
								R,
								Db,
								K,
								IfExists,
								Names,
								PeekToken<Tokens> extends TokenIdent<"cascade"> ? true : false
							>
						: SkipFailedStatement<R, Db, DropKinds[K]["end"]>
					: never
			: PeekToken<Tokens> extends TokenKey<";"> | TokenEot
				? DropTargets<Tokens, Db, K, IfExists, Names>
				: SkipFailedStatement<Tokens, Db, DropKinds[K][Tail]>

/** Looks every name up and removes it; `Tokens` is at the `;` or the end. */
type DropTargets<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	K extends DropKind,
	IfExists extends boolean,
	Names extends readonly DropName[],
	Cascade extends boolean = false,
	Listed extends string = ListedConstraints<Db, Names>,
	Tables extends string = ListedTables<Names>,
> = Names extends readonly [
	readonly [infer Sch extends string, infer Name extends string, infer At extends string, infer N extends number],
	...infer Rest extends readonly DropName[],
]
	? DropTarget<Db, K, IfExists, Sch, Name, Cascade, Listed, Tables> extends infer Res
		? Res extends JsqlDatabaseShape
			? DropTargets<Tokens, Res, K, IfExists, Rest, Cascade, Listed, Tables>
			: Res extends DbtyperErrorShape
				? SkipFailedStatement<Tokens, Db, ErrorAtName<Res, At, N>>
				: never
		: never
	: [SkipToken<Tokens>, Db, null]

/** PGT-73: the tables (`schema.table`) of a DROP TABLE list; INHERITS children listed with their parent go with it. */
type ListedTables<Names extends readonly DropName[]> = Names[number] extends infer E
	? E extends readonly [infer S extends string, infer N extends string, string, number]
		? `${S}.${N}`
		: never
	: never

/** SCHEMA-32: the constraints (`table.constraint`) of the tables in a DROP TABLE list; they go with it. */
type ListedConstraints<Db extends JsqlDatabaseShape, Names extends readonly DropName[]> = Names[number] extends infer E
	? E extends readonly [infer S extends string, infer N extends string, string, number]
		? `${N}.${JsqlConstraintNames<JsqlDbGetData<Db, S, N>>}`
		: never
	: never

/**
 * SCHEMA-32 (#210): the FOREIGN KEYs of other tables that reference the table `Sch.Name` (`table.constraint`), or
 * `never`; not the ones of the tables dropped with it (`Listed`). Dialect fact `dropReferencedColumn`.
 */
type TableReferencedBy<Db extends JsqlDatabaseShape, Sch extends string, Name extends string, Listed extends string> =
	DialectFact<Db, "dropReferencedColumn"> extends "cascade"
		? JsqlDbReferencingConstraints<Db, `${Sch}.${Name}.${string}`, Listed>
		: never

/**
 * PGT-73: the table `Sch.Name` (`D`) with INHERITS children: CASCADE drops them first, and theirs; without it each
 * must be in the statement's list (`Tables`), else 3220.
 */
type DropParent<
	Db extends JsqlDatabaseShape,
	D,
	Sch extends string,
	Name extends string,
	Cascade extends boolean,
	Listed extends string,
	Tables extends string,
> = D extends { children: infer L extends readonly [string, ...string[]] }
	? Cascade extends true
		? DropEach<Db, L, Listed> extends infer Db1
			? Db1 extends JsqlDatabaseShape
				? DropTable<Db1, Sch, Name, Cascade, Listed>
				: Db1
			: never
		: [Exclude<L[number], Tables>] extends [never]
			? DropTable<Db, Sch, Name, Cascade, Listed>
			: FormatError<Errors["TABLE_HAS_CHILD_TABLES"], [Name, TableNames<L, Tables>]>
	: DropTable<Db, Sch, Name, Cascade, Listed>

type DropEach<Db extends JsqlDatabaseShape, L extends readonly string[], Listed extends string> = L extends readonly [
	`${infer S}.${infer N}`,
	...infer R extends readonly string[],
]
	? DropTarget<Db, "table", true, S, N, true, Listed> extends infer Db1
		? Db1 extends JsqlDatabaseShape
			? DropEach<Db1, R, Listed>
			: Db1
		: never
	: Db

/**
 * The table `Sch.Name` dropped: with CASCADE its referencing FOREIGN KEYs go too (SCHEMA-32), without it they are an
 * error; its INHERITS parents forget it (PGT-73).
 */
type DropTable<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Name extends string,
	Cascade extends boolean,
	Listed extends string,
> =
	TableReferencedBy<Db, Sch, Name, Listed> extends infer Deps extends string
		? [Deps] extends [never]
			? UnlinkDropped<JsqlDbReplaceData<Db, Sch, Name, null>, JsqlDbGetData<Db, Sch, Name>, Sch, Name>
			: Cascade extends true
				? UnlinkDropped<
						JsqlDbReplaceData<
							JsqlDbDropReferencingConstraints<Db, `${Sch}.${Name}.${string}`>,
							Sch,
							Name,
							null
						>,
						JsqlDbGetData<Db, Sch, Name>,
						Sch,
						Name
					>
				: FormatError<
						Errors["TABLE_IS_REFERENCED_BY_A_FOREIGN_KEY"],
						[Name, LastOf<Deps> extends `${infer T}.${infer N}` ? `${N} of table ${T}` : never]
					>
		: never

/** The database without the named object, or the error. */
type DropTarget<
	Db extends JsqlDatabaseShape,
	K extends DropKind,
	IfExists extends boolean,
	Sch extends string,
	Name extends string,
	Cascade extends boolean = false,
	Listed extends string = never,
	Tables extends string = never,
> = K extends "type" | "domain"
	? JsqlDbGetType<Db, Sch, Name> extends infer T extends JsqlTypeShape
		? [K, T] extends ["domain", { kind: "domain" }] | ["type", JsqlTypeShape]
			? // TYPE-18: a type with a column is in use (an enum, a domain or a composite type, #179); CASCADE drops
				// those columns (and the views over an enum column)
				(T extends { kind: "enum" } ? true : false) extends infer Enum extends boolean
				? [JsqlDbTypeInUse<Db, Sch, Name, Enum>] extends [true]
					? Cascade extends true
						? JsqlDbDropReferencingConstraints<
								JsqlDbDropTypeUsers<Db, Sch, Name, Enum> extends infer U extends JsqlDatabaseShape
									? U
									: Db,
								JsqlDbTypeColumnRefs<Db, Sch, Name, Enum>
							> extends infer D extends JsqlDatabaseShape
							? JsqlDbReplaceType<D, Sch, Name, null>
							: never
						: FormatError<Errors["TYPE_IS_IN_USE_BY_A_COLUMN"], []>
					: JsqlDbReplaceType<Db, Sch, Name, null>
				: never
			: DropKinds[K]["wrongKind"]
		: IfExists extends true
			? Db
			: DropKinds[K]["missing"]
	: JsqlDbGetData<Db, Sch, Name> extends infer D
		? D extends JsqlDataShape<Exclude<K, "type" | "domain">>
			? (
					K extends "table"
						? DropParent<Db, D, Sch, Name, Cascade, Listed, Tables>
						: JsqlDbReplaceData<Db, Sch, Name, null>
				) extends infer Res
				? Res extends JsqlDatabaseShape
					? JsqlDbViewsSourceDropped<Res, Sch, Name> // SQLT-86 (#423): the views that read it break
					: Res
				: never
			: [D] extends [null]
				? IfExists extends true
					? Db
					: DropKinds[K]["missing"]
				: DropKinds[K]["wrongKind"]
		: never

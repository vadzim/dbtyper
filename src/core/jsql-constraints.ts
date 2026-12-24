import type { JsqlDatabaseShape, JsqlDataShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { JsqlSchemaRelationPairs } from "./jsql-sets.ts"
import type { OmitProp, ReplaceProp } from "./type-utils.ts"
import type { DefaultConstraintName } from "./jsql-constraint-names.ts"
import type {
	JsqlPrimaryKey,
	JsqlTablePrimaryKey,
	JsqlTableWithPrimaryKey,
	JsqlDbGetData,
	JsqlDbReplaceData,
} from "./jsql-utils.ts"

/**
 * The `constraints` of a table with named constraints (#192: an alias of its parts, see `ReplaceProp`): the names
 * (also the default names PostgreSQL gives, #207), the columns each involves, and for a FOREIGN KEY the columns it
 * references as `schema.table.column` (`refs`, #207: a DROP COLUMN … CASCADE of one drops the constraint).
 */
export type JsqlConstraints<Names extends string, Columns = {}, Refs = {}> = {
	names: Names
	columns: Columns
	refs: Refs
}

/** PGT-25: the names of a table's named constraints (`constraints: { names }`), or `never`. */
export type JsqlConstraintNames<Tbl> = Tbl extends { constraints: { names: infer N extends string } } ? N : never

/**
 * PGT-40 (#210): every constraint name of the schema's tables, which share one name space in PostgreSQL; the primary
 * keys' names too (kept in `primary_key`, not in `constraints.names`). Distributed over the relation pairs (#444): a
 * mapped type over `sets` resolves every relation of the schema on each CREATE TABLE.
 */
export type JsqlSchemaConstraintNames<
	Db extends JsqlDatabaseShape,
	Sch extends string,
> = Sch extends keyof Db["schemas"] ? RelationConstraintNames<JsqlSchemaRelationPairs<Db["schemas"][Sch]>> : never

type RelationConstraintNames<E> = E extends readonly [unknown, infer R]
	? JsqlConstraintNames<R> | (R extends { primary_key: { name: infer P extends string } } ? P : never)
	: never

/**
 * PGT-40: the name of a PRIMARY KEY written without `CONSTRAINT <name>`: `<table>_pkey`, or PostgreSQL's numeric
 * suffix (`<table>_pkey1`) when the schema (or the CREATE TABLE so far) already has that name, as after a
 * `RENAME TO` that kept the old table's constraint names. Without the dialect fact `defaultConstraintNames`
 * (SQLite) the plain `<table>_pkey`, which nothing reads.
 */
export type DefaultPrimaryKeyName<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> =
	DialectFact<Db, "defaultConstraintNames"> extends true
		? DefaultConstraintName<
				Tab,
				"",
				"pkey",
				| (Db extends { pendingConstraints: infer P extends string } ? P : never)
				| JsqlSchemaConstraintNames<Db, Sch>
			>
		: `${Tab}_pkey`

/** #179: the columns each named constraint involves (`constraints.columns`: name -> union of columns), or `{}`. */
export type ConstraintColumns<Tbl> = Tbl extends { constraints: { columns: infer C } } ? C : {}

/** #207: the columns each FOREIGN KEY references (`constraints.refs`: name -> union of `schema.table.column`), or `{}`. */
export type JsqlConstraintRefs<Tbl> = Tbl extends { constraints: { refs: infer R } } ? R : {}

/** The refs with the FOREIGN KEY `Name` referencing `Refs` (none: unchanged). */
type WithRefs<R, Name extends string, Refs extends string> = [Refs] extends [never] ? R : ReplaceProp<R, Name, Refs>

/**
 * #179: the named constraint `Name` of the table involves the columns `Cols` (PRIMARY KEY, UNIQUE, FOREIGN KEY: their
 * list; CHECK: the table's columns its expression names). PostgreSQL drops it with any of them (`DROP COLUMN`).
 */
export type JsqlDbSetConstraintColumns<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Name extends string,
	Cols extends string,
	Refs extends string = never,
> = [Name] extends [never]
	? Db
	: [Cols] extends [never]
		? JsqlDbAddConstraintName<Db, Sch, Tab, Name>
		: JsqlDbGetData<Db, Sch, Tab> extends infer Tbl extends JsqlDataShape
			? ReplaceProp<
					Tbl,
					"constraints",
					JsqlConstraints<
						JsqlConstraintNames<Tbl> | Name,
						ReplaceProp<ConstraintColumns<Tbl>, Name, Cols>,
						WithRefs<JsqlConstraintRefs<Tbl>, Name, Refs>
					>
				> extends infer NewTbl extends JsqlDataShape
				? JsqlDbReplaceData<Db, Sch, Tab, NewTbl>
				: Db
			: Db

/**
 * #207: an unnamed constraint of an existing table (ALTER TABLE … ADD UNIQUE | FOREIGN KEY | CHECK, ADD COLUMN … UNIQUE)
 * under the name PostgreSQL gives it (`DefaultConstraintName`; the dialect fact `defaultConstraintNames`).
 */
export type JsqlDbAddDefaultConstraint<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	NamePart extends string,
	Label extends "key" | "fkey" | "check",
	Cols extends string,
	Refs extends string = never,
> =
	DialectFact<Db, "defaultConstraintNames"> extends true
		? JsqlDbSetConstraintColumns<
				Db,
				Sch,
				Tab,
				DefaultConstraintName<Tab, NamePart, Label, JsqlSchemaConstraintNames<Db, Sch>>,
				Cols,
				Refs
			>
		: Db

/** PGT-25: `ALTER TABLE … ADD CONSTRAINT name`: the name is known to `ON CONFLICT ON CONSTRAINT`. */
export type JsqlDbAddConstraintName<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Name extends string,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer Tbl extends JsqlDataShape
		? ReplaceProp<
				Tbl,
				"constraints",
				JsqlConstraints<JsqlConstraintNames<Tbl> | Name, ConstraintColumns<Tbl>, JsqlConstraintRefs<Tbl>>
			> extends infer NewTbl extends JsqlDataShape
			? JsqlDbReplaceData<Db, Sch, Tab, NewTbl>
			: Db
		: Db

/** PGT-25: `ALTER TABLE … DROP CONSTRAINT name`. */
export type JsqlDbDropConstraintName<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Name extends string,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer Tbl extends JsqlDataShape
		? JsqlTableWithPrimaryKey<Tbl, DropPkByName<Tbl, Name>> extends infer T extends JsqlDataShape
			? ReplaceProp<
					T,
					"constraints",
					JsqlConstraints<
						Exclude<JsqlConstraintNames<Tbl>, Name>,
						OmitProp<ConstraintColumns<Tbl>, Name>,
						OmitProp<JsqlConstraintRefs<Tbl>, Name>
					>
				> extends infer NewTbl extends JsqlDataShape
				? JsqlDbReplaceData<Db, Sch, Tab, NewTbl>
				: Db
			: Db
		: Db

/** The table's PRIMARY KEY after `DROP CONSTRAINT Name`: gone when `Name` is its name (CORE-15). */
type DropPkByName<Tbl, Name extends string> =
	JsqlTablePrimaryKey<Tbl> extends infer P extends JsqlPrimaryKey ? (Name extends P["name"] ? null : P) : null

/**
 * #245: `ALTER TABLE … RENAME CONSTRAINT Old TO New`: the name, its columns, its references and the PRIMARY KEY's name
 * follow. A name the table does not have changes nothing (PostgreSQL's error for it is not modelled).
 */
export type JsqlDbRenameConstraintName<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Old extends string,
	New extends string,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer Tbl extends JsqlDataShape
		? JsqlTableWithPrimaryKey<Tbl, RenamePk<Tbl, Old, New>> extends infer T extends JsqlDataShape
			? (
					Old extends JsqlConstraintNames<Tbl>
						? ReplaceProp<
								T,
								"constraints",
								JsqlConstraints<
									Exclude<JsqlConstraintNames<Tbl>, Old> | New,
									RenameKey<ConstraintColumns<Tbl>, Old, New>,
									RenameKey<JsqlConstraintRefs<Tbl>, Old, New>
								>
							>
						: T
				) extends infer NewTbl extends JsqlDataShape
				? JsqlDbReplaceData<Db, Sch, Tab, NewTbl>
				: Db
			: Db
		: Db

type RenamePk<Tbl, Old extends string, New extends string> =
	JsqlTablePrimaryKey<Tbl> extends infer P extends JsqlPrimaryKey
		? Old extends P["name"]
			? { columns: P["columns"]; name: New }
			: P
		: null

/** The map `M` with key `Old` moved to `New` (no key `Old`: unchanged). */
type RenameKey<M, Old extends string, New extends string> = Old extends keyof M
	? ReplaceProp<OmitProp<M, Old>, New, M[Old]>
	: M

import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { JsqlDbSetUserType } from "../core/jsql-utils.ts"
import type { ReplaceProp } from "../core/type-utils.ts"
import type { FoldAsciiCase } from "../lexer/sql-lexer-chars.ts"
import type { AsIdent, TokenIdent, TokenString } from "../lexer/sql-lexer.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { JsqlConstraints, JsqlDbOmitProps, JsqlDbSetProp, JsqlSchemaConstraintNames } from "../core/jsql-utils.ts"
import type { DefaultConstraintName } from "../core/jsql-constraint-names.ts"

/**
 * PGT-25: the names given with `CONSTRAINT name` while a CREATE TABLE is parsed travel in the database state
 * (`pendingConstraints`) and end up in the table's `constraints` (`{ names }`), where `ON CONFLICT ON CONSTRAINT`
 * looks for them. An unnamed constraint is recorded under its default name (`t_col_key`, #207:
 * {@link WithPendingDefaultConstraint}); the primary key's name is in `primary_key`.
 */
export type WithPendingConstraint<Db extends JsqlDatabaseShape, Name extends string> = Db extends {
	pendingConstraints: infer P extends string
}
	? JsqlDbSetProp<Db, "pendingConstraints", P | Name>
	: JsqlDbSetProp<Db, "pendingConstraints", Name>

export type PendingConstraints<Db extends JsqlDatabaseShape> = Db extends { pendingConstraints: infer P extends string }
	? JsqlConstraints<
			P,
			Db extends { pendingConstraintColumns: infer C } ? C : {},
			Db extends { pendingConstraintRefs: infer R } ? R : {}
		>
	: null

/** #207: the FOREIGN KEY `Name` of the CREATE TABLE being parsed references `Refs` (`schema.table.column`). */
export type WithPendingConstraintRefs<Db extends JsqlDatabaseShape, Name extends string, Refs extends string> = [
	Refs,
] extends [never]
	? Db
	: Db extends { pendingConstraintRefs: infer P }
		? JsqlDbSetProp<Db, "pendingConstraintRefs", ReplaceProp<P, Name, Refs>>
		: JsqlDbSetProp<Db, "pendingConstraintRefs", Record<Name, Refs>>

/**
 * #207: an unnamed constraint of the CREATE TABLE being parsed, under the name PostgreSQL gives it
 * (`DefaultConstraintName`, taken names: the ones seen so far); the dialect fact `defaultConstraintNames`.
 */
export type WithPendingDefaultConstraint<
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	NamePart extends string,
	Label extends "key" | "fkey" | "check",
	Cols extends string,
	Refs extends string = never,
> =
	DialectFact<Db, "defaultConstraintNames"> extends true
		? DefaultConstraintName<
				Table,
				NamePart,
				Label,
				| (Db extends { pendingConstraints: infer P extends string } ? P : never)
				| JsqlSchemaConstraintNames<Db, Schema>
			> extends infer Name extends string
			? WithPendingConstraintRefs<
					WithPendingConstraintColumns<WithPendingConstraint<Db, Name>, Name, Cols>,
					Name,
					Refs
				>
			: never
		: Db

/**
 * #179: the named constraint `Name` of the CREATE TABLE being parsed involves the columns `Cols` (a column constraint:
 * its column; a table constraint: its list, or the columns a CHECK names); it ends in the table's `constraints.columns`.
 */
export type WithPendingConstraintColumns<Db extends JsqlDatabaseShape, Name extends string, Cols extends string> = [
	Cols,
] extends [never]
	? Db
	: Db extends { pendingConstraintColumns: infer P }
		? JsqlDbSetProp<Db, "pendingConstraintColumns", ReplaceProp<P, Name, Cols>>
		: JsqlDbSetProp<Db, "pendingConstraintColumns", Record<Name, Cols>>

/**
 * TYPE-18, #179: a column of a domain or composite type `Decl` (`schema.name`, see `ResolveUserType`): the CREATE
 * TABLE collects them in the state; ALTER TABLE … ADD COLUMN records it on the table at once.
 */
export type WithColumnUserType<
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	Name extends string,
	Decl extends string,
	Alter extends boolean,
> = Alter extends true
	? JsqlDbSetUserType<Db, Schema, Table, Name, Decl>
	: Db extends { pendingUserTypes: infer P }
		? JsqlDbSetProp<Db, "pendingUserTypes", ReplaceProp<P, Name, Decl>>
		: JsqlDbSetProp<Db, "pendingUserTypes", Record<Name, Decl>>

/** The finished table with the user-typed columns collected while it was parsed. */
export type WithPendingUserTypes<Tbl, Db extends JsqlDatabaseShape> = Db extends { pendingUserTypes: infer U }
	? ReplaceProp<Tbl, "user_types", U>
	: Tbl

/** The columns of the named table constraint being parsed (`pendingTableConstraint`) are `Cols`. */
export type WithTableConstraintColumns<Db extends JsqlDatabaseShape, Cols extends string> = Db extends {
	pendingTableConstraint: infer N extends string
}
	? WithPendingConstraintColumns<Db, N, Cols>
	: Db

/**
 * The name token of a column definition (CREATE TABLE, ADD COLUMN) as an identifier: a name or non-reserved keyword
 * (`AsIdent`), and where the dialect has `stringColumnNames` (SQLite, #195) a single-quoted string, folded like a
 * quoted name (SQLT-27) and keeping its spelling. Anything else is returned as is (not a name).
 */
export type ColumnNameToken<Tok, Db> =
	Tok extends TokenString<infer V extends string>
		? Tok extends { blob: true }
			? Tok
			: DialectFact<Db, "stringColumnNames"> extends true
				? FoldAsciiCase<V> extends V
					? TokenIdent<V>
					: TokenIdent<FoldAsciiCase<V>> & { written: V }
				: Tok
		: AsIdent<Tok>

/**
 * SQLT-67, #151: the declared spelling of a column whose name token was written in another case (SQLite keeps it as
 * `written`, see the lexer) travels in the database state like `pendingConstraints`, and ends in the table's `spelled`.
 */
export type WithColumnSpelling<Db extends JsqlDatabaseShape, Name extends string, Tok> = Tok extends {
	written: infer W extends string
}
	? Db extends { pendingSpelled: infer P }
		? JsqlDbSetProp<Db, "pendingSpelled", P & Record<Name, W>>
		: JsqlDbSetProp<Db, "pendingSpelled", Record<Name, W>>
	: Db

/** The spellings collected for the columns `Names` of the table being created (`{}` when none). */
export type PendingSpelled<Db extends JsqlDatabaseShape, Names extends string> = Db extends {
	pendingSpelled: infer P
}
	? { [K in keyof P & Names]: P[K] }
	: {}

/** The database state without the pending CREATE TABLE facts. */
export type WithoutPending<Db extends JsqlDatabaseShape> = Db extends
	| { pendingConstraints: string }
	| { pendingSpelled: unknown }
	| { pendingPkName: string }
	| { pendingConstraintColumns: unknown }
	| { pendingTableConstraint: string }
	| { pendingUserTypes: unknown }
	| { pendingConstraintRefs: unknown }
	| { pendingGenerated: unknown }
	? JsqlDbOmitProps<
			Db,
			| "pendingConstraints"
			| "pendingSpelled"
			| "pendingPkName"
			| "pendingConstraintColumns"
			| "pendingTableConstraint"
			| "pendingUserTypes"
			| "pendingConstraintRefs"
			| "pendingGenerated"
		>
	: Db

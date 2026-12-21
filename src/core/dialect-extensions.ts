/**
 * PostgreSQL extensions dbtyper types (PGT-55, DLCT-4): data rows, one place. An extension's names are known to the
 * statements after its `CREATE EXTENSION` in the chain (`extensions` of the database state); no other extension is
 * typed (PGT-Q19). The facts a dialect has no such extension for come from the dialect fact `userTypes` (PostgreSQL).
 */
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { DialectFact } from "./dialect.ts"
import type { ReplaceProp } from "./type-utils.ts"

/** The extensions that are typed: the name `CREATE EXTENSION` gives. */
export type TypedExtensions = "vector"

/** PGT-55: the type names (lower case, as read) each typed extension brings, and the error naming the extension. */
type ExtensionTypeRows = {
	vector: "vector" | "halfvec" | "sparsevec"
}

/** The error of an extension name used before its `CREATE EXTENSION` (PGT-55); one row per typed extension. */
type ExtensionNeededError<E extends TypedExtensions, Name extends string> = E extends "vector"
	? FormatError<Errors["EXTENSION_NEEDED_PGVECTOR"], [Name]>
	: never

/** The extension a type name comes from, `never` for a built-in type name. */
type ExtensionOfType<Name extends string> = {
	[E in TypedExtensions]: Name extends ExtensionTypeRows[E] ? E : never
}[TypedExtensions]

/** The extensions of a database state. */
type ExtensionsOf<Db> = Db extends { extensions: infer E extends string } ? E : never

/**
 * PGT-55: `Name` (a written type name or a function name) of an extension the chain has not created: its error
 * (`dbtyper:3660`); `null` when the name is built in or its extension is created. Reusable for the functions of PGT-59.
 */
export type ExtensionNameError<Db, Name extends string> =
	DialectFact<Db, "userTypes"> extends true
		? ExtensionOfType<Name> extends infer E extends TypedExtensions
			? [E] extends [never]
				? null
				: E extends ExtensionsOf<Db>
					? null
					: ExtensionNeededError<E, Name>
			: null
		: null

/** The database state after `CREATE EXTENSION <Name>`: a typed extension is added, any other stays unknown (PGT-21). */
export type DbWithExtension<Db, Name extends string> = Name extends TypedExtensions
	? ReplaceProp<Db, "extensions", ExtensionsOf<Db> | Name> extends infer R
		? R
		: never
	: Db

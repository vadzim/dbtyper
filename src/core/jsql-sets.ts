import type { FromEntries, ObjectOf } from "./type-utils.ts"

type Pair = readonly [PropertyKey, unknown]

/**
 * #227: the relations of a schema, `sets`, are an object built from `[name, relation]` pairs (`ObjectOf`, #192).
 * Changing one relation used to read the pairs back out of the object (a mapped type over every relation) before
 * filtering them (`ReplaceProp`). The schema now keeps the pairs it was built from next to the object, in
 * `sets_entries`, so a change only filters them. Schemas built by hand (low-level tests) or rewritten whole
 * ({@link JsqlSchemaWithSets}) have no `sets_entries`: the pairs are then read from `sets` as before. Readers only
 * ever read `sets`. The field is not in `JsqlSchemaShape`: `JsqlDbGetSchema` intersects a schema with that shape, and an
 * optional `sets_entries` there would read as present (`unknown`) in every schema rebuilt from the intersection.
 */
type SetsEntries<Schema> = Schema extends { sets_entries: infer E } ? E : SetsPairs<Schema>

/** The `[name, relation]` pairs of `sets`, computed inline in the `extends` check (see `ReplaceProp`). */
type SetsPairs<Schema> = Schema extends { sets: infer S }
	? { [P in keyof S]-?: [P, S[P]] }[keyof S] extends infer E extends Pair
		? E
		: never
	: never

/**
 * The `[name, relation]` pairs of a schema as a union (#339). For a reader that visits every relation (the view
 * lineage, the FOREIGN KEYs that reference a column): a conditional type distributed over the pairs costs less than a
 * mapped type over `sets`, which resolves every property of the object first.
 */
export type JsqlSchemaRelationPairs<Schema> = SetsEntries<Schema>

/** The relations of a schema as a union (see {@link JsqlSchemaRelationPairs}). */
export type JsqlSchemaRelations<Schema> = SetsEntries<Schema> extends infer E extends Pair ? E[1] : never

/** The fields of a schema kept here; the rest (`types`) stays as it is. */
type SetsFields = "sets" | "sets_entries"

/** The schema with the relation `Name` set to `Data` (`null`: dropped). */
export type JsqlSchemaSetRelation<Schema, Name extends string, Data> = [
	SetsEntries<Schema>,
	readonly [Name, unknown],
] extends [infer E0 extends Pair, infer Gone]
	? // a fresh union (not an alias instantiation, whose arguments would keep the previous state, #192); `Gone` is
		// built once, not once per pair (#339)

		(E0 extends Gone ? never : E0) | (Data extends null ? never : [Name, Data]) extends infer E extends Pair
		? SchemaWith<Schema, ["sets", ObjectOf<E>] | ["sets_entries", E]>
		: never
	: never

/** The schema with the relations object `Sets` (a rewrite of all of them); `sets_entries` goes (read again from `sets`). */
export type JsqlSchemaWithSets<Schema, Sets> = SchemaWith<Schema, ["sets", Sets]>

/** `Schema` with its {@link SetsFields} replaced by `Fields` (`[key, value]` pairs). */
type SchemaWith<Schema, Fields extends Pair> = {
	[P in keyof Schema]-?: [P, Schema[P]]
}[keyof Schema] extends infer Own extends Pair
	? FromEntries<(Own extends readonly [SetsFields, unknown] ? never : Own) | Fields>
	: never

import type { FromEntries, ObjectOf, PropertyPair as Pair } from "./type-utils.ts"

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
	SetsOrderWith<JsqlSchemaSetsOrder<Schema>, Name, Data>,
] extends [infer E0 extends Pair, infer Gone, infer O extends readonly string[]]
	? // a fresh union (not an alias instantiation, whose arguments would keep the previous state, #192); `Gone` is
		// built once, not once per pair (#339); the order likewise (an alias argument here kept every schema before
		// it: TS2589 on a schema of a dozen views)

		(E0 extends Gone ? never : E0) | (Data extends null ? never : [Name, Data]) extends infer E extends Pair
		? Schema extends { types: infer T }
			? TypedSchemaOf<E, O, T>
			: SchemaOf<E, O>
		: never
	: never

/**
 * #444: a schema written by {@link JsqlSchemaSetRelation} is an instance of an interface of its parts (TLVL-5): no walk
 * over the old schema's fields to rebuild it, and its `sets` object is built when first read. A schema has no fields
 * but these and `types` (absent in a fresh `JsqlCreateSchema`). Exported from src/index.ts, as `ObjectOf`: a declaration
 * file of a chain names them.
 */
export interface SchemaOf<E extends Pair, O extends readonly string[]> {
	sets: ObjectOf<E>
	sets_entries: E
	sets_order: O
}

export interface TypedSchemaOf<E extends Pair, O extends readonly string[], T> extends SchemaOf<E, O> {
	types: T
}

/**
 * SEL-9: the names of the relations in the order they were declared (`sets_order`), so that of several tables one
 * edit away from an unknown name the suggestion is the first declared (src/parser/name-suggest.ts). A relation
 * changed in place keeps its place; a dropped one leaves; a renamed one is declared again (it is dropped and added).
 * A schema built by hand or read from a catalog has none: {@link JsqlSchemaSetsOrder} is then `[]`.
 */
export type JsqlSchemaSetsOrder<Schema> = Schema extends { sets_order: infer O extends readonly string[] } ? O : []

type SetsOrderWith<O extends readonly string[], Name extends string, Data> = Data extends null
	? Name extends O[number]
		? Without<O, Name>
		: O
	: Name extends O[number]
		? O
		: [...O, Name]

type Without<O extends readonly string[], Name extends string, Acc extends string[] = []> = O extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? Without<R, Name, H extends Name ? Acc : [...Acc, H]>
	: Acc

/** The schema with the relations object `Sets` (a rewrite of all of them); `sets_entries` goes (read again from `sets`). */
export type JsqlSchemaWithSets<Schema, Sets> = SchemaWith<Schema, ["sets", Sets]>

/** `Schema` with its fields `Drop` ({@link SetsFields} by default) replaced by `Fields` (`[key, value]` pairs). */
type SchemaWith<Schema, Fields extends Pair, Drop extends string = SetsFields> = {
	[P in keyof Schema]-?: [P, Schema[P]]
}[keyof Schema] extends infer Own extends Pair
	? FromEntries<(Own extends readonly [Drop, unknown] ? never : Own) | Fields>
	: never

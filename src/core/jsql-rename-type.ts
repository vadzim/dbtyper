import type { JsqlDatabaseShape, JsqlTypeShape } from "./jsql-shapes.ts"
import type { FromEntries, ReplaceProp } from "./type-utils.ts"
import type { JsqlDbGetType, JsqlDbReplaceType } from "./jsql-utils.ts"

/**
 * #252: `ALTER TYPE Sch.Old RENAME TO New` of an enum: the type moves to the name `New` in the same schema, and every
 * use of it follows, as in PostgreSQL (a column refers to the type, not to its name): enum column shapes
 * (`{ type: "enum"; arg: [Old, Sch] }`, arrays of them, domains over it) and the `Sch.Old` marks of `user_types`
 * (views, TYPE-18). One walk over the schemas; a rename is rare, so its cost does not matter. Objects are rebuilt from
 * their pairs and tuples by a mapped type (#271), so the new state does not point at the old one (#192).
 */
export type JsqlDbRenameEnum<Db extends JsqlDatabaseShape, Sch extends string, Old extends string, New extends string> =
	JsqlDbGetType<Db, Sch, Old> extends infer T extends JsqlTypeShape
		? JsqlDbReplaceType<JsqlDbReplaceType<Db, Sch, Old, null>, Sch, New, T> extends infer Db2 extends
				JsqlDatabaseShape
			? ReplaceProp<Db2, "schemas", RenameIn<Db2["schemas"], Sch, Old, New>> extends infer Db3 extends
					JsqlDatabaseShape
				? Db3
				: Db
			: Db
		: Db

/**
 * `Marks`: inside a `user_types` object, whose values are `schema.type` marks; only there a string is a type name
 * (#281: an enum label `'public.mood'` elsewhere is no mark and stays as written).
 */
type RenameIn<
	T,
	Sch extends string,
	Old extends string,
	New extends string,
	Marks extends boolean = false,
> = T extends {
	type: "enum"
	arg: readonly [Old, Sch]
}
	? ReplaceProp<T, "arg", readonly [New, Sch]>
	: T extends string
		? Marks extends true
			? T extends `${Sch}.${Old}`
				? `${Sch}.${New}`
				: T
			: T
		: T extends readonly unknown[]
			? RenameInTuple<T, Sch, Old, New, Marks>
			: T extends object
				? FromEntries<
						{
							[P in keyof T]-?: [
								P,
								RenameIn<
									T[P],
									Sch,
									Old,
									New,
									Marks extends true ? true : P extends "user_types" ? true : false
								>,
							]
						}[keyof T]
					>
				: T

/**
 * #271: tuples (the column `order`, enum `values`, pairs) are mapped element by element with a homomorphic mapped
 * type, which TypeScript resolves to a fresh tuple in one instantiation level. A head/tail recursion here nested one
 * level per element: a table of ~35 columns put the walk past the depth limit of 100 under the parser's own stack
 * (raw TS2589 with no position; lemmy renames an enum after `community` has 40+ columns).
 */
type RenameInTuple<
	T extends readonly unknown[],
	Sch extends string,
	Old extends string,
	New extends string,
	Marks extends boolean,
> = {
	[K in keyof T]: RenameIn<T[K], Sch, Old, New, Marks>
}

import type { JsqlDatabaseShape, JsqlTypeShape } from "./jsql-shapes.ts"
import type { FromEntries, ReplaceProp } from "./type-utils.ts"
import type { JsqlDbGetType, JsqlDbReplaceType } from "./jsql-utils.ts"

/**
 * #252: `ALTER TYPE Sch.Old RENAME TO New` of an enum: the type moves to the name `New` in the same schema, and every
 * use of it follows, as in PostgreSQL (a column refers to the type, not to its name): enum column shapes
 * (`{ type: "enum"; arg: [Old, Sch] }`, arrays of them, domains over it) and the `Sch.Old` marks of `user_types`
 * (views, TYPE-18). One walk over the schemas; a rename is rare, so its cost does not matter. Objects are rebuilt from
 * their pairs and tuples element by element, so the new state does not point at the old one (#192).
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

type RenameIn<T, Sch extends string, Old extends string, New extends string> = T extends {
	type: "enum"
	arg: readonly [Old, Sch]
}
	? ReplaceProp<T, "arg", readonly [New, Sch]>
	: T extends string
		? T extends `${Sch}.${Old}`
			? `${Sch}.${New}`
			: T
		: T extends readonly unknown[]
			? RenameInTuple<T, Sch, Old, New>
			: T extends object
				? FromEntries<{ [P in keyof T]-?: [P, RenameIn<T[P], Sch, Old, New>] }[keyof T]>
				: T

type RenameInTuple<
	T extends readonly unknown[],
	Sch extends string,
	Old extends string,
	New extends string,
> = T extends [infer H, ...infer R]
	? [RenameIn<H, Sch, Old, New>, ...RenameInTuple<R, Sch, Old, New>]
	: T extends readonly [infer H, ...infer R]
		? readonly [RenameIn<H, Sch, Old, New>, ...RenameInTuple<R, Sch, Old, New>]
		: T

import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { IsSqlTextType, PgNullableIfEither } from "./resolve-operators.ts"

// PostgreSQL jsonb operators beyond PGT-24's lookups (#242): concatenation and deletion.

/** #242: `jsonb || jsonb` is jsonb; an untyped string literal on the other side is taken as jsonb, as PostgreSQL does. */
export type JsonbConcat<Lv extends SqlTypeShape, Rv extends SqlTypeShape, L, R> = Lv["type"] extends "jsonb"
	? Rv["type"] extends "jsonb"
		? true
		: R extends { kind: "string" }
			? true
			: false
	: Rv["type"] extends "jsonb"
		? L extends { kind: "string" }
			? true
			: false
		: false

export type SqlJsonb = { type: "jsonb"; arg: null; nullable: false }

/** #242: jsonb key / element deletion `jsonb - text | integer | text[]` is jsonb; any other operands are 2501. */
export type JsonbDelete<Op extends string, Lv extends SqlTypeShape, Rv extends SqlTypeShape> = Op extends "sub"
	? Lv["type"] extends "jsonb"
		? IsSqlTextType<Rv> extends true
			? PgNullableIfEither<Lv, Rv, SqlJsonb>
			: Rv["type"] extends "integer" | "smallint" | "bigint"
				? PgNullableIfEither<Lv, Rv, SqlJsonb>
				: Rv extends { type: "array"; arg: infer E extends SqlTypeShape }
					? IsSqlTextType<E> extends true
						? PgNullableIfEither<Lv, Rv, SqlJsonb>
						: FormatError<Errors["INCOMPATIBLE_TYPES_IN_ARITHMETIC"], []>
					: FormatError<Errors["INCOMPATIBLE_TYPES_IN_ARITHMETIC"], []>
		: FormatError<Errors["INCOMPATIBLE_TYPES_IN_ARITHMETIC"], []>
	: FormatError<Errors["INCOMPATIBLE_TYPES_IN_ARITHMETIC"], []>

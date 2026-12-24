import type { DialectFact } from "../core/dialect.ts"
import type { ParamProbeFound } from "../core/param-probe.ts"
import type { Nullable, SqlBoolean, SqlInteger, SqlText, SqlTypeShape, SqlUnknown } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { IsSqlTextType, PgNullableIfEither } from "./resolve-operators.ts"

/**
 * #281: the result codes of operator rows (a dialect's `operatorRows` fact, read with the function row grammar of
 * function-catalog.ts over `[left, right]`). The rows say which operator has which rule (`PostgresOperators`,
 * `SqliteOperators`); the rules are here, one entry per code, part of the result-code table (function-catalog-result.ts).
 * A code returns its own nullability: its rows say `non-null`. An operand that is a string literal is marked
 * `untyped` (PostgreSQL types it from the other side).
 *
 * - `op-json-path` (`->`, `#>`, PGT-24): the operand's json type, NULL when the key is missing; unknown elsewhere.
 * - `op-contains` (`@>`, `<@`): for json, boolean nullable when an operand is (PGT-24); for arrays boolean.
 * - `op-key-test` (`?`, `?|`, `?&`, PGT-24): for json, boolean nullable when an operand is; unknown elsewhere.
 * - `op-concat` (`||`): jsonb with jsonb (#242: a string literal counts as jsonb), an array with its element or an
 *   array, text with anything else (EXPR-Q6).
 * - `op-jsonb-delete` (`-` after the numeric and datetime rules, #242): `jsonb - text | integer | text[]` is jsonb.
 * - `op-bit` (SQLite `&`, `|`, `<<`, `>>`, prefix `~`, SQLT-85): INTEGER, nullable when an operand is (CORE-2); a
 *   TEXT or BLOB operand is 2501. SQLite itself turns any operand into an integer (`'a' << 1` is 0, `1.7 & 3` is 1),
 *   so the error is ours: a string there is a mistake. The TRUE the parser puts left of a prefix `~` is no operand.
 */
export interface OperatorResultCodes<Args extends readonly SqlTypeShape[]> {
	"op-json-path": Args extends readonly [infer Lv extends SqlTypeShape, SqlTypeShape]
		? Lv["type"] extends PgJsonTypes
			? Nullable<{ type: Lv["type"]; arg: null; nullable: false }>
			: SqlUnknown
		: never
	"op-contains": Args extends readonly [infer Lv extends SqlTypeShape, infer Rv extends SqlTypeShape]
		? Lv["type"] extends PgJsonTypes
			? PgNullableIfEither<Lv, Rv, SqlBoolean>
			: SqlBoolean
		: never
	"op-key-test": Args extends readonly [infer Lv extends SqlTypeShape, infer Rv extends SqlTypeShape]
		? Lv["type"] extends PgJsonTypes
			? PgNullableIfEither<Lv, Rv, SqlBoolean>
			: SqlUnknown
		: never
	"op-concat": Args extends readonly [infer Lv extends SqlTypeShape, infer Rv extends SqlTypeShape]
		? Concat<Lv, Rv>
		: never
	"op-jsonb-delete": Args extends readonly [infer Lv extends SqlTypeShape, infer Rv extends SqlTypeShape]
		? JsonbDelete<Lv, Rv>
		: never
	"op-bit": Args extends readonly [infer Lv extends SqlTypeShape, infer Rv extends SqlTypeShape]
		? [IsBitOperand<Lv>, IsBitOperand<Rv>] extends [true, true]
			? PgNullableIfEither<Lv, Rv, SqlInteger>
			: FormatError<Errors["INCOMPATIBLE_TYPES_IN_ARITHMETIC"], []>
		: never
}

/** SQLT-85: an operand of a bit operator is anything but a TEXT or BLOB value (a string literal included). */
type IsBitOperand<V extends SqlTypeShape> = V["type"] extends "blob"
	? false
	: IsSqlTextType<V> extends true
		? false
		: true

type PgJsonTypes = "json" | "jsonb"

/**
 * PGT-24 (PGT-Q15, #332, #335): the probe found for an untyped parameter key of a JSON operator, read from the
 * dialect's `jsonKeyParams` fact (the key type per operator and the left types it applies to); `never` otherwise. An
 * integer key (`-> 0`, `-> $1::int`) is accepted as before; on PostgreSQL an untyped parameter resolves to text.
 */
export type JsonKeyParamProbe<
	Db,
	Op extends string,
	Lv extends SqlTypeShape,
	Rv extends SqlTypeShape,
> = Op extends keyof DialectFact<Db, "jsonKeyParams">["keys"]
	? Lv["type"] extends DialectFact<Db, "jsonKeyParams">["left"]
		? Rv extends { type: "param-probe"; arg: infer K extends string | number }
			? DialectFact<Db, "jsonKeyParams">["keys"][Op] extends infer T extends SqlTypeShape
				? ParamProbeFound<K, T>
				: never
			: never
		: never
	: never

type SqlJsonb = { type: "jsonb"; arg: null; nullable: false }

/** #242: `jsonb || jsonb` is jsonb; an untyped string literal on the other side is taken as jsonb, as PostgreSQL does. */
type JsonbConcat<Lv extends SqlTypeShape, Rv extends SqlTypeShape> = Lv["type"] extends "jsonb"
	? Rv["type"] extends "jsonb"
		? true
		: Rv extends { untyped: true }
			? true
			: false
	: Rv["type"] extends "jsonb"
		? Lv extends { untyped: true }
			? true
			: false
		: false

type Concat<Lv extends SqlTypeShape, Rv extends SqlTypeShape> =
	JsonbConcat<Lv, Rv> extends true
		? PgNullableIfEither<Lv, Rv, SqlJsonb>
		: Lv["type"] extends "array"
			? IsSqlTextType<Rv> extends true
				? FormatError<Errors["CANNOT_CONCATENATE_ARRAY_WITH_TEXT"], []>
				: Lv
			: Rv["type"] extends "array"
				? IsSqlTextType<Lv> extends true
					? FormatError<Errors["CANNOT_CONCATENATE_TEXT_WITH_ARRAY"], []>
					: Rv
				: // EXPR-Q6: text || <any non-array type> (either order) is text
					IsSqlTextType<Lv> extends true
					? SqlText
					: IsSqlTextType<Rv> extends true
						? SqlText
						: FormatError<Errors["CONCAT_REQUIRES_AT_LEAST_ONE_TEXT_OPERAND"], []>

/** #242: jsonb key / element deletion `jsonb - text | integer | text[]` is jsonb; any other operands are 2501. */
type JsonbDelete<Lv extends SqlTypeShape, Rv extends SqlTypeShape> = Lv["type"] extends "jsonb"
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

import type postgres from "postgres"

/** postgres 3's array serializer skips a typed element only when its type is truthy; the OID of `json` is as good as any. */
const jsonOid = 114

/** The client, a transaction or a savepoint: what sending an array parameter needs of it. */
type PostgresArrayClient = Pick<ReturnType<typeof postgres>, "typed">

/**
 * #404: postgres.js types a JS array parameter by its FIRST element. postgres 3 sends `[new Date()]` as `timestamptz`
 * and `[true]` as `boolean` (the element type, not the array type), so `= any(:ds)` fails ("op ANY/ALL (array)
 * requires array on right side", https://pganalyze.com/docs/log-insights/app-errors/U117) and `insert … values (:a)`
 * into a `date[]`/`boolean[]` column fails too; postgres 4 sends the array type of the first element, so a mixed
 * array that PGT-17 allows (`numeric[]` from `[2n, "1.5"]`, `date[]` from `["2024-01-03", day]`) fails there, and a
 * JSON array value (`jsonb` from `[true]`) fails on both. Every array goes out untyped (OID 0) instead, through
 * `sql.typed`, which both majors have (`sql.array` is removed in 4): the server types it from the statement, as it
 * already did for arrays of strings and numbers, and the client serializes it with the type the server describes.
 * Each array parameter of a dbtyper query has such a context: its type is inferred from it (FN-22, PARAM-21).
 *
 * #409: an element that is itself a JS array is a JSON value (`jsonb[]` from `[{a:1}, [true]]`; the type map has no
 * multidimensional array), but both majors read it as another array dimension and send `{{"true"},…}` ("malformed
 * array literal"; postgres 3 only when it is the FIRST element). Such an element goes out as a typed parameter, which
 * both serializers hand to the element serializer (`JSON.stringify` for `json`/`jsonb`) instead of descending into it.
 */
export function untypedArrayParams(sql: PostgresArrayClient, values: readonly unknown[]): readonly unknown[] {
	return values.map(value => {
		if (!Array.isArray(value)) return value
		const elements = (value as readonly unknown[]).map((element): unknown =>
			Array.isArray(element) ? sql.typed(element as never, jsonOid) : element,
		)
		return sql.typed(elements as never, 0)
	})
}

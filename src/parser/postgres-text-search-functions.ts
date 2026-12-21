import type { SqlArray, SqlText, SqlType } from "../core/sql-type-shape.ts"

type SqlTsvector = SqlType<"tsvector">
type SqlTsquery = SqlType<"tsquery">
type SqlRealArray = SqlArray<SqlType<"real">>
type SqlTextArray = SqlArray<SqlText>

/**
 * PGT-62 (#377): PostgreSQL's text-search functions beyond PGT-52's (`to_tsvector`, `to_tsquery`, … are in
 * postgres-functions.ts), by their documented signatures, as rows of the grammar of function-catalog.ts; `name/N` is the
 * row for N arguments. The parameters are typed by position (`params`, CORE-6; `tsvector`, `tsquery` and `regconfig`
 * are `string`); a count that two signatures share (`ts_rank(tsvector, tsquery, integer)` and `ts_rank(real[], tsvector,
 * tsquery)`, `ts_headline` with 3 arguments) lists them as `{ overloads }`: the typed arguments pick the first signature
 * they all fit (function-catalog-overloads.ts, #386), a parameter then takes its position's type. `args` (the sixth
 * column, function-catalog-arg-types.ts) checks the argument types of the rows that have it (3646). The result
 * code `ts-headline` is `json` / `jsonb` for a document of that type (function-catalog-result.ts).
 */
export type PostgresTextSearchFunctions = {
	"setweight/2": ["tsvector", "args", "scalar", null, [SqlTsvector, SqlText], ["tsvector", "char"]]
	"setweight/3": ["tsvector", "args", "scalar", null, [SqlTsvector, SqlText, SqlTextArray]]
	"strip/1": ["tsvector", "args", "scalar", null, [SqlTsvector], ["tsvector"]]
	"array_to_tsvector/1": ["tsvector", "args", "scalar", null, [SqlTextArray]]
	"ts_rank/2": ["real", "args", "scalar", null, [SqlTsvector, SqlTsquery]]
	"ts_rank/3": [
		"real",
		"args",
		"scalar",
		null,
		{ overloads: [[SqlTsvector, SqlTsquery, SqlType<"integer">], [SqlRealArray, SqlTsvector, SqlTsquery]] },
	]
	"ts_rank/4": ["real", "args", "scalar", null, [SqlRealArray, SqlTsvector, SqlTsquery, SqlType<"integer">]]
	"ts_rank_cd/2": ["real", "args", "scalar", null, [SqlTsvector, SqlTsquery]]
	"ts_rank_cd/3": [
		"real",
		"args",
		"scalar",
		null,
		{ overloads: [[SqlTsvector, SqlTsquery, SqlType<"integer">], [SqlRealArray, SqlTsvector, SqlTsquery]] },
	]
	"ts_rank_cd/4": ["real", "args", "scalar", null, [SqlRealArray, SqlTsvector, SqlTsquery, SqlType<"integer">]]
	"ts_headline/2": ["ts-headline", "args", "scalar", null, [SqlText, SqlTsquery]]
	"ts_headline/3": [
		"ts-headline",
		"args",
		"scalar",
		null,
		{ overloads: [[SqlType<"regconfig">, SqlText, SqlTsquery], [SqlText, SqlTsquery, SqlText]] },
	]
	"ts_headline/4": ["ts-headline", "args", "scalar", null, [SqlText, SqlText, SqlTsquery, SqlText]]
	"numnode/1": ["integer", "args", "scalar", null, [SqlTsquery], ["tsquery"]]
	"querytree/1": ["text", "args", "scalar", null, [SqlTsquery]]
	"tsvector_to_array/1": ["text[]", "args", "scalar", null, [SqlTsvector], ["tsvector"]]
	"get_current_ts_config/0": ["regconfig", "non-null", "scalar", null, null]
}

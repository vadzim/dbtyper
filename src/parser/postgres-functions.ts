import type { SqlArray, SqlBigint, SqlBoolean, SqlInteger, SqlText, SqlType } from "../core/sql-type-shape.ts"

/**
 * PGT-27…PGT-33: the result of every PostgreSQL function, as data (a row per function, like `SqliteFunctions`).
 * A row is the 5-tuple `[result, nulls, kind, arity, params]` of the grammar in function-catalog.ts (`kind`
 * "aggregate" is also valid before `OVER`, FILTER; "window" needs an OVER clause).
 *
 * `result`: a type name of the PostgreSQL type map, or
 *   `arg` the type of the first argument, `arg2` the type of the second, `common` the common numeric/other type of all
 *   arguments, `first-value` the type of the first argument that is not a NULL literal, or a wider numeric one of the later arguments (#330), `sum`/`avg` per argument type
 *   (PGT-27), `array-of-arg` an array of the first argument's type (elements nullable when it is, PGT-27), `text[]` an array of text, `numeric-or-double`
 *   `numeric` when an argument is `numeric`, else `double precision` (`power`, `sqrt`, `sign`; #153), `at-time-zone`
 *   the type `AT TIME ZONE` gives for the second argument (#250), `<base>/<build>` a JSON-building call typed by
 *   src/parser/resolve-json.ts (`json/object`, `json/array`, `json/of-array`, `json/to`; JSON-3, JSON-4, JSON-7); with kind "json-aggregate" `json/agg`,
 *   `json/object-agg` (JSON-5).
 * `nulls` (CORE-2): the names of {@link IsResultNullable}: `args` nullable when any argument is; `non-null`; `null`
 *   always nullable; `agg-rows` / `agg-values` the two aggregate classes of CORE-30 (nullable unless grouped); `all` nullable only when every argument is (`greatest`,
 *   `coalesce`); `lag` for `lag`/`lead`.
 */
/**
 * #251: the parameter names of the built-ins that are called in named notation (`make_interval(secs => 5)`), from
 * PostgreSQL's catalog (`pg_proc.proargnames`). Only functions whose result does not depend on which argument is
 * where: the arguments are typed in the order written.
 */
export type PostgresNamedParams = {
	make_interval: "years" | "months" | "weeks" | "days" | "hours" | "mins" | "secs"
	make_date: "year" | "month" | "day"
	make_time: "hour" | "min" | "sec"
	make_timestamp: "year" | "month" | "mday" | "hour" | "min" | "sec"
	make_timestamptz: "year" | "month" | "mday" | "hour" | "min" | "sec" | "timezone"
}

/**
 * #281: PostgreSQL's operators whose result is not that of the shared expression parser, as rows of the same grammar
 * over `[left, right]` (the dialect's `operatorRows`, like `SqliteOperators`); the `op-…` result codes are in
 * function-catalog-operators.ts. `-` is read only when neither the numeric nor the datetime rule applies.
 */
export type PostgresOperators = {
	"->": ["op-json-path", "non-null"]
	"#>": ["op-json-path", "non-null"]
	"->>": ["text", "null"]
	"#>>": ["text", "null"]
	"@>": ["op-contains", "non-null"]
	"<@": ["op-contains", "non-null"]
	"?": ["op-key-test", "non-null"]
	"?|": ["op-key-test", "non-null"]
	"?&": ["op-key-test", "non-null"]
	"&&": ["boolean", "non-null"]
	"||": ["op-concat", "non-null"]
	"-": ["op-jsonb-delete", "non-null"]
}

export type PostgresFunctions = {
	// PGT-27 aggregates; nullability CORE-30 (`agg-rows`: NULL only on no rows; `agg-values`: also on all-NULL input)
	count: ["bigint", "non-null", "aggregate", "star", null]
	sum: ["sum", "agg-values", "aggregate", "sum", null]
	avg: ["avg", "agg-values", "aggregate", "sum", null]
	// PGT-27 (#407): `avg`'s result type (floats → double precision, else numeric); always nullable (NULL for one row)
	stddev: ["avg", "null", "aggregate", "atLeastOne", null]
	stddev_samp: ["avg", "null", "aggregate", "atLeastOne", null]
	stddev_pop: ["avg", "null", "aggregate", "atLeastOne", null]
	variance: ["avg", "null", "aggregate", "atLeastOne", null]
	var_samp: ["avg", "null", "aggregate", "atLeastOne", null]
	var_pop: ["avg", "null", "aggregate", "atLeastOne", null]
	min: ["arg", "agg-values", "aggregate", "atLeastOne", "peer"]
	max: ["arg", "agg-values", "aggregate", "atLeastOne", "peer"]
	bool_and: ["boolean", "agg-values", "aggregate", null, null]
	bool_or: ["boolean", "agg-values", "aggregate", null, null]
	every: ["boolean", "agg-values", "aggregate", null, null]
	string_agg: ["text", "agg-values", "aggregate", null, null]
	array_agg: ["array-of-arg", "agg-rows", "aggregate", null, null]
	json_agg: ["json/agg", "agg-rows", "json-aggregate", null, null] // JSON-5
	jsonb_agg: ["jsonb/agg", "agg-rows", "json-aggregate", null, null]
	json_object_agg: ["json/object-agg", "agg-rows", "json-aggregate", null, null]
	jsonb_object_agg: ["jsonb/object-agg", "agg-rows", "json-aggregate", null, null]
	// PGT-51: ordered-set aggregates; the result comes from the WITHIN GROUP term (ResolveCallTail), `f` is a double
	percentile_cont: ["arg", "agg-values", "aggregate", null, [SqlType<"double precision">]]
	percentile_disc: ["arg", "agg-values", "aggregate", null, [SqlType<"double precision">]]
	mode: ["arg", "agg-values", "aggregate", null, null]
	// PGT-28 text
	length: ["integer", "args", "scalar", null, [SqlText]]
	char_length: ["integer", "args", "scalar", null, [SqlText]]
	octet_length: ["integer", "args", "scalar", null, null]
	position: ["integer", "args", "scalar", null, null]
	strpos: ["integer", "args", "scalar", null, [SqlText, SqlText]]
	lower: ["text", "args", "scalar", "atLeastOne", [SqlText]]
	upper: ["text", "args", "scalar", "atLeastOne", [SqlText]]
	initcap: ["text", "args", "scalar", null, [SqlText]]
	trim: ["text", "args", "scalar", null, [SqlText]]
	btrim: ["text", "args", "scalar", null, [SqlText, SqlText]]
	ltrim: ["text", "args", "scalar", null, [SqlText, SqlText]]
	rtrim: ["text", "args", "scalar", null, [SqlText, SqlText]]
	substr: ["text", "args", "scalar", "twoOrThree", [SqlText, SqlInteger, SqlInteger]]
	substring: ["text", "args", "scalar", "twoOrThree", [SqlText, SqlInteger, SqlInteger]]
	replace: ["text", "args", "scalar", null, [SqlText, SqlText, SqlText]]
	left: ["text", "args", "scalar", null, [SqlText, SqlInteger]]
	right: ["text", "args", "scalar", null, [SqlText, SqlInteger]]
	lpad: ["text", "args", "scalar", null, [SqlText, SqlInteger, SqlText]]
	rpad: ["text", "args", "scalar", null, [SqlText, SqlInteger, SqlText]]
	split_part: ["text", "args", "scalar", null, null]
	repeat: ["text", "args", "scalar", null, [SqlText, SqlInteger]]
	reverse: ["text", "args", "scalar", null, [SqlText]]
	concat: ["text", "non-null", "scalar", null, null]
	concat_ws: ["text", "first", "scalar", null, null]
	format: ["text", "first", "scalar", null, null]
	md5: ["text", "args", "scalar", null, [SqlText]]
	encode: ["text", "args", "scalar", null, null]
	decode: ["bytea", "args", "scalar", null, [SqlText, SqlText]]
	gen_random_bytes: ["bytea", "args", "scalar", null, [SqlInteger]]
	pg_typeof: ["regtype", "non-null", "scalar", null, null]
	to_char: ["text", "args", "scalar", null, null]
	regexp_replace: ["text", "args", "scalar", null, null]
	// PGT-29 math
	abs: ["arg", "args", "scalar", null, null]
	ceil: ["arg", "args", "scalar", null, null]
	floor: ["arg", "args", "scalar", null, null]
	round: ["arg", "args", "scalar", null, null]
	trunc: ["arg", "args", "scalar", null, null]
	// #321: only round(numeric, integer) and trunc(numeric, integer) take a second argument: the result is numeric, and a float first argument is error 3650 (#328)
	"round/2": ["numeric-cast-float", "args", "scalar", null, [SqlType<"numeric">, SqlInteger]]
	"trunc/2": ["numeric-cast-float", "args", "scalar", null, [SqlType<"numeric">, SqlInteger]]
	mod: ["common", "args", "scalar", null, null] // #321: mod(integer, bigint) is bigint
	power: ["numeric-or-double", "args", "scalar", null, null]
	sqrt: ["numeric-or-double", "args", "scalar", null, null]
	sign: ["numeric-or-double", "args", "scalar", null, null]
	pi: ["double precision", "non-null", "scalar", "noArgs", null]
	random: ["double precision", "non-null", "scalar", null, null]
	greatest: ["common", "all", "scalar", null, "peer"]
	least: ["common", "all", "scalar", null, "peer"]
	// FN-8
	coalesce: ["first-value", "all", "scalar", "coalesce", "peer"]
	nullif: ["arg", "null", "scalar", null, "peer"]
	// PGT-30 date and time (FN-10)
	now: ["timestamp with time zone", "non-null", "scalar", "now", null]
	current_timestamp: ["timestamp with time zone", "non-null", "scalar", null, null]
	clock_timestamp: ["timestamp with time zone", "non-null", "scalar", null, null]
	statement_timestamp: ["timestamp with time zone", "non-null", "scalar", null, null]
	transaction_timestamp: ["timestamp with time zone", "non-null", "scalar", null, null]
	current_date: ["date", "non-null", "scalar", null, null]
	current_time: ["time with time zone", "non-null", "scalar", null, null]
	date_trunc: ["arg2", "args", "scalar", null, null]
	extract: ["numeric", "args", "scalar", null, null, [null, "datetime"]]
	date_part: ["double precision", "args", "scalar", null, null]
	age: ["interval", "args", "scalar", null, null]
	to_timestamp: ["timestamp with time zone", "args", "scalar", null, null]
	make_date: ["date", "args", "scalar", null, null]
	make_interval: ["interval", "args", "scalar", null, null]
	make_time: ["time", "args", "scalar", null, null]
	make_timestamp: ["timestamp", "args", "scalar", null, null]
	make_timestamptz: ["timestamp with time zone", "args", "scalar", null, null]
	// #250: `x AT TIME ZONE z` is parsed as this call (parse-expression-at-time-zone.ts)
	timezone: ["at-time-zone", "args", "scalar", null, [SqlText, SqlType<"timestamp with time zone">]]
	gen_random_uuid: ["uuid", "non-null", "scalar", "noArgs", null]
	uuid_generate_v4: ["uuid", "non-null", "scalar", "noArgs", null]
	// PGT-31 JSON
	to_json: ["json/to", "args", "json", null, null] // JSON-7
	to_jsonb: ["jsonb/to", "args", "json", null, null]
	json_build_object: ["json/object", "non-null", "json", null, null]
	jsonb_build_object: ["jsonb/object", "non-null", "json", null, null]
	json_build_array: ["json/array", "non-null", "json", null, null]
	jsonb_build_array: ["jsonb/array", "non-null", "json", null, null]
	array_to_json: ["json/of-array", "args", "json", null, null] // JSON-4
	jsonb_set: ["jsonb", "args", "scalar", null, null]
	jsonb_strip_nulls: ["jsonb", "args", "scalar", null, null]
	json_array_length: ["integer", "args", "scalar", null, null]
	jsonb_array_length: ["integer", "args", "scalar", null, null]
	json_typeof: ["text", "args", "scalar", null, null]
	jsonb_typeof: ["text", "args", "scalar", null, null]
	jsonb_extract_path_text: ["text", "null", "scalar", null, null]
	// PGT-32 other (array_length, array_append, array_prepend, unnest: FN-19…FN-21, kept in the expression parser)
	cardinality: ["integer", "args", "scalar", null, null]
	// #308: NULL for an empty array (cardinality gives 0)
	array_upper: ["integer", "null", "scalar", null, null]
	array_lower: ["integer", "null", "scalar", null, null]
	array_ndims: ["integer", "null", "scalar", null, null]
	array_dims: ["text", "null", "scalar", null, null]
	array_position: ["integer", "null", "scalar", null, null]
	array_cat: ["arg", "args", "scalar", null, null]
	array_remove: ["arg", "args", "scalar", null, null]
	string_to_array: ["text[]", "args", "scalar", null, null]
	array_to_string: ["text", "args", "scalar", null, null]
	generate_series: ["common", "args", "scalar", null, null] // #321: generate_series(1, bigint) is bigint
	// #249 (FN-1, PGT-45: PostgreSQL's documented signatures) sequences, session, advisory locks
	nextval: ["bigint", "args", "scalar", null, [SqlText]]
	currval: ["bigint", "args", "scalar", null, [SqlText]]
	setval: ["bigint", "args", "scalar", null, null]
	lastval: ["bigint", "non-null", "scalar", "noArgs", null]
	version: ["text", "non-null", "scalar", "noArgs", null]
	current_schema: ["text", "non-null", "scalar", "bare", null] // #281: also written without parentheses
	current_database: ["text", "non-null", "scalar", "noArgs", null]
	current_setting: ["text", "args", "scalar", null, [SqlText]]
	"current_setting/2": ["text", "null", "scalar", null, [SqlText, SqlBoolean]] // #318: missing_ok gives NULL
	set_config: ["text", "args", "scalar", null, null]
	pg_advisory_lock: ["void", "non-null", "scalar", null, [SqlBigint, SqlBigint]]
	pg_advisory_xact_lock: ["void", "non-null", "scalar", null, [SqlBigint, SqlBigint]]
	pg_advisory_unlock: ["boolean", "non-null", "scalar", null, [SqlBigint, SqlBigint]]
	pg_try_advisory_lock: ["boolean", "non-null", "scalar", null, [SqlBigint, SqlBigint]]
	pg_try_advisory_xact_lock: ["boolean", "non-null", "scalar", null, [SqlBigint, SqlBigint]]
	// PGT-54: FROM items only (the "table" kind), columns in PostgresTableFunctions. PGT-45 (#334): the last column of
	// these and the set-returning JSON rows below is the type the first argument must have (PGT-Q23: no json/jsonb cast).
	jsonb_each: ["table", "non-null", "table", null, [SqlType<"jsonb">], ["jsonb"]]
	json_each: ["table", "non-null", "table", null, [SqlType<"json">], ["json"]]
	jsonb_each_text: ["table", "non-null", "table", null, [SqlType<"jsonb">], ["jsonb"]]
	json_each_text: ["table", "non-null", "table", null, [SqlType<"json">], ["json"]]
	// #249 JSON paths and set-returning JSON functions (typed in the select list like generate_series)
	jsonb_array_elements: ["jsonb", "non-null", "scalar", null, [SqlType<"jsonb">], ["jsonb"]]
	json_array_elements: ["json", "non-null", "scalar", null, [SqlType<"json">], ["json"]]
	// #281: a JSON `null` element is SQL NULL
	jsonb_array_elements_text: ["text", "null", "scalar", null, [SqlType<"jsonb">], ["jsonb"]]
	json_array_elements_text: ["text", "null", "scalar", null, [SqlType<"json">], ["json"]]
	jsonb_object_keys: ["text", "non-null", "scalar", null, [SqlType<"jsonb">], ["jsonb"]]
	json_object_keys: ["text", "non-null", "scalar", null, [SqlType<"json">], ["json"]]
	jsonb_path_exists: ["boolean", "args", "scalar", null, null]
	jsonb_path_match: ["boolean", "args", "scalar", null, null]
	jsonb_path_query: ["jsonb", "non-null", "scalar", null, null]
	jsonb_path_query_array: ["jsonb", "args", "scalar", null, null]
	jsonb_path_query_first: ["jsonb", "null", "scalar", null, null]
	jsonb_pretty: ["text", "args", "scalar", null, null]
	jsonb_insert: ["jsonb", "args", "scalar", null, null]
	row_to_json: ["json/to", "args", "json", null, null] // JSON-7: row_to_json(r[, pretty])
	// #249 other cheap built-ins
	exp: ["numeric-or-double", "args", "scalar", null, null]
	ln: ["numeric-or-double", "args", "scalar", null, null]
	log: ["numeric-or-double", "args", "scalar", null, null]
	ceiling: ["arg", "args", "scalar", null, null]
	chr: ["text", "args", "scalar", null, [SqlInteger]]
	ascii: ["integer", "args", "scalar", null, [SqlText]]
	translate: ["text", "args", "scalar", null, [SqlText, SqlText, SqlText]]
	to_hex: ["text", "args", "scalar", null, null]
	quote_ident: ["text", "args", "scalar", null, [SqlText]]
	quote_literal: ["text", "args", "scalar", null, null]
	to_number: ["numeric", "args", "scalar", null, [SqlText, SqlText]]
	to_date: ["date", "args", "scalar", null, [SqlText, SqlText]]
	// PGT-52 (PostgreSQL's documented signatures; PGT-45, PGT-Q10). The tsvector / tsquery functions take an optional
	// regconfig first (a string literal fits it); `localtime` and `localtimestamp` also stand without parentheses
	localtimestamp: ["timestamp", "non-null", "scalar", "bareOpt", null]
	localtime: ["time", "non-null", "scalar", "bareOpt", null]
	starts_with: ["boolean", "args", "scalar", null, [SqlText, SqlText], ["text", "text"]]
	hashtext: ["integer", "args", "scalar", null, [SqlText], ["text"]]
	pg_notify: ["void", "non-null", "scalar", null, [SqlText, SqlText], ["text", "text"]] // not strict: a NULL argument gives void
	"to_tsvector/1": ["tsvector", "args", "scalar", null, [SqlText], ["text"]]
	"to_tsvector/2": ["tsvector", "args", "scalar", null, [SqlText, SqlText], ["regconfig", "text"]]
	"to_tsquery/1": ["tsquery", "args", "scalar", null, [SqlText], ["text"]]
	"to_tsquery/2": ["tsquery", "args", "scalar", null, [SqlText, SqlText], ["regconfig", "text"]]
	"plainto_tsquery/1": ["tsquery", "args", "scalar", null, [SqlText], ["text"]]
	"plainto_tsquery/2": ["tsquery", "args", "scalar", null, [SqlText, SqlText], ["regconfig", "text"]]
	"phraseto_tsquery/1": ["tsquery", "args", "scalar", null, [SqlText], ["text"]]
	"phraseto_tsquery/2": ["tsquery", "args", "scalar", null, [SqlText, SqlText], ["regconfig", "text"]]
	"websearch_to_tsquery/1": ["tsquery", "args", "scalar", null, [SqlText], ["text"]]
	"websearch_to_tsquery/2": ["tsquery", "args", "scalar", null, [SqlText, SqlText], ["regconfig", "text"]]
	pg_size_pretty: ["text", "args", "scalar", null, null, ["number"]]
	pg_database_size: ["bigint", "args", "scalar", null, null, ["name-or-oid"]]
	grouping: ["integer", "non-null", "scalar", "atLeastOne", null]
	// FN-19…FN-21: own errors in the result and the arity
	// #308, FN-Q2 (for now A): NULL for an empty array or a dimension the array lacks
	array_length: ["array-length", "null", "scalar", "arrayLength", null]
	array_append: ["array-append", "args", "scalar", "arrayAppend", null]
	array_prepend: ["array-prepend", "args", "scalar", "arrayPrepend", null]
	unnest: ["unnest", "args", "scalar", "unnest", null]
	// PGT-33 window functions (aggregates with OVER are the rows above)
	row_number: ["bigint", "non-null", "window", "rowNumber", null]
	rank: ["bigint", "non-null", "window", "rankDenseRank", null]
	dense_rank: ["bigint", "non-null", "window", "rankDenseRank", null]
	ntile: ["integer", "non-null", "window", null, null]
	percent_rank: ["double precision", "non-null", "window", null, null]
	cume_dist: ["double precision", "non-null", "window", null, null]
	lag: ["arg", "lag", "window", "lagLead", null]
	lead: ["arg", "lag", "window", "lagLead", null]
	first_value: ["arg", "frame", "window", null, null] // #320: window-frame-nullability.ts
	last_value: ["arg", "frame", "window", null, null]
	nth_value: ["arg", "null", "window", null, null]
}

/** PGT-34: SQLite functions that PostgreSQL lacks, with the hint of the PostgreSQL replacement ("" for none). */
export type PostgresSqliteOnlyFunctions = {
	ifnull: "use coalesce(a, b)"
	iif: "use CASE WHEN … THEN … ELSE … END"
	group_concat: "use string_agg(x, ',')"
	json_group_array: "use json_agg(x)"
	json_group_object: "use json_object_agg(k, v)"
	datetime: "use now() or to_char(x, format)"
	date: "use x::date"
	time: "use x::time"
	strftime: "use to_char(x, format)"
	julianday: ""
	unixepoch: "use extract(epoch from x)"
	instr: "use strpos(x, y)"
	printf: "use format(…)"
	hex: "use encode(x, 'hex')"
	typeof: "use CAST(pg_typeof(x) AS text)"
	randomblob: "use gen_random_bytes(n)"
	zeroblob: ""
	last_insert_rowid: "use INSERT … RETURNING"
	changes: ""
	total_changes: ""
	total: "use sum(x)"
	likely: ""
	unlikely: ""
	json_extract: "use the -> and ->> operators"
	json_array: "use json_build_array(…)"
	json_object: "use json_build_object(…)"
	log2: ""
}

/**
 * PGT-54: the columns of the table-valued JSON functions: `key` non-null, `value` the argument's json type (a JSON
 * `null` member is the JSON value `null`), or text for the `_text` forms (a JSON `null` member is SQL NULL).
 */
export type PostgresTableFunctions = {
	jsonb_each: { key: SqlText; value: SqlType<"jsonb"> }
	json_each: { key: SqlText; value: SqlType<"json"> }
	jsonb_each_text: { key: SqlText; value: { type: "text"; arg: null; nullable: true } }
	json_each_text: { key: SqlText; value: { type: "text"; arg: null; nullable: true } }
}

/**
 * PGT-32, PGT-45 (#286): the one-column set-returning functions that may be a FROM item, with the name PostgreSQL gives
 * their column: `value` for the functions declared with that OUT parameter, `null` for the others (named after the
 * alias, else the function, like `unnest`). The element type is the select-list row of {@link PostgresFunctions}.
 */
export type PostgresFromFunctions = {
	unnest: null
	generate_series: null
	jsonb_array_elements: "value"
	json_array_elements: "value"
	jsonb_array_elements_text: "value"
	json_array_elements_text: "value"
	jsonb_object_keys: null
	json_object_keys: null
	jsonb_path_query: null
	// PGT-53: a table-valued function (PostgresTableFunctions) lists its columns in order, for `AS alias(a, b)`
	jsonb_each: ["key", "value"]
	json_each: ["key", "value"]
	jsonb_each_text: ["key", "value"]
	json_each_text: ["key", "value"]
}

/**
 * PGT-24 (#332, #335): the type of an untyped parameter as the key operand of a JSON operator, as PostgreSQL resolves
 * it (`left`: the operand types it applies to): `text` for `->`, `->>`, `?`; `text[]` for `#>`, `#>>`, `?|`, `?&`.
 */
export type PostgresJsonKeyParams = {
	left: "json" | "jsonb"
	keys: {
		"->": SqlText
		"->>": SqlText
		"?": SqlText
		"#>": SqlArray<SqlText>
		"#>>": SqlArray<SqlText>
		"?|": SqlArray<SqlText>
		"?&": SqlArray<SqlText>
	}
}

/**
 * PGT-60, PGT-61 (#377): PostgreSQL operators typed by their operands, as data (the dialect fact `operandRules`, read
 * by resolve-typed-operators.ts). Per operator the rows `[left, right, result]` in the order they are tried; a side is
 * a type name, `text` (any type of the text class) or `prefix` (the operator has no left operand: `!! x`, the parser
 * gives it a TRUE literal there, a NULL literal would make the result nullable). `strict`: an operand pair no row takes is `dbtyper:3661`; else the operator's
 * `operatorRows` rule applies (`||` stays text / jsonb / array concatenation, `&&` stays the array overlap). A row
 * counts only when one operand is of its type exactly (a string literal or NULL fits every type, so `'a' || 'b'` is
 * no tsvector). The same symbol is a vector distance elsewhere (`<->`, PGT-57: its rows follow the tsquery row). PGT-57,
 * PGT-59 (#379): pgvector's distance operators over `vector`, `halfvec`, `sparsevec` (the implicit casts vector →
 * halfvec → sparsevec: the pair is listed both ways, the wider type is the result of `+ - * ||`) and `bit`; the
 * arithmetic symbols `+ - *` are read by resolve-operators.ts only for operands that are not numbers. A bare
 * parameter takes the other side of the first row its neighbour fits (all of these are `string` in TypeScript).
 */
type DistanceRows = [
	["vector", "vector", "double precision"],
	["halfvec", "halfvec", "double precision"],
	["sparsevec", "sparsevec", "double precision"],
	["vector", "halfvec", "double precision"],
	["halfvec", "vector", "double precision"],
	["vector", "sparsevec", "double precision"],
	["sparsevec", "vector", "double precision"],
	["halfvec", "sparsevec", "double precision"],
	["sparsevec", "halfvec", "double precision"],
]

/** PGT-59: the common type of the pair is the result of `+`, `-`, `*`. */
type VectorArithmeticRows = [
	["vector", "vector", "vector"],
	["halfvec", "halfvec", "halfvec"],
	["sparsevec", "sparsevec", "sparsevec"],
	["vector", "halfvec", "halfvec"],
	["halfvec", "vector", "halfvec"],
	["vector", "sparsevec", "sparsevec"],
	["sparsevec", "vector", "sparsevec"],
	["halfvec", "sparsevec", "sparsevec"],
	["sparsevec", "halfvec", "sparsevec"],
]

type BitDistanceRows = [["bit", "bit", "double precision"]]

export type PostgresOperandRules = {
	"@@": {
		strict: true
		rows: [
			["tsvector", "tsquery", "boolean"],
			["tsquery", "tsvector", "boolean"],
			["text", "text", "boolean"],
			["text", "tsquery", "boolean"],
		]
	}
	"||": {
		strict: false
		rows: [
			["tsvector", "tsvector", "tsvector"],
			["tsquery", "tsquery", "tsquery"],
			...VectorArithmeticRows, // PGT-59: two pgvector types give the wider one, as `+ - *` do
		]
	}
	"&&": { strict: false; rows: [["tsquery", "tsquery", "tsquery"]] }
	"<->": { strict: true; rows: [["tsquery", "tsquery", "tsquery"], ...DistanceRows] }
	"<#>": { strict: true; rows: DistanceRows }
	"<=>": { strict: true; rows: DistanceRows }
	"<+>": { strict: true; rows: DistanceRows }
	"<~>": { strict: true; rows: BitDistanceRows }
	"<%>": { strict: true; rows: BitDistanceRows }
	"+": { strict: false; rows: VectorArithmeticRows }
	"-": { strict: false; rows: VectorArithmeticRows }
	"*": { strict: false; rows: VectorArithmeticRows }
	"!!": { strict: true; rows: [["prefix", "tsquery", "tsquery"]] }
	// SQLT-85 (#407): the prefix `~` the parser now reads for SQLite is PostgreSQL's bitwise NOT of an integer type
	"~": {
		strict: false
		rows: [["prefix", "smallint", "smallint"], ["prefix", "integer", "integer"], ["prefix", "bigint", "bigint"]]
	}
}

/**
 * SQLT-85: SQLite's binary bit operators, here only so that a bare parameter operand gets a type (the first row whose other
 * side its neighbour fits: `:p & 1` is an INTEGER parameter); `probeOnly`: every pair without a parameter goes to
 * the `op-bit` row of `SqliteOperators`, which types them all and rejects TEXT and BLOB (`'a' | 1` too, which a row
 * would take, a string literal fitting any side). A parameter alone under
 * prefix `~` has no type from its place, as under unary minus (CORE-7).
 */
type SqliteBitRows = [["integer", "integer", "integer"], ["real", "real", "integer"], ["numeric", "numeric", "integer"]]

export type SqliteOperandRules = {
	"&": { strict: false; probeOnly: true; rows: SqliteBitRows }
	"|": { strict: false; probeOnly: true; rows: SqliteBitRows }
	"<<": { strict: false; probeOnly: true; rows: SqliteBitRows }
	">>": { strict: false; probeOnly: true; rows: SqliteBitRows }
}

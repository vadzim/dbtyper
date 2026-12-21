import type { SqlType } from "../core/sql-type-shape.ts"

type SqlVector = SqlType<"vector">
type SqlInt = SqlType<"integer">

/**
 * PGT-59 (#379): pgvector's functions (≥ 0.7) by their documented signatures, as rows of the grammar of
 * function-catalog.ts (`name/N`: N arguments), known only after `CREATE EXTENSION vector` (PGT-55: the name check of
 * dialect-extensions.ts runs before the catalog is read). All of them are `args`-nullable (CORE-2). A parameter next
 * to a pgvector value takes its type (`peer`, PGT-58: `string`), a lone one is a `vector`. `l2_normalize` and
 * `subvector` give their argument's type, `avg` / `sum` of a pgvector type are in postgres-functions.ts (the dialect's
 * `sum` table).
 */
export type PostgresPgvectorFunctions = {
	"l2_distance/2": ["double precision", "args", "scalar", null, "peer"]
	"inner_product/2": ["double precision", "args", "scalar", null, "peer"]
	"cosine_distance/2": ["double precision", "args", "scalar", null, "peer"]
	"l1_distance/2": ["double precision", "args", "scalar", null, "peer"]
	"hamming_distance/2": ["double precision", "args", "scalar", null, "peer", ["bit", "bit"]]
	"jaccard_distance/2": ["double precision", "args", "scalar", null, "peer"]
	"vector_dims/1": ["integer", "args", "scalar", null, [SqlVector]]
	"vector_norm/1": ["double precision", "args", "scalar", null, [SqlVector]]
	"l2_norm/1": ["double precision", "args", "scalar", null, [SqlVector]]
	"l2_normalize/1": ["arg", "args", "scalar", null, [SqlVector]]
	"binary_quantize/1": ["bit", "args", "scalar", null, [SqlVector]]
	"subvector/3": ["arg", "args", "scalar", null, [SqlVector, SqlInt, SqlInt]]
}

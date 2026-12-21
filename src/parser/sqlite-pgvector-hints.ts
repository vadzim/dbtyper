/**
 * PGT-64 (#379): pgvector's functions (PGT-59) that SQLite lacks, as unknown-function hints (the `hints` of SQLite's
 * function catalog; the `{ note }` form is a sentence of its own, see sqlite-text-search-hints.ts).
 */
type PgvectorNote = { note: "pgvector is a PostgreSQL extension" }

export type SqlitePgvectorHints = {
	l2_distance: PgvectorNote
	inner_product: PgvectorNote
	cosine_distance: PgvectorNote
	l1_distance: PgvectorNote
	hamming_distance: PgvectorNote
	jaccard_distance: PgvectorNote
	vector_dims: PgvectorNote
	vector_norm: PgvectorNote
	l2_norm: PgvectorNote
	l2_normalize: PgvectorNote
	binary_quantize: PgvectorNote
	subvector: PgvectorNote
}

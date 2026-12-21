/**
 * PGT-64 (#377): PostgreSQL full-text search functions (PGT-52, PGT-62) that SQLite lacks, as unknown-function hints
 * (the `hints` of SQLite's function catalog). `{ note }` is a sentence of its own (`Unknown function: f. <note>`)
 * where a plain string is "f() is PostgreSQL-only; <hint>".
 */
type FullTextNote = { note: "PostgreSQL full-text search; in SQLite use an FTS5 table and MATCH" }

export type SqliteTextSearchHints = {
	to_tsvector: FullTextNote
	to_tsquery: FullTextNote
	plainto_tsquery: FullTextNote
	phraseto_tsquery: FullTextNote
	websearch_to_tsquery: FullTextNote
	array_to_tsvector: FullTextNote
	setweight: FullTextNote
	strip: FullTextNote
	ts_rank: FullTextNote
	ts_rank_cd: FullTextNote
	ts_headline: FullTextNote
	numnode: FullTextNote
	querytree: FullTextNote
	tsvector_to_array: FullTextNote
	get_current_ts_config: FullTextNote
}

/** Shapes of the dialect rows that are not lookups: the function data and the words of PostgreSQL-only statements (split from dialect.ts). */

/** The function data of a dialect (the `functionCatalog` fact of {@link Dialects}). */
export type FunctionCatalogFacts = {
	rows: object
	tables: object
	hints: object
	anyType: string
	unlikeTypes: "first" | "union"
	/** CORE-21 (#413): whether the arguments of a peer-typed row must share one comparison class (src/parser/function-catalog-peers.ts). */
	peerClasses: "one" | "any"
	sum: { else: string }
	numericOrder: readonly string[]
	/** CORE-21: the dialect's `numericChoices` fact (`NumericChoice` of src/parser/common-numeric-type.ts). */
	numericChoices: object
	/** The chain's declared functions as catalog rows, lower-case name -> one row per overload (FN-36, FunctionCatalogOf). */
	declared?: object
	namedParams: object
	fromFunctions: object
}

/** Words that start a skipped statement of PostgreSQL only (STMT-18); in a SQLite chain they are the 1900 error (DSEL-7). */
export type PostgresOnlyStatementKeywords = readonly [
	"comment",
	"copy",
	"lock",
	"do",
	"call",
	"cluster",
	"refresh",
	"notify",
	"listen",
	"unlisten",
	"table",
	"start",
	"abort",
	"prepare",
	"execute",
	"deallocate",
	"declare",
	"fetch",
	"move",
	"close",
	"discard",
	"merge",
	"load",
	"checkpoint",
	"security",
	"import",
]

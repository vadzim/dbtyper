/**
 * PGT-60, PGT-61 (#377): PostgreSQL operators typed by their operands, as data (the dialect fact `operandRules`, read
 * by resolve-typed-operators.ts). Per operator the rows `[left, right, result]` in the order they are tried; a side is
 * a type name, `text` (any type of the text class) or `prefix` (the operator has no left operand: `!! x`, the parser
 * gives it a TRUE literal there, a NULL literal would make the result nullable). `strict`: an operand pair no row takes is `dbtyper:3661`; else the operator's
 * `operatorRows` rule applies (`||` stays text / jsonb / array concatenation, `&&` stays the array overlap). A row
 * counts only when one operand is of its type exactly (a string literal or NULL fits every type, so `'a' || 'b'` is
 * no tsvector). The same symbol is a vector distance elsewhere (`<->`, PGT-57: #379 adds its rows here). A bare
 * parameter takes the other side of the first row its neighbour fits (all of these are `string` in TypeScript).
 */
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
		rows: [["tsvector", "tsvector", "tsvector"], ["tsquery", "tsquery", "tsquery"]]
	}
	"&&": { strict: false; rows: [["tsquery", "tsquery", "tsquery"]] }
	"<->": { strict: true; rows: [["tsquery", "tsquery", "tsquery"]] }
	"!!": { strict: true; rows: [["prefix", "tsquery", "tsquery"]] }
}

/** SQLite has no operator typed by its operands. */
export type SqliteOperandRules = {}

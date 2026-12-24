/**
 * Prototype for spec issue #34: splits a migration's SQL into statements at top-level `;`, reading strings, quoted
 * names, comments and `$$` bodies with the one run-time scanner (src/core/sql-text-scanner.ts). Used to count and
 * probe statements one by one; the chain itself always carries the source SQL whole (IMP-17).
 */
import { POSTGRES_SCAN_RULES, SQLITE_SCAN_RULES, skipNonCode } from "../core/sql-text-scanner.ts"
import type { ImportDialect } from "./import-types.ts"

const SCAN_RULES = { postgres: POSTGRES_SCAN_RULES, sqlite: SQLITE_SCAN_RULES }

/** `CREATE TRIGGER … BEGIN stmt; stmt; END;` (SQLite) holds `;` inside one statement: it ends at `END ;`. */
const OPENS_BEGIN_BODY = /^create\s+(?:temp\s+|temporary\s+)?trigger\b/i

/** The statement text without comments and outer spaces: empty when the chunk holds no SQL. */
function codeOf(chunk: string, dialect: ImportDialect): string {
	let out = ""
	let i = 0
	while (i < chunk.length) {
		const isComment = chunk.startsWith("--", i) || chunk.startsWith("/*", i)
		const end = skipNonCode(chunk, i, SCAN_RULES[dialect])
		if (end > i) {
			out += isComment ? " " : chunk.slice(i, end)
			i = end
		} else out += chunk[i++]
	}
	return out.trim()
}

/**
 * The statements of `sql`, each with its closing `;` and without the comments and blank lines around it; chunks that
 * hold only comments (Drizzle's `--> statement-breakpoint`) are dropped.
 */
export function splitStatements(sql: string, dialect: ImportDialect): string[] {
	const rules = SCAN_RULES[dialect]
	const statements: string[] = []
	let start = 0
	let i = 0
	const push = (end: number) => {
		const chunk = sql.slice(start, end)
		if (codeOf(chunk, dialect) !== "" && codeOf(chunk, dialect) !== ";") statements.push(trimComments(chunk))
		start = end
	}
	/** Drops the comment lines and blank lines before the first code line. */
	const trimComments = (chunk: string) => {
		let from = 0
		for (;;) {
			const rest = chunk.slice(from)
			const lead = /^\s+/.exec(rest)
			if (lead !== null) from += lead[0].length
			else if (rest.startsWith("--") || rest.startsWith("/*")) from = skipNonCode(chunk, from, rules)
			else return rest.trimEnd()
		}
	}
	while (i < sql.length) {
		const end = skipNonCode(sql, i, rules)
		if (end > i) {
			i = end
			continue
		}
		// A psql meta-command (`\restrict …` of pg_dump 17.6+) is one line and a statement of its own, never SQL.
		if (sql[i] === "\\" && (i === 0 || sql[i - 1] === "\n")) {
			push(i)
			const end = sql.indexOf("\n", i)
			i = end === -1 ? sql.length : end
			push(i)
			continue
		}
		if (sql[i] === ";") {
			const code = codeOf(sql.slice(start, i), dialect)
			if (!OPENS_BEGIN_BODY.test(code) || /\bend$/i.test(code)) push(i + 1)
		}
		i++
	}
	push(sql.length)
	return statements
}

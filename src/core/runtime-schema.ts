/**
 * The schema chosen at run time (RUN-52…RUN-60): `db.withSchema(name)` replaces the schema placeholder `"$schema"` of
 * the SQL with the quoted name before the driver gets it. The placeholder is a fact of the driver's lexical rules
 * (`schemaPlaceholder` of src/core/sql-text-scanner.ts), so a dialect without one (SQLite) never scans for it.
 */
import type { Errors } from "../dbtyper-error.ts"
import { skipNonCode, type SqlScanRules } from "./sql-text-scanner.ts"

/** The 6100 message head as a run-time string; `satisfies` ties it to the registry (as stream-requires-rows.ts does). */
const INVALID_NAME = `[dbtyper:${6100 satisfies Errors["INVALID_SCHEMA_NAME_FOR_WITH_SCHEMA"]["code"]}] ${
	"Invalid schema name for withSchema: " satisfies Errors["INVALID_SCHEMA_NAME_FOR_WITH_SCHEMA"]["msg"][0]
}`

const PLACEHOLDER_WITHOUT_NAME = `[dbtyper:${6101 satisfies Errors["SCHEMA_PLACEHOLDER_WITHOUT_WITH_SCHEMA"]["code"]}] ${
	'The SQL uses the schema placeholder "$schema"; call withSchema(name) first' satisfies Errors["SCHEMA_PLACEHOLDER_WITHOUT_WITH_SCHEMA"]["msg"][0]
}`

/** PostgreSQL's identifier limit (NAMEDATALEN - 1); a longer name would be cut silently (RUN-56). */
const MAX_NAME_BYTES = 63

/**
 * RUN-56: the name as a quoted identifier (RUN-54: `"`, the name with each `"` doubled, `"`), or the 6100 error for a
 * name PostgreSQL cannot take as written.
 */
export function quoteSchemaName(name: string): string {
	const bytes = new TextEncoder().encode(name).length
	const reason =
		name === ""
			? "the name is empty"
			: name.includes("\u0000")
				? "the name contains the character U+0000"
				: bytes > MAX_NAME_BYTES
					? `the name is ${bytes} bytes long in UTF-8; PostgreSQL takes at most ${MAX_NAME_BYTES}`
					: null
	if (reason !== null) throw new Error(`${INVALID_NAME}${reason}`)
	return `"${name.replaceAll('"', '""')}"`
}

/**
 * RUN-54, RUN-57: `sql` with every placeholder token replaced by `quotedName`; strings, comments, dollar bodies and other
 * quoted names are left alone (the shared scanner, PARAM-15). Without a name (`null`) a placeholder token is error 6101.
 * A text without the placeholder is returned as it is (UX-9).
 */
export function replaceSchemaPlaceholder(sql: string, rules: SqlScanRules, quotedName: string | null): string {
	const placeholder = rules.schemaPlaceholder
	if (placeholder === null || !sql.includes(placeholder)) return sql
	let out = ""
	let from = 0
	let i = 0
	while (i < sql.length) {
		const end = skipNonCode(sql, i, rules)
		if (end === i) {
			i++
			continue
		}
		if (sql.slice(i, end) === placeholder) {
			if (quotedName === null) throw new Error(PLACEHOLDER_WITHOUT_NAME)
			out += sql.slice(from, i) + quotedName
			from = end
		}
		i = end
	}
	return out + sql.slice(from)
}

import { POSTGRES_SCAN_RULES, skipNonCode } from "../core/sql-text-scanner.ts"

/**
 * True when the text holds code after a `;` that ends a statement (STMT-Q5, #323). Strings, quoted names, comments
 * and dollar bodies are skipped; a trailing `;` or `;;` with only blanks and comments after it is one statement.
 */
export function hasSeveralStatements(sql: string): boolean {
	let sawSemicolon = false
	let i = 0
	while (i < sql.length) {
		const skipTo = skipNonCode(sql, i, POSTGRES_SCAN_RULES)
		if (skipTo > i) {
			// a string, quoted name or dollar body is code; a comment is not (the scanner skips both alike)
			if (sawSemicolon && !/^\s*(--|\/\*)/.test(sql.slice(i, skipTo))) return true
			i = skipTo
		} else if (sql[i] === ";") {
			sawSemicolon = true
			i++
		} else {
			if (sawSemicolon && !/\s/.test(sql[i] as string)) return true
			i++
		}
	}
	return false
}

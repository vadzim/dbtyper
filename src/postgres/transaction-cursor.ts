import type postgres from "postgres"

import { POSTGRES_SCAN_RULES, skipNonCode } from "../core/sql-text-scanner.ts"

/** The code words of a text, lower-cased; strings, quoted names, comments and dollar bodies are skipped. */
function codeWords(sql: string): string[] {
	const words: string[] = []
	let i = 0
	while (i < sql.length) {
		const skipTo = skipNonCode(sql, i, POSTGRES_SCAN_RULES)
		if (skipTo > i) {
			i = skipTo
			continue
		}
		const word = /^[a-z_][a-z0-9_$]*/i.exec(sql.slice(i, i + 64))?.[0]
		if (word === undefined) {
			i++
		} else {
			words.push(word.toLowerCase())
			i += word.length
		}
	}
	return words
}

const DATA_CHANGE_WORDS = new Set(["insert", "update", "delete", "merge"])

/**
 * `DECLARE … CURSOR FOR` takes a SELECT, VALUES or TABLE query only, and no data-changing WITH: PostgreSQL rejects the
 * rest, and inside a transaction that error would abort it. A WITH that names a data-change word anywhere (also
 * `for update`, or a column called `update`) is not declared; it is read as a whole (see `transactionStream`).
 */
function canDeclareCursor(sql: string): boolean {
	const words = codeWords(sql)
	const first = words[0]
	if (first === "select" || first === "values" || first === "table") return true
	return first === "with" && !words.some(word => DATA_CHANGE_WORDS.has(word))
}

let cursors = 0

/**
 * RUN-16, RUN-32, RUN-39 (#356): `tx.stream` on PostgreSQL. postgres.js's own `cursor()` holds the transaction's one
 * connection until the cursor is read to its end, so a `tx.query` made while the stream is read waited for ever. An SQL
 * cursor (`DECLARE` … `FETCH`) is instead a statement per batch, so other calls of the transaction run between batches,
 * in call order. It is declared at the first read (a stream never read holds nothing) and closed at the end, on `break`
 * and when `fn` settles (the core closes the streams of `tx`, RUN-39). A data change with RETURNING cannot be declared;
 * PostgreSQL runs it to completion at its first fetch anyway, so its rows are read in one go and yielded one by one.
 * Psycopg's named cursors take the same approach: https://www.psycopg.org/psycopg3/docs/advanced/cursors.html
 */
export function transactionStream(
	tx: Pick<ReturnType<typeof postgres>, "unsafe">,
	sqlText: string,
	values: readonly unknown[],
	pageSize: number,
): AsyncIterable<unknown> {
	const batch = Math.max(1, Math.trunc(pageSize)) // the FETCH count is SQL text
	const run = (text: string, args: readonly unknown[] = []) =>
		args.length > 0 ? tx.unsafe(text, [...args] as never) : tx.unsafe(text)
	if (!canDeclareCursor(sqlText)) {
		return (async function* () {
			yield* await run(sqlText, values)
		})()
	}
	return (async function* () {
		const name = `"dbtyper_cursor_${++cursors}"` // dbtyper's own names, never reused
		await run(`declare ${name} no scroll cursor for ${sqlText}`, values)
		try {
			for (;;) {
				const rows = await run(`fetch forward ${batch} from ${name}`)
				yield* rows
				if (rows.length < batch) return
			}
		} finally {
			// a failed statement has aborted the transaction (COMMIT then rolls back, and closes the cursor itself): the
			// close cannot run then, and its error would hide the one that matters, already seen by the caller
			await run(`close ${name}`).catch(() => {})
		}
	})()
}

// EDIT-12 (held), #279: a half-typed call (what an editor checks while Ctrl+Space is pressed inside a query string)
// stays cheap. Without NoInfer around the check types of query / stream / apply, TypeScript's string completion infers
// from the parameter type into itself and walks the whole generic parser (about 13M instantiations per request). The
// count is deterministic, so this guards the cost without timing anything; the request itself is budgeted by
// `npm run bench:editor:check -- --completion`.
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { completionCost, header } from "../test-utils/compile-snippets.ts"

const users = `const db = sqlMigrations({ driver: mockDriver }).apply("create table users (id integer not null, name text not null)").database()\n`
/**
 * #452: TypeScript 7's API counts no instantiations, so the cost is what `tsc --extendedDiagnostics` spends on the
 * half-typed call (the text before the cursor) beyond the file without it; a limit per case, about 1.5 times the count
 * measured on TS 7.0.2 (query 8,045, query with parameters 7,323, stream 5,692, stream with parameters 6,541, apply
 * 3,455). Before #452 the count was the language service's work for the request itself (query 360, apply 35).
 */
const cases: Record<string, { source: string; limit: number }> = {
	query: { source: `${header}${users}await db.query("select id from users where id = |")\n`, limit: 12_000 },
	"query with parameters": {
		source: `${header}${users}await db.query("select id from users where id = :id|", { id: 1 })\n`,
		limit: 11_000,
	},
	stream: { source: `${header}${users}await db.stream("select id from us|")\n`, limit: 8_500 },
	"stream with parameters": {
		source: `${header}${users}await db.stream("select id from users where id = :id|", { id: 1 })\n`,
		limit: 11_000,
	},
	apply: {
		source: `${header}sqlMigrations({ driver: mockDriver }).apply("create table users (id inte|)")\n`,
		limit: 5_200,
	},
}

describe("EDIT-12 (held): completion inside a query string", () => {
	for (const [name, { source, limit }] of Object.entries(cases))
		it(`EDIT-12: ${name}: under ${limit} instantiations`, async () => {
			const instantiations = await completionCost(source)
			assert.ok(instantiations < limit, `${instantiations} instantiations`)
		})
})

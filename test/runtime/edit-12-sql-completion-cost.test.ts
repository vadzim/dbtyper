// EDIT-12 (held spec PR #38), #279: a completion request (Ctrl+Space) inside a query string stays cheap. Without
// NoInfer around the check types of query / stream / apply, TypeScript's string completion infers from the parameter
// type into itself and walks the whole generic parser: about 13M instantiations per request (15-20 s on tsserver 6).
// With it, under 10k. The count is deterministic, so this guards the cost without timing anything.
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { completionCost, header } from "../test-utils/compile-snippets.ts"

const users = `const db = sqlMigrations({ driver: mockDriver }).apply("create table users (id integer not null, name text not null)").database()\n`
/**
 * #281: a limit per case, about 1.5 times the count measured on TS 7.0.2 (query 360, query with parameters 9,709,
 * stream 358, stream with parameters 9,613, apply 35), so a regression of a few times fails; one 200k limit for all
 * let a 20-fold one pass. #327 (RUN-51's hole check, `HasSqlHole`) adds about 40 per call: query 420, query with
 * parameters 9,797, stream 400, stream with parameters 9,272, apply 77; the apply limit moves from 60 to 120.
 */
const cases: Record<string, { source: string; limit: number }> = {
	query: { source: `${header}${users}await db.query("select id from users where id = |")\n`, limit: 550 },
	"query with parameters": {
		source: `${header}${users}await db.query("select id from users where id = :id|", { id: 1 })\n`,
		limit: 15_000,
	},
	stream: { source: `${header}${users}await db.stream("select id from us|")\n`, limit: 550 },
	"stream with parameters": {
		source: `${header}${users}await db.stream("select id from users where id = :id|", { id: 1 })\n`,
		limit: 15_000,
	},
	apply: {
		source: `${header}sqlMigrations({ driver: mockDriver }).apply("create table users (id inte|)")\n`,
		limit: 120,
	},
}

describe("EDIT-12 (held spec PR #38): completion inside a query string", () => {
	for (const [name, { source, limit }] of Object.entries(cases))
		it(`EDIT-12: ${name}: under ${limit} instantiations`, () => {
			const instantiations = completionCost(source)
			assert.ok(instantiations < limit, `${instantiations} instantiations`)
		})
})

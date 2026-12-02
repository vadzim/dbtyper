// EDIT-12 (held spec PR #38), #279: a completion request (Ctrl+Space) inside a query string stays cheap. Without
// NoInfer around the check types of query / stream / apply, TypeScript's string completion infers from the parameter
// type into itself and walks the whole generic parser: about 13M instantiations per request (15-20 s on tsserver 6).
// With it, under 10k. The count is deterministic, so this guards the cost without timing anything.
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { completionCost, header } from "../test-utils/compile-snippets.ts"

const users = `const db = sqlMigrations({ driver: mockDriver }).apply("create table users (id integer not null, name text not null)").database()\n`
const LIMIT = 200_000

const cases: Record<string, string> = {
	query: `${header}${users}await db.query("select id from users where id = |")\n`,
	"query with parameters": `${header}${users}await db.query("select id from users where id = :id|", { id: 1 })\n`,
	stream: `${header}${users}await db.stream("select id from us|")\n`,
	"stream with parameters": `${header}${users}await db.stream("select id from users where id = :id|", { id: 1 })\n`,
	apply: `${header}sqlMigrations({ driver: mockDriver }).apply("create table users (id inte|)")\n`,
}

describe("EDIT-12 (held spec PR #38): completion inside a query string", () => {
	for (const [name, source] of Object.entries(cases))
		it(`EDIT-12: ${name}: under ${LIMIT} instantiations`, () => {
			const { instantiations } = completionCost(source)
			assert.ok(instantiations < LIMIT, `${instantiations} instantiations`)
		})
})

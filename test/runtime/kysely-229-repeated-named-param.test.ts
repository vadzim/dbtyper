// #229 item 5: a `:name` used twice is bound once and both places read the same value (PARAM-5, PARAM-6).
import { describe, it } from "node:test"
import assert from "node:assert"
import { bindColonNamedParamsForPg } from "../../src/postgres/bind-colon-named-params-for-pg.ts"

describe("#229 repeated :name on PostgreSQL drivers", () => {
	it("binds one value for every occurrence", () => {
		const r = bindColonNamedParamsForPg("select :a, :b, :a where x = :b and y = :a", { a: 1, b: "x" })
		assert.equal(r.text, "select $1, $2, $1 where x = $2 and y = $1")
		assert.deepEqual(r.values, [1, "x"])
	})
})

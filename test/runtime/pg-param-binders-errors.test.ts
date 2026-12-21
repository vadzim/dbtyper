import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { bindColonNamedParamsForPg } from "../../src/postgres/bind-colon-named-params-for-pg.ts"

describe("pg param binders (fake values, no client)", () => {
	it("PARAM-15: :name becomes $n in order of first appearance, reused names share $n, :: and quotes are left alone", () => {
		const r = bindColonNamedParamsForPg(`select ':x', a::text from t where a = :a or b = :b or c = :a`, {
			a: 1,
			b: 2,
			unused: 3,
		})
		assert.equal(r.text, `select ':x', a::text from t where a = $1 or b = $2 or c = $1`)
		assert.deepEqual(r.values, [1, 2])
	})
	it("PARAM-15 (#355): :name after an identifier that contains $ is still bound; a real $tag$ body is still skipped", () => {
		const r = bindColonNamedParamsForPg(`select a$b$, $t$ :x $t$, :real from t$x$y where c = :real`, { real: 7 })
		assert.equal(r.text, `select a$b$, $t$ :x $t$, $1 from t$x$y where c = $1`)
		assert.deepEqual(r.values, [7])
	})
	it("PARAM-16: a missing :name throws before anything is sent", () => {
		assert.throws(() => bindColonNamedParamsForPg(`select :a`, {}), /Missing SQL parameter :a/)
	})
	it("PARAM-15 (#322): :name as the first element of ARRAY[...] is bound; a slice bound after a word stays", () => {
		assert.deepEqual(bindColonNamedParamsForPg(`select array[:a::int, :b::int]`, { a: 1, b: 2 }), {
			text: `select array[$1::int, $2::int]`,
			values: [1, 2],
		})
		assert.deepEqual(bindColonNamedParamsForPg(`select * from t where tags && array[:t]::text[]`, { t: "x" }), {
			text: `select * from t where tags && array[$1]::text[]`,
			values: ["x"],
		})
		assert.deepEqual(
			bindColonNamedParamsForPg(`select arr[lo:hi], arr[:a] from t`, { a: 1 }).text,
			`select arr[lo:hi], arr[$1] from t`,
		)
	})
})

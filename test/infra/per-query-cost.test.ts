import assert from "node:assert/strict"
import { test } from "node:test"
import { perQueryCost, type QueryShape } from "../bench/per-query-cost.ts"

/**
 * #231: the instantiations one more query costs the compiler. The budgets are the values measured when the test was
 * written (2026-12-02, tsc 7.0.2) plus about 10%; before #231 the first three shapes cost 19.4k, 18.4k and 13.2k.
 * A change that goes over a budget made every query of every user slower to type-check: find out why
 * (`npm run bench:query`, DECISIONS.md "Per-query type cost") before raising the number.
 */
const budgets: Record<QueryShape, number> = {
	"select, positional parameter": 12_600,
	"left join, named parameter": 17_500,
	"insert returning, three parameters": 11_900,
	"select, no parameters": 9_000,
}

test("#231: per-query type-check cost stays within its budget", () => {
	const cost = perQueryCost()
	for (const shape of Object.keys(budgets) as QueryShape[]) {
		assert.ok(
			cost[shape] <= budgets[shape],
			`${shape}: ${cost[shape]} instantiations per query, budget ${budgets[shape]}`,
		)
	}
})

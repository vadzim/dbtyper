import assert from "node:assert/strict"
import { test } from "node:test"
import { perQueryCost, type QueryShape } from "../bench/per-query-cost.ts"

/**
 * #231: the instantiations one more query costs the compiler. The budgets are the values measured when the test was
 * written (2026-12-02, tsc 7.0.2) plus about 10%; before #231 the first three shapes cost 19.4k, 18.4k and 13.2k.
 * A change that goes over a budget made every query of every user slower to type-check: find out why
 * (`npm run bench:query`, DECISIONS.md "Per-query type cost") before raising the number.
 * #234 (one pass for parameters) brought the three shapes with parameters from 11.5k, 15.9k and 10.8k to 9.3k, 12.8k
 * and 9.1k; their budgets are those values plus about 10%.
 * #340: a select with an unknown column and a named parameter (what the editor checks while a name is typed) cost 14.6k,
 * one parse per overload pass; now 8.3k, budget plus about 10%.
 * #389: that error now has its place (ERR-13, ERR-14; before, an error of a query with values had none): one more
 * parse of the text with `place-names` on the error path (src/core/error-statement.ts), 16.0k; ERR-Q10 A accepts
 * 9k–20k more per error. Budget plus about 10%. A valid query is unchanged (ERR-21).
 */
const budgets: Record<QueryShape, number> = {
	"select, positional parameter": 10_200,
	"left join, named parameter": 14_100,
	"insert returning, three parameters": 10_000,
	"select, no parameters": 9_000,
	"select, unknown column, named parameter": 17_600,
}

test("#231: per-query type-check cost stays within its budget", async () => {
	const cost = await perQueryCost()
	for (const shape of Object.keys(budgets) as QueryShape[]) {
		assert.ok(
			cost[shape] <= budgets[shape],
			`${shape}: ${cost[shape]} instantiations per query, budget ${budgets[shape]}`,
		)
	}
})

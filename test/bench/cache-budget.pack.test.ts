// Checks CACHE-1 (the cache is read with any `include`), CACHE-4, LIM-20 (with the cache), LIM-21 and TEST-22 of #457 (spec
// verification/schema-cache.md, limits.md, PLAN.md at b5ea784): the cost of the hover after an edit on TEST-22's editor
// fixture with no cache, a full cache and a cache written 5 migrations ago. Time limits are scaled by the reference
// program's ratio, as `npm run bench:editor:check` does (scripts/bench-editor-budget.ts). Slow tier (a language server and
// the packed `dbtyper`). Skipped until #457 is implemented: rename to cache-budget.pack.test.ts.
// Not covered: the ratchet of TEST-22 (each variant within 20% of its recorded median): the file that records the
// medians is the implementer's.
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"

import { BUDGET } from "../../scripts/bench-editor-budget.ts"
import {
	dialects,
	fixtureProject,
	hoverAfterEdit,
	instantiations,
	repoRoot,
	setTsconfig,
	sh,
	timeScale,
	truncateChain,
	useCache,
	type CacheProject,
	type DialectName,
} from "../cache/cache-test-utils.ts"

const FULL_CACHE_MS = 500
let scale = 1
before(async () => {
	scale = await timeScale()
})

for (const dialect of dialects) describeFixture(dialect)

function describeFixture(dialect: DialectName) {
	describe(`${dialect} fixture`, () => {
		let p: CacheProject
		before(async () => {
			p = await fixtureProject(dialect)
		})
		after(async () => {
			await p.dispose()
		})

		it("Check LIM-20: with the shipped empty cache the median hover after an edit is within 2 s (scaled) and the language server within 1.5 GB (TEST-22)", async () => {
			await useCache(p, "none")
			const { ms, peakRssMb } = await hoverAfterEdit(p.dir)
			assert.ok(ms <= BUDGET.hoverAfterEditMs["lsp 7"]! * scale, `${ms} ms`)
			assert.ok(peakRssMb <= BUDGET.peakRssMb, `${peakRssMb} MB`)
		})

		it("Check LIM-20: with the cache written by `dbtyper cache` the median hover after the edit is <= 0.5 s (scaled) and the hover path's instantiations are <= 25% of those with the shipped empty cache", async () => {
			await useCache(p, "none")
			const none = await instantiations(p.dir, "report.ts")
			await useCache(p, "current")
			const full = await instantiations(p.dir, "report.ts")
			assert.ok(full <= none * 0.25, `${full} instantiations with the cache, ${none} without`)
			const { ms } = await hoverAfterEdit(p.dir)
			assert.ok(ms <= FULL_CACHE_MS * scale, `${ms} ms`)
		})

		it("Check CACHE-4: with the cache written by `dbtyper cache`, the hover after an edit to the report query's file is within LIM-20's full-cache limits", async () => {
			await useCache(p, "current")
			const { ms, peakRssMb } = await hoverAfterEdit(p.dir)
			assert.ok(ms <= FULL_CACHE_MS * scale, `${ms} ms`)
			assert.ok(peakRssMb <= BUDGET.peakRssMb, `${peakRssMb} MB`)
		})

		for (const [name, include] of [
			["no include", null],
			['include: ["**/*.ts"]', ["**/*.ts"]],
			['include: ["src"]', ["src"]],
		] as const)
			it(`Check CACHE-1: a fixture copy with ${name} reaches CACHE-4's cost with a full cache`, async () => {
				await setTsconfig(p.dir, include === null ? null : [...include])
				await useCache(p, "current")
				const { ms } = await hoverAfterEdit(p.dir)
				assert.ok(ms <= FULL_CACHE_MS * scale, `${ms} ms`)
			})

		it("Check LIM-21: with a cache written before the last 5 migrations were added, (hover path instantiations - those with a full cache) / 5 <= 2 x (no-cache chain instantiations / 200)", async () => {
			await setTsconfig(p.dir, null)
			await useCache(p, "none")
			const chainNone = await instantiations(p.dir, "schema.ts")
			await useCache(p, "current")
			const full = await instantiations(p.dir, "report.ts")
			const restore = await truncateChain(p.dir, p.sql.length - 5)
			await useCache(p, "current") // a cache of the 195-step chain
			await restore()
			const stale = await instantiations(p.dir, "report.ts")
			assert.ok(stale >= full, "5 uncached steps cost something")
			assert.ok(
				(stale - full) / 5 <= 2 * (chainNone / p.sql.length),
				`${stale} stale, ${full} full, ${chainNone} chain without a cache`,
			)
		})
	})
}

describe("TEST-22 the editor-budget job checks both variants", () => {
	it("Check TEST-22: `npm run bench:editor:check` exits 0 and its table has a no-cache and a full-cache hover row per dialect", async () => {
		const r = await sh(repoRoot, "npm run --silent bench:editor:check")
		assert.equal(r.code, 0, r.stdout + r.stderr)
		for (const dialect of dialects) assert.match(r.stdout, new RegExp(dialect))
		assert.match(r.stdout, /no cache/i)
		assert.match(r.stdout, /full cache|with cache/i)
	})
})

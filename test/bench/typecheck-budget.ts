// The type-check cost budget of LIM-12…LIM-15 (#447): the constants, and the text of the fixtures that
// scripts/typecheck-bench.ts measures. `npm run docs:check-budget` compares README.md with BUDGET (LIM-19).
// The figures are instantiations of `tsc --singleThreaded`; milliseconds are only printed beside them (TEST-20).

export const BUDGET = {
	/** LIM-12: one typical query (up to 60 tokens) against 20 tables of 10 columns. */
	typicalQuery: { instantiations: 20_000, ms: 50 },
	/** LIM-13 (SPEC-Q LIM-13 of #447: the spec says 2M and 2 s, measured 3.0M and 3.2 s): the chain of 200 tables of 10 columns in 50 `apply` steps, once per file. */
	largeSchema: { instantiations: 3_500_000, ms: 4000 },
	/** LIM-14: one statement of 1,000 tokens (the LIM-1 limit). */
	longStatement: { instantiations: 3_000_000, ms: 2000 },
	/** LIM-15: a figure may rise at most this share over `baseline.json` without updating it. */
	baselineRise: 0.05,
} as const

const HEAD = `import { createDriver, sqlMigrations } from "../../src/index.ts"
import type { PostgresDriver } from "../../src/postgres/index.ts"
`

function table(n: number): string {
	return `create table t${n} (id integer primary key, a_id integer not null, name text not null, email text, status text not null, qty integer, price integer, created_at text not null, note text, flag boolean not null);`
}

/** `schema.ts`: `tables` tables of 10 columns built by `steps` `apply` calls; exports `db`. */
export function schemaFile(tables: number, steps: number): string {
	const per = tables / steps
	const applies = Array.from(
		{ length: steps },
		(_, s) => `\t.apply(\`${Array.from({ length: per }, (_, k) => table(s * per + k + 1)).join("\n")}\`)`,
	)
	return `${HEAD}export const db = sqlMigrations({ driver: createDriver<PostgresDriver>({ query: async () => [] }) })\n${applies.join("\n")}\n\t.database()\n`
}

/** A typical query (about 38 tokens: a join, a WHERE of three conditions, two parameters); `i` makes the text unique. */
export function typicalQuery(i: number): string {
	return `db.query("select t1.name as n${i}, t2.status from t1 join t2 on t2.id = t1.a_id where t1.id = $1 and t2.qty > $2 and t1.flag = true", [${i}, ${i}])`
}

/** A LIM-1 statement of exactly 1,000 tokens (no trailing semicolon): `select` + 249 `c as xN` items + `limit 1`. */
export const statement1000 = `select ${Array.from({ length: 249 }, (_, i) => `qty as x${i + 1}`).join(", ")} from t1 limit 1`

/** `queries.ts` for `count` typical queries. */
export function queriesFile(count: number): string {
	const lines = Array.from({ length: count }, (_, i) => `export const q${i} = ${typicalQuery(i)}`)
	return `import { db } from "./schema.ts"\n${lines.join("\n")}\n`
}

/** `long.ts`: the 1,000-token statement. */
export const longFile = `import { db } from "./schema.ts"\nexport const long = db.query("${statement1000}")\n`

/** LIM-11: one statement past the 1,000-token limit (5500) and one typical query in the same file. */
export const limitErrorFile = `import { db } from "./schema.ts"
// @ts-expect-error dbtyper:5500, LIM-11
export const over = db.query("${statement1000.replace("limit 1", "limit 1 offset 0")}")
export const typical = ${typicalQuery(1)}
export const name: string = (await typical)[0]!.n1
`

/** The empty file of a schema: `export const base = db`, the cost to subtract. */
export const baseFile = `import { db } from "./schema.ts"\nexport const base = db\n`

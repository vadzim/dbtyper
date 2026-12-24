// Per-query type-check cost (#231): what one more `db.query(...)` costs the compiler, in type instantiations.
// Writes a two-table schema and, per query shape, a file of QUERIES different queries to .logs/bench-query, runs
// `tsc --extendedDiagnostics` on each and subtracts the cost of the schema alone. Used by `npm run bench:query`
// (scripts/bench-per-query.ts) and by the budget test test/infra/per-query-cost.test.ts.
import { spawnSync } from "node:child_process"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

const root = join(import.meta.dirname, "..", "..")
const QUERIES = 30

const schema = `import { createDriver, migration, sqlMigrations } from "../../src/index.ts"
import type { PostgresDriver } from "../../src/postgres/index.ts"
const users = migration(\`
	create table users (
		id integer not null,
		name text,
		email text not null,
		created_at timestamp with time zone not null,
		constraint users_pkey primary key (id)
	);
\`)
const posts = migration(\`
	create table posts (
		id integer not null,
		user_id integer not null,
		title text not null,
		body text,
		constraint posts_pkey primary key (id)
	);
\`)
export const db = sqlMigrations({ driver: createDriver<PostgresDriver>({ query: async () => [] }) })
	.apply(users)
	.apply(posts)
	.database()
`

/** One call per shape; `i` makes every query text different, as in a real project (no two queries share a parse). */
export const queryShapes = {
	"select, positional parameter": (i: number) =>
		`db.query("select id, name as n${i}, email from users where id = $1 and id > ${i}", [${i}])`,
	"left join, named parameter": (i: number) =>
		`db.query("select users.name as u${i}, posts.title from users left join posts on posts.user_id = users.id where users.id = :id and posts.id > ${i}", { id: ${i} })`,
	"insert returning, three parameters": (i: number) =>
		`db.query("insert into posts (id, user_id, title) values ($1, $2, $3) returning id as i${i}, body", [${i}, 1, "t${i}"])`,
	"select, no parameters": (i: number) =>
		`db.query("select id, name as n${i}, email from users where id = 7 and id > ${i}")`,
	// #340: what the editor checks while a name is half typed; an erroring call was parsed once per overload pass
	"select, unknown column, named parameter": (i: number) =>
		`// @ts-expect-error\n\tdb.query("select id, namex as n${i}, email from users where id = :id and id > ${i}", { id: ${i} })`,
} as const

export type QueryShape = keyof typeof queryShapes

const tsc = join(root, "node_modules/.bin/tsc")

/** `tsc --singleThreaded` instantiations and check time (s) of `<file>.ts` of `dir`, which sits two folders below the root. */
export async function checkCost(dir: string, file: string): Promise<{ instantiations: number; checkSeconds: number }> {
	const config = join(dir, `tsconfig.${file}.json`)
	await writeFile(config, JSON.stringify({ extends: "../../tsconfig.json", include: [`${file}.ts`] }))
	const run = spawnSync(tsc, ["--singleThreaded", "--noEmit", "--extendedDiagnostics", "-p", config], {
		encoding: "utf8",
		maxBuffer: 1 << 26,
	})
	const found = /^Instantiations:\s+(\d+)/m.exec(run.stdout)
	if (run.status !== 0 || !found) {
		throw new Error(`tsc failed on ${file}.ts:\n${run.stdout}\n${run.stderr}`.slice(0, 4000))
	}
	return { instantiations: Number(found[1]), checkSeconds: Number(/^Check time:\s+([\d.]+)s/m.exec(run.stdout)?.[1]) }
}

async function instantiations(dir: string, file: string): Promise<number> {
	return (await checkCost(dir, file)).instantiations
}

/** Instantiations per query for every shape (`tsc` is single-threaded: the count does not depend on how files are spread over checkers). */
export async function perQueryCost(): Promise<Record<QueryShape, number>> {
	const dir = join(root, ".logs", "bench-query")
	await rm(dir, { recursive: true, force: true })
	await mkdir(dir, { recursive: true })
	await writeFile(join(dir, "schema.ts"), schema)
	const head = 'import { db } from "./schema.ts"\n'
	await writeFile(join(dir, "base.ts"), `${head}export const base = db\n`)
	const base = await instantiations(dir, "base")
	const result = {} as Record<QueryShape, number>
	let n = 0
	for (const [shape, call] of Object.entries(queryShapes) as [QueryShape, (i: number) => string][]) {
		const file = `shape${n++}`
		const lines = Array.from({ length: QUERIES }, (_, i) => `export const q${i} = ${call(i)}`)
		await writeFile(join(dir, `${file}.ts`), `${head}${lines.join("\n")}\n`)
		result[shape] = Math.round(((await instantiations(dir, file)) - base) / QUERIES)
	}
	return result
}

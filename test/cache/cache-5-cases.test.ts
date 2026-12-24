// CACHE-5 (#461): the cache never changes a type or an error. Cases beyond the 200-migration fixture: non-ASCII table and
// column names (a crash once fixed), a chain with applyUntyped steps, two chains in one project, and two drivers of one
// dialect with different scalarTypes (the second gets no cache entry). Each case compares tsc's output of the project
// with no cache and with the cache `writeSchemaCache` writes for it; every query is bound to `never`, so the error text
// prints the query's type.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"
import { promisify } from "node:util"

import { writeSchemaCache } from "../../src/cache/write-cache.ts"

const repo = join(import.meta.dirname, "../..")
const run = promisify(execFile)
const index = JSON.stringify(join(repo, "src/index.ts"))
const pgTypes = JSON.stringify(join(repo, "src/postgres/index.ts"))
const header =
	`import { migration, sqlMigrations, type SqlDriver } from ${index}\n` +
	`import type { PostgresDriver } from ${pgTypes}\n` +
	`declare const pg: SqlDriver<PostgresDriver>\n`

let root = ""
before(async () => {
	// inside the repository, so that `@types/node` resolves; .logs is gitignored
	await mkdir(join(repo, ".logs"), { recursive: true })
	root = await mkdtemp(join(repo, ".logs/cache-5-"))
})
after(() => rm(root, { recursive: true, force: true }))

async function project(name: string, chains: string) {
	const dir = join(root, name)
	await mkdir(dir)
	await writeFile(join(dir, "package.json"), '{"type":"module"}')
	await writeFile(
		join(dir, "tsconfig.json"),
		JSON.stringify({
			extends: join(repo, "tsconfig.json"),
			compilerOptions: { types: ["node"] },
			include: ["*.ts"],
		}),
	)
	await writeFile(join(dir, "chains.ts"), header + chains)
	return dir
}
const tsc = (dir: string) =>
	run(process.execPath, [
		join(repo, "node_modules/@typescript/native/bin/tsc"),
		"-p",
		dir,
		"--noEmit",
		"--pretty",
		"false",
	]).then(
		r => r.stdout,
		(e: { stdout?: string }) => e.stdout ?? "",
	)
/** The same tsc output with the cache as without it; returns it, and how many chains the cache holds. */
async function sameWithCache(dir: string) {
	const none = await tsc(dir)
	const written = await writeSchemaCache(dir, join(dir, "cache.d.ts"))
	assert.equal(await tsc(dir), none, "the cache changes no type and no error")
	return { none, written }
}

describe("CACHE-5 more chains", () => {
	it("Check CACHE-5: non-ASCII table and column names -> the cache is written and the types are the same as with no cache", async () => {
		const dir = await project(
			"non-ascii",
			`export const db = sqlMigrations({ driver: pg })
	.apply('create table "пользователи" ("имя" text not null, "größe" integer, "名前" text)')
	.apply('alter table "пользователи" add column "ключ" integer')
	.database()
export const rows: never = await db.query('select "имя", "größe", "名前", "ключ" from "пользователи"')
`,
		)
		const { none, written } = await sameWithCache(dir)
		assert.equal(written.chains, 1)
		assert.equal(written.steps, 2)
		assert.match(none, /имя/)
	})

	it("Check CACHE-5: a chain with applyUntyped steps -> the types and errors are the same as with no cache", async () => {
		const dir = await project(
			"untyped",
			`export const db = sqlMigrations({ driver: pg })
	.apply("create table t (id integer not null)")
	.applyUntyped("do $$ begin alter table t add column x text; end $$", { effect: migration("alter table t add column x text") })
	.apply("alter table t add column y integer")
	.database()
export const rows: never = await db.query("select id, x, y from t")
export const bad = db.query("select no_such from t")
`,
		)
		const { none, written } = await sameWithCache(dir)
		assert.equal(written.chains, 1)
		assert.match(none, /x: string \| null/)
		assert.match(none, /dbtyper:\d{4}/)
	})

	it("Check CACHE-5: two chains in one project -> both are cached, each query is typed by its own chain", async () => {
		const dir = await project(
			"two-chains",
			`export const a = sqlMigrations({ driver: pg }).apply("create table t (id integer not null, a text)").database()
export const b = sqlMigrations({ driver: pg }).apply("create table t (id integer not null, b text)").database()
export const ra: never = await a.query("select * from t")
export const rb: never = await b.query("select * from t")
export const wrong = a.query("select b from t")
`,
		)
		const { none, written } = await sameWithCache(dir)
		assert.equal(written.chains, 2)
		assert.match(none, /a: string \| null/)
		assert.match(none, /b: string \| null/)
		assert.match(none, /dbtyper:\d{4}/)
	})

	it("Check CACHE-5: two drivers with different scalarTypes -> the second gets no cache entry, the errors are the same as with no cache", async () => {
		const dir = await project(
			"scalar-types",
			`declare const textOnly: SqlDriver<{ dialect: "postgres"; syntax: "named-params"; scalarTypes: { text: string } }>
const m = "create table t (id integer, name text); insert into t (id, name) values (1, 'a') returning id"
export const builtIn = sqlMigrations({ driver: pg }).apply(m).database()
export const custom = sqlMigrations({ driver: textOnly }).apply(m).database()
`,
		)
		const { none, written } = await sameWithCache(dir)
		assert.match(none, /chains\.ts\(7,\d+\): error TS2769[\s\S]*dbtyper:3506/)
		assert.equal(written.chains, 1, "only the first driver's chain is cached")
	})
})

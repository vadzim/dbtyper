// #457: the schema cache key holds what an `apply` check reads. Two drivers of one dialect whose `scalarTypes` differ
// (a step valid for one is error 3506 for the other) never share an entry: with the cache `dbtyper cache` writes for
// both chains, tsc reports the same errors as with none.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, it } from "node:test"
import { promisify } from "node:util"

import { writeSchemaCache } from "../../src/cache/write-cache.ts"

const repo = join(import.meta.dirname, "../..")
const run = promisify(execFile)
let dir = ""

before(async () => {
	dir = await mkdtemp(join(tmpdir(), "dbtyper-cache-key-"))
	await writeFile(
		join(dir, "tsconfig.json"),
		JSON.stringify({ extends: join(repo, "tsconfig.json"), compilerOptions: { types: [] }, include: ["*.ts"] }),
	)
	await writeFile(
		join(dir, "chains.ts"),
		`import { sqlMigrations, type SqlDriver } from ${JSON.stringify(join(repo, "src/index.ts"))}\n` +
			`import type { PostgresDriver } from ${JSON.stringify(join(repo, "src/postgres/index.ts"))}\n` +
			`declare const pg: SqlDriver<PostgresDriver>\n` +
			`declare const textOnly: SqlDriver<{ dialect: "postgres"; syntax: "named-params"; scalarTypes: { text: string } }>\n` +
			`const m = "create table t (id integer, name text); insert into t (id, name) values (1, 'a') returning id"\n` +
			`export const builtIn = sqlMigrations({ driver: pg }).apply(m).database()\n` +
			`export const custom = sqlMigrations({ driver: textOnly }).apply(m).database()\n`,
	)
})
after(() => rm(dir, { recursive: true, force: true }))

const tsc = () =>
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

it("#457: chains of drivers with different scalarTypes give the same errors with and without the cache", async () => {
	const none = await tsc()
	assert.match(none, /chains\.ts\(7,\d+\): error TS2769[\s\S]*dbtyper:3506/)
	const cache = join(dir, "cache.d.ts")
	const written = await writeSchemaCache(dir, cache)
	assert.equal(written.chains, 1, "only the built-in driver's chain is cached")
	assert.equal(await tsc(), none)
})

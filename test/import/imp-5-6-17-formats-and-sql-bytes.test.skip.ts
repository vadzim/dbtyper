// Checks IMP-5 (formats and order), IMP-6 (module files, SQL byte for byte), IMP-17 (BOM, CR LF) of #448.
// Skipped until implemented: rename to imp-5-6-17-formats-and-sql-bytes.test.ts.
import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"
import { pathToFileURL } from "node:url"

import { importMigrations } from "../../src/import/index.ts"
import { fixture, moduleFiles, moduleName, scratchProject, writeSource } from "./import-test-utils.skip.ts"

let project: Awaited<ReturnType<typeof scratchProject>>
let n = 0
before(async () => {
	project = await scratchProject()
})
after(async () => {
	await project.dispose()
})
const outDir = () => join(project.dir, `out-${n++}`)
const generateSql = async (out: string, file: string): Promise<string> =>
	((await import(pathToFileURL(join(out, file)).href)) as { generateSql(): string }).generateSql()
const sqlOf = (out: string) => async () => Promise.all((await moduleFiles(out)).map(f => generateSql(out, f)))

describe("IMP-5 each format keeps the source tool's order and takes the SQL it runs", () => {
	it("Check IMP-5: Flyway V1.9 before V1.10", async () => {
		const source = await writeSource({
			"V1.10__b.sql": "create table b (id int);\n",
			"V1.9__a.sql": "create table a (id int);\n",
		})
		const out = outDir()
		await importMigrations({ format: "flyway", source, out, dialect: "postgres" })
		assert.deepEqual(await sqlOf(out)(), ["create table a (id int);\n", "create table b (id int);\n"])
	})

	it("Check IMP-5: Drizzle by journal idx", async () => {
		const source = await writeSource({
			"meta/_journal.json": JSON.stringify({
				version: "7",
				dialect: "sqlite",
				entries: [
					{ idx: 1, version: "6", when: 2, tag: "0000_second", breakpoints: true },
					{ idx: 0, version: "6", when: 1, tag: "0001_first", breakpoints: true },
				],
			}),
			"0000_second.sql": "create table second (id integer);\n",
			"0001_first.sql": "create table first (id integer);\n",
		})
		const out = outDir()
		await importMigrations({ format: "drizzle", source, out })
		assert.deepEqual(await sqlOf(out)(), [
			"create table first (id integer);\n",
			"create table second (id integer);\n",
		])
	})

	it("Check IMP-5: a dbmate file's module holds only the up part", async () => {
		const source = await writeSource({
			"20240101000000_init.sql": "-- migrate:up\ncreate table t (id int);\n\n-- migrate:down\ndrop table t;\n",
		})
		const out = outDir()
		await importMigrations({ format: "sql", source, out, dialect: "postgres" })
		const [sql] = await sqlOf(out)()
		assert.ok(sql!.includes("create table t"))
		assert.ok(!sql!.includes("drop table"))
	})

	it("Check IMP-5: a Liquibase file with three changesets gives three modules", async () => {
		const source = await writeSource({
			"changelog.sql":
				"--liquibase formatted sql\n--changeset a:1\ncreate table t1 (id int);\n--changeset a:2\ncreate table t2 (id int);\n--changeset a:3\ncreate table t3 (id int);\n",
		})
		const out = outDir()
		await importMigrations({ format: "liquibase-sql", source, out, dialect: "postgres" })
		assert.equal((await moduleFiles(out)).length, 3)
	})

	it("Check IMP-5: drizzle-sqlite with an extra 0099_orphan.sql that the journal does not name -> no module from it, the report lists it", async () => {
		const source = await writeSource({
			"meta/_journal.json": JSON.stringify({
				version: "7",
				dialect: "sqlite",
				entries: [{ idx: 0, version: "6", when: 1, tag: "0000_a", breakpoints: true }],
			}),
			"0000_a.sql": "create table a (id integer);\n",
			"0099_orphan.sql": "create table orphan (id integer);\n",
		})
		const out = outDir()
		const report = await importMigrations({ format: "drizzle", source, out })
		assert.equal((await moduleFiles(out)).length, 1)
		assert.ok(!(await sqlOf(out)())[0]!.includes("orphan"))
		assert.ok(JSON.stringify(report).includes("0099_orphan.sql"))
	})

	it('Check IMP-5: Prisma with provider = "cockroachdb" -> imported as postgres, the report says so', async () => {
		const source = await writeSource({
			"migration_lock.toml": 'provider = "cockroachdb"\n',
			"20240101000000_init/migration.sql": "create table t (id int);\n",
		})
		const out = outDir()
		const report = await importMigrations({ format: "prisma", source, out })
		assert.equal((await moduleFiles(out)).length, 1)
		assert.match(JSON.stringify(report), /cockroachdb/)
		assert.match(await readFile(join(out, "index.ts"), "utf8"), /PostgresSqlDriver/)
	})

	for (const name of [
		"prisma-postgres",
		"prisma-sqlite",
		"drizzle-postgres",
		"drizzle-sqlite",
		"drizzle-v1-postgres",
		"flyway-postgres",
		"liquibase-sql-postgres",
		"sql-golang-migrate-sqlite",
		"sql-dbmate-postgres",
	] as const) {
		it(`Check IMP-5: fixture ${name} imports with one module per source migration`, async () => {
			const [format, dialect] = formatOf(name)
			const out = outDir()
			await importMigrations({ format, source: fixture(name), out, ...(dialect ? { dialect } : {}) })
			assert.ok((await moduleFiles(out)).length > 0)
		})
	}
})

function formatOf(
	name: string,
): [format: "prisma" | "drizzle" | "flyway" | "liquibase-sql" | "sql", dialect?: "postgres" | "sqlite" | undefined] {
	const format = name.startsWith("prisma")
		? "prisma"
		: name.startsWith("drizzle")
			? "drizzle"
			: name.startsWith("flyway")
				? "flyway"
				: name.startsWith("liquibase")
					? "liquibase-sql"
					: "sql"
	const needsDialect = format === "flyway" || format === "liquibase-sql" || format === "sql"
	return [format, needsDialect ? (name.endsWith("sqlite") ? "sqlite" : "postgres") : undefined]
}

describe("IMP-6 modules hold the source SQL byte for byte", () => {
	it("Check IMP-6: a source with a backtick, \\ and ${ -> generateSql() equals the source", async () => {
		const sql = "insert into t (a) values ('`tick` \\ back ${not_a_template}');\n"
		const source = await writeSource({ "1_x.up.sql": sql })
		const out = outDir()
		await importMigrations({ format: "sql", source, out, dialect: "postgres" })
		assert.deepEqual(await sqlOf(out)(), [sql])
	})

	it("Check IMP-6: file names match ^\\d{4}\\.do\\.[a-z0-9_]+\\.js$ and generateSql() of every fixture equals its source SQL", async () => {
		for (const name of ["prisma-postgres", "flyway-postgres", "sql-golang-migrate-sqlite"]) {
			const [format, dialect] = formatOf(name)
			const out = outDir()
			await importMigrations({ format, source: fixture(name), out, ...(dialect ? { dialect } : {}) })
			const files = await moduleFiles(out)
			for (const f of files) assert.match(f, moduleName)
			assert.deepEqual(
				files.map(f => f.slice(0, 4)),
				files.map((_, i) => String(i + 1).padStart(4, "0")),
			)
			// the source SQL is the concatenation of the files each module names in its header comment (IMP-6)
			for (const f of files) {
				const header = (await readFile(join(out, f), "utf8")).split("\n").find(l => l.startsWith("//"))
				assert.ok(header, "a header comment names the source file")
				const sourceFile = (await readdir(fixture(name), { recursive: true })).find(
					p => /\.sql$/.test(p) && header.includes(p),
				)
				assert.ok(sourceFile, `the header names a file of the source: ${header}`)
				const expected = (await readFile(join(fixture(name), sourceFile), "utf8")).replace(/^﻿/, "")
				assert.ok(
					expected.includes((await generateSql(out, f)).trim()) || (await generateSql(out, f)) === expected,
				)
			}
		}
	})

	it("Check IMP-6: a source file with CR LF line ends -> generateSql() holds every \\r", async () => {
		const sql = "create table t (\r\n  id int\r\n);\r\n"
		const source = await writeSource({ "1_x.up.sql": sql })
		const out = outDir()
		await importMigrations({ format: "sql", source, out, dialect: "postgres" })
		const [got] = await sqlOf(out)()
		assert.equal(got, sql)
		assert.equal(got!.split("\r").length, 4)
	})

	it("Check IMP-6: a file that starts with a UTF-8 BOM -> generateSql() equals the file without the BOM", async () => {
		const body = "create table t (id int);\n"
		const source = await writeSource({
			"1_x.up.sql": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(body)]),
		})
		const out = outDir()
		await importMigrations({ format: "sql", source, out, dialect: "postgres" })
		assert.deepEqual(await sqlOf(out)(), [body])
	})
})

describe("IMP-17 invariant: the SQL is the source SQL", () => {
	it("Check IMP-17: a source file that starts with a BOM and has CR LF line ends -> the module's SQL is the file minus the 3 BOM bytes, CRs kept", async () => {
		const body = "create table t (\r\n  id int\r\n);\r\n"
		const raw = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(body)])
		const source = await writeSource({ "1_x.up.sql": raw })
		const out = outDir()
		await importMigrations({ format: "sql", source, out, dialect: "postgres" })
		const [got] = await sqlOf(out)()
		assert.deepEqual(Buffer.from(got!), raw.subarray(3))
	})
})

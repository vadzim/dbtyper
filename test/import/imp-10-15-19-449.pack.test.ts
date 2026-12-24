// Checks IMP-10 (re-run, --check), IMP-11, IMP-12 (flags), IMP-13 (dump), IMP-14 (report grouping), IMP-15, IMP-19 (typeorm) of #449;
// spec verification/migration-import.md. Skipped until #449 is implemented: rename to imp-10-15-19-449.pack.test.ts.
// Needs the fixtures dump-postgres/schema.sql and dump-sqlite/schema.sql (written with the real tools by the implementer).
import assert from "node:assert/strict"
import { cp, mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"

import { fixture, hashTree, moduleFiles, scratchProject, sh, writeSource } from "./import-test-utils.ts"

let project: Awaited<ReturnType<typeof scratchProject>>
before(async () => {
	project = await scratchProject()
})
after(async () => {
	await project?.dispose()
})

const dbmate = (name: string, up: string) => `-- migrate:up\n${up}\n-- migrate:down\ndrop table ${name};\n`
const imp = (format: string, source: string, out: string, extra = "") =>
	sh(project.dir, `npx dbtyper import ${format} ${source} --dialect postgres --out ${out} ${extra}`)
const mtimes = async (dir: string) =>
	Object.fromEntries(
		await Promise.all((await readdir(dir)).map(async f => [f, (await stat(join(dir, f))).mtimeMs] as const)),
	)
const copyOf = async (name: string) => {
	const dir = await mkdtemp(join(tmpdir(), "dbtyper-imp-copy-"))
	await cp(fixture(name), dir, { recursive: true })
	return dir
}
const all = (r: { stdout: string; stderr: string }) => r.stdout + r.stderr

describe("IMP-10 re-run and --check", () => {
	it("Check IMP-10: import twice -> no file's mtime or content changes", async () => {
		const out = join(project.dir, "out-10a")
		const source = fixture("sql-dbmate-postgres")
		assert.equal((await imp("sql", source, out)).code, 0)
		const hashes = await hashTree(out)
		const times = await mtimes(out)
		assert.equal((await imp("sql", source, out)).code, 0)
		assert.deepEqual(await hashTree(out), hashes)
		assert.deepEqual(await mtimes(out), times)
	})

	it("Check IMP-10: add one migration to the source and re-run -> one new module, chain file updated", async () => {
		const source = await copyOf("sql-dbmate-postgres")
		const out = join(project.dir, "out-10b")
		await imp("sql", source, out)
		const before = await moduleFiles(out)
		const chain = await readFile(join(out, "index.ts"), "utf8")
		await writeFile(join(source, "20240901000000_extra.sql"), dbmate("extra", "create table extra (id int);"))
		assert.equal((await imp("sql", source, out)).code, 0)
		const after = await moduleFiles(out)
		assert.equal(after.length, before.length + 1)
		assert.deepEqual(after.slice(0, before.length), before)
		assert.notEqual(await readFile(join(out, "index.ts"), "utf8"), chain)
	})

	it("Check IMP-10: edit a module by hand and re-run -> untouched, named in the report", async () => {
		const source = fixture("sql-dbmate-postgres")
		const out = join(project.dir, "out-10c")
		await imp("sql", source, out)
		const [first] = await moduleFiles(out)
		const edited = `${await readFile(join(out, first!), "utf8")}\n// edited by hand\n`
		await writeFile(join(out, first!), edited)
		const r = await imp("sql", source, out)
		assert.equal(r.code, 0, r.stderr)
		assert.equal(await readFile(join(out, first!), "utf8"), edited)
		assert.ok(all(r).includes(first!), "the report names the edited module")
	})

	it("Check IMP-10: --check on edited source SQL -> exit 1 naming the module; on an up-to-date output -> exit 0, nothing written", async () => {
		const source = await copyOf("sql-dbmate-postgres")
		const out = join(project.dir, "out-10d")
		await imp("sql", source, out)
		const hashes = await hashTree(out)
		const times = await mtimes(out)
		const ok = await imp("sql", source, out, "--check")
		assert.equal(ok.code, 0, all(ok))
		const [first] = await moduleFiles(out)
		const file = join(source, "20240101000000_init.sql")
		// the UP part changes (a comment may be dropped by the import, and the down part is never read)
		await writeFile(
			file,
			(await readFile(file, "utf8")).replace(
				'"email" TEXT NOT NULL,',
				'"email" TEXT NOT NULL,\n    "nick" TEXT,',
			),
		)
		const bad = await imp("sql", source, out, "--check")
		assert.equal(bad.code, 1)
		assert.ok(all(bad).includes(first!), "names the module")
		assert.deepEqual(await hashTree(out), hashes)
		assert.deepEqual(await mtimes(out), times)
	})
})

describe("IMP-11 down migrations are not converted", () => {
	it('Check IMP-11: sql-golang-migrate-sqlite with 5 .down.sql files -> no module from them; report "down migrations not converted: 5"', async () => {
		const out = join(project.dir, "out-11")
		const r = await sh(
			project.dir,
			`npx dbtyper import sql ${fixture("sql-golang-migrate-sqlite")} --dialect sqlite --out ${out}`,
		)
		assert.equal(r.code, 0, all(r))
		assert.equal((await moduleFiles(out)).length, 5)
		assert.match(all(r), /down migrations not converted: 5/)
	})
})

describe("IMP-12 repeatable migrations and Liquibase attributes", () => {
	it('Check IMP-12: a Flyway R__views.sql -> the last step, flagged "repeatable"', async () => {
		const source = await copyOf("flyway-postgres")
		await writeFile(join(source, "R__views.sql"), "create or replace view user_ids as select id from users;\n")
		const out = join(project.dir, "out-12a")
		const r = await imp("flyway", source, out)
		assert.equal(r.code, 0, all(r))
		const files = await moduleFiles(out)
		assert.equal(files.length, 5)
		assert.match(files.at(-1)!, /views/)
		assert.match(all(r), /repeatable/)
	})

	it("Check IMP-12: a Liquibase changeset with runOnChange:true context:test -> in the chain, flagged", async () => {
		const source = await writeSource({
			"changelog.sql": [
				"--liquibase formatted sql",
				"--changeset a:1",
				"create table t (id int);",
				"--changeset a:2 runOnChange:true context:test",
				"create table u (id int);",
				"",
			].join("\n"),
		})
		const out = join(project.dir, "out-12b")
		const r = await imp("liquibase-sql", `${source}/changelog.sql`, out)
		assert.equal(r.code, 0, all(r))
		assert.equal((await moduleFiles(out)).length, 2)
		assert.match(all(r), /runOnChange|context/)
	})
})

describe("IMP-13 dump format", () => {
	it("Check IMP-13: dump-postgres -> one module, one applyUntyped step; effect has CREATE TABLE/TYPE/VIEW and no SET, OWNER TO or CREATE FUNCTION; the report counts the left-out kinds", async () => {
		const out = join(project.dir, "out-13a")
		const r = await sh(
			project.dir,
			`npx dbtyper import dump ${fixture("dump-postgres")}/schema.sql --dialect postgres --out ${out}`,
		)
		assert.equal(r.code, 0, all(r))
		const [mod, ...rest] = await moduleFiles(out)
		assert.deepEqual(rest, [], "one module")
		const chain = await readFile(join(out, "index.ts"), "utf8")
		assert.equal(chain.split("\n").filter(l => l.includes(".applyUntyped(")).length, 1)
		const m = (await import(join(out, mod!))) as { effect(): { sql?: string } }
		const effect: string = String(m.effect().sql ?? m.effect())
		assert.match(effect, /CREATE TABLE/i)
		assert.match(effect, /CREATE TYPE/i)
		assert.match(effect, /CREATE VIEW/i)
		assert.doesNotMatch(effect, /^\s*SET\b|OWNER TO|CREATE FUNCTION/im)
		assert.match(all(r), /OWNER TO|SET|function/i, "the report counts the left-out kinds")
	})

	it("Check IMP-13: `select * from posts;` on the dump chain types as on the Prisma import", async () => {
		const dump = join(project.dir, "out-13b")
		const prisma = join(project.dir, "out-13c")
		await sh(
			project.dir,
			`npx dbtyper import dump ${fixture("dump-postgres")}/schema.sql --dialect postgres --out ${dump}`,
		)
		await sh(project.dir, `npx dbtyper import prisma ${fixture("prisma-postgres")} --out ${prisma}`)
		const use = join(project.dir, "use-13.ts")
		await writeFile(
			use,
			`import type { PostgresSqlDriver } from "dbtyper/postgres"
import { importedMigrations as fromDump } from "${dump}/index.ts"
import { importedMigrations as fromPrisma } from "${prisma}/index.ts"
declare const driver: PostgresSqlDriver
const a = await fromDump(driver).database().query("select * from posts;")
const b = await fromPrisma(driver).database().query("select * from posts;")
const x: typeof b = a
const y: typeof a = b
export { x, y }
`,
		)
		const r = await sh(
			project.dir,
			`npx tsc --noEmit --ignoreConfig --strict --module nodenext --skipLibCheck --allowImportingTsExtensions --allowJs ${use}`,
		)
		assert.equal(r.code, 0, r.stdout)
	})
})

describe("IMP-14 the report groups by first cause", () => {
	it("Check IMP-14: a left-out CREATE TABLE that three later migrations use, and one unrelated error -> two first causes, the first with the three later steps grouped (count 3, their names), ends with the counts", async () => {
		const source = await writeSource({
			"1_base.sql": dbmate("t", "create temp table t (id int, r int4range, exclude using gist (r with &&));"),
			"2_a.sql": dbmate("t", "alter table t add column a int;"),
			"3_b.sql": dbmate("t", "alter table t add column b int;"),
			"4_c.sql": dbmate("t", "alter table t add column c int;"),
			"5_other.sql": dbmate("z", "create temp table z (id int);"),
		})
		const out = join(project.dir, "out-14")
		const r = await imp("sql", source, out)
		assert.equal(r.code, 0, all(r))
		const text = all(r)
		const files = await moduleFiles(out)
		for (const f of files.slice(1, 4)) assert.ok(text.includes(f), `names ${f}`)
		assert.match(text, /\b3\b/)
		assert.ok(text.indexOf(files[0]!) < text.indexOf(files[4]!), "first causes in chain order")
		assert.match(
			text.trimEnd().split("\n").slice(-6).join("\n"),
			/read[\s\S]*typed[\s\S]*untyped[\s\S]*left/i,
			"ends with the counts",
		)
	})
})

describe("IMP-15 how to keep running migrations", () => {
	it("Check IMP-15: the report of the Prisma import names _prisma_migrations and both ways to keep running migrations", async () => {
		const r = await sh(project.dir, `npx dbtyper import prisma ${fixture("prisma-postgres")} --out out-15`)
		assert.equal(r.code, 0, all(r))
		assert.match(all(r), /_prisma_migrations/)
		assert.match(all(r), /--check/, "way 1: the old tool keeps running the source, re-import and --check in CI")
		assert.match(all(r), /runner/i, "way 2: a runner reads the modules")
	})
})

describe("IMP-19 typeorm format", () => {
	const migration = (name: string, ts: string, up: string) =>
		`import { MigrationInterface, QueryRunner } from "typeorm"\nexport class ${name}${ts} implements MigrationInterface {\n\tpublic async up(queryRunner: QueryRunner): Promise<void> {\n${up}\n\t}\n\tpublic async down(queryRunner: QueryRunner): Promise<void> {\n\t\tawait queryRunner.query("DROP TABLE down_marker")\n\t}\n}\n`
	it("Check IMP-19: two migrations calling queryRunner.query and one calling createTable -> two modules with the literal SQL in source order; the third is not converted, the report names its file and line; nothing from down() is read", async () => {
		const third = migration("Third", "1700000000002", `\t\tawait queryRunner.createTable(new Table({ name: "c" }))`)
		const source = await writeSource({
			"1700000000000-first.ts": migration(
				"First",
				"1700000000000",
				`\t\tawait queryRunner.query("CREATE TABLE a (id int)")\n\t\tawait queryRunner.query(\`CREATE TABLE b (id int)\`)`,
			),
			"1700000000001-second.ts": migration(
				"Second",
				"1700000000001",
				`\t\tawait queryRunner.query("CREATE TABLE d (id int)")`,
			),
			"1700000000002-third.ts": third,
		})
		const out = join(project.dir, "out-19")
		const r = await imp("typeorm", source, out)
		assert.equal(r.code, 0, all(r))
		const files = await moduleFiles(out)
		assert.equal(files.length, 2)
		const sql = await Promise.all(
			files.map(async f => ((await import(join(out, f))) as { generateSql(): unknown }).generateSql()),
		)
		const text = sql.map(s => JSON.stringify(s)).join("\n")
		assert.ok(text.indexOf("CREATE TABLE a") < text.indexOf("CREATE TABLE b"))
		assert.ok(text.indexOf("CREATE TABLE b") < text.indexOf("CREATE TABLE d"))
		assert.doesNotMatch(text, /down_marker|DROP TABLE/)
		const line = third.split("\n").findIndex(l => l.includes("createTable")) + 1
		assert.match(all(r), new RegExp(`1700000000002-third\\.ts:${line}\\b`))
	})
})

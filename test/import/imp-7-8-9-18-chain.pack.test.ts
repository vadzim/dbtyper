// Checks IMP-7 (chain file), IMP-8 (apply / applyUntyped), IMP-9 (output type-checks), IMP-18 (no silent untyped step) of #448.
// Skipped until implemented: rename to imp-7-8-9-18-chain.test.ts. The reference row type is `UsersRow` of
// test/import/fixtures/reference-row.ts, written with the fixtures (SPEC-Q: the spec does not state the row type).
import assert from "node:assert/strict"
import { cp, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"

import { importMigrations } from "../../src/import/index.ts"
import { fixture, moduleFiles, scratchProject, sh, writeSource } from "./import-test-utils.ts"

const postgresFixtures = [
	"prisma-postgres",
	"drizzle-postgres",
	"drizzle-v1-postgres",
	"flyway-postgres",
	"liquibase-sql-postgres",
	"sql-dbmate-postgres",
] as const
const sqliteFixtures = ["prisma-sqlite", "drizzle-sqlite", "sql-golang-migrate-sqlite"] as const
const formatOf = (name: string) =>
	name.startsWith("prisma")
		? "prisma"
		: name.startsWith("drizzle")
			? "drizzle"
			: name.startsWith("flyway")
				? "flyway"
				: name.startsWith("liquibase")
					? "liquibase-sql"
					: "sql"
const dialectOf = (name: string) => (name.endsWith("sqlite") ? "sqlite" : "postgres")

let project: Awaited<ReturnType<typeof scratchProject>>
before(async () => {
	project = await scratchProject()
})
after(async () => {
	await project?.dispose()
})
async function importFixture(name: string) {
	const out = join(project.dir, `out-${name}`)
	const report = await importMigrations({
		format: formatOf(name),
		source: fixture(name),
		out,
		dialect: dialectOf(name),
	} as never)
	return { out, report }
}

describe("IMP-9 the output type-checks", () => {
	for (const name of [...postgresFixtures, ...sqliteFixtures]) {
		it(`Check IMP-9: tsc --noEmit over the output of ${name} -> no error`, async () => {
			const { out } = await importFixture(name)
			const r = await sh(
				project.dir,
				`npx tsc --noEmit -p . && npx tsc --noEmit --ignoreConfig --strict --module nodenext --skipLibCheck --allowImportingTsExtensions --allowJs ${join(out, "index.ts")}`,
			)
			assert.equal(r.code, 0, r.stdout)
		})
	}
})

describe("IMP-7 the chain file", () => {
	it('Check IMP-7: importedMigrations(driver).database().query("select * from users;") type-checks with the reference row type', async () => {
		const { out } = await importFixture("prisma-postgres")
		await cp(fixture("reference-row.ts"), join(out, "reference-row.ts"))
		await writeFile(
			join(out, "use.ts"),
			`import type { PostgresSqlDriver } from "dbtyper/postgres"
import { importedMigrations } from "./index.ts"
import type { UsersRow } from "./reference-row.ts"
declare const driver: PostgresSqlDriver
const rows = await importedMigrations(driver).database().query("select * from users;")
const check: UsersRow[] = rows
const back: typeof rows = check
export { check, back }
`,
		)
		const r = await sh(
			project.dir,
			`npx tsc --noEmit --ignoreConfig --strict --module nodenext --skipLibCheck --allowImportingTsExtensions --allowJs ${join(out, "use.ts")}`,
		)
		assert.equal(r.code, 0, r.stdout)
	})

	it("Check IMP-7: migrationModules has one entry per module in order; database.migrations[i].path is the module file name", async () => {
		const { out } = await importFixture("prisma-sqlite")
		const files = await moduleFiles(out)
		const probe = join(out, "probe.ts")
		await writeFile(
			probe,
			`import { nodeSqliteDriver } from "dbtyper/sqlite"
import { DatabaseSync } from "node:sqlite"
import { importedMigrations, migrationModules } from "./index.ts"
const db = importedMigrations(nodeSqliteDriver(new DatabaseSync(":memory:"))).database()
console.log(JSON.stringify({ n: migrationModules.length, paths: db.migrations.map(m => m.path) }))
`,
		)
		const r = await sh(project.dir, `node ${probe}`)
		assert.equal(r.code, 0, r.stderr)
		const got = JSON.parse(r.stdout) as { n: number; paths: string[] }
		assert.equal(got.n, files.length)
		assert.deepEqual(got.paths, files)
	})

	it("Check IMP-7: the chain file has one `const sN = s<N-1>.apply` or `.applyUntyped` statement per step", async () => {
		const { out } = await importFixture("prisma-postgres")
		const lines = (await readFile(join(out, "index.ts"), "utf8"))
			.split("\n")
			.filter(l => /^\s*const s[1-9]\d* = /.test(l))
		assert.equal(lines.length, (await moduleFiles(out)).length)
		lines.forEach((l, i) => assert.match(l, new RegExp(`const s${i + 1} = s${i}\\.(apply|applyUntyped)\\(`)))
	})

	it('Check IMP-7: `export const chainOptions = { defaultSchema: "app" } as const` in <dir>/options.ts makes importedMigrations(driver).database().query("select * from users;") read app.users; a second import with a new migration leaves options.ts unchanged', async () => {
		const src = await writeSource({
			"1_a.up.sql": "create schema app;\ncreate table app.users (id integer not null, name text not null);\n",
		})
		const out = join(project.dir, "out-options")
		await importMigrations({ format: "sql", source: src, out, dialect: "postgres" })
		const options = `export const chainOptions = { defaultSchema: "app" } as const\n`
		await writeFile(join(out, "options.ts"), options)
		await writeFile(
			join(out, "use.ts"),
			`import type { PostgresSqlDriver } from "dbtyper/postgres"
import { importedMigrations } from "./index.ts"
declare const driver: PostgresSqlDriver
const rows = await importedMigrations(driver).database().query("select * from users;")
const check: { id: number; name: string }[] = rows
const back: typeof rows = check
export { check, back }
`,
		)
		const r = await sh(
			project.dir,
			`npx tsc --noEmit --ignoreConfig --strict --module nodenext --skipLibCheck --allowImportingTsExtensions --allowJs ${join(out, "use.ts")}`,
		)
		assert.equal(r.code, 0, r.stdout)
		const src2 = await writeSource({
			"1_a.up.sql": "create schema app;\ncreate table app.users (id integer not null, name text not null);\n",
			"2_b.up.sql": "create table app.extra (id integer not null);\n",
		})
		await importMigrations({ format: "sql", source: src2, out, dialect: "postgres" })
		assert.equal(await readFile(join(out, "options.ts"), "utf8"), options)
	})

	it("Check IMP-7: a step made to fail reports its tsc error on its own line", async () => {
		// own copy: a hand-edited module is kept by a re-import (IMP-10), so the shared out dir must stay intact
		const shared = (await importFixture("prisma-postgres")).out
		const out = join(project.dir, "out-imp7-fail")
		await cp(shared, out, { recursive: true })
		const chain = await readFile(join(out, "index.ts"), "utf8")
		const lines = chain.split("\n")
		const at = lines.findIndex(l => /^\s*const s2 = /.test(l))
		assert.ok(at >= 0)
		// make step 2 fail: its module now holds SQL that dbtyper rejects
		const second = (await moduleFiles(out))[1]!
		await writeFile(
			join(out, second),
			(await readFile(join(out, second), "utf8")).replace(
				/migration\(`[\s\S]*?`\)/,
				"migration(`select * from no_such_table_ever;`)",
			),
		)
		const r = await sh(
			project.dir,
			`npx tsc --noEmit --ignoreConfig --strict --module nodenext --skipLibCheck --allowImportingTsExtensions --allowJs ${join(out, "index.ts")}`,
		)
		assert.notEqual(r.code, 0)
		assert.match(r.stdout, new RegExp(`index\\.ts\\(${at + 1},`))
	})

	it("Check IMP-7: importedMigrations of a PostgreSQL fixture accepts a PostgresSqlDriver and of a SQLite fixture a SqliteSqlDriver; a SQLite driver passed to the PostgreSQL chain is a compile error", async () => {
		const pg = await importFixture("prisma-postgres")
		const lite = await importFixture("prisma-sqlite")
		const tsc = (file: string) =>
			sh(
				project.dir,
				`npx tsc --noEmit --ignoreConfig --strict --module nodenext --skipLibCheck --allowImportingTsExtensions --allowJs ${file}`,
			)
		await writeFile(
			join(pg.out, "ok.ts"),
			`import type { PostgresSqlDriver } from "dbtyper/postgres"\nimport { importedMigrations } from "./index.ts"\ndeclare const d: PostgresSqlDriver\nexport const db = importedMigrations(d).database()\n`,
		)
		await writeFile(
			join(lite.out, "ok.ts"),
			`import type { SqliteSqlDriver } from "dbtyper/sqlite"\nimport { importedMigrations } from "./index.ts"\ndeclare const d: SqliteSqlDriver\nexport const db = importedMigrations(d).database()\n`,
		)
		await writeFile(
			join(pg.out, "bad.ts"),
			`import type { SqliteSqlDriver } from "dbtyper/sqlite"\nimport { importedMigrations } from "./index.ts"\ndeclare const d: SqliteSqlDriver\nexport const db = importedMigrations(d).database()\n`,
		)
		assert.equal((await tsc(join(pg.out, "ok.ts"))).code, 0)
		assert.equal((await tsc(join(lite.out, "ok.ts"))).code, 0)
		const bad = await tsc(join(pg.out, "bad.ts"))
		assert.notEqual(bad.code, 0)
		assert.match(bad.stdout, /bad\.ts\(4,/)
	})
})

describe("IMP-8 typed steps are apply, the rest applyUntyped with an effect", () => {
	it("Check IMP-8: the migration with a construct dbtyper does not type (the fixture's `EXCLUDE` or rtree table) becomes applyUntyped with an effect and a `// left out: <first line> — dbtyper:<code> <message>` comment; every other fixture migration is an apply", async () => {
		const { out } = await importFixture("prisma-postgres")
		const chain = await readFile(join(out, "index.ts"), "utf8")
		const untyped = chain.split("\n").filter(l => l.includes(".applyUntyped("))
		assert.equal(untyped.length, 1)
		assert.match(untyped[0]!, /effect: m\d*\.effect\(\)/)
		const mods = await moduleFiles(out)
		const withEffect = (
			await Promise.all(mods.map(async f => [f, await readFile(join(out, f), "utf8")] as const))
		).filter(([, s]) => s.includes("export const effect"))
		assert.equal(withEffect.length, 1)
		assert.match(withEffect[0]![1], /\/\/ left out: .+ — dbtyper:\d+ .+/)
	})

	it("Check IMP-8: an untyped migration that also has `insert into …` -> its effect has no INSERT, a comment `// left out: insert into … — data statement, runs from the migration's SQL`, and generateSql() still holds the INSERT", async () => {
		const src = await writeSource({
			"1_x.up.sql":
				"create table t (id integer primary key, v text);\ncreate virtual table spots using rtree(id, min_x, max_x, min_y, max_y);\ninsert into t (id, v) values (1, 'a');\n",
		})
		const out = join(project.dir, "out-insert")
		await importMigrations({ format: "sql", source: src, out, dialect: "sqlite" })
		const mod = await readFile(join(out, (await moduleFiles(out))[0]!), "utf8")
		assert.match(
			mod,
			/\/\/ left out: insert into t \(id, v\) values \(1, 'a'\); — data statement, runs from the migration's SQL/,
		)
		assert.match(mod, /generateSql = \(\) => migration\(`[\s\S]*insert into t/)
		const effect = mod.slice(mod.indexOf("export const effect"))
		assert.doesNotMatch(effect, /insert into/i)
		const r = await sh(
			project.dir,
			`npx tsc --noEmit --ignoreConfig --strict --module nodenext --skipLibCheck --allowImportingTsExtensions --allowJs ${join(out, "index.ts")}`,
		)
		assert.doesNotMatch(r.stdout, /6000/)
		assert.equal(r.code, 0, r.stdout)
	})

	it("Check IMP-8: a PostgreSQL migration with a `DO $$ … ALTER TABLE … ADD COLUMN … $$` block (PGT-43) -> applyUntyped with the comment `// left out: DO $$ … — dbtyper:1938 …`", async () => {
		const src = await writeSource({
			"1_x.up.sql":
				"create table t (id integer primary key);\nDO $$ BEGIN ALTER TABLE t ADD COLUMN extra integer; END $$;\n",
		})
		const out = join(project.dir, "out-do")
		await importMigrations({ format: "sql", source: src, out, dialect: "postgres" })
		const mod = await readFile(join(out, (await moduleFiles(out))[0]!), "utf8")
		assert.match(mod, /\/\/ left out: DO \$\$.* — dbtyper:1938 /)
		assert.match(await readFile(join(out, "index.ts"), "utf8"), /\.applyUntyped\(/)
	})

	it("Check IMP-8: the import code has no scan of DO bodies of its own (review)", async () => {
		const r = await sh(
			project.dir,
			`grep -rniE "\\bDO\\b *\\\\\\$|do *\\\\\\$\\\\\\$|dollar" ${join(process.cwd(), "src/import")}`,
		)
		assert.equal(r.code, 1, `a DO scan in src/import:\n${r.stdout}`)
	})
})

describe("IMP-18 no silent untyped step", () => {
	for (const name of [...postgresFixtures, ...sqliteFixtures]) {
		it(`Check IMP-18: in the output of ${name}, the number of applyUntyped steps and \`// left out\` comments equals the counts in the report`, async () => {
			const { out, report } = await importFixture(name)
			const chain = await readFile(join(out, "index.ts"), "utf8")
			const untyped = chain.split("\n").filter(l => l.includes(".applyUntyped(")).length
			let leftOut = 0
			for (const f of await moduleFiles(out))
				leftOut += (await readFile(join(out, f), "utf8"))
					.split("\n")
					.filter(l => l.startsWith("// left out:")).length
			assert.equal(untyped, report.counts.untyped)
			assert.equal(leftOut, report.counts.leftOut)
		})
	}
})

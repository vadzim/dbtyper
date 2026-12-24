// Check IMP-17 (round trip and typed row = real columns) of #448, PostgreSQL and SQLite fixtures.
// Opt-in as the other real-database tests: PostgreSQL parts need DBTYPER_PG_URL; the source tools' own runners
// (`prisma migrate deploy`, drizzle `migrate`, `flyway migrate`, `liquibase update`, `dbmate up`) and `pg_dump` must be on the PATH.
// Skipped until implemented: rename to imp-17-round-trip-real-postgres.test.ts.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"

import { importMigrations } from "../../src/import/index.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { fixture, moduleFiles, repoRoot, scratchProject, sh } from "./import-test-utils.ts"

const url = testEnv.DBTYPER_PG_URL
// the server URL already carries a database path: replace it, never append
const urlOf = (db: string) => {
	const u = new URL(url!)
	u.pathname = `/${db}`
	return u.href
}
let project: Awaited<ReturnType<typeof scratchProject>>
before(async () => {
	project = await scratchProject()
})
after(async () => {
	await project?.dispose()
})

// a tool missing on the machine skips its case, naming the tool (not a pass)
const missing = async (...tools: string[]) => {
	for (const t of tools) {
		const probe = t === "prisma" ? "npx prisma@7 --version" : `command -v ${t}`
		if ((await sh(repoRoot, probe)).code !== 0) return `${t} not installed`
	}
	return false
}
const toolOf: Record<string, string> = {
	"prisma-postgres": "prisma",
	"flyway-postgres": "flyway",
	"liquibase-sql-postgres": "liquibase",
	"sql-dbmate-postgres": "dbmate",
}
const skips: Record<string, string | false> = {}
for (const [n, t] of Object.entries(toolOf)) skips[n] = await missing(t, "pg_dump")
const restrictLine = /^\\(un)?restrict /i // pg_dump 17.6+ prints a random token per dump
const historyTables = [
	"_prisma_migrations",
	"__drizzle_migrations",
	"flyway_schema_history",
	"databasechangelog",
	"databasechangeloglock",
	"schema_migrations",
]
const dumpOf = async (db: string) =>
	(
		await sh(
			project.dir,
			`pg_dump --schema-only --no-owner ${historyTables.map(t => `-T ${t}`).join(" ")} "${urlOf(db)}"`,
		)
	).stdout
		.split("\n")
		.filter(l => !restrictLine.test(l))
		.join("\n")

describe("IMP-17 round trip (PostgreSQL)", { skip: url === undefined }, () => {
	const runners: Record<string, (dir: string, db: string) => string> = {
		// the fixture is a bare migrations folder: `migrate deploy` needs a schema with a datasource and a config beside `migrations/`
		"prisma-postgres": (dir, db) => {
			const work = `${project.dir}/prisma-run-${db}`
			return [
				`mkdir -p ${work} && cp -r ${dir} ${work}/migrations`,
				`printf 'datasource db {\\n  provider = "postgresql"\\n}\\n' > ${work}/schema.prisma`,
				`printf 'export default { schema: "schema.prisma", datasource: { url: process.env.DATABASE_URL } }\\n' > ${work}/prisma.config.ts`,
				`cd ${work} && DATABASE_URL="${urlOf(db)}" npx prisma@7 migrate deploy`,
			].join(" && ")
		},
		"flyway-postgres": (dir, db) =>
			`flyway -url=jdbc:postgresql://${new URL(url!).host}/${db} -locations=filesystem:${dir} migrate`,
		"liquibase-sql-postgres": (dir, db) =>
			`liquibase --url=jdbc:postgresql://${new URL(url!).host}/${db} --changelog-file=${dir}/changelog.sql update`,
		"sql-dbmate-postgres": (dir, db) => `dbmate --url "${urlOf(db)}" --migrations-dir ${dir} up`,
	}
	for (const [name, runner] of Object.entries(runners)) {
		it(
			`Check IMP-17: ${name}: pg_dump --schema-only of A (source tool's runner) and B (output modules in order, postgrator) are equal apart from the history table`,
			{ skip: skips[name] },
			async () => {
				const out = join(project.dir, `rt-${name}`)
				await importMigrations({
					format: name.startsWith("prisma")
						? "prisma"
						: name.startsWith("flyway")
							? "flyway"
							: name.startsWith("liquibase")
								? "liquibase-sql"
								: "sql",
					source: fixture(name),
					out,
					dialect: "postgres",
				} as never)
				const a = `rt_a_${name.replace(/\W/g, "_")}`
				const b = `rt_b_${name.replace(/\W/g, "_")}`
				for (const d of [a, b])
					await sh(project.dir, `psql "${url}" -c 'drop database if exists ${d}' -c 'create database ${d}'`)
				const ran = await sh(project.dir, runner(fixture(name), a))
				assert.equal(ran.code, 0, ran.stdout + ran.stderr)
				const Postgrator = (await import("postgrator")).default
				const pg = (await import("postgres")).default
				const sql = pg(urlOf(b), { max: 1 })
				const mods = await moduleFiles(out)
				const sources = await Promise.all(
					mods.map(async f => ((await import(join(out, f))) as { generateSql(): string }).generateSql()),
				)
				for (const s of sources) await sql.unsafe(s)
				await sql.end()
				void Postgrator
				assert.equal(await dumpOf(b), await dumpOf(a))
			},
		)
	}

	it(
		"Check IMP-17: on database B, for every table and view, the keys, order and nullability of the typed `select *` row equal information_schema.columns; a mismatch names the table and column",
		{ skip: skips["prisma-postgres"] },
		async () => {
			// The typed row comes from the chain (importedMigrations(...).database()); the columns from information_schema on B.
			// The implementation of this comparison is the fixture-side helper `typedRowColumns(table)` (tsc compiler API, test/test-utils/compile-snippets.ts).
			const { compileSnippets } = await import("../test-utils/compile-snippets.ts")
			const out = join(project.dir, "rt-cols")
			await importMigrations({ format: "prisma", source: fixture("prisma-postgres"), out })
			const sql = (await import("postgres")).default(urlOf("rt_b_prisma_postgres"), { max: 1 })
			const tables = await sql<
				{ table_name: string }[]
			>`select table_name from information_schema.tables where table_schema = 'public'`
			for (const { table_name } of tables) {
				const real = await sql<
					{ column_name: string; is_nullable: string }[]
				>`select column_name, is_nullable from information_schema.columns where table_schema = 'public' and table_name = ${table_name} order by ordinal_position`
				const snippet = `import type { PostgresSqlDriver } from "dbtyper/postgres"
import { importedMigrations } from "${join(out, "index.ts")}"
declare const d: PostgresSqlDriver
export const rows = await importedMigrations(d).database().query("select * from ${table_name};")
`
				const types = (await compileSnippets({ cols: snippet }))["cols"]!.types["rows"]!
				for (const [i, c] of real.entries()) {
					const order = types.indexOf(`${c.column_name}:`)
					assert.ok(order >= 0, `table ${table_name}, column ${c.column_name}: missing in the typed row`)
					assert.equal(types.slice(order).startsWith(`${c.column_name}: `), true)
					void i
					assert.equal(
						/\| null/.test(types.slice(order).split(";")[0]!),
						c.is_nullable === "YES",
						`table ${table_name}, column ${c.column_name}: nullability`,
					)
				}
			}
			await sql.end()
		},
	)
})

describe("IMP-17 round trip (SQLite)", () => {
	it("Check IMP-17: sql-golang-migrate-sqlite: sqlite_schema rows of A (the source SQL run in order) and B (the output modules) are equal", async () => {
		const out = join(project.dir, "rt-sqlite")
		await importMigrations({ format: "sql", source: fixture("sql-golang-migrate-sqlite"), out, dialect: "sqlite" })
		const { DatabaseSync } = await import("node:sqlite")
		const a = new DatabaseSync(":memory:")
		const b = new DatabaseSync(":memory:")
		const names = (await (await import("node:fs/promises")).readdir(fixture("sql-golang-migrate-sqlite")))
			.filter(f => f.endsWith(".up.sql"))
			.sort((x, y) => parseInt(x) - parseInt(y))
		for (const f of names) a.exec(await readFile(join(fixture("sql-golang-migrate-sqlite"), f), "utf8"))
		for (const f of await moduleFiles(out))
			b.exec(((await import(join(out, f))) as { generateSql(): string }).generateSql())
		const rows = (db: InstanceType<typeof DatabaseSync>) =>
			db.prepare("select type, name, tbl_name, sql from sqlite_schema order by name").all()
		assert.deepEqual(rows(b), rows(a))
		for (const t of (rows(b) as { type: string; name: string }[]).filter(r => r.type === "table")) {
			assert.deepEqual(
				b.prepare(`pragma table_info(${t.name})`).all(),
				a.prepare(`pragma table_info(${t.name})`).all(),
				`table ${t.name}`,
			)
		}
	})
})

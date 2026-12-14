// Writes the editor-speed fixture of #219 (P-12) into a directory, one TypeScript project per dialect:
//   <out>/<dialect>/migrations/m001.ts … m200.ts  one `migration(…)` per file, as an application keeps them
//   <out>/<dialect>/schema.ts                      `sqlMigrations(…).apply(m001)…apply(m200).database()`
//   <out>/<dialect>/report.ts                      the 30-line report query (the hover and completion target)
//   <out>/<dialect>/crud.ts                        twenty everyday queries
//   <out>/<dialect>/tsconfig.json                  extends the repository's tsconfig.json
// The fixture is generated (seeded), not committed; `npm run bench:editor` writes it to .logs/bench-editor.
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join, relative } from "node:path"
import { fixtureDialects, fixtureMigrations, type FixtureDialect } from "./editor-fixture-model.ts"
import { bigQuery, crudQueries } from "./editor-fixture-queries.ts"

/** The driver config type of each dialect and its module (`SqlDriver<…>`, as examples/typed-postgres declares it). */
const DRIVERS: Record<FixtureDialect["name"], { module: string; type: string }> = {
	postgres: { module: "src/postgres/index.ts", type: "PostgresDriver" },
	sqlite: { module: "src/sqlite/index.ts", type: "SqliteDriver" },
}

/** Where the hover and completion requests point, in `report.ts`. */
export const REPORT_HOVER_WORD = "reportRows"
export const REPORT_COMPLETION_AFTER = "reportRows[0]?."

/** `name` is the table column of the benchmark: the dialect, or the dialect plus a variant. */
export type FixtureProject = { name: string; dir: string; reportFile: string; migrations: number }

/** Writes the fixture of every dialect under `outDir`; `repoRoot` is where `src/` and tsconfig.json are. */
export async function writeEditorFixture(outDir: string, repoRoot: string): Promise<FixtureProject[]> {
	await rm(outDir, { recursive: true, force: true })
	return Promise.all(fixtureDialects.map(d => writeProject(join(outDir, d.name), repoRoot, d)))
}

async function writeProject(dir: string, repoRoot: string, d: FixtureDialect): Promise<FixtureProject> {
	await mkdir(join(dir, "migrations"), { recursive: true })
	const rel = (from: string, to: string) => {
		const r = relative(from, join(repoRoot, to))
		return r.startsWith(".") ? r : `./${r}`
	}
	const migrations = fixtureMigrations(d)
	const names = migrations.map((_, i) => `m${String(i + 1).padStart(3, "0")}`)
	const writes: Promise<void>[] = []
	migrations.forEach((sql, i) => {
		const body = sql.replaceAll("`", "\\`").replaceAll("\n", "\n\t")
		writes.push(
			writeFile(
				join(dir, "migrations", `${names[i]}.ts`),
				`import { migration } from "${rel(join(dir, "migrations"), "src/index.ts")}"\n\n` +
					`export const sql = migration(\`\n\t${body}\n\`)\n`,
			),
		)
	})
	await Promise.all(writes)
	const driver = DRIVERS[d.name]
	await writeFile(
		join(dir, "schema.ts"),
		`import { sqlMigrations, type SqlDriver } from "${rel(dir, "src/index.ts")}"\n` +
			`import type { ${driver.type} } from "${rel(dir, driver.module)}"\n` +
			names.map(n => `import { sql as ${n} } from "./migrations/${n}.ts"\n`).join("") +
			`\ndeclare const driver: SqlDriver<${driver.type}>\n\n` +
			`export const db = sqlMigrations({ driver })\n` +
			names.map(n => `\t.apply(${n})\n`).join("") +
			`\t.database()\n`,
	)
	await writeFile(
		join(dir, "report.ts"),
		`import { db } from "./schema.ts"\n\n` +
			`export async function salesReport(since: string) {\n` +
			`\tconst ${REPORT_HOVER_WORD} = await db.query(\n\t\t\`${bigQuery(d)}\`,\n\t\t{ since, minOrders: 1 },\n\t)\n` +
			`\treturn ${REPORT_COMPLETION_AFTER}revenue\n}\n`,
	)
	const crud = crudQueries(d)
		.map(
			(q, i) =>
				`export const q${i + 1} = () => db.query(\`${q.sql}\`${q.params === undefined ? "" : `, ${q.params}`})\n`,
		)
		.join("")
	await writeFile(join(dir, "crud.ts"), `import { db } from "./schema.ts"\n\n${crud}`)
	await writeFile(
		join(dir, "tsconfig.json"),
		JSON.stringify({ extends: rel(dir, "tsconfig.json"), include: ["**/*.ts"], exclude: [] }, null, "\t") + "\n",
	)
	return { name: d.name, dir, reportFile: join(dir, "report.ts"), migrations: migrations.length }
}

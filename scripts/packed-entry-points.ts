// RUN-20: installs the packed `dbtyper` into fresh projects and checks its three entry points (`dbtyper`,
// `dbtyper/postgres`, `dbtyper/sqlite`): the named imports of the Check lines type-check and exist at runtime, and a
// project WITHOUT `postgres` installed (an optional peer) compiles and runs a `dbtyper/sqlite` chain. Needs the
// network (npm install) and a built `dist/`. Run: npm run test:packed-entry-points
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { promisify } from "node:util"
import * as z from "zod"

const run = promisify(execFile)
const sh = async (cwd: string, command: string) => {
	try {
		return (await run("sh", ["-c", command], { cwd, maxBuffer: 1 << 26 })).stdout
	} catch (e) {
		const { stdout = "", stderr = "" } = e as { stdout?: string; stderr?: string }
		throw new Error(`${command}\n${stdout}${stderr}`, { cause: e })
	}
}

const tarballs = await mkdtemp(join(tmpdir(), "dbtyper-tarballs-"))
const { stdout: packed } = await run("npm", ["pack", "--pack-destination", tarballs, "--json", "--ignore-scripts"])
const tarball = resolve(tarballs, z.tuple([z.object({ filename: z.string() })]).parse(JSON.parse(packed))[0].filename)

const tsconfig = JSON.stringify({
	compilerOptions: {
		strict: true,
		module: "nodenext",
		noEmit: true,
		allowImportingTsExtensions: true,
		skipLibCheck: true,
		types: ["node"],
	},
})

// RUN-20 Check lines: the named exports of each entry point.
const allEntryPoints = `import {
	sqlMigrations, migration, createDriver, jsonType, parseJsonText,
	type DataBase, type SqlDriver, type SqlFunctionDeclarations, type JsonValue, type JsonText,
} from "dbtyper"
import {
	postgresSqlDriver,
	type PostgresDriver, type PostgresSqlDriver, type PostgresSqlDriverConfig, type PostgresTypeMap,
	type PostgresParamTypeMap, type JsonValue as PgJsonValue,
} from "dbtyper/postgres"
import {
	betterSqlite3Driver, nodeSqliteDriver,
	type SqliteDriver, type SqliteSqlDriver, type SqliteDriverOptions, type SqliteTypeMap,
	type BetterSqlite3Like, type NodeSqliteLike,
} from "dbtyper/sqlite"

export type Used = [DataBase<never, never>, SqlDriver<SqliteDriver>, SqlFunctionDeclarations, JsonValue, JsonText<string>, PostgresDriver,
	PostgresSqlDriver, PostgresSqlDriverConfig, PostgresTypeMap, PostgresParamTypeMap, PgJsonValue, SqliteSqlDriver,
	SqliteDriverOptions, SqliteTypeMap, BetterSqlite3Like, NodeSqliteLike]
// a driver value is not a SqlDriver of the other config (RUN-20)
export function mismatch(db: BetterSqlite3Like) {
	// @ts-expect-error
	const d: SqlDriver<SqliteDriver> = betterSqlite3Driver(db)
	return d
}
export const values = { sqlMigrations, migration, createDriver, jsonType, parseJsonText, postgresSqlDriver, nodeSqliteDriver }
console.log(Object.entries(values).map(([name, value]) => \`\${name}:\${typeof value}\`).join(" "))
`

const sqliteOnly = `import { DatabaseSync } from "node:sqlite"
import { sqlMigrations, migration } from "dbtyper"
import { nodeSqliteDriver, type SqliteSqlDriver } from "dbtyper/sqlite"

async function createDb(driver: SqliteSqlDriver) {
	return sqlMigrations({ driver }).apply(migration("create table users (id integer primary key, email text not null);")).database()
}
const sqlite = new DatabaseSync(":memory:")
const db = await createDb(nodeSqliteDriver(sqlite))
for (const m of db.migrations) sqlite.exec(m.source)
await db.query("insert into users (email) values (:email)", { email: "ann@example.com" })
const rows = await db.query("select id, email from users")
const row: { id: number; email: string } | undefined = rows[0]
console.log(row?.id, row?.email)
sqlite.close()
`

const projects = [
	{
		title: "all three entry points, postgres installed",
		install: `npm i ${tarball} postgres@^3.4 && npm i -D typescript @types/node`,
		source: allEntryPoints,
		output: "sqlMigrations:function migration:function createDriver:function jsonType:function parseJsonText:function postgresSqlDriver:function nodeSqliteDriver:function",
		absent: false,
	},
	{
		title: "dbtyper/sqlite chain, postgres not installed",
		install: `npm i ${tarball} && npm i -D typescript @types/node`,
		source: sqliteOnly,
		output: "1 ann@example.com",
		absent: true,
	},
]

const failures: string[] = []
for (const { title, install, source, output, absent } of projects) {
	const dir = await mkdtemp(join(tmpdir(), "dbtyper-entry-points-"))
	try {
		await writeFile(
			join(dir, "package.json"),
			JSON.stringify({ name: "entry-points", private: true, type: "module" }),
		)
		await writeFile(join(dir, "tsconfig.json"), tsconfig)
		await mkdir(join(dir, "src"))
		await writeFile(join(dir, "src/main.ts"), source)
		await sh(dir, install)
		const hasPostgres = await sh(dir, "test -d node_modules/postgres && echo yes || echo no")
		if ((hasPostgres.trim() === "yes") === absent)
			throw new Error(`postgres is ${absent ? "installed" : "missing"}`)
		await sh(dir, "npx tsc --noEmit")
		const printed = (await sh(dir, "node src/main.ts")).trim()
		if (printed !== output) failures.push(`${title}: printed\n${printed}\nexpected\n${output}`)
		else console.log(`ok ${title}`)
	} catch (error) {
		failures.push(`${title}: ${error instanceof Error ? error.message : String(error)}`)
	} finally {
		await rm(dir, { recursive: true, force: true })
	}
}
await rm(tarballs, { recursive: true, force: true })
if (failures.length > 0) {
	console.error(failures.join("\n\n"))
	process.exit(1)
}

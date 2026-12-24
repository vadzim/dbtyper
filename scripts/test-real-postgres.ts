// Runs every test that needs a real PostgreSQL (DBTYPER_PG_URL), each in a database of its own on that server so that
// suites cannot see each other's tables. A test file that mentions DBTYPER_PG_URL but is not in `suites` fails the run (#453).
// Run: DBTYPER_PG_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run test:postgres
import { spawnSync } from "node:child_process"
import { glob, readFile } from "node:fs/promises"
import postgres from "postgres"
import * as z from "zod"

const env = z.object({ DBTYPER_PG_URL: z.string().min(1) }).safeParse(process.env)
if (!env.success) {
	console.error("Set DBTYPER_PG_URL, e.g. postgres://postgres:postgres@127.0.0.1:5432/postgres")
	process.exit(1)
}
const serverUrl = env.data.DBTYPER_PG_URL

const suites = [
	{ database: "dbtyper_pgt35", args: ["--test", "test/runtime/pgt-35-checks-real-postgres.test.ts"] },
	{ database: "dbtyper_run23", args: ["--test", "test/runtime/run-23-driver-value-kinds.test.ts"] },
	{ database: "dbtyper_json15", args: ["--test", "test/runtime/json-15-typed-json-real-postgres.test.ts"] },
	{
		database: "dbtyper_json15b",
		args: ["--test", "test/runtime/json-15-typed-json-aggregates-real-postgres.test.ts"],
	},
	{
		database: "dbtyper_json15c",
		args: ["--test", "test/runtime/json-15-declared-json-types-real-postgres.test.ts"],
	},
	{ database: "dbtyper_json15d", args: ["--test", "test/runtime/json-15-json-lookup-real-postgres.test.ts"] },
	// PGT-56 needs the pgvector extension: CI's service image is pgvector/pgvector:pg16 (#403).
	{ database: "dbtyper_pgt56", args: ["--test", "test/runtime/pgt-56-pgvector-real-postgres.test.ts"] },
	{ database: "dbtyper_core30", args: ["--test", "test/runtime/core-30-grouped-aggregates-real-postgres.test.ts"] },
	{ database: "dbtyper_pgt12", args: ["--test", "test/runtime/pgt-12-array-params-real-postgres.test.ts"] },
	{ database: "dbtyper_core4", args: ["--test", "test/runtime/core-4-13-32-run-time-real-postgres.test.ts"] },
	{ database: "dbtyper_fn12", args: ["--test", "test/runtime/fn-12-27-30-31-57-58-windows-real-postgres.test.ts"] },
	{ database: "dbtyper_expr33", args: ["--test", "test/runtime/expr-33-row-comparison-real-postgres.test.ts"] },
	{ database: "dbtyper_fn47", args: ["--test", "test/runtime/fn-36-47-functions-real-postgres.test.ts"] },
	{ database: "dbtyper_pgt4_69", args: ["--test", "test/runtime/pgt-4-69-check-real-postgres-453.test.ts"] },
	{ database: "dbtyper_dyn221", args: ["--test", "test/runtime/dynamic-queries-221.test.ts"] },
	{ database: "dbtyper_pgt36", args: ["--test", "test/runtime/pgt-36-postgres-infer-checks.test.ts"] },
	{ database: "dbtyper_pgt65", args: ["--test", "test/runtime/pgt-65-information-schema-real-postgres.test.ts"] },
	{ database: "dbtyper_run2641", args: ["--test", "test/runtime/run-26-41-transactions-pg-351.test.ts"] },
	{ database: "dbtyper_run39", args: ["--test", "test/runtime/run-39-stmt-q5-pg-runtime-356-323.test.ts"] },
	{ database: "dbtyper_run5260", args: ["--test", "test/runtime/run-52-60-runtime-schema-350.test.ts"] },
	{ database: "dbtyper_imp17", args: ["--test", "test/import/imp-17-round-trip-real-postgres.pack.test.ts"] },
	{ database: "dbtyper_example_postgres", args: ["--test", "examples/typed-postgres/test/integration.test.ts"] },
	{ database: "dbtyper_example_nest", args: ["--test", "examples/nest-postgres/test/integration.test.ts"] },
]

const listed = new Set(suites.map(({ args }) => args[1]))
const forgotten: string[] = []
for await (const file of glob(["test/**/*.test.ts", "packages/*/test/**/*.test.ts", "examples/*/test/**/*.test.ts"])) {
	if ((await readFile(file, "utf8")).includes("DBTYPER_PG_URL") && !listed.has(file)) forgotten.push(file)
}
if (forgotten.length > 0) {
	console.error(
		`Tests use DBTYPER_PG_URL but are not in \`suites\` of scripts/test-real-postgres.ts:\n${forgotten.join("\n")}`,
	)
	process.exit(1)
}

// #141: the examples pin `postgres` ^3.4.5 in their own package.json (and create clients without `infer`), so they run
// only when the installed `postgres` is 3; the runtime suites run against every installed major.
// The gate (#420) installs the driver outside the repository: DBTYPER_PG_PREFIX (see scripts/pg-prefix-hook.ts).
const driverFolder = `${process.env["DBTYPER_PG_PREFIX"] ?? "."}/node_modules/postgres`
const installedMajor = z
	.object({ version: z.string() })
	.parse(JSON.parse(await readFile(`${driverFolder}/package.json`, "utf8")))
	.version.split(".")[0]
const suitesToRun = installedMajor === "3" ? suites : suites.filter(({ args }) => !args[1]?.startsWith("examples/"))

const admin = postgres(serverUrl, { max: 1, onnotice: () => {} })
let failed = false
try {
	for (const { database, args } of suitesToRun) {
		await admin.unsafe(`drop database if exists ${database}`)
		await admin.unsafe(`create database ${database}`)
		const url = new URL(serverUrl)
		url.pathname = `/${database}`
		const { status } = spawnSync(process.execPath, ["--test-timeout=240000", ...args], {
			stdio: "inherit",
			timeout: 300_000, // a hung suite (an open handle) fails the run instead of waiting for ever
			killSignal: "SIGKILL",
			env: { ...process.env, DBTYPER_PG_URL: url.toString() },
		})
		if (status !== 0) failed = true
	}
} finally {
	await admin.end({ timeout: 5 })
}
process.exit(failed ? 1 : 0)

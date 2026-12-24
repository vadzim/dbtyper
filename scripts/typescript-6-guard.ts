// TEST-12 negative job, PKG-1: with `typescript@6.0` a consumer query fails with "dbtyper needs TypeScript 7.0 or newer",
// never TS2589. The consumer is one valid query on a one-table schema, written to .logs/ts6-guard; the same files must
// pass with the project's TypeScript 7 `tsc` (a guard that fires everywhere is no guard).
// Run: npm run test:ts6-guard
import { execFile } from "node:child_process"
import { access, mkdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { promisify } from "node:util"
import * as z from "zod"

const run = promisify(execFile)
const dir = ".logs/ts6-guard"
// TypeScript 6.0 as the user would install it; the folder is outside the repository and named by the version, so one
// install serves every run (the gate must not download it each time).
const TS6 = "6.0.3"
const MESSAGE = "dbtyper needs TypeScript 7.0 or newer"

const consumer = `import { createDriver, migration, sqlMigrations } from "../../src/index.ts"
import type { PostgresDriver } from "../../src/postgres/index.ts"
const users = migration(\`create table users (id integer not null, name text, constraint users_pkey primary key (id));\`)
export const db = sqlMigrations({ driver: createDriver<PostgresDriver>({ query: async () => [] }) })
	.apply(users)
	.database()
export const rows = db.query("select id, name from users where id = 1")
`

await rm(dir, { recursive: true, force: true })
await mkdir(dir, { recursive: true })
await writeFile(`${dir}/consumer.ts`, consumer)
await writeFile(`${dir}/tsconfig.json`, JSON.stringify({ extends: "../../tsconfig.json", include: ["consumer.ts"] }))

/** Exit code and output of a `tsc` command. */
async function tsc(command: string, args: string[]) {
	const result = await run(command, [...args, "--noEmit", "-p", `${dir}/tsconfig.json`], { maxBuffer: 1 << 26 }).then(
		r => ({ code: 0, out: r.stdout }),
		(error: unknown) => {
			const { code, stdout } = z.object({ code: z.number(), stdout: z.string() }).parse(error)
			return { code, out: stdout }
		},
	)
	return result
}

const seven = await tsc("node_modules/.bin/tsc", [])
if (seven.code !== 0) throw new Error(`ts6-guard: TypeScript 7 rejects the consumer:\n${seven.out}`)
// Installed into its own folder: `npx -p` would still find the project's own `tsc` first.
const six6 = `${tmpdir()}/dbtyper-typescript-${TS6}`
await access(`${six6}/node_modules/typescript/bin/tsc`).catch(() =>
	run("npm", ["install", "--prefix", six6, "--no-save", "--no-audit", "--no-fund", `typescript@${TS6}`]),
)
const six = await tsc("node", [`${six6}/node_modules/typescript/bin/tsc`])
if (six.code === 0) throw new Error("ts6-guard: typescript@6.0 accepts the consumer; the PKG-1 guard did not fire")
if (!six.out.includes(MESSAGE) || /TS2589/.test(six.out))
	throw new Error(`ts6-guard: typescript@6.0 gave neither the PKG-1 message nor only it:\n${six.out}`)
console.log(`ts6-guard: ok (typescript@6.0: "${MESSAGE}", no TS2589)`)

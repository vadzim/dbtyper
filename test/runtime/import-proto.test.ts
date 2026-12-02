// Prototype checks for spec issue #34 (migration import; draft IDs IMP-4, IMP-5, IMP-6, IMP-7, IMP-11, IMP-12 of the
// design branch). Every fixture is written here; no third-party SQL.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"

import { renderChain, sqlTemplateLiteral } from "../../src/import/import-chain.ts"
import { readMigrationHistory } from "../../src/import/import-history.ts"
import { splitStatements } from "../../src/import/import-split.ts"
import { createDriver } from "../../src/index.ts"
import type { PostgresDriver } from "../../src/postgres/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { importedMigrations } from "./import-proto/expected-chain.ts"

const mockDriver = createDriver<PostgresDriver>({ query: async () => [] })

/** A scratch directory holding `files` (relative path to content). */
function fixture(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "dbtyper-import-"))
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true })
		writeFileSync(join(dir, path), content)
	}
	return dir
}

const names = (dir: string, format: Parameters<typeof readMigrationHistory>[0]) =>
	readMigrationHistory(format, dir).migrations.map(m => m.name)

const PRISMA = {
	"migration_lock.toml": `# do not edit\nprovider = "postgresql"\n`,
	"20240101000000_init/migration.sql": `-- CreateEnum\nCREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');\n\n-- CreateTable\nCREATE TABLE "users" (\n    "id" SERIAL NOT NULL,\n    "email" TEXT NOT NULL,\n    "role" "Role" NOT NULL DEFAULT 'USER',\n\n    CONSTRAINT "users_pkey" PRIMARY KEY ("id")\n);\n`,
	"20240202000000_posts/migration.sql": `CREATE TABLE "posts" (\n    "id" SERIAL NOT NULL,\n    "author_id" INTEGER NOT NULL,\n    "title" TEXT,\n\n    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")\n);\n\nALTER TABLE "posts" ADD CONSTRAINT "posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;\n`,
	"20240303000000_rename/migration.sql": `ALTER TABLE "users" ADD COLUMN "note" TEXT;\r\nALTER TABLE "users" RENAME COLUMN "note" TO "bio";\r\nUPDATE "users" SET "bio" = 'a \`b\` \\ \${c}';\n`,
}

describe("migration import prototype: readers (IMP-5)", () => {
	it("prisma: folder-name order, dialect from migration_lock.toml", () => {
		const history = readMigrationHistory("prisma", fixture(PRISMA))
		assert.equal(history.dialect, "postgres")
		assert.deepEqual(
			history.migrations.map(m => m.file),
			[
				"20240101000000_init/migration.sql",
				"20240202000000_posts/migration.sql",
				"20240303000000_rename/migration.sql",
			],
		)
		assert.equal(history.migrations[2]!.sql, PRISMA["20240303000000_rename/migration.sql"])
	})

	it("IMP-4: a MySQL history is an error naming the dialect", () => {
		const dir = fixture({ ...PRISMA, "migration_lock.toml": `provider = "mysql"\n` })
		assert.throws(() => readMigrationHistory("prisma", dir), /"mysql".*dbtyper supports postgres and sqlite/)
	})

	it("drizzle v0: journal order (idx), not file-name order; turso reads as sqlite", () => {
		const dir = fixture({
			"meta/_journal.json": JSON.stringify({
				dialect: "turso",
				entries: [
					{ idx: 1, tag: "0001_a_second" },
					{ idx: 0, tag: "0000_z_first" },
				],
			}),
			"0000_z_first.sql": "CREATE TABLE `t` (`id` integer PRIMARY KEY NOT NULL);\n",
			"0001_a_second.sql":
				"ALTER TABLE `t` ADD `n` text;--> statement-breakpoint\nCREATE INDEX `t_n` ON `t` (`n`);\n",
			"0002_not_in_journal.sql": "DROP TABLE `t`;\n",
		})
		const history = readMigrationHistory("drizzle", dir)
		assert.equal(history.dialect, "sqlite")
		assert.deepEqual(names(dir, "drizzle"), ["0000_z_first", "0001_a_second"])
	})

	it("drizzle v1: <timestamp>_<name>/migration.sql folders, dialect from snapshot.json", () => {
		const dir = fixture({
			"20250102030405_b/migration.sql": "ALTER TABLE t ADD COLUMN n text;\n",
			"20250101030405_a/migration.sql": "CREATE TABLE t (id integer PRIMARY KEY);\n",
			"20250101030405_a/snapshot.json": JSON.stringify({ dialect: "postgres" }),
		})
		assert.equal(readMigrationHistory("drizzle", dir).dialect, "postgres")
		assert.deepEqual(names(dir, "drizzle"), ["20250101030405_a", "20250102030405_b"])
	})

	it("golang-migrate: numeric version order, IMP-11 down files counted and not read, no dialect", () => {
		const dir = fixture({
			"10_ten.up.sql": "select 10;",
			"10_ten.down.sql": "select -10;",
			"2_two.up.sql": "select 2;",
			"2_two.down.sql": "select -2;",
			"000001_one.up.sql": "select 1;",
			"README.md": "",
		})
		const history = readMigrationHistory("golang-migrate", dir)
		assert.deepEqual(
			history.migrations.map(m => m.name),
			["000001_one", "2_two", "10_ten"],
		)
		assert.equal(history.skippedDown, 2)
		assert.equal(history.dialect, undefined)
		assert.throws(() => renderChain(history), /does not name its dialect/)
		assert.equal(renderChain(history, { dialect: "sqlite" }).dialect, "sqlite")
	})

	it("IMP-4: two migrations with one version are an error naming both", () => {
		const dir = fixture({ "V1__a.sql": "select 1;", "V1__b.sql": "select 2;" })
		assert.throws(() => readMigrationHistory("flyway", dir), /version 1: V1__a and V1__b/)
		const go = fixture({ "1_a.up.sql": "select 1;", "01_b.up.sql": "select 2;" })
		assert.throws(() => readMigrationHistory("golang-migrate", go), /two migrations have version/)
	})

	it("flyway: V1.9 before V1.10, IMP-12 repeatables last, undo files not read", () => {
		const dir = fixture({
			"V1.10__ten.sql": "select 10;",
			"V1.9__nine.sql": "select 9;",
			"V2__two.sql": "select 2;",
			"sub/V1_1__one.sql": "select 1;",
			"R__views.sql": "select 0;",
			"U2__two.sql": "select -2;",
		})
		const history = readMigrationHistory("flyway", dir)
		assert.deepEqual(
			history.migrations.map(m => m.name),
			["V1_1__one", "V1.9__nine", "V1.10__ten", "V2__two", "R__views"],
		)
		assert.equal(history.migrations[4]!.repeatable, true)
		assert.equal(history.skippedDown, 1)
	})

	it("an unknown format, a missing directory and an empty history are errors", () => {
		assert.throws(() => readMigrationHistory("knex" as never, tmpdir()), /unknown import format "knex"/)
		assert.throws(() => readMigrationHistory("prisma", join(tmpdir(), "dbtyper-no-such-dir")), /not a directory/)
		assert.throws(() => readMigrationHistory("prisma", fixture({ "x.txt": "" })), /no prisma migrations found/)
	})
})

describe("migration import prototype: statements", () => {
	it("splits at top-level `;` only and drops comment-only chunks", () => {
		const sql = `-- head\ncreate table a (v text default ';');\n/* ; */\ninsert into a values ('x;y'); -- tail ;\n--> statement-breakpoint\nDO $$ begin perform 1; end $$;\nselect 1`
		assert.deepEqual(splitStatements(sql, "postgres"), [
			"create table a (v text default ';');",
			"insert into a values ('x;y');",
			"DO $$ begin perform 1; end $$;",
			"select 1",
		])
	})

	it("keeps a SQLite trigger body in one statement", () => {
		const sql =
			"CREATE TRIGGER tr AFTER INSERT ON a BEGIN\n  UPDATE a SET n = 1;\n  DELETE FROM b;\nEND;\nselect 1;"
		assert.deepEqual(splitStatements(sql, "sqlite"), [sql.slice(0, sql.indexOf("select") - 1), "select 1;"])
	})

	it("IMP-6: the template literal evaluates to the source SQL byte for byte", () => {
		for (const sql of ["a `b` c", "back\\slash \\n", "${x} $${y}", "line\r\nline\rline\n", "\\`\\${"]) {
			assert.equal(new Function(`return ${sqlTemplateLiteral(sql)}`)(), sql)
		}
	})
})

describe("migration import prototype: chain file (IMP-7)", () => {
	const history = readMigrationHistory("prisma", fixture(PRISMA))
	const imports = { dbtyper: "../../../src/index.ts", driver: "../../../src/postgres/index.ts" }

	it("renders the committed chain file, one .apply per migration, named by the migration", () => {
		const chain = renderChain(history, { imports })
		const expected = new URL("./import-proto/expected-chain.ts", import.meta.url)
		// DBTYPER_WRITE_EXPECTED=1 regenerates the committed file after a change of the renderer.
		if (process.env.DBTYPER_WRITE_EXPECTED) writeFileSync(expected, chain.text)
		assert.equal(chain.text, readFileSync(expected, "utf-8"))
		assert.deepEqual(
			chain.steps.map(s => s.name),
			["20240101000000_init", "20240202000000_posts", "20240303000000_rename"],
		)
		const lines = chain.text.split("\n")
		for (const [i, step] of chain.steps.entries()) {
			assert.ok(lines[step.line - 1]!.startsWith(`\tconst s${i + 1} = s${i}.apply(`))
		}
	})

	it("statement granularity gives one step per statement", () => {
		const chain = renderChain(history, { imports, granularity: "statement" })
		assert.deepEqual(
			chain.steps.map(s => s.name),
			[
				"20240101000000_init#1",
				"20240101000000_init#2",
				"20240202000000_posts#1",
				"20240202000000_posts#2",
				"20240303000000_rename#1",
				"20240303000000_rename#2",
				"20240303000000_rename#3",
			],
		)
	})

	it("the committed chain types queries and keeps the SQL and names at run time", () => {
		const db = importedMigrations(mockDriver).database()
		// The enum column `role` is left out: a quoted mixed-case enum type cannot be selected yet (#258).
		const _rows = db.query(`select id, email, bio from users`)
		expectType<Awaited<typeof _rows>>(toBe<{ id: number; email: string; bio: string | null }[]>())
		assert.deepEqual(
			db.migrations.map(m => m.path),
			["20240101000000_init", "20240202000000_posts", "20240303000000_rename"],
		)
		assert.equal(db.migrations[2]!.source, PRISMA["20240303000000_rename/migration.sql"])
	})
})

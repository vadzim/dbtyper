// IMP-19: the literal SQL of a TypeORM migration's up(), read without running it; IMP-13: a psql meta-command line of a
// dump is a statement of its own.
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { splitStatements } from "../../src/import/import-split.ts"
import { typeormUp } from "../../src/import/read-typeorm.ts"

const file = (up: string) =>
	`export class M1 {\n\tpublic async up(queryRunner: QueryRunner): Promise<void> {\n${up}\n\t}\n\tpublic async down(queryRunner: QueryRunner): Promise<void> {\n\t\tawait queryRunner.dropTable("x")\n\t}\n}\n`

describe("IMP-19 typeormUp", () => {
	it("IMP-19: the query literals of up() in source order, escapes decoded, comments and down() not read", () => {
		const text = file(
			`\t\tawait queryRunner.query("CREATE TABLE a (id int)")\n\t\t// queryRunner.dropTable("a")\n\t\tawait queryRunner.query(\`CREATE TABLE b (s text default 'it''s', t text default '\\\\n');\`)\n\t\tawait queryRunner.query('CREATE TABLE "c" (id int)')`,
		)
		assert.deepEqual(typeormUp(text), {
			sql: `CREATE TABLE a (id int);\nCREATE TABLE b (s text default 'it''s', t text default '\\n');\nCREATE TABLE "c" (id int);\n`,
		})
	})

	it("IMP-19: another runner method, a non-literal query or a query with parameters -> its line", () => {
		assert.deepEqual(
			typeormUp(
				file(`\t\tawait queryRunner.query("CREATE TABLE a (id int)")\n\t\tawait queryRunner.createTable(t)`),
			),
			{
				line: 4,
				what: "queryRunner.createTable(…)",
			},
		)
		assert.deepEqual(typeormUp(file("\t\tawait queryRunner.query(sql)")), { line: 3, what: "queryRunner.query(…)" })
		assert.deepEqual(typeormUp(file('\t\tawait queryRunner.query("insert into a values ($1)", [1])')), {
			line: 3,
			what: "queryRunner.query(…)",
		})
		assert.deepEqual(typeormUp(file("\t\tawait seed(queryRunner)")), { line: 3, what: "queryRunner" })
		assert.deepEqual(typeormUp("class M { async up() { await this.x() } }"), {
			line: 1,
			what: "no query runner parameter",
		})
		assert.deepEqual(
			typeormUp('class M { up = async (qr) => { await qr.query("CREATE TABLE a (id int) -- a") } }'),
			{
				sql: "CREATE TABLE a (id int) -- a\n;\n",
			},
		)
		assert.deepEqual(typeormUp(file("\t\tawait queryRunner.query(`CREATE TABLE ${name} (id int)`)")), {
			line: 3,
			what: "queryRunner.query(…)",
		})
	})
})

describe("IMP-13 psql meta-commands", () => {
	it("IMP-13: `\\restrict` and `\\unrestrict` lines are statements of their own", () => {
		assert.deepEqual(
			splitStatements("\\restrict k\n\nSET a = 0;\ncreate table t (id int);\n\\unrestrict k\n", "postgres"),
			["\\restrict k", "SET a = 0;", "create table t (id int);", "\\unrestrict k"],
		)
	})
})

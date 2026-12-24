// RUN-41 (#351): the database injected by @InjectDbtyper offers `transaction`; the code that needs it gets `tx` passed
// explicitly, and dbtyper-nest adds no transaction decorator, interceptor or request-scoped transaction (RUN-Q10).
// Run: node --import tsx --test packages/dbtyper-nest/test/run-41-transactions-351.test.ts (needs no database).
import "reflect-metadata"

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { DatabaseSync } from "node:sqlite"

import { Module } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import { sqlMigrations, type Queryable } from "../../../src/index.ts"
import { nodeSqliteDriver } from "../../../src/sqlite/index.ts"

import * as nest from "../src/index.ts"
import { DbtyperModule, InjectDbtyper } from "../src/dbtyper.module.ts"

const raw = new DatabaseSync(":memory:")
raw.exec("create table users (id integer primary key, name text not null)")
const database = sqlMigrations({ driver: nodeSqliteDriver(raw) })
	.apply("create table users (id integer primary key, name text not null);")
	.database()

class UsersService {
	constructor(readonly db: typeof database) {}

	/** The handler: opens the transaction itself and passes `tx` on. */
	async signUp(names: string[], failAfter?: Error) {
		return this.db.transaction(async tx => {
			for (const name of names) await this.insert(tx, name)
			if (failAfter !== undefined) throw failAfter
			return names.length
		})
	}

	insert(q: Queryable<typeof database>, name: string) {
		return q.query("insert into users (name) values (:name) returning id;", { name })
	}

	names() {
		return this.db.query("select name from users order by id;")
	}
}

// `@InjectDbtyper("nest-postgres")` on the constructor parameter, applied by hand: the test runner (tsx, root tsconfig)
// does not enable experimental decorators, and esbuild rejects a parameter decorator then (#402; as RUN-46's test)
InjectDbtyper("nest-postgres")(UsersService, undefined, 0)

async function boot() {
	@Module({
		imports: [DbtyperModule.forRoot(database, "nest-postgres")],
		providers: [UsersService],
	})
	class Root {}
	return NestFactory.createApplicationContext(Root, { logger: false })
}

describe("RUN-41 transactions in a Nest service", () => {
	it("RUN-41: this.db.transaction(tx => …) in a service commits what the handler did", async () => {
		raw.exec("delete from users")
		const app = await boot()
		const service = app.get(UsersService)
		assert.equal(await service.signUp(["ann", "bob"]), 2)
		assert.deepEqual(
			(await service.names()).map(r => ({ ...r })),
			[{ name: "ann" }, { name: "bob" }],
		)
		await app.close()
	})
	it("RUN-41: a handler that throws inside the transaction leaves no row, and the error reaches the caller", async () => {
		raw.exec("delete from users")
		const app = await boot()
		const service = app.get(UsersService)
		const e = new Error("handler failed")
		await assert.rejects(service.signUp(["ann"], e), err => err === e)
		assert.deepEqual(
			(await service.names()).map(r => ({ ...r })),
			[],
		)
		await app.close()
	})
	it("RUN-41: dbtyper-nest exports no transaction decorator, interceptor or provider", () => {
		assert.deepEqual(
			Object.keys(nest).filter(name => /transaction|transactional/i.test(name)),
			[],
		)
	})
})

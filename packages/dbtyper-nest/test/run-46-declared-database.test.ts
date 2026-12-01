// RUN-46 (#222): a database built from a chain with a `declare` step is an ordinary DataBase: forRoot takes it, and a
// provider injected with @InjectDbtyper() types its queries by the declared schema. No new API in dbtyper-nest.
// Run: node --import tsx --test packages/dbtyper-nest/test/run-46-declared-database.test.ts (needs no database).
import "reflect-metadata"

import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { Module } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import { createDriver, sqlMigrations } from "../../../src/index.ts"
import type { PostgresDriver } from "../../../src/postgres/index.ts"

import { DbtyperModule, InjectDbtyper } from "../src/dbtyper.module.ts"

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
function assertType<_T extends true>() {}

const database = sqlMigrations({ driver: createDriver<PostgresDriver>({ query: async () => [{ id: 7 }] }) })
	.declare("create table users (id integer not null);")
	.database()

class Users {
	constructor(readonly db: typeof database) {}
	async ids() {
		const rows = await this.db.query("select id from users")
		assertType<Equal<typeof rows, Array<{ id: number }>>>()
		return rows
	}
}
// `@InjectDbtyper()` on the constructor parameter, applied by hand: the test runner does not enable decorators (see
// run-46-declared-database.test-d.ts for the decorator form)
InjectDbtyper()(Users, undefined, 0)

describe("RUN-46 declared database in Nest", () => {
	it("RUN-46: forRoot takes a database whose schema is declared; @InjectDbtyper types its queries", async () => {
		@Module({ providers: [Users] })
		class Feature {}
		@Module({ imports: [DbtyperModule.forRoot(database), Feature] })
		class Root {}
		const app = await NestFactory.createApplicationContext(Root, { logger: false })
		assert.deepEqual(await app.select(Feature).get(Users).ids(), [{ id: 7 }])
		await app.close()
	})
})

// RUN-19 Check (#453): in a NestJS test module using dbtyper-nest with a client the test creates, closing the Nest
// application leaves the client open (a query on it still succeeds), and the module never calls the client's `end`
// or `close`. Run: node --import tsx --test packages/dbtyper-nest/test/run-19-client-stays-open-453.test.ts (needs no server).
import "reflect-metadata"

import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { Module } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import BetterSqlite3 from "better-sqlite3"
import { sqlMigrations } from "../../../src/index.ts"
import { betterSqlite3Driver } from "../../../src/sqlite/index.ts"
import { DbtyperModule, InjectDbtyper } from "../src/dbtyper.module.ts"

describe("RUN-19 the client belongs to the user", () => {
	it("RUN-19: app.close() leaves the client open and the module never calls its end or close", async () => {
		const client = new BetterSqlite3(":memory:")
		client.exec(`create table t (id integer not null); insert into t values (1);`)
		const calls: string[] = []
		const realClose = client.close.bind(client)
		const spied = client as unknown as Record<string, unknown>
		spied.close = () => {
			calls.push("close")
			return realClose()
		}
		spied.end = () => {
			calls.push("end")
		}
		const CLIENT = "CLIENT"
		@Module({ providers: [{ provide: CLIENT, useValue: client }], exports: [CLIENT] })
		class ClientModule {}
		class Service {
			constructor(readonly db: unknown) {}
		}
		InjectDbtyper("nest-sqlite")(Service, undefined, 0)
		@Module({ providers: [Service] })
		class Feature {}
		@Module({
			imports: [
				ClientModule,
				DbtyperModule.forRootAsync({
					id: "nest-sqlite",
					imports: [ClientModule],
					inject: [CLIENT],
					useFactory: (c: InstanceType<typeof BetterSqlite3>) =>
						sqlMigrations({ driver: betterSqlite3Driver(c) })
							.apply(`create table t (id integer not null); insert into t values (1);`)
							.database(),
				}),
				Feature,
			],
		})
		class Root {}
		const app = await NestFactory.createApplicationContext(Root, { logger: false })
		assert.ok(app.select(Feature).get(Service).db)
		await app.close()
		assert.deepEqual(calls, [])
		assert.equal(client.open, true)
		assert.deepEqual(client.prepare("select id from t").all(), [{ id: 1 }])
		realClose()
	})
})

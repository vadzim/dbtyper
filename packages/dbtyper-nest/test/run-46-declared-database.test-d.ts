// RUN-46 (#222), type-level half (checked by `npm run typecheck -w dbtyper-nest`, which enables decorators): a provider
// with `constructor(@InjectDbtyper() readonly db: typeof database)` types its queries by the schema of a `declare` step.
import { Injectable } from "@nestjs/common"
import { createDriver, sqlMigrations } from "dbtyper"
import type { PostgresDriver } from "dbtyper/postgres"

import { DbtyperModule, InjectDbtyper } from "../src/dbtyper.module.ts"

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
function assertType<_T extends true>() {}

const database = sqlMigrations({ driver: createDriver<PostgresDriver>({ query: async () => [] }) })
	.declare("create table users (id integer not null);")
	.database()

DbtyperModule.forRoot(database)

@Injectable()
export class Users {
	constructor(@InjectDbtyper() readonly db: typeof database) {}
	async ids() {
		const rows = await this.db.query("select id from users")
		assertType<Equal<typeof rows, Array<{ id: number }>>>()
		return rows
	}
}

// Check ERR-16 (verification/errors.md): `select 1;; select ghost from users` -> `(statement 2, line 1, col 19)`; an empty
// statement is not counted (product/errors.md ERR-16).
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

export const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id integer not null, name text);`)
	.database()

expectType<
	CheckedSql<
		typeof pg,
		`select 1;; select ghost from users`
	> extends `error [dbtyper:2300]: ${string} (statement 2, line 1, col 19): ${string}`
		? true
		: false
>(toBe<true>())

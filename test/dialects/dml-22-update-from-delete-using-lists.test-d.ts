// DML-22: UPDATE … FROM and (PostgreSQL) DELETE … USING take a whole FROM list: comma items (SEL-43), joins, derived
// tables. PostgreSQL's RETURNING reads every item; SQLite's only the target (another item's column is 2307).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { PgRows } from "../test-utils/narrowing-rows.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const ddl = `create table users (id text not null, name text not null, email text);
	create table users_backup (id text not null, name text not null);
	create table posts (id text not null, user_id text not null, title text)`
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()

// Check DML-22, both dialects
const commaUpdate =
	`update users set email = p.title from posts p, users_backup b where p.user_id = users.id and b.id = users.id returning users.id, users.email;` as const
const _pg1 = await pg.query(commaUpdate)
expectType<typeof _pg1>(toBe<{ id: string; email: string | null }[]>())
const _lite1 = await lite.query(commaUpdate)
expectType<typeof _lite1>(toBe<{ id: string; email: string | null }[]>())
const derivedUpdate =
	`update users set name = coalesce(d.t, users.name) from (select user_id, max(title) as t from posts group by user_id) d where d.user_id = users.id;` as const
const _pg2 = await pg.query(derivedUpdate)
expectType<typeof _pg2>(toBe<[]>())
const _lite2 = await lite.query(derivedUpdate)
expectType<typeof _lite2>(toBe<[]>())

// PostgreSQL: RETURNING reads the other items; DELETE … USING takes a FROM list
const _pg3 = await pg.query(
	`update users set email = p.title from posts p where p.user_id = users.id returning users.id, p.title, users.email;`,
)
expectType<typeof _pg3>(toBe<{ id: string; title: string | null; email: string | null }[]>())
const _pg4 = await pg.query(
	`delete from users using (select user_id from posts where title is null) d where d.user_id = users.id returning users.id, d.user_id;`,
)
expectType<typeof _pg4>(toBe<{ id: string; user_id: string }[]>())
const _pg5 = await pg.query(
	`delete from users using posts p, users_backup b where p.user_id = users.id and b.id = users.id;`,
)
expectType<typeof _pg5>(toBe<[]>())
const _pg6 = await pg.query(
	`delete from users using posts p join users_backup b on b.id = p.user_id where p.user_id = users.id returning b.name;`,
)
expectType<typeof _pg6>(toBe<{ name: string }[]>())
expectType<GetQueryError<typeof pg, `delete from users using (select ghost from posts) d;`>>(
	toBe<DbtyperError<2300, "Unknown column ghost in SELECT list">>(),
)
expectType<GetQueryError<typeof pg, `delete from users using posts, ghost;`>>(
	toBe<DbtyperError<2200, "Unknown table ghost in DELETE USING">>(),
)

// SQLite: RETURNING sees the target only; DELETE … USING stays 1900
expectType<
	GetQueryError<
		typeof lite,
		`update users set email = p.title from posts p where p.user_id = users.id returning p.title;`
	>
>(toBe<DbtyperError<2307, "Unknown qualified column p.title">>())
expectType<Code<GetQueryError<typeof lite, `delete from users using posts where posts.user_id = users.id;`>>>(
	toBe<1900>(),
)

// CORE-29 on PostgreSQL: the WHERE that links a FROM item to the target narrows it in RETURNING (the SQLite half of
// that Check is skipped, see core-29-update-from-returning-sqlite.test-d.skip.ts)
expectType<PgRows<`update users set name = 'x' from posts where posts.title = users.email returning posts.title`>>(
	toBe<{ title: string }[]>(),
)

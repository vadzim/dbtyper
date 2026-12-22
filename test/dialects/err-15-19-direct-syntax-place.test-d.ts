// #387 (rest of #382): ERR-14, ERR-19 for syntax errors (1000-1899) that a parser branch returns directly, without a
// `SkipFailed*` recovery: they point at the token the parser stopped at, an empty marker at the end of the text, not
// at the statement's first word; ERR-15: a column counts UTF-16 units, so a character outside the BMP is two.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import type { SqlMigrations } from "../../src/core/sql-migrations.ts"
import type { CheckSqlValid } from "../../src/core/sql-query-types.ts"
import type { ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
export const pgChain = sqlMigrations({ driver: mockDriver })

type ApplyText<D, S extends string> =
	D extends SqlMigrations<infer Db, infer Config>
		? CheckSqlValid<ParamsDriverConfig<Config, null, false>, Db, S, null>
		: never

// ERR-19, ERR-14: the statement loop places a direct-return error at the stream it came back with (PlacedAtStop)
expectType<CheckedSql<typeof pg, `select id from users group id`>>(
	toBe<"error [dbtyper:1107]: Expected BY after GROUP (line 1, col 28): …id from users group ▶id◀">(),
)
expectType<CheckedSql<typeof lite, `select id from users group id`>>(
	toBe<"error [dbtyper:1107]: Expected BY after GROUP (line 1, col 28): …id from users group ▶id◀">(),
)
expectType<CheckedSql<typeof pg, `update users set id`>>(
	toBe<"error [dbtyper:1304]: Expected `=` after column in UPDATE SET (line 1, col 20): update users set id ▶◀">(),
)
expectType<CheckedSql<typeof pg, `delete from`>>(
	toBe<"error [dbtyper:1120]: Expected table name in DELETE FROM (line 1, col 12): delete from ▶◀">(),
)
expectType<ApplyText<typeof pgChain, `drop table if x`>>(
	toBe<"error [dbtyper:1702]: Expected `exists` after `IF` in DROP TABLE (line 1, col 15): drop table if ▶x◀">(),
)
expectType<ApplyText<typeof pgChain, `create table t (id integer not 1)`>>(
	toBe<"error [dbtyper:1510]: Expected NULL after NOT (line 1, col 32): …table t (id integer not ▶1◀)">(),
)
expectType<CheckedSql<typeof pg, `select count(*) over (partition id) from users`>>(
	toBe<"error [dbtyper:1110]: Expected BY after PARTITION (line 1, col 33): …over (partition ▶id◀) from users">(),
)
// ERR-16 with ERR-19: in a later statement, at the end of the text
expectType<CheckedSql<typeof pg, `select id from users; select`>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: end of text (statement 2, line 1, col 29): select ▶◀">(),
)

// ERR-14: branches that return the stream past the token they report place the error themselves
expectType<CheckedSql<typeof pg, `select from where`>>(
	toBe<"error [dbtyper:1121]: Expected table name or `(` in FROM (line 1, col 13): select from ▶where◀">(),
)
expectType<CheckedSql<typeof lite, `update users u set id = 1`>>(
	toBe<"error [dbtyper:1309]: On SQLite the alias of the target table of UPDATE needs AS: write AS u (line 1, col 14): update users ▶u◀ set id = 1">(),
)
expectType<CheckedSql<typeof pg, `insert into users u (id) values (1)`>>(
	toBe<"error [dbtyper:1205]: Expected `(` (column list) after table in INSERT (line 1, col 19): insert into users ▶u◀ (id) values (1)">(),
)
expectType<CheckedSql<typeof pg, `insert into users (id) 1`>>(
	toBe<"error [dbtyper:1209]: Expected VALUES or SELECT after column list in INSERT (line 1, col 24): insert into users (id) ▶1◀">(),
)
expectType<ApplyText<typeof pgChain, `create table t (id integer) x`>>(
	toBe<"error [dbtyper:1105]: Expected semicolon after CREATE TABLE (line 1, col 29): …table t (id integer) ▶x◀">(),
)

// ERR-19: the end of the text is named in the message, not an empty word (1007)
expectType<CheckedSql<typeof pg, `select id from users where id = 1 +`>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: end of text (line 1, col 36): …users where id = 1 + ▶◀">(),
)
expectType<ApplyText<typeof pgChain, `create table t (id integer) partition`>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: end of text (line 1, col 38): …t (id integer) partition ▶◀">(),
)

// ERR-15: a character outside the BMP is two columns (UTF-16 units), on TypeScript 6 and 7
type NoFrom =
	"error [dbtyper:1106]: Expected FROM after SELECT list, or the list holds a form dbtyper does not support (for example substring(x from 'a'), an array slice a[1:2])"
expectType<CheckedSql<typeof pg, `select '😀' frm users`>>(
	toBe<`${NoFrom} (line 1, col 17): select '😀' frm ▶users◀`>(),
)
expectType<CheckedSql<typeof lite, `select '😀😀' frm users`>>(
	toBe<`${NoFrom} (line 1, col 19): select '😀😀' frm ▶users◀`>(),
)
expectType<
	CheckedSql<typeof pg, `select '😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀abcdefghijklmnopqrstuvwxyz😀' frm users`>
>(toBe<`${NoFrom} (line 1, col 79): …frm ▶users◀`>())
expectType<CheckedSql<typeof pg, `select 'é' || ghost from users`>>(
	toBe<"error [dbtyper:2300]: Unknown column ghost in SELECT list (line 1, col 15): select 'é' || ▶ghost◀ from users">(),
)
expectType<CheckedSql<typeof pg, `select '👍🏽' || ghost from users`>>(
	toBe<"error [dbtyper:2300]: Unknown column ghost in SELECT list (line 1, col 18): select '👍🏽' || ▶ghost◀ from users">(),
)

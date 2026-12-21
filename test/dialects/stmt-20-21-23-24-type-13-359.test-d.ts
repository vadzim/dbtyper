// #359 Checks STMT-20, STMT-21, STMT-23, STMT-24, TYPE-13 (verification/statements.md, types.md).
import {
	sqlMigrations,
	type GetApplyError,
	type GetQueryError,
	type GetStreamError,
} from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table users (id integer not null, name text);`
const pgMig = sqlMigrations({ driver: mockDriver }).apply(ddl)
const liteMig = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl)
const pg = pgMig.database()
const lite = liteMig.database()
type Hint = "If this is SQL dbtyper does not know, run it with queryUntyped or streamUntyped"

// Check STMT-20: stream of a skipped statement is 3501 (the "; dbtyper does not type <KEYWORD>, use streamUntyped" suffix is in the skip file)
type Is3501<E> = E extends DbtyperError<3501, `stream() requires a row-returning statement${string}`> ? true : false
expectType<Is3501<GetStreamError<typeof lite, "pragma table_info(users)">>>(toBe<true>())
expectType<Is3501<GetStreamError<typeof pg, "explain select 1">>>(toBe<true>())
// Check STMT-20: streamUntyped takes it
lite.streamUntyped("pragma table_info(users)")

// Check STMT-21: the word after CREATE / ALTER / DROP
type Both<S extends string> = [GetQueryError<typeof pg, S>, GetQueryError<typeof lite, S>]
expectType<Both<"create tabel t (a int)">>(
	toBe<
		[
			DbtyperError<1933, `Unknown statement CREATE tabel; did you mean CREATE TABLE? ${Hint}`>,
			DbtyperError<1933, `Unknown statement CREATE tabel; did you mean CREATE TABLE? ${Hint}`>,
		]
	>(),
)
expectType<Both<"create zzzz t (a int)">>(
	toBe<
		[
			DbtyperError<1936, `Unknown statement CREATE zzzz. ${Hint}`>,
			DbtyperError<1936, `Unknown statement CREATE zzzz. ${Hint}`>,
		]
	>(),
)
type Is1934<E> = E extends DbtyperError<1934, string> ? true : false
expectType<[Is1934<Both<"create;">[0]>, Is1934<Both<"create;">[1]>]>(toBe<[true, true]>())
const _paren = await pg.query("(select id from users)")
expectType<typeof _paren>(toBe<{ id: number }[]>())
type Code<E> = E extends DbtyperError<infer C, string> ? C : E
expectType<Code<GetApplyError<typeof pgMig, "create temp table t (a int)">>>(toBe<1935>())
expectType<Code<GetApplyError<typeof pgMig, "alter view v rename to w">>>(toBe<1935>())
expectType<Code<GetApplyError<typeof pgMig, "alter schema s rename to s2">>>(toBe<1935>())
expectType<Code<GetApplyError<typeof pgMig, "alter materialized view v rename to w">>>(toBe<1935>())
expectType<GetApplyError<typeof pgMig, "create index i on users (id)">>(toBe<null>())

// Check STMT-23: an unclosed block comment is 1011
type Unclosed = DbtyperError<1011, "Unclosed block comment: `/*` has no matching `*/`">
expectType<Both<"select 1 /* oops">>(toBe<[Unclosed, Unclosed]>())
expectType<GetQueryError<typeof pg, "select 1 /* a /* b */">>(toBe<Unclosed>())
expectType<GetQueryError<typeof lite, "select 1 /* a /* b */">>(toBe<null>())

// Check STMT-24: a form feed is whitespace
const _pgFf = await pg.query("select\f1 as x")
expectType<typeof _pgFf>(toBe<{ x: number }[]>())
const _liteFf = await lite.query("select\f1 as x")
expectType<typeof _liteFf>(toBe<{ x: number }[]>())

// Check TYPE-13: malformed CREATE / ALTER / DROP TYPE
type EnumA = `create type status as enum ('a');`
type Type13<S extends string> = GetApplyError<typeof pgMig, `${EnumA} ${S}`>
expectType<Code<Type13<"alter type status rename value 'a' 'b';">>>(toBe<4003>())
expectType<Code<Type13<"alter type status rename value 'z' to 'b';">>>(toBe<3307>())
expectType<Type13<"drop domain status;">>(toBe<DbtyperError<3308, "Type is not a domain; use DROP TYPE">>())
expectType<Code<GetApplyError<typeof pgMig, "create type status enum ('a');">>>(toBe<4103>())
expectType<Code<GetApplyError<typeof pgMig, "create type as enum ('a');">>>(toBe<4101>())
expectType<Code<Type13<"alter type status add 'x';">>>(toBe<1814>())

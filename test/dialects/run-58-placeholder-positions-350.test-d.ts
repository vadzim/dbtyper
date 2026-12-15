// #350, RUN-58: where the schema placeholder "$schema" is a schema name (no error) and where it names something else (2223).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const base = sqlMigrations({ driver: mockDriver })
const _db = base.apply(`create schema "$schema"; create table "$schema".t (id integer not null)`).database()

// RUN-58: schema positions
expectType<GetApplyError<typeof base, `set search_path to "$schema", public`>>(toBe<null>())
expectType<GetApplyError<typeof base, `create schema "$schema"; drop schema if exists "$schema" cascade`>>(toBe<null>())
expectType<GetQueryError<typeof _db, `select "$schema".t.id from "$schema".t`>>(toBe<null>())
expectType<GetQueryError<typeof _db, `select id from "$schema"."t"`>>(toBe<null>())

// RUN-58: anything else
expectType<Code<GetQueryError<typeof _db, `select x.id from "$schema".t as "$schema"`>>>(toBe<2223>())
expectType<Code<GetQueryError<typeof _db, `with "$schema" as (select 1 as x) select x from "$schema"`>>>(toBe<2223>())
expectType<Code<GetApplyError<typeof base, `create type "$schema" as enum ('a')`>>>(toBe<2223>())
expectType<Code<GetApplyError<typeof base, `create table if not exists "$schema" (id integer)`>>>(toBe<2223>())
expectType<Code<GetApplyError<typeof base, `create view "$schema" as select 1 as x`>>>(toBe<2223>())

// RUN-58: a placeholder in a string or a comment is no token
expectType<GetQueryError<typeof _db, `select '"$schema"' as s, id from "$schema".t -- "$schema"`>>(toBe<null>())

// #355: every name of a DROP SCHEMA list is a schema position: not 2223 (the DROP SCHEMA parser itself takes one name, so
// the list is the separate 1105 until it parses lists); a name that follows no comma is still 2223
expectType<Code<GetApplyError<typeof base, `drop schema x, "$schema"`>>>(toBe<1105>())
expectType<Code<GetApplyError<typeof base, `drop schema if exists "$schema", x, "$schema" cascade`>>>(toBe<1105>())
expectType<Code<GetApplyError<typeof base, `drop schema x; create table "$schema" (id integer)`>>>(toBe<2223>())
expectType<Code<GetApplyError<typeof base, `drop schema x cascade, "$schema"`>>>(toBe<2223>())

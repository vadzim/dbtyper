// #389 (ERR-14, ERR-Q10 A, sub-issue of #362): the name errors of DDL, ON CONFLICT, INDEXED BY, parameters and JSON
// keys point at the name the message names, as written. The Check lines themselves are in
// err-13-14-15-16-20-place-checks.test-d.ts; these are the implementer's own cases.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { jsonType } from "../../src/core/sql-database.ts"
import type { SqlMigrations } from "../../src/core/sql-migrations.ts"
import type { CheckSqlValid } from "../../src/core/sql-query-types.ts"
import type { ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text, settings jsonb);`
export const pgChain = sqlMigrations({
	driver: mockDriver,
	jsonTypes: { "users.settings": jsonType<{ theme: string }>() },
}).apply(schema)
export const pg = pgChain.database()
export const liteChain = sqlMigrations({ driver: sqliteDriver }).apply(
	`create table users (id integer not null, name text); create index ux on users (name);`,
)
export const lite = liteChain.database()

/** The error text `apply(S)` reports on chain `D` (the same check `apply` runs), or `S` when it is valid. */
type ApplyText<D, S extends string> =
	D extends SqlMigrations<infer Db, infer Config>
		? CheckSqlValid<ParamsDriverConfig<Config, null, false>, Db, S, null>
		: never

/** `true` when error text `T` has the code `C`, the place `P` and the excerpt `X`. */
type At<
	T,
	C extends number,
	P extends string,
	X extends string,
> = T extends `error [dbtyper:${C}]: ${string} (${P}): ${X}` ? true : false

// ERR-14: CREATE VIEW schema (2214)
expectType<
	At<
		ApplyText<typeof pgChain, `create view nope.v as select 1`>,
		2214,
		"line 1, col 13",
		"create view ▶nope◀.v as select 1"
	>
>(toBe<true>())

// ERR-14: REFERENCES table, schema, column (2200, 2214, 2300); the target as written, qualifier kept
expectType<
	At<
		ApplyText<typeof pgChain, `create table t (id int references ghost(id))`>,
		2200,
		"line 1, col 35",
		"…t (id int references ▶ghost◀(id))"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof pgChain, `create table t (id int references public.ghost(id) on delete cascade)`>,
		2200,
		"line 1, col 35",
		"…t (id int references ▶public.ghost◀(id) on delete cascade)"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof pgChain, `create table t (id int references nope.users(id))`>,
		2214,
		"line 1, col 35",
		"…t (id int references ▶nope.users◀(id))"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof pgChain, `create table t (id int references users(id, ghost))`>,
		2300,
		"line 1, col 45",
		"…references users(id, ▶ghost◀))"
	>
>(toBe<true>())

// ERR-14: table constraints and ALTER TABLE ADD CONSTRAINT (2300), at the listed name
expectType<
	At<
		ApplyText<typeof pgChain, `create table t (id int, unique (id, ghost))`>,
		2300,
		"line 1, col 37",
		"…t (id int, unique (id, ▶ghost◀))"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof pgChain, `create table t (id int, primary key (ghost))`>,
		2300,
		"line 1, col 38",
		"…t (id int, primary key (▶ghost◀))"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof pgChain, `alter table users add constraint c unique (ghost)`>,
		2300,
		"line 1, col 44",
		"…constraint c unique (▶ghost◀)"
	>
>(toBe<true>())

// ERR-14: PARTITION BY, PARTITION OF, ALTER TABLE ATTACH PARTITION (2300, 2200)
expectType<
	At<
		ApplyText<typeof pgChain, `create table t (id int) partition by range (ghost)`>,
		2300,
		"line 1, col 45",
		"…partition by range (▶ghost◀)"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof pgChain, `create table t partition of ghost for values in (1)`>,
		2200,
		"line 1, col 29",
		"…table t partition of ▶ghost◀ for values in (1)"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof pgChain, `alter table users attach partition ghost for values in (1)`>,
		2200,
		"line 1, col 36",
		"…users attach partition ▶ghost◀ for values in (1)"
	>
>(toBe<true>())

// ERR-14: CREATE INDEX table (2200; SQLite tracks indexes, SQLT-74), in the second statement of a script
expectType<
	At<
		ApplyText<typeof liteChain, `create table a (id int);\ncreate index i on ghost (id)`>,
		2200,
		"statement 2, line 2, col 19",
		"create index i on ▶ghost◀ (id)"
	>
>(toBe<true>())

// ERR-14: FOR UPDATE OF (2200), ON CONFLICT column and constraint (2300, 2220), INDEXED BY (2221)
expectType<
	At<
		CheckedSql<typeof pg, `select id from users for update of ghost`>,
		2200,
		"line 1, col 36",
		"…users for update of ▶ghost◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `insert into users (id) values (1) on conflict (ghost) do nothing`>,
		2300,
		"line 1, col 48",
		"…values (1) on conflict (▶ghost◀) do nothing"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `insert into users (id) values (1) on conflict on constraint ghost do nothing`>,
		2220,
		"line 1, col 61",
		"…conflict on constraint ▶ghost◀ do nothing"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof lite, `select id from users u indexed by ghost where id = 1`>,
		2221,
		"line 1, col 35",
		"…from users u indexed by ▶ghost◀ where id = 1"
	>
>(toBe<true>())

// ERR-14: a query parameter the values do not have (2400) or a position past them (2404), at the parameter
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id = :ghost`, { id: 1 }>,
		2400,
		"line 1, col 33",
		"…from users where id = ▶:ghost◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select :ghost as x from users`, { id: 1 }>,
		2400,
		"line 1, col 8",
		"select ▶:ghost◀ as x from users"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id = $2`, [1]>,
		2404,
		"line 1, col 33",
		"…from users where id = ▶$2◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof lite, `select id from users where id = ? and id = ?`, [1]>,
		2404,
		"line 1, col 44",
		"…where id = ? and id = ▶?◀"
	>
>(toBe<true>())

// ERR-14: any error of a query with values has its place (the run that typed the parameters found it)
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where ghost = :id`, { id: 1 }>,
		2300,
		"line 1, col 28",
		"…id from users where ▶ghost◀ = :id"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users wher id = :id`, { id: 1 }>,
		1007, // ERR-23: the misspelled `wher` is the error, not STMT-9's 1105
		"line 1, col 22",
		"select id from users ▶wher◀ id = :id"
	>
>(toBe<true>())
// ERR-19: a value of the wrong type still has no place
expectType<
	CheckedSql<typeof pg, `select id from users where id = :id`, { id: "x" }> extends `${string}(line ${string}`
		? true
		: false
>(toBe<false>())

// ERR-14: an unknown JSON key (2309), at the key
expectType<
	At<
		CheckedSql<typeof pg, `select settings->'thme' as x from users`>,
		2309,
		"line 1, col 18",
		"select settings->▶'thme'◀ as x from users"
	>
>(toBe<true>())

// `schema.table.*` of no FROM item is 2200 naming it, at it (it was 1105 at the first letter)
expectType<
	At<
		CheckedSql<typeof pg, `select id, public.ghost.* from users`>,
		2200,
		"line 1, col 12",
		"select id, ▶public.ghost.*◀ from users"
	>
>(toBe<true>())
expectType<CheckedSql<typeof pg, `select public.users.* from users`>>(toBe<`select public.users.* from users`>())

// a listed name is found as a whole word: `nam` is not the start of `name`
expectType<
	At<
		ApplyText<typeof pgChain, `create table t (name int, unique (name, nam))`>,
		2300,
		"line 1, col 41",
		"…int, unique (name, ▶nam◀))"
	>
>(toBe<true>())

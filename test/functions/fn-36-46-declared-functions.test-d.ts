// FN-36…FN-46: the Checks of user-declared functions (the `functions` map; verification/functions.md, spec branch
// design/user-functions ab9a0c3). PostgreSQL chain unless a Check names SQLite.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { FunctionMapError } from "../../src/core/sql-functions.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteBigintDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const users = `create table users (id integer not null, name text not null, email text);`

const chain = sqlMigrations({
	driver: mockDriver,
	functions: {
		slugify: { args: ["text"], returns: "text" },
		score: { args: ["integer"], returns: "bigint", nullable: false },
		maybe: { args: ["text"], returns: "text", nullable: true },
		join_all: { args: ["text"], variadic: "text", returns: "text" },
		fmt: [
			{ args: ["text"], returns: "text" },
			{ args: ["text", "integer"], returns: "text" },
		],
		my_sum: { args: ["integer"], returns: "bigint", kind: "aggregate" },
		user_tags: { args: ["integer"], returns: { table: { tag: "text not null", weight: "integer" } } },
		ids_of: { args: ["text"], returns: { setof: "integer" } },
		rk: { args: [], returns: "bigint", kind: "window" },
		pick: { args: [], returns: "priority" },
	},
}).apply(`create type priority as enum ('low', 'high'); ${users}`)
const db = chain.database()

// FN-36: a query and a view of a later migration call the declared function
const _fn36 = await db.query(`select slugify(name) as s from users`)
expectType<typeof _fn36>(toBe<{ s: string }[]>())
const _fn36view = await chain
	.apply(`create view v as select slugify(name) as s from users`)
	.database()
	.query(`select s from v`)
expectType<typeof _fn36view>(toBe<{ s: string }[]>())
// FN-36: the same map on a SQLite chain
const sqliteDb = sqlMigrations({ driver: sqliteDriver, functions: { slugify: { args: ["text"], returns: "text" } } })
	.apply(users)
	.database()
const _fn36sqlite = await sqliteDb.query(`select slugify(name) as s from users`)
expectType<typeof _fn36sqlite>(toBe<{ s: string }[]>())

// FN-37: the result goes through the driver's type map
const _fn37 = await db.query(`select score(id) as n from users`)
expectType<typeof _fn37>(toBe<{ n: string }[]>())
const bigDb = sqlMigrations({
	driver: sqliteBigintDriver,
	functions: { score: { args: ["integer"], returns: "integer", nullable: false } },
})
	.apply(users)
	.database()
const _fn37big = await bigDb.query(`select score(id) as n from users`)
expectType<typeof _fn37big>(toBe<{ n: bigint }[]>())
const _fn37enum = await db.query(`select pick() as p`)
expectType<typeof _fn37enum>(toBe<{ p: "low" | "high" }[]>())

// FN-38: argument count and types
const q38a = `select slugify(name, name) from users` as const
// @ts-expect-error
await db.query(q38a)
expectType<GetQueryError<typeof db, typeof q38a>>(
	toBe<DbtyperError<3621, "Function slugify takes 1 argument, got 2">>(),
)
const q38b = `select join_all() from users` as const
// @ts-expect-error
await db.query(q38b)
expectType<GetQueryError<typeof db, typeof q38b>>(
	toBe<DbtyperError<3621, "Function join_all takes at least 1 argument, got 0">>(),
)
const _fn38 = await db.query(`select join_all(name, email, 'x') as j from users`)
expectType<typeof _fn38>(toBe<{ j: string | null }[]>())
const q38c = `select slugify(id) from users` as const
// @ts-expect-error
await db.query(q38c)
expectType<GetQueryError<typeof db, typeof q38c>>(
	toBe<DbtyperError<3622, "Argument 1 of slugify must be text, got integer">>(),
)
const _fn38null = await db.query(`select slugify(null) as s from users`)
expectType<typeof _fn38null>(toBe<{ s: string | null }[]>())
// @ts-expect-error FN-38: `:x` is a string (CORE-6), so a number is the 2509 value error
await db.query(`select slugify(:x) as s`, { x: 1 })
const _fn38param = await db.query(`select slugify(:x) as s`, { x: "a" })
expectType<typeof _fn38param>(toBe<{ s: string }[]>())

// FN-39: nullability
const _fn39 = await db.query(
	`select slugify(name) as a, slugify(email) as b, score(id) as c, maybe(name) as d from users`,
)
expectType<typeof _fn39>(toBe<{ a: string; b: string | null; c: string; d: string | null }[]>())
const _fn39agg = await db.query(`select my_sum(id) as s from users`)
expectType<typeof _fn39agg>(toBe<{ s: string | null }[]>())

// FN-40: overloads
const _fn40 = await db.query(`select fmt(name) as a, fmt(name, id) as b from users`)
expectType<typeof _fn40>(toBe<{ a: string; b: string }[]>())
const q40a = `select fmt(name, id, id) from users` as const
// @ts-expect-error
await db.query(q40a)
expectType<GetQueryError<typeof db, typeof q40a>>(
	toBe<DbtyperError<3621, "Function fmt takes 1 or 2 arguments, got 3">>(),
)
const q40b = `select fmt(name, name) from users` as const
// @ts-expect-error
await db.query(q40b)
expectType<GetQueryError<typeof db, typeof q40b>>(
	toBe<DbtyperError<3622, "Argument 2 of fmt must be integer, got text">>(),
)

// FN-41: a declared aggregate groups; a declared window function needs OVER
const q41 = `select name, my_sum(id) as s from users` as const
// @ts-expect-error
await db.query(q41)
expectType<GetQueryError<typeof db, typeof q41>["__sql_parser_error_code__"]>(toBe<3403>())
const _fn41 = await db.query(`select name, my_sum(id) as s from users group by name`)
expectType<typeof _fn41>(toBe<{ name: string; s: string | null }[]>())
const _fn41over = await db.query(`select my_sum(id) over (order by id) as s from users`)
expectType<typeof _fn41over>(toBe<{ s: string | null }[]>())
const q41w = `select rk() from users` as const
// @ts-expect-error
await db.query(q41w)
expectType<GetQueryError<typeof db, typeof q41w>["__sql_parser_error_code__"]>(toBe<3620>())

// FN-42: table functions
const _fn42 = await db.query(`select t.tag, t.weight from users u join user_tags(u.id) as t on true`)
expectType<typeof _fn42>(toBe<{ tag: string; weight: number | null }[]>())
const _fn42star = await db.query(`select * from user_tags(:id)`, { id: 1 })
expectType<typeof _fn42star>(toBe<{ tag: string; weight: number | null }[]>())
// @ts-expect-error FN-42: `:id` is a number
await db.query(`select * from user_tags(:id)`, { id: "1" })
const _fn42left = await db.query(`select u.id, t.tag from users u left join user_tags(u.id) t on true`)
expectType<typeof _fn42left>(toBe<{ id: number; tag: string | null }[]>())
const q42 = `select user_tags(1)` as const
// @ts-expect-error
await db.query(q42)
expectType<GetQueryError<typeof db, typeof q42>>(
	toBe<DbtyperError<3623, "user_tags returns a table; use it in FROM">>(),
)

// FN-43: set-returning functions
const _fn43 = await db.query(`select x from ids_of('a') as x`)
expectType<typeof _fn43>(toBe<{ x: number }[]>())
const _fn43star = await db.query(`select * from ids_of(:k)`, { k: "a" })
expectType<typeof _fn43star>(toBe<{ ids_of: number }[]>())
// @ts-expect-error FN-43: `:k` is a string
await db.query(`select * from ids_of(:k)`, { k: 1 })
const _fn43list = await db.query(`select ids_of(name) as i from users`)
expectType<typeof _fn43list>(toBe<{ i: number }[]>())

// FN-44: wrong declarations
sqlMigrations({
	driver: mockDriver,
	// @ts-expect-error FN-44: 3624
	functions: { lower: { args: ["text"], returns: "text" } },
})
type Err3624 = DbtyperError<3624, "lower is a built-in PostgreSQL function; a declaration cannot replace it">
expectType<FunctionMapError<{ lower: { args: ["text"]; returns: "text" } }, "postgres">>(toBe<Err3624>())
sqlMigrations({
	driver: sqliteDriver,
	// @ts-expect-error FN-44: 3624 on SQLite names SQLite
	functions: { lower: { args: ["text"], returns: "text" } },
})
sqlMigrations({
	driver: mockDriver,
	// @ts-expect-error FN-44: 3626
	functions: {
		f: [
			{ args: ["text"], returns: "text" },
			{ args: ["text", "text"], returns: { setof: "text" } },
		],
	},
})
type F3626 = {
	f: [{ args: ["text"]; returns: "text" }, { args: ["text", "text"]; returns: { setof: "text" } }]
}
expectType<FunctionMapError<F3626, "postgres">>(
	toBe<DbtyperError<3626, "Overloads of f must have the same kind and result form">>(),
)
expectType<FunctionMapError<{ lower: { args: ["text"]; returns: "text" } }, "sqlite">>(
	toBe<DbtyperError<3624, "lower is a built-in SQLite function; a declaration cannot replace it">>(),
)
const ghost = sqlMigrations({ driver: mockDriver, functions: { f: { args: ["ghost_type"], returns: "text" } } }).apply(
	users,
)
const q44 = `select f(name) from users` as const
// @ts-expect-error
await ghost.database().query(q44)
expectType<GetQueryError<ReturnType<typeof ghost.database>, typeof q44>>(
	toBe<DbtyperError<3625, "Unknown type ghost_type in the declaration of f">>(),
)
const _q44apply = `create view g as select f(name) as x from users` as const
expectType<GetApplyError<typeof ghost, typeof _q44apply>["__sql_parser_error_code__"]>(toBe<3625>())

// FN-45: names match case-insensitively; qualified calls stay 3617; an empty map changes nothing
const _fn45 = await db.query(`select SLUGIFY(name) as s from users`)
expectType<typeof _fn45>(toBe<{ s: string }[]>())
const q45a = `select public.slugify(name) from users` as const
// @ts-expect-error
await db.query(q45a)
expectType<GetQueryError<typeof db, typeof q45a>["__sql_parser_error_code__"]>(toBe<3617>())
const empty = sqlMigrations({ driver: mockDriver, functions: {} }).apply(users).database()
const q45b = `select slugify(name) from users` as const
// @ts-expect-error
await empty.query(q45b)
expectType<GetQueryError<typeof empty, typeof q45b>>(toBe<DbtyperError<3619, "Unknown function: slugify">>())

// FN-46: REGEXP on SQLite through a declared regexp
const reDb = sqlMigrations({
	driver: sqliteDriver,
	functions: { regexp: { args: ["text", "text"], returns: "integer" } },
})
	.apply(users)
	.database()
const _fn46 = await reDb.query(`select name regexp '^a' as m, name not regexp '^a' as n from users`)
expectType<typeof _fn46>(toBe<{ m: number; n: number }[]>())
const _fn46where = await reDb.query(`select id from users where email regexp 'x'`)
expectType<typeof _fn46where>(toBe<{ id: number }[]>())
const plainSqlite = sqlMigrations({ driver: sqliteDriver }).apply(users).database()
const q46 = `select name regexp '^a' as m from users` as const
// @ts-expect-error
await plainSqlite.query(q46)
expectType<GetQueryError<typeof plainSqlite, typeof q46>["__sql_parser_error_code__"]>(toBe<1917>())

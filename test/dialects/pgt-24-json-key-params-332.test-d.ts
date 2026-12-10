// #332 (PGT-24, PGT-Q15): a parameter as the key operand of `->`, `->>`, `#>`, `#>>`, `?`, `?|`, `?&` is typed as
// PostgreSQL resolves it: text; text[] for `?|`, `?&`, `#>`, `#>>`. No cast needed (was 2405).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create table t (id int primary key, data jsonb not null, js json not null);`)
	.database()

// Check PGT-24: `t (data jsonb not null)`; `select data ->> $1 as v from t where data ? $2` → params
// `[string, string]`, row `{ v: string | null }`
expectType<QueryParamTypes<typeof db, `select data ->> $1 as v from t where data ? $2`, ["a", "b"]>>(
	toBe<[string, string]>(),
)
const _r1 = await db.query(`select data ->> $1 as v from t where data ? $2`, ["k", "k"])
expectType<typeof _r1>(toBe<{ v: string | null }[]>())

// PGT-24: `->` on json and jsonb, a named parameter
expectType<QueryParamTypes<typeof db, `select data -> :k as a, js -> :k as b from t`, { k: "x" }>>(
	toBe<{ k: string }>(),
)
const _r2 = await db.query(`select data -> :k as a from t`, { k: "x" })
expectType<null extends (typeof _r2)[number]["a"] ? true : false>(toBe<true>())

// PGT-24: text[] for `#>`, `#>>`, `?|`, `?&`
expectType<
	QueryParamTypes<
		typeof db,
		`select data #> $1 as a, data #>> $2 as b from t where data ?| $3 and data ?& $4`,
		[[], [], [], []]
	>
>(toBe<[readonly string[], readonly string[], readonly string[], readonly string[]]>())

// PGT-24: an integer key on an array is still accepted (a literal or a typed parameter)
expectType<GetQueryError<typeof db, `select data -> 0 as a, data ->> cast($1 as int) as b from t`, [1]>>(toBe<null>())

// PGT-Q15: the trial's shape, a text key and a comparison with a second parameter (`value ->> $2 = $3`)
expectType<QueryParamTypes<typeof db, `select id from t where data ->> $1 = $2`, ["k", "v"]>>(toBe<[string, string]>())
// PGT-24: one parameter as the key of `->>` and `?` is text in both places
expectType<QueryParamTypes<typeof db, `select data ->> $1 as v from t where data ? $1`, ["k"]>>(toBe<[string]>())

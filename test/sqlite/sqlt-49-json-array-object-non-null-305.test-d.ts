// #305, SQLT-49: SQLite `json_array(…)` and `json_object(…)` never return NULL (`json_array(null)` is '[null]',
// `json_object('a', null)` is '{"a":null}'), so they are non-null whatever their arguments; the other json functions
// keep their nullability. With typed JSON text (JSON-13) the results are `JsonText<…>` of the built value.
import { sqlMigrations, type JsonText } from "../../src/core/sql-database.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table t (id integer primary key, name text not null, nick text, age integer, score real not null);`)
	.database()

// SQLT-49 Check
const _check = await db.query(
	`select json_array(1, 2) as a, json_object('a', name) as b, json_array_length(nick) as c, json_valid(name) as d, json_extract(nick, '$.a') as e, json_type(name) as f from t`,
)
expectType<typeof _check>(
	toBe<
		{
			a: JsonText<readonly [number, number]>
			b: JsonText<{ a: string }>
			c: number | null
			d: number
			e: string | number | Uint8Array | null
			f: string
		}[]
	>(),
)
// SQLT-49: nullable arguments do not make them nullable
const _nullable = await db.query(
	`select json_array(nick) as a, json_array(nick, age) as a2, json_object('n', nick) as b, json_object('n', nick, 'a', age) as b2, json_array(null) as a3, json_object() as b3, json_array() as a4 from t`,
)
expectType<typeof _nullable>(
	toBe<
		{
			a: JsonText<readonly [string | null]>
			a2: JsonText<readonly [string | null, number | null]>
			b: JsonText<{ n: string | null }>
			b2: JsonText<{ n: string | null; a: number | null }>
			a3: JsonText<readonly [null]>
			b3: JsonText<{}>
			a4: JsonText<readonly []>
		}[]
	>(),
)
// SQLT-49: the others still follow their arguments
const _others = await db.query(`select json(nick) as j, json_set(nick, '$.a', 1) as s from t`)
expectType<typeof _others>(toBe<{ j: string | null; s: string | null }[]>())
// #306, SQLT-49: json_quote is never null either (`json_quote(null)` is the text `null`)
const _quote = await db.query(`select json_quote(nick) as q, json_quote(null) as q2, json_quote(name) as q3 from t`)
expectType<typeof _quote>(toBe<{ q: string; q2: string; q3: string }[]>())

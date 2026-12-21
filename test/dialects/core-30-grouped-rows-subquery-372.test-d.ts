// Regression #372 (CORE-30): the grouped second pass over a select list (`groupedRows` on Db) does not reach a
// subquery of the list: the subquery's own aggregate over a possibly empty table stays nullable.
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { LiteRows, PgRows } from "../test-utils/narrowing-rows.ts"

// `max(email)` is nullable on the first pass, so the grouped pass runs over the whole list
expectType<PgRows<`select name, (select max(p.id) from posts p) as m, max(email) as e from users group by name`>>(
	toBe<{ name: string; m: number | null; e: string | null }[]>(),
)
expectType<LiteRows<`select name, (select max(p.id) from posts p) as m, max(email) as e from users group by name`>>(
	toBe<{ name: string; m: number | null; e: string | null }[]>(),
)
expectType<
	PgRows<`select id, (select max(p.id) from posts p where p.user_id = users.id) as m, max(email) as e from users group by id`>
>(toBe<{ id: number; m: number | null; e: string | null }[]>())
expectType<PgRows<`select name, max(id) + (select max(p.id) from posts p) as m from users group by name`>>(
	toBe<{ name: string; m: number | null }[]>(),
)
// the list's own aggregate is grouped
expectType<PgRows<`select name, max(id) as m from users group by name`>>(toBe<{ name: string; m: number }[]>())

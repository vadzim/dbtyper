// Regression (#372): SEL-36 in a grouped SELECT nested in another query: an ungrouped column of the grouped level read
// unqualified by a select-list subquery is 3403 even when an enclosing query has a column of the same name (the name
// binds at the grouped level, SEL-24), and a qualified read of the enclosing column stays valid.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : never
const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table t (a integer not null, v integer not null);
		create table g (k integer not null, v integer not null);
		create table s (z integer not null);`,
	)
	.database()

const shadowed =
	`select (select (select s.z from s where s.z = v limit 1) from g group by g.k limit 1) as r from t` as const
// @ts-expect-error
await pg.query(shadowed)
expectType<Code<GetQueryError<typeof pg, typeof shadowed>>>(toBe<3403>())

const _qualifiedOuter = await pg.query(
	`select (select (select s.z from s where s.z = t.v limit 1) from g group by g.k limit 1) as r from t`,
)
expectType<typeof _qualifiedOuter>(toBe<{ r: number | null }[]>())

// the 3403 names the bare column (its name is read from the 2300 of the regrouped parse)
expectType<GetQueryError<typeof pg, typeof shadowed>>(
	toBe<
		DbtyperError<
			3403,
			"Grouped SELECT requires column to appear in GROUP BY or inside an aggregate: v is read by a subquery in the SELECT list; an aggregate inside the subquery does not count, so add the column to GROUP BY or aggregate it outside the subquery"
		>
	>(),
)

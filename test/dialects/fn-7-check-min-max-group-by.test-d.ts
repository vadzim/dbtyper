// Check FN-7: min and max per group are nullable over nullable columns, non-null over NOT NULL ones (CORE-30)
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver } from "../test-utils/test-databases.ts"

const _nullable = sqlMigrations({ driver: mockDriver })
	.apply(`create table sales (region text, amount numeric, quantity integer);`)
	.database()

// FN-7: nullable arguments
const _result = await _nullable.query(
	`select min(quantity) as min_qty, max(amount) as max_amount from sales group by region`,
)
expectType<typeof _result>(toBe<{ min_qty: number | null; max_amount: string | null }[]>())

const _notNull = sqlMigrations({ driver: mockDriver })
	.apply(`create table sales (region text, amount numeric not null, quantity integer not null);`)
	.database()

// FN-7: NOT NULL arguments
const _result2 = await _notNull.query(
	`select min(quantity) as min_qty, max(amount) as max_amount from sales group by region`,
)
expectType<typeof _result2>(toBe<{ min_qty: number; max_amount: string }[]>())

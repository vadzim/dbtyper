// #390 (ERR-13, ERR-14, ERR-16, ERR-17, FN-59; last part of #362): the errors that still had no place point at their
// token, an empty statement is not counted, and a subscript `[` never closed is 1008 at it. The Check lines themselves
// are in err-16-empty-statement.test-d.ts and fn-59-array-subscript-unclosed.test-d.ts; these are the implementer's
// own cases.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import type { SqlMigrations } from "../../src/core/sql-migrations.ts"
import type { CheckSqlValid } from "../../src/core/sql-query-types.ts"
import type { ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

export const chain = sqlMigrations({ driver: mockDriver }).apply(
	`create table users (id integer not null, name text);
	 create table items (tags text[] not null);
	 create table ev (id bigint not null, at timestamptz not null, kind text) partition by range (at);
	 create table ev_2026 partition of ev for values from ('2026-01-01') to ('2027-01-01');`,
)
export const pg = chain.database()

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

// ERR-16: empty statements are not counted, before, between or after the statements
type Ghost = "ghost from users"
expectType<At<CheckedSql<typeof pg, `;; select ${Ghost}`>, 2300, "line 1, col 11", "select ▶ghost◀ from users">>(
	toBe<true>(),
)
expectType<At<CheckedSql<typeof pg, `select ${Ghost};;`>, 2300, "line 1, col 8", "select ▶ghost◀ from users;">>(
	toBe<true>(),
)
expectType<At<CheckedSql<typeof pg, `select ${Ghost}; ;\n;`>, 2300, "line 1, col 8", "select ▶ghost◀ from users;">>(
	toBe<true>(),
)
expectType<
	At<CheckedSql<typeof pg, `select 1;;; select 2; ; select ${Ghost}`>, 2300, "statement 3, line 1, col 32", string>
>(toBe<true>())
// past the first batch of 50 loop steps (TLVL-4): 60 statements and 60 empty ones before it
type Ten = "select 1;;select 1;;select 1;;select 1;;select 1;;select 1;;select 1;;select 1;;select 1;;select 1;;"
expectType<
	At<
		CheckedSql<typeof pg, `${Ten}${Ten}${Ten}${Ten}${Ten}${Ten} select ${Ghost}`>,
		2300,
		`statement 61, ${string}`,
		string
	>
>(toBe<true>())

// FN-59, ERR-17: 1008 at a subscript `[` never closed; 4700 stays for one the text closes later
expectType<
	At<
		CheckedSql<typeof pg, `select tags[1 as t from items`>,
		1008,
		"line 1, col 12",
		"select tags▶[◀1 as t from items"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select tags[1 2] as t from items`>,
		4700,
		"line 1, col 15",
		"select tags[1 ▶2◀] as t from items"
	>
>(toBe<true>())

// 3217 / 3218 through ALTER COLUMN point at the column
expectType<
	At<
		ApplyText<typeof chain, `alter table ev_2026 alter column id type integer;`>,
		3217,
		"line 1, col 34",
		"…ev_2026 alter column ▶id◀ type integer;"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof chain, `alter table ev_2026 alter column at drop not null;`>,
		3217,
		"line 1, col 34",
		"…ev_2026 alter column ▶at◀ drop not null;"
	>
>(toBe<true>())
expectType<
	At<
		ApplyText<typeof chain, `alter table ev alter column at type date;`>,
		3218,
		"line 1, col 29",
		"…table ev alter column ▶at◀ type date;"
	>
>(toBe<true>())

// column counts: the recursive arm (3408), the CTE name (3413), the VALUES row (3417)
expectType<
	At<
		CheckedSql<typeof pg, `with recursive t(n) as (select 1 union all select n, 2 from t) select * from t`>,
		3408,
		"line 1, col 44",
		"…as (select 1 union all ▶select◀ n, 2 from t) select *…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `with recursive t(n, m) as (select 1 union all select n + 1 from t) select * from t`>,
		3413,
		"line 1, col 16",
		"with recursive ▶t◀(n, m) as (select 1…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `with t(a, b) as (select 1) select * from t`>,
		3413,
		"line 1, col 6",
		"with ▶t◀(a, b) as (select 1)…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `with t(a, b) as (values (1, 2), (3)) select * from t`>,
		3417,
		"line 1, col 33",
		"…b) as (values (1, 2), ▶(◀3)) select * from t"
	>
>(toBe<true>())
expectType<
	At<CheckedSql<typeof pg, `with t as (values (1), (2, 3), (4)) select * from t`>, 3417, "line 1, col 24", string>
>(toBe<true>())

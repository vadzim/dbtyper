// SQLT-84 (#429, #425 item 1, by the implementer): a SQLite view names its columns as SQLite does after an ALTER: a
// taken name that ends in a bare `:` loses it before `:1` is added, and a column SQLite numbers at random (the sixth
// of one name) is left out only until a later change frees a name for it. The real-engine side, with the same
// chains: test/runtime/sqlt-84-view-left-out-429.test.ts.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null
type N = number | null
const m = sqlMigrations({ driver: sqliteMockDriver })

// SQLT-84: SQLite strips a final `:digits`, and a bare final `:`, from a taken name: `a:` taken gives `a:1`
const _c1 = await m
	.apply(
		`create table t (a text, b text); create table u (c text);
		 create view v as select t.b as "a:", u.* from t, u; alter table u add column "a:" text;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _c1>(toBe<{ "a:": T; c: T; "a:1": T }[]>())

// SQLT-84: the sixth `abc` of CREATE VIEW is left out; renaming the first frees a name for it
const tabs = `create table t2 (abC text); create table t3 (aBc text); create table t4 (aBC text); create table t5 (Abc text);`
const six = `create table t (abc text, b text); ${tabs}
	create view v as select t.abc, t2.*, t3.*, t4.*, t5.*, t.b as AbC from t, t2, t3, t4, t5;`
type Renamed = { z: T; abC: T; "aBc:1": T; "aBC:2": T; "Abc:3": T; "AbC:4": T }
const _l1 = await m.apply(six).database().query(`select * from v`)
expectType<typeof _l1>(toBe<{ abc: T; "abC:1": T; "aBc:2": T; "aBC:3": T; "Abc:4": T }[]>())
const _l2 = await m.apply(`${six} alter table t rename column abc to z;`).database().query(`select * from v`)
expectType<typeof _l2>(toBe<Renamed[]>())
const _l3 = await m
	.apply(`${six} alter table t add column c text; alter table t rename to t0; alter table t0 rename column abc to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _l3>(toBe<Renamed[]>())

// SQLT-84: a column ADD COLUMN gives through `*` as the sixth `abc` comes back when a name is freed, renamed itself
// takes its new name, and dropped is gone
const stars = `create table t (abc text); ${tabs} create table u (k text);
	create view v as select t.*, t2.*, t3.*, t4.*, t5.*, u.* from t, t2, t3, t4, t5, u; alter table u add column AbC text;`
type Five = { abc: T; "abC:1": T; "aBc:2": T; "aBC:3": T; "Abc:4": T; k: T }
const _s1 = await m.apply(stars).database().query(`select * from v`)
expectType<typeof _s1>(toBe<Five[]>())
const _s2 = await m.apply(`${stars} alter table t rename column abc to q;`).database().query(`select * from v`)
expectType<typeof _s2>(toBe<{ q: T; abC: T; "aBc:1": T; "aBC:2": T; "Abc:3": T; k: T; "AbC:4": T }[]>())
const _s3 = await m.apply(`${stars} alter table u rename column AbC to z;`).database().query(`select * from v`)
expectType<typeof _s3>(toBe<{ abc: T; "abC:1": T; "aBc:2": T; "aBC:3": T; "Abc:4": T; k: T; z: T }[]>())
const _s4 = await m.apply(`${stars} alter table u drop column AbC;`).database().query(`select * from v`)
expectType<typeof _s4>(toBe<Five[]>())

// SQLT-84: the left-out column of CREATE VIEW comes back when DROP COLUMN frees a name, and a DROP of it keeps it out
const created = `create table t (abc text, x integer); ${tabs} create table u (AbC text, k text);
	create view v as select t.*, t2.*, t3.*, t4.*, t5.*, u.* from t, t2, t3, t4, t5, u;`
const _d1 = await m.apply(`${created} alter table t drop column abc;`).database().query(`select * from v`)
expectType<typeof _d1>(toBe<{ x: N; abC: T; "aBc:1": T; "aBC:2": T; "Abc:3": T; "AbC:4": T; k: T }[]>())
const _d2 = await m.apply(`${created} alter table u drop column AbC;`).database().query(`select * from v`)
expectType<typeof _d2>(toBe<{ abc: T; x: N; "abC:1": T; "aBc:2": T; "aBC:3": T; "Abc:4": T; k: T }[]>())

// Check lines of ERR-23 and ERR-24 (#363, spec errors.md "Did you mean"): an unexpected word is reported as that word with
// a keyword suggestion, and an unknown column gets a one-edit suggestion (2302) or none (2300). Written test-first for #363
// by a separate agent, not by the implementer (METHOD §6.5): never weaken these; a wrong one is a SPEC-Q.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

// Check ERR-23: `WHER` is reported as the word, with place and excerpt, suggests WHERE, no 1105, no "semicolon"
type WherLite = CheckedSql<typeof lite, `select id from users WHER id = 1`>
type WherPg = CheckedSql<typeof pg, `select id from users WHER id = 1`>
expectType<WherLite extends `${string}WHER${string}(line 1, col 22)${string}` ? true : false>(toBe<true>())
expectType<WherPg extends `${string}WHER${string}(line 1, col 22)${string}` ? true : false>(toBe<true>())
expectType<WherLite extends `${string}(line 1, col 22): select id from users ▶WHER◀ id = 1` ? true : false>(
	toBe<true>(),
)
expectType<WherPg extends `${string}(line 1, col 22): select id from users ▶WHER◀ id = 1` ? true : false>(toBe<true>())
expectType<WherLite extends `${string}1105${string}` ? true : false>(toBe<false>())
expectType<WherPg extends `${string}1105${string}` ? true : false>(toBe<false>())
expectType<WherLite extends `${string}emicolon${string}` ? true : false>(toBe<false>())
expectType<WherPg extends `${string}emicolon${string}` ? true : false>(toBe<false>())
expectType<WherLite extends `${string}did you mean WHERE?${string}` ? true : false>(toBe<true>())
expectType<WherPg extends `${string}did you mean WHERE?${string}` ? true : false>(toBe<true>())

// Check ERR-24: a column one edit away is suggested, in the SELECT list (2302)
type Err24 =
	"error [dbtyper:2302]: Unknown column nmae in SELECT list; did you mean name? (line 1, col 8): select ▶nmae◀ from users"
expectType<CheckedSql<typeof lite, `select nmae from users`>>(toBe<Err24>())
expectType<CheckedSql<typeof pg, `select nmae from users`>>(toBe<Err24>())

// Check ERR-24: a 3-letter name (idd) has no suggestion: 2300, message unchanged (ERR-Q13)
type IddLite = CheckedSql<typeof lite, `select idd from users`>
type IddPg = CheckedSql<typeof pg, `select idd from users`>
expectType<IddLite extends `error [dbtyper:2300]: Unknown column idd in SELECT list (${string}` ? true : false>(
	toBe<true>(),
)
expectType<IddPg extends `error [dbtyper:2300]: Unknown column idd in SELECT list (${string}` ? true : false>(
	toBe<true>(),
)
expectType<IddLite extends `${string}did you mean${string}` ? true : false>(toBe<false>())
expectType<IddPg extends `${string}did you mean${string}` ? true : false>(toBe<false>())

// Check ERR-24: a name with nothing near it has no suggestion: 2300
type ZzzLite = CheckedSql<typeof lite, `select zzzzzz from users`>
type ZzzPg = CheckedSql<typeof pg, `select zzzzzz from users`>
expectType<ZzzLite extends `error [dbtyper:2300]: Unknown column zzzzzz in SELECT list (${string}` ? true : false>(
	toBe<true>(),
)
expectType<ZzzPg extends `error [dbtyper:2300]: Unknown column zzzzzz in SELECT list (${string}` ? true : false>(
	toBe<true>(),
)
expectType<ZzzLite extends `${string}did you mean${string}` ? true : false>(toBe<false>())
expectType<ZzzPg extends `${string}did you mean${string}` ? true : false>(toBe<false>())

// Check ERR-24: an unknown table gets its suggestion from SEL-9 (2222)
type UserzLite = CheckedSql<typeof lite, `select * from userz`>
type UserzPg = CheckedSql<typeof pg, `select * from userz`>
expectType<UserzLite extends `error [dbtyper:2222]:${string}did you mean users?${string}` ? true : false>(toBe<true>())
expectType<UserzPg extends `error [dbtyper:2222]:${string}did you mean users?${string}` ? true : false>(toBe<true>())

// ERR-24 (domain): a near-miss column in WHERE is suggested too
type WhereNmae = `error [dbtyper:2302]: Unknown column nmae in WHERE; did you mean name? (${string}`
expectType<CheckedSql<typeof lite, `select id from users where nmae = 'x'`> extends WhereNmae ? true : false>(
	toBe<true>(),
)
expectType<CheckedSql<typeof pg, `select id from users where nmae = 'x'`> extends WhereNmae ? true : false>(
	toBe<true>(),
)

// ERR-24 (domain): an unknown column with no near column in a two-table scope stays 2300
const twoTables = `create table users (id integer not null, name text); create table posts (pid integer not null, title text);`
export const lite2 = sqlMigrations({ driver: sqliteDriver }).apply(twoTables).database()
export const pg2 = sqlMigrations({ driver: mockDriver }).apply(twoTables).database()
type TwoLite = CheckedSql<typeof lite2, `select zzzzzz from users, posts`>
type TwoPg = CheckedSql<typeof pg2, `select zzzzzz from users, posts`>
expectType<TwoLite extends `error [dbtyper:2300]: Unknown column zzzzzz in SELECT list (${string}` ? true : false>(
	toBe<true>(),
)
expectType<TwoPg extends `error [dbtyper:2300]: Unknown column zzzzzz in SELECT list (${string}` ? true : false>(
	toBe<true>(),
)

// ERR-17, ERR-18 (#383): the places of lexer, bracket and other-dialect errors beyond the Check lines
// (err-17-18-place-checks.test-d.ts): every lexer code, brackets, phrases, and the statement of such an error.
import { sqlMigrations, type CheckedSql, type GetQueryError } from "../../src/index.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

// ERR-17: 1001 at the opening quote of a quoted name
expectType<CheckedSql<typeof pg, `select "abc from users`>>(
	toBe<'error [dbtyper:1001]: Unclosed quoted identifier literal (line 1, col 8): select ▶"◀abc from users'>(),
)
// ERR-17: 1002 at `E'` of an escape string
expectType<CheckedSql<typeof pg, `select id from users where name = E'abc`>>(
	toBe<"error [dbtyper:1002]: Unclosed string literal (line 1, col 35): …from users where name = ▶E'◀abc">(),
)
// ERR-17: 1003 at the tag of a tagged string, `$$` or `$tag$`
expectType<CheckedSql<typeof pg, `select $a$abc from users`>>(
	toBe<"error [dbtyper:1003]: Unclosed tagged string (line 1, col 8): select ▶$a$◀abc from users">(),
)
expectType<CheckedSql<typeof pg, `select $$abc`>>(
	toBe<"error [dbtyper:1003]: Unclosed tagged string (line 1, col 8): select ▶$$◀abc">(),
)
// ERR-17: 1004 at the `$` of a malformed tag
expectType<CheckedSql<typeof pg, `select $a b$ x`>>(
	toBe<"error [dbtyper:1004]: Wrong string tag (line 1, col 8): select ▶$◀a b$ x">(),
)
// ERR-17: an unclosed block comment at its `/*`
expectType<CheckedSql<typeof pg, `select 1 /* abc`>>(
	toBe<"error [dbtyper:1011]: Unclosed block comment: `/*` has no matching `*/` (line 1, col 10): select 1 ▶/*◀ abc">(),
)
// ERR-16, ERR-17: a lexer error in a later statement names that statement
expectType<CheckedSql<typeof lite, `select id from users;\nselect "abc from users`>>(
	toBe<'error [dbtyper:1001]: Unclosed quoted identifier literal (statement 2, line 2, col 8): select ▶"◀abc from users'>(),
)

// ERR-17: 1008 at the innermost bracket left open, 1009 at the unmatched closing bracket
expectType<CheckedSql<typeof pg, `select ((1 + 2) from users`>>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 8): select ▶(◀(1 + 2) from users">(),
)
expectType<CheckedSql<typeof lite, `create index i on users (id`>>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 25): create index i on users ▶(◀id">(),
)
expectType<CheckedSql<typeof lite, `create index i on users (id]`>>(
	toBe<"error [dbtyper:1009]: Unmatched closing bracket: ] (line 1, col 28): …index i on users (id▶]◀">(),
)
// ERR-17: a bracket closed later keeps the parser's own error
expectType<GetQueryError<typeof pg, `select (1 2) from users`>>(toBe<DbtyperError<5006, "Expected `)`">>())

// ERR-18: a construct the lexer reads as more than one token is marked as a whole
expectType<
	CheckedSql<
		typeof lite,
		`select id at time zone 'utc' from users`
	> extends `error [dbtyper:1900]: ${string} (line 1, col 11): select id ▶at time zone◀ 'utc' from users`
		? true
		: false
>(toBe<true>())
// ERR-16, ERR-18: an other-dialect error is placed in its own statement, not in the one of a later parser error
expectType<
	CheckedSql<
		typeof lite,
		`select id::text from users; select ghost from users`
	> extends `error [dbtyper:1900]: ${string} (statement 1, line 1, col 10): select id▶::◀text from users;`
		? true
		: false
>(toBe<true>())
expectType<
	CheckedSql<
		typeof lite,
		`select 1;\ninsert into users (id) values (1) returning id::text`
	> extends `error [dbtyper:1900]: ${string} (statement 2, line 2, col 47): …values (1) returning id▶::◀text`
		? true
		: false
>(toBe<true>())

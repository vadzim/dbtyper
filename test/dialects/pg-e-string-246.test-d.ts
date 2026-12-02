// #246 (PostgreSQL; EXPR-1: a string literal is text): in an `E'…'` string a backslash escapes the next character, so `E'it\'s'` is one string.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply("create table t (id int primary key, s text not null default E'it\\'s');")
	.database()

// #246: the escaped quote does not end the string, the rest of the script is read as code again
const _escapedQuote = await db.query("select E'it\\'s' as s, e'a\\\\' as b, E'x''y' as c, id from t")
expectType<typeof _escapedQuote>(toBe<Array<{ s: string; b: string; c: string; id: number }>>())

// #246: an escaped backslash before the closing quote leaves the quote closing; an unclosed one is still 1002
expectType<GetQueryError<typeof db, "select E'a\\'">["__sql_parser_error_code__"]>(toBe<1002>())

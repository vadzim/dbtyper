import { migration } from "../../../src/core/sql-database.ts"

// RUN-44: the same untyped migration module as 003.do.search.js, as a `.ts` file (RUN-4: migration modules may be
// TypeScript; `migration()` returns its argument unchanged).
export const generateSql = () => migration("create virtual table post_search using fts5(title, body);")

export const effect = () => migration("create table post_search (title text, body text);")

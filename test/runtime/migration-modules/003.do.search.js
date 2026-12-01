import { migration } from "../../../src/core/sql-database.ts"

// RUN-44: an untyped migration module: the runner runs `generateSql()` unchanged, the chain reads `effect()`.
export const generateSql = () => migration("create virtual table post_search using fts5(title, body);")

export const effect = () => migration("create table post_search (title text, body text);")

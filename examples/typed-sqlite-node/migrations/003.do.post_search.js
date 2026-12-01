import { migration } from "dbtyper"

// RUN-44, RUN-45: an untyped migration module. dbtyper does not parse `CREATE VIRTUAL TABLE`, so the runner runs
// `generateSql()` unchanged and the chain types the table by `effect()`, DDL that states what the SQL does.
export const generateSql = () => migration(`create virtual table post_search using fts5(title, body);`)

export const effect = () => migration(`create table post_search (title text, body text);`)

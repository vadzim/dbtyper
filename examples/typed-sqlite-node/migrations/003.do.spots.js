import { migration } from "dbtyper"

// RUN-44, RUN-45: an untyped migration module. dbtyper does not parse an R-Tree `CREATE VIRTUAL TABLE` (SQLT-64), so
// the runner runs `generateSql()` unchanged and the chain types the table by `effect()`, DDL that states what the SQL
// does.
export const generateSql = () => migration(`create virtual table spots using rtree(id, min_x, max_x);`)

export const effect = () => migration(`create table spots (id integer, min_x real, max_x real);`)

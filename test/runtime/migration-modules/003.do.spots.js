import { migration } from "../../../src/core/sql-database.ts"

// RUN-44: an untyped migration module: the runner runs `generateSql()` unchanged, the chain reads `effect()`.
export const generateSql = () => migration("create virtual table spots using rtree(id, min_x, max_x);")

export const effect = () => migration("create table spots (id integer, min_x real, max_x real);")

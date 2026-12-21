import { migration } from "../../../src/core/sql-database.ts"

// RUN-44: the same untyped migration module as 003.do.spots.js, as a `.ts` file (RUN-4: migration modules may be
// TypeScript; `migration()` returns its argument unchanged).
export const generateSql = () => migration("create virtual table spots using rtree(id, min_x, max_x);")

export const effect = () => migration("create table spots (id integer, min_x real, max_x real);")

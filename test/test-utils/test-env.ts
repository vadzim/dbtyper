// The environment the tests read, parsed once (#347). DBTYPER_PG_URL: a real PostgreSQL server for TEST-6
// (the suites that need it are skipped without it).
import * as z from "zod"

export const testEnv = z.object({ DBTYPER_PG_URL: z.string().optional() }).parse(process.env)

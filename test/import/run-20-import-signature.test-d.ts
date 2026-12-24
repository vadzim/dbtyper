// RUN-20, IMP-1: `dbtyper/import` exports importMigrations({ format, source, out, dialect, check }) (IMP-Q1, IMP-Q8).
// Skipped until implemented: rename to run-20-import-signature.test-d.ts.
import { importMigrations } from "../../src/import/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Options = Parameters<typeof importMigrations>[0]

// Check IMP-1: the options name format and source (both required); out, dialect and check are optional.
expectType<Options["format"]>(toBe<"prisma" | "drizzle" | "flyway" | "liquibase-sql" | "sql" | "dump" | "typeorm">())
expectType<Options["source"]>(toBe<string>())
expectType<Options["out"]>(toBe<string | undefined>())
expectType<Options["dialect"]>(toBe<"postgres" | "sqlite" | undefined>())
expectType<Options["check"]>(toBe<boolean | undefined>())

// Check IMP-1: it is async (it writes files and returns the report as data).
expectType<ReturnType<typeof importMigrations> extends Promise<unknown> ? true : false>(toBe<true>())

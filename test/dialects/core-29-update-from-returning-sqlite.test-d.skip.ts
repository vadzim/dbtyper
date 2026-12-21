// SKIPPED (excluded in tsconfig.test.json): a CORE-29 Check line moved here unchanged from
// core-25-26-27-29-32-narrowing-checks.test-d.ts (#259). Its SQLite half contradicts DML-22 (Check DML-22: SQLite
// `update … from posts p … returning p.title` → `dbtyper:2307`, as SQLite's RETURNING sees only the target table).
// The PostgreSQL half passes. SPEC-Q CORE-29: A) the Check is PostgreSQL-only B) SQLite returns FROM items; took A.
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { type Both } from "../test-utils/narrowing-rows.ts"

expectType<Both<`update users set name = 'x' from posts where posts.title = users.email returning posts.title`>>(
	toBe<[{ title: string }[], { title: string }[]]>(),
) // Check CORE-29

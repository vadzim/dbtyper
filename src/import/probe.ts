/** IMP-8: which statements of the history does dbtyper type? Asked of the project's own `tsc`, one `.apply` per statement. */
import { writeFile, rm } from "node:fs/promises"
import { join } from "node:path"

import { splitStatements } from "./import-split.ts"
import { dumpLeftOutKind } from "./read-dump.ts"
import { ImportError, type ImportDialect, type MigrationHistory } from "./import-types.ts"
import { renderProbe, type PlannedMigration } from "./render.ts"
import { describe, typecheckDir } from "./typecheck.ts"

const DATA_STATEMENT = /^(?:insert|update|delete|select|with|values|replace)\b/i

/** The migrations cut into statements, none typed or untyped yet. */
export function planHistory(history: MigrationHistory, dialect: ImportDialect): PlannedMigration[] {
	return history.migrations.map(source => ({
		source,
		untyped: history.dump === true,
		statements: splitStatements(source.sql, dialect).map(text => {
			const dumpKind = history.dump === true ? dumpLeftOutKind(text) : undefined
			return { text, data: dumpKind === undefined && DATA_STATEMENT.test(text), error: undefined, dumpKind }
		}),
	}))
}

/**
 * Type-checks one `.apply` per statement in `dir`; a statement dbtyper rejects leaves the schema as it was, so the later
 * ones are judged on their own. Marks the rejected statements and their migrations as untyped (IMP-8).
 */
export async function probeStatements(dir: string, dialect: ImportDialect, planned: PlannedMigration[]): Promise<void> {
	const probe = renderProbe(dialect, planned)
	await writeFile(join(dir, "probe.ts"), probe.text)
	const found = await typecheckDir(dir)
	await rm(join(dir, "probe.ts"))
	const stray = found.filter(d => !probe.steps.has(d.line))
	if (stray.length > 0) throw new ImportError(`cannot type-check the history:\n${describe(stray)}`)
	for (const d of found) {
		const at = probe.steps.get(d.line)!
		const statement = planned[at.migration]!.statements[at.statement]!
		if (statement.error === undefined && !statement.data) statement.error = d.text
		planned[at.migration]!.untyped = true
	}
}

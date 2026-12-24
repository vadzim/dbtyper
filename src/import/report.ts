import type { MigrationHistory } from "./import-types.ts"
import { leftOut, type PlannedMigration } from "./render.ts"

/** IMP-14: one entry of the report, in report order; #449 adds the kinds of the re-run and of the other formats. */
export type ReportStep =
	/** A statement left out of an untyped step's effect, with the dbtyper error or the data-statement reason (IMP-8, IMP-18). */
	| { kind: "left-out"; step: string; statement: string; error: string }
	/** Down, undo or rollback migrations that were not converted, by kind (IMP-11). */
	| { kind: "not-converted"; what: string; count: number }
	/** A flag on the history: repeatable migration, placeholder text, a file the source names nowhere, a dialect alias (IMP-5, IMP-12). */
	| { kind: "flag"; message: string }

/** IMP-1: what an import did, as data. The command prints this same value through `formatReport`. */
export type ImportReport = {
	counts: { read: number; typed: number; untyped: number; leftOut: number }
	steps: ReportStep[]
}

export function buildReport(
	history: MigrationHistory,
	planned: PlannedMigration[],
	moduleFiles: string[],
): ImportReport {
	const left = planned.flatMap((m, i) =>
		m.untyped
			? leftOut(m).map(l => ({
					kind: "left-out" as const,
					step: moduleFiles[i]!,
					statement: l.statement,
					error: l.reason,
				}))
			: [],
	)
	const untyped = planned.filter(m => m.untyped).length
	return {
		counts: { read: planned.length, typed: planned.length - untyped, untyped, leftOut: left.length },
		steps: [
			...left,
			...Object.entries(history.skipped).map(([what, count]) => ({
				kind: "not-converted" as const,
				what,
				count,
			})),
			...history.notes.map(message => ({ kind: "flag" as const, message })),
		],
	}
}

const HISTORY_TABLES =
	"`_prisma_migrations`, `__drizzle_migrations`, `flyway_schema_history`, `DATABASECHANGELOG`, `schema_migrations`"

/** IMP-14, IMP-15: the text the command prints. */
export function formatReport(report: ImportReport): string {
	const lines = report.steps.map(s => {
		switch (s.kind) {
			case "left-out": {
				const first = s.statement.trim().split(/\r?\n/)[0]!
				return `${s.step}: left out: ${first.length > 80 ? `${first.slice(0, 79)}…` : first} — ${s.error}`
			}
			case "not-converted":
				return `not converted, ${s.what}: ${s.count}`
			case "flag":
				return `note: ${s.message}`
		}
	})
	const c = report.counts
	lines.push(
		`${c.read} migrations read, ${c.typed} typed steps, ${c.untyped} untyped steps, ${c.leftOut} left-out statements`,
		`Running migrations afterwards: the old tool may go on running the source (re-run the import after each new migration), ` +
			`or a runner reads the modules in the output folder; then databases that exist already must be marked as migrated in the ` +
			`new runner, since their history lives in the old tool's table (${HISTORY_TABLES}). The import writes nothing for that.`,
	)
	return lines.join("\n") + "\n"
}

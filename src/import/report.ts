import type { MigrationHistory } from "./import-types.ts"
import { leftOut, type PlannedMigration } from "./render.ts"

/** IMP-14: one entry of the report, in report order. */
type ReportStep =
	/**
	 * A statement dbtyper cannot type, left out of its untyped step's effect, and the later untyped steps whose error
	 * names an object it would have created (IMP-14). `statement` is empty for a step that types statement by statement
	 * but not as a whole.
	 */
	| { kind: "first-cause"; step: string; statement: string; error: string; later: string[] }
	/** A data statement left out of an untyped step's effect: it runs from the migration's SQL (IMP-8). */
	| { kind: "left-out"; step: string; statement: string; error: string }
	/** IMP-13: the statements of a dump left out of its effect, by kind. */
	| { kind: "dump-left-out"; what: string; count: number }
	/** IMP-10: a module the user edited: kept as it is. */
	| { kind: "edited"; step: string }
	/** Down, undo or rollback migrations that were not converted, by kind (IMP-11). */
	| { kind: "not-converted"; what: string; count: number }
	/** A flag on the history: repeatable migration, placeholder text, a file the source names nowhere, a dialect alias (IMP-5, IMP-12, IMP-19). */
	| { kind: "flag"; message: string }

/** IMP-1: what an import did, as data. The command prints this same value through `formatReport`. */
export type ImportReport = {
	counts: { read: number; typed: number; untyped: number; leftOut: number }
	steps: ReportStep[]
}

const bare = (name: string) =>
	name
		.replace(/["`[\]]/g, "")
		.split(".")
		.pop()!
		.toLowerCase()

/** The tables, views, types and columns a statement would create (IMP-14), as bare lower-case names. */
function creates(statement: string): string[] {
	const object =
		/^create\s+(?:or\s+replace\s+)?(?:(?:temp|temporary|unlogged|virtual|materialized)\s+)?(?:table|view|type)\s+(?:if\s+not\s+exists\s+)?([^\s(]+)/i.exec(
			statement,
		)
	if (object !== null) return [bare(object[1]!)]
	const column =
		/^alter\s+table\s+(?:only\s+)?([^\s]+)\s+add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?([^\s(]+)/i.exec(
			statement,
		)
	return column === null ? [] : [bare(column[2]!)]
}

/**
 * The object an unknown-table, -column or -type error names (2200 `Unknown table t`, `Column c does not exist`, …), else
 * undefined; for an error that names none (3203 `Table does not exist`), the object the statement acts on.
 */
function unknownObject(error: string, statement: string): string | undefined {
	const named =
		/^dbtyper:\d+ (?:Unknown (?:schema or table|table|column|type|schema|view) |Column )("?)([^\s"]+)\1/i.exec(
			error,
		)
	if (named !== null) return bare(named[2]!)
	if (!/^dbtyper:\d+ (?:table|type|view|schema) does not exist/i.test(error)) return undefined
	const target =
		/^(?:alter|drop)\s+(?:table|type|view|schema)\s+(?:if\s+exists\s+)?(?:only\s+)?([^\s;(]+)/i.exec(statement) ??
		/\bon\s+(?:only\s+)?([^\s;(]+)/i.exec(statement)
	return target === null ? undefined : bare(target[1]!)
}

/** IMP-14: the left-out statements of the untyped steps in chain order, a later step under the first cause it follows from. */
function causes(planned: PlannedMigration[], moduleFiles: string[], dump: boolean): ReportStep[] {
	const entries: ReportStep[] = []
	const createdBy = new Map<string, Extract<ReportStep, { kind: "first-cause" }>>()
	planned.forEach((m, i) => {
		if (!m.untyped) return
		const step = moduleFiles[i]!
		// verify.ts: a migration whose statements type one by one but not together is untyped with no left-out statement.
		if (!dump && m.statements.every(s => s.error === undefined))
			entries.push({
				kind: "first-cause",
				step,
				statement: "",
				error: "the migration does not type as a whole",
				later: [],
			})
		for (const l of leftOut(m)) {
			if (l.error === undefined) {
				if (l.dumpKind === undefined)
					entries.push({ kind: "left-out", step, statement: l.statement, error: l.reason })
				continue
			}
			const cause = createdBy.get(unknownObject(l.error, l.statement) ?? "")
			if (cause !== undefined) {
				// In the cause's own step (a dump is one step) the statement is listed on its own, not hidden.
				if (cause.step === step)
					entries.push({ kind: "left-out", step, statement: l.statement, error: l.reason })
				else if (!cause.later.includes(step)) cause.later.push(step)
				continue
			}
			const entry = { kind: "first-cause" as const, step, statement: l.statement, error: l.reason, later: [] }
			entries.push(entry)
			for (const name of creates(l.statement)) if (!createdBy.has(name)) createdBy.set(name, entry)
		}
	})
	return entries
}

export function buildReport(
	history: MigrationHistory,
	planned: PlannedMigration[],
	moduleFiles: string[],
	edited: string[],
): ImportReport {
	const untyped = planned.filter(m => m.untyped).length
	const leftOutCount = planned.reduce((n, m) => n + (m.untyped ? leftOut(m).length : 0), 0)
	const dumpKinds = new Map<string, number>()
	for (const m of planned)
		for (const s of m.statements)
			if (s.dumpKind !== undefined) dumpKinds.set(s.dumpKind, (dumpKinds.get(s.dumpKind) ?? 0) + 1)
	return {
		counts: { read: planned.length, typed: planned.length - untyped, untyped, leftOut: leftOutCount },
		steps: [
			...causes(planned, moduleFiles, history.dump === true),
			...edited.map(step => ({ kind: "edited" as const, step })),
			...history.notes.map(message => ({ kind: "flag" as const, message })),
			...Object.entries(history.skipped).map(([what, count]) => ({
				kind: "not-converted" as const,
				what,
				count,
			})),
			...[...dumpKinds].map(([what, count]) => ({ kind: "dump-left-out" as const, what, count })),
			...(history.dump === true
				? [
						{
							kind: "flag" as const,
							message:
								"a project that never needs the dump to create a database can change the step to `.declare(effect)` (SCHEMA-36)",
						},
					]
				: []),
		],
	}
}

const HISTORY_TABLES =
	"`_prisma_migrations`, `__drizzle_migrations`, `flyway_schema_history`, `DATABASECHANGELOG`, `schema_migrations`"

const firstLine = (statement: string) => {
	const first = statement.trim().split(/\r?\n/)[0]!
	return first.length > 80 ? `${first.slice(0, 79)}…` : first
}

/** IMP-14, IMP-15: the text the command prints, one paragraph per entry. */
export function formatReport(report: ImportReport): string {
	const lines = report.steps.map(s => {
		switch (s.kind) {
			case "first-cause": {
				const what = s.statement === "" ? "" : `left out: ${firstLine(s.statement)} — `
				const later =
					s.later.length === 0
						? ""
						: `\n  and ${s.later.length} later untyped step(s) that follow from it: ${s.later.join(", ")}`
				return `${s.step}: ${what}${s.error}${later}`
			}
			case "left-out":
				return `${s.step}: left out: ${firstLine(s.statement)} — ${s.error}`
			case "dump-left-out":
				return `dump statements left out of the effect, ${s.what}: ${s.count}`
			case "edited":
				return `${s.step}: edited by hand, kept as it is`
			case "not-converted":
				return `${s.what} not converted: ${s.count}`
			case "flag":
				return `note: ${s.message}`
		}
	})
	const c = report.counts
	lines.push(
		`${c.read} migrations read, ${c.typed} typed steps, ${c.untyped} untyped steps, ${c.leftOut} left-out statements`,
		`Running migrations afterwards: the old tool may go on running the source (re-run the import after each new migration, ` +
			`\`--check\` in CI), or a runner reads the modules in the output folder; then databases that exist already must be marked ` +
			`as migrated in the new runner, since their history lives in the old tool's table (${HISTORY_TABLES}). The import writes ` +
			`nothing for that.`,
	)
	return lines.join("\n") + "\n"
}

import { join } from "node:path"

import { ImportError, type MigrationHistory } from "./import-types.ts"
import { byName, isDirectory, listFiles, placeholderNote, readSql } from "./read-common.ts"

const CHANGESET = /^--\s*changeset\s+(\S+?):(\S+)(.*)$/i
const NOT_APPLIED = /\b(?:runAlways|runOnChange):true\b|\b(?:context|contextFilter|labels):\S+/i
const DIRECTIVE = /^--\s*(?:liquibase formatted sql|rollback|comment:|preconditions|validCheckSum|property)\b/i

/**
 * Liquibase "formatted SQL" (IMP-5): each `--changeset author:id` starts one migration that runs to the next
 * changeset; the directive comment lines (`--changeset`, `--rollback`, `--preconditions`, …) are Liquibase's, not SQL.
 * `--rollback` is counted, not read (IMP-11). `runAlways`, `runOnChange`, `context`, `labels` and preconditions are not
 * applied: the changeset is in the chain and flagged (IMP-12).
 */
export async function readLiquibase(source: string): Promise<MigrationHistory> {
	const files = (await isDirectory(source))
		? (await listFiles(source, true)).filter(f => f.endsWith(".sql")).sort(byName)
		: [""]
	const migrations: MigrationHistory["migrations"] = []
	const notes: string[] = []
	let rollbacks = 0
	for (const file of files) {
		const path = join(source, file)
		const lines = (await readSql(path)).split(/(?<=\n)/)
		let current: { name: string; file: string; lines: string[] } | undefined
		const finish = () => {
			if (current === undefined) return
			const sql = current.lines.join("")
			migrations.push({ name: current.name, file: current.file, sql })
			notes.push(...placeholderNote(current.name, sql))
		}
		for (const line of lines) {
			const start = CHANGESET.exec(line.trimEnd())
			if (start !== null) {
				finish()
				const name = `${file === "" ? source.split("/").pop()! : file.replace(/\.sql$/i, "")}:${start[2]}`
				current = {
					name,
					file: `${file === "" ? source : file} (changeset ${start[1]}:${start[2]})`,
					lines: [],
				}
				if (NOT_APPLIED.test(start[3]!))
					notes.push(
						`${name}: changeset attributes (${start[3]!.trim()}) are not applied; the changeset is in the chain`,
					)
			} else if (/^--\s*rollback\b/i.test(line)) rollbacks++
			else if (current !== undefined && !DIRECTIVE.test(line)) current.lines.push(line)
			else if (current !== undefined && /^--\s*preconditions\b/i.test(line)) {
				notes.push(`${current.name}: preconditions are not applied; the changeset is in the chain`)
			}
		}
		finish()
		if (current === undefined && lines.length > 0 && !migrations.some(m => m.file.startsWith(file))) {
			throw new ImportError(`${path}: no "--changeset author:id" line: not a Liquibase formatted SQL file`)
		}
	}
	return {
		dialect: undefined,
		migrations,
		skipped: rollbacks > 0 ? { "rollbacks (Liquibase --rollback)": rollbacks } : {},
		notes,
	}
}

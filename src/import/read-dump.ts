import { basename } from "node:path"

import type { MigrationHistory } from "./import-types.ts"
import { readSql } from "./read-common.ts"

/**
 * IMP-13: a dump becomes one step whose effect holds only these schema statements (when dbtyper types them); every
 * other statement is left out by its kind, the first matching row below. `ALTER TABLE … OWNER TO` is ownership.
 */
const EFFECT_KINDS =
	/^(?:create\s+schema|create\s+type\s+\S+\s+as\s+enum|create\s+(?:(?:temp|temporary|unlogged)\s+)?table|create\s+(?:or\s+replace\s+)?(?:temp\s+|temporary\s+)?view|alter\s+table)\b/i
const LEFT_OUT_KINDS: [kind: string, test: RegExp][] = [
	["psql meta-command", /^\\/],
	["ownership", /^alter\b[^]*\bowner\s+to\s+[^\s;]+\s*;?\s*$/i],
	["SET", /^(?:set|reset)\b|^select\s+pg_catalog\.set_config\b/i],
	["grant", /^(?:grant|revoke)\b/i],
	["comment", /^comment\s+on\b/i],
	["sequence", /^(?:create|alter)\s+sequence\b/i],
	["function", /^(?:create|alter)\s+(?:or\s+replace\s+)?(?:function|procedure|aggregate)\b/i],
	["trigger", /^create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\b/i],
	["index", /^create\s+(?:unique\s+)?index\b/i],
]

/** The kind of a dump statement that is left out of the effect, or undefined for one of the effect's kinds. */
export function dumpLeftOutKind(statement: string): string | undefined {
	const kind = LEFT_OUT_KINDS.find(([, test]) => test.test(statement))?.[0]
	if (kind !== undefined) return kind
	return EFFECT_KINDS.test(statement) ? undefined : "other"
}

/** IMP-5 `dump`: one schema dump file (`pg_dump --schema-only`, SQLite `.schema`) is one migration (IMP-13). */
export async function readDump(source: string): Promise<MigrationHistory> {
	const file = basename(source)
	const sql = await readSql(source)
	return {
		dialect: undefined,
		migrations: [{ name: file.replace(/\.[^.]*$/, ""), file, sql }],
		skipped: {},
		notes: [],
		dump: true,
	}
}

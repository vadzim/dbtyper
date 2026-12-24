#!/usr/bin/env node
// The `dbtyper` bin (RUN-20): `dbtyper import <format> <source> [--out <dir>] [--dialect postgres|sqlite]` (IMP-1).
import { parseArgs } from "node:util"

import { importMigrations } from "./import-migrations.ts"
import { ImportError } from "./import-types.ts"
import { formatReport } from "./report.ts"

const USAGE = "usage: dbtyper import <format> <source> [--out <dir>] [--dialect postgres|sqlite]"

try {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: { out: { type: "string" }, dialect: { type: "string" } },
	})
	const [command, format, source] = positionals
	if (command !== "import" || format === undefined || source === undefined || positionals.length > 3) {
		throw new ImportError(USAGE)
	}
	const report = await importMigrations({
		format,
		source,
		...(values.out === undefined ? {} : { out: values.out }),
		...(values.dialect === undefined ? {} : { dialect: values.dialect }),
	})
	process.stdout.write(formatReport(report))
} catch (error) {
	console.error(`dbtyper import: ${error instanceof Error ? error.message : String(error)}`)
	process.exitCode = 1
}

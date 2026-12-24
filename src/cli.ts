#!/usr/bin/env node
// The `dbtyper` bin (RUN-20): `dbtyper import <format> <source> [--out <dir>] [--dialect postgres|sqlite] [--check]` (IMP-1)
// and `dbtyper cache` (CACHE-3).
import { parseArgs } from "node:util"

import { writeSchemaCache } from "./cache/write-cache.ts"
import { importMigrations, type ImportOptions } from "./import/import-migrations.ts"
import { ImportError } from "./import/import-types.ts"
import { formatReport } from "./import/report.ts"

const USAGE =
	"usage: dbtyper import <format> <source> [--out <dir>] [--dialect postgres|sqlite] [--check]\n       dbtyper cache"

const command = process.argv[2]
try {
	if (command === "cache") {
		if (process.argv.length > 3) throw new ImportError(USAGE)
		const result = await writeSchemaCache(process.cwd())
		process.stdout.write(`dbtyper cache: ${result.chains} chain(s), ${result.steps} step(s) in ${result.file}\n`)
	} else {
		const { positionals, values } = parseArgs({
			allowPositionals: true,
			options: { out: { type: "string" }, dialect: { type: "string" }, check: { type: "boolean" } },
		})
		const [, format, source] = positionals
		if (command !== "import" || format === undefined || source === undefined || positionals.length > 3) {
			throw new ImportError(USAGE)
		}
		// The command line gives plain strings; `importMigrations` rejects an unknown format or dialect with the IMP-4 error.
		const options = {
			format,
			source,
			out: values.out,
			dialect: values.dialect,
			check: values.check,
		} as ImportOptions
		const report = await importMigrations(options)
		process.stdout.write(formatReport(report))
	}
} catch (error) {
	console.error(`dbtyper ${command ?? ""}: ${error instanceof Error ? error.message : String(error)}`)
	process.exitCode = 1
}

/** Runs the project's own `tsc` over generated files: how the import learns what dbtyper types (IMP-8) and checks IMP-9. */
import { execFile } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { promisify } from "node:util"

import { findTsc } from "../cache/write-cache.ts"

const run = promisify(execFile)

type Diagnostic = {
	file: string
	line: number
	/** `dbtyper:<code> <message>` for a dbtyper error, else `tsc TS<code>: <message>`. */
	text: string
}

/** The message ends with the place in the statement (`(line 1, col 13): …`); the statement is in the module already. */
const PLACE = /\s*\(line \d+, col \d+\):.*$/s
const DBTYPER_ERROR = /error \[dbtyper:(\d+)\]: (.*?)(?:"'|$)/

/** `tsc --noEmit` over the `*.ts` and `*.js` files of `dir`, which must hold nothing else that `tsc` would read. */
export async function typecheckDir(dir: string): Promise<Diagnostic[]> {
	const tsc = await findTsc(dir)
	const config = join(dir, "tsconfig.json")
	await writeFile(
		config,
		JSON.stringify({
			compilerOptions: {
				module: "esnext",
				moduleResolution: "bundler",
				target: "esnext",
				lib: ["esnext"],
				strict: true,
				allowJs: true,
				noEmit: true,
				allowImportingTsExtensions: true,
				skipLibCheck: true,
				types: [],
			},
			include: ["*.ts", "*.js"],
		}),
	)
	// `tsc` exits 2 when it finds errors: its output is the answer then.
	const stdout = await run(process.execPath, [tsc, "-p", config, "--pretty", "false"], { maxBuffer: 1 << 28 }).then(
		r => r.stdout,
		(error: { stdout?: string }) => error.stdout ?? "",
	)
	return parseTscOutput(stdout)
}

/** One diagnostic per `file(line,col): error TS…` line; its indented lines are the message chain (TS2769 puts the dbtyper text last, ERR-32). */
export function parseTscOutput(stdout: string): Diagnostic[] {
	const diagnostics: Diagnostic[] = []
	for (const entry of stdout.split(/\r?\n(?=\S)/)) {
		const m = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/s.exec(entry.trimEnd())
		if (m === null) continue
		const dbtyper = DBTYPER_ERROR.exec(m[4]!)
		diagnostics.push({
			file: m[1]!.split("/").pop()!,
			line: Number(m[2]),
			text:
				dbtyper === null
					? `tsc ${m[3]}: ${m[4]}`
					: `dbtyper:${dbtyper[1]} ${dbtyper[2]!.replace(PLACE, "").replaceAll('\\"', '"')}`,
		})
	}
	return diagnostics
}

export function describe(diagnostics: Diagnostic[]): string {
	return diagnostics
		.slice(0, 5)
		.map(d => `${d.file}:${d.line}: ${d.text}`)
		.join("\n")
}

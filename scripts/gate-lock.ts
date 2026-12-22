// Gate self-check (#420): after all jobs, node_modules must still be exactly what package-lock.json says. A job that
// installs a package into the repository (the real-postgres job did: `npm install --no-save postgres@N` upgraded
// @typescript/native 7.0.2 to 7.1.2 and broke the next job) makes the gate fail instead of poisoning the next run.
// `npm ls` is not enough: it accepts any version inside a package.json range, the lock pins one.
import { readFile } from "node:fs/promises"
import * as z from "zod"

const lockSchema = z.object({
	packages: z.record(
		z.string(),
		z.object({ version: z.string().optional(), link: z.boolean().optional(), optional: z.boolean().optional() }),
	),
})
const versionSchema = z.object({ version: z.string() })

/** The packages whose installed version differs from the lock (or which are missing); empty when node_modules matches. */
export async function lockMismatches(): Promise<string[]> {
	const lock = lockSchema.parse(JSON.parse(await readFile("package-lock.json", "utf8")))
	const problems: string[] = []
	for (const [path, entry] of Object.entries(lock.packages)) {
		// Workspace folders and links are not installed copies; optional (platform) packages may be absent by design.
		if (!path.startsWith("node_modules/") || entry.link || entry.version === undefined) continue
		const installed = await readFile(`${path}/package.json`, "utf8").then(
			text => versionSchema.parse(JSON.parse(text)).version,
			() => undefined,
		)
		if (installed === undefined) {
			if (!entry.optional) problems.push(`${path}: missing, the lock has ${entry.version}`)
		} else if (installed !== entry.version)
			problems.push(`${path}: installed ${installed}, the lock has ${entry.version}`)
	}
	return problems
}

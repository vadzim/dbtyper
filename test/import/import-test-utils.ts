// Shared helpers of the #448 Check tests (IMP-*). Not run until implemented; rename to import-test-utils.ts then.
// The fixtures (test/import/fixtures/<name>) are written by the implementer with the real tools (verification/migration-import.md).
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)
export const repoRoot = resolve(import.meta.dirname, "../..")
export const fixture = (name: string) => join(import.meta.dirname, "fixtures", name)

export type Run = { code: number; stdout: string; stderr: string }
export async function sh(cwd: string, command: string): Promise<Run> {
	try {
		const r = await run("sh", ["-c", command], { cwd, maxBuffer: 1 << 26 })
		return { code: 0, ...r }
	} catch (e) {
		const { code = 1, stdout = "", stderr = "" } = e as { code?: number; stdout?: string; stderr?: string }
		return { code, stdout, stderr }
	}
}

/** A scratch project that depends on the packed `dbtyper` (needs `npm run build` and the network, as scripts/packed-entry-points.ts). */
export async function scratchProject(): Promise<{ dir: string; dispose: () => Promise<void> }> {
	const tarballs = await mkdtemp(join(tmpdir(), "dbtyper-imp-tarballs-"))
	// the JSON shape of `npm pack --json` differs between npm 10/11 (an array) and 12 (an object): read the directory instead
	await run("npm", ["pack", "--pack-destination", tarballs, "--ignore-scripts"], { cwd: repoRoot })
	const tarball = join(
		tarballs,
		(await readdir(tarballs)).find(f => f.endsWith(".tgz"))!,
	)
	const dir = await mkdtemp(join(tmpdir(), "dbtyper-imp-project-"))
	await writeFile(join(dir, "package.json"), JSON.stringify({ name: "scratch", private: true, type: "module" }))
	await writeFile(
		join(dir, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: {
				strict: true,
				module: "nodenext",
				noEmit: true,
				allowImportingTsExtensions: true,
				skipLibCheck: true,
				allowJs: true,
				types: ["node"],
			},
		}),
	)
	const install = await sh(
		dir,
		`npm i ${tarball} postgres@^3.4 better-sqlite3 && npm i -D typescript @types/node && git init -q`,
	)
	// a scratch repo of the test, not ours: ignore node_modules and skip the host's global commit hooks
	await writeFile(join(dir, ".gitignore"), "node_modules\n")
	const commit = await sh(
		dir,
		"git add -A && git -c core.hooksPath=/dev/null -c user.email=a@b -c user.name=n commit -qm init",
	)
	if (commit.code !== 0) throw new Error(commit.stdout + commit.stderr)
	if (install.code !== 0) throw new Error(install.stdout + install.stderr)
	return {
		dir,
		dispose: async () => {
			await rm(dir, { recursive: true, force: true })
			await rm(tarballs, { recursive: true, force: true })
		},
	}
}

/** Every file under `dir` (relative path, recursive) with the sha256 of its content. */
export async function hashTree(dir: string): Promise<Record<string, string>> {
	const out: Record<string, string> = {}
	for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue
		const path = join(entry.parentPath, entry.name)
		out[path.slice(dir.length)] = createHash("sha256")
			.update(await readFile(path))
			.digest("hex")
	}
	return out
}

/** Writes `files` (relative path → content) under a new temp directory and returns it. */
export async function writeSource(files: Record<string, string | Buffer>): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "dbtyper-imp-source-"))
	for (const [name, content] of Object.entries(files)) {
		await mkdir(join(dir, name, ".."), { recursive: true })
		await writeFile(join(dir, name), content)
	}
	return dir
}

export const moduleName = /^\d{4}\.do\.[a-z0-9_]+\.js$/
export const moduleFiles = async (out: string) => (await readdir(out)).filter(f => f.endsWith(".js")).sort()

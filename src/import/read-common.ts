import { readdir, readFile, stat } from "node:fs/promises"

import { ImportError } from "./import-types.ts"

/** A UTF-8 file without its byte-order mark: a BOM is not SQL (IMP-5, IMP-17). */
export async function readSql(path: string): Promise<string> {
	const text = await readFile(path, "utf-8").catch(() => {
		throw new ImportError(`${path}: cannot be read`)
	})
	return text.startsWith("﻿") ? text.slice(1) : text
}

export async function isDirectory(path: string): Promise<boolean> {
	return (await stat(path).catch(() => undefined))?.isDirectory() ?? false
}

export async function exists(path: string): Promise<boolean> {
	return (await stat(path).catch(() => undefined)) !== undefined
}

/** The file names under `dir` (recursively when asked), as paths relative to it. */
export async function listFiles(dir: string, recursive = false): Promise<string[]> {
	return (await readdir(dir, { recursive, withFileTypes: true }))
		.filter(entry => entry.isFile())
		.map(entry =>
			recursive ? `${entry.parentPath.slice(dir.length + 1)}/${entry.name}`.replace(/^\//, "") : entry.name,
		)
}

/** Compares dot- or underscore-separated version numbers part by part (`1.10` after `1.9`, `2` equal to `2.0`). */
export function compareVersions(a: string, b: string): number {
	const pa = a.split(/[._]/).map(Number)
	const pb = b.split(/[._]/).map(Number)
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const d = (pa[i] ?? 0) - (pb[i] ?? 0)
		if (d !== 0) return d
	}
	return 0
}

/** IMP-4: two migrations with the same version make the order ambiguous. `sorted` is in version order. */
export function failOnSameVersion(sorted: { version: string; file: string }[]): void {
	for (let i = 1; i < sorted.length; i++) {
		if (compareVersions(sorted[i - 1]!.version, sorted[i]!.version) === 0) {
			throw new ImportError(
				`two migrations have version ${sorted[i]!.version}: ${sorted[i - 1]!.file} and ${sorted[i]!.file}`,
			)
		}
	}
}

export const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Placeholder text a runner may expand (`${…}`, `{{…}}`): kept byte for byte and flagged (IMP-Q7). */
export function placeholderNote(name: string, sql: string): string[] {
	return /\$\{|\{\{/.test(sql) ? [`${name}: has \${…} or {{…}} text that a runner may expand; kept as written`] : []
}

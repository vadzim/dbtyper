// Checks what `npm pack` would ship (run `npm run build` first): no source maps (they point at src/, which is not
// shipped), no screenshots, only the docs README links, `default` (not `import`) conditions, and every file the `exports` map names is in the tarball.
// Run: npm run check:packaging
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import * as z from "zod"

const [pack] = z.tuple([z.object({ files: z.array(z.object({ path: z.string() })) })]).parse(
	JSON.parse(
		execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}),
	),
)
const shipped = new Set(pack.files.map(f => f.path))

const problems: string[] = []
for (const path of shipped) {
	if (path.endsWith(".map")) problems.push(`source map shipped: ${path}`)
	if (/\.(png|jpe?g|gif)$/i.test(path)) problems.push(`image shipped: ${path}`)
}

const manifest = z
	.object({ exports: z.record(z.string(), z.union([z.string(), z.record(z.string(), z.string())])) })
	.parse(JSON.parse(await readFile("package.json", "utf-8")))
const docsShipped = [...shipped].filter(path => path.startsWith("docs/")).sort()
const docsExpected = [
	"docs/DIALECTS.md",
	"docs/DYNAMIC-QUERIES.md",
	"docs/ERRORS.md",
	"docs/ERROR_CODES.md",
	"docs/MIGRATIONS.md",
	"docs/QUICK-START.md",
	"docs/SUPPORTED-SQL.md",
	"docs/TYPING.md",
	"docs/UNTYPED.md",
	"docs/WHY.md",
]
if (docsShipped.join() !== docsExpected.join())
	problems.push(
		`docs shipped: ${docsShipped.join(", ")}; expected only the pages of the user documentation: ${docsExpected.join(", ")}`,
	)
if (manifest.exports["./package.json"] !== "./package.json") problems.push(`exports["./package.json"] is missing`)
for (const [subpath, conditions] of Object.entries(manifest.exports)) {
	if (typeof conditions === "string") continue
	if ("import" in conditions)
		problems.push(`exports["${subpath}"] uses "import": use "default" (require() must work)`)
	for (const [condition, target] of Object.entries(conditions)) {
		if (!shipped.has(target.replace(/^\.\//, "")))
			problems.push(`exports["${subpath}"].${condition} = ${target} is not in the tarball`)
	}
}

if (problems.length > 0) {
	console.error(problems.join("\n"))
	process.exit(1)
}
console.log(`packaging ok: ${shipped.size} files`)

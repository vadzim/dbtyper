// npm run bench:query (#231): instantiations one more query costs, per query shape, with TypeScript 7 (the project's
// tsc) and TypeScript 6. The fixture and the method are in test/bench/per-query-cost.ts.
import { join } from "node:path"
import { perQueryCost, type QueryShape } from "../test/bench/per-query-cost.ts"

const ts6 = join(import.meta.dirname, "..", "node_modules/typescript/bin/tsc")
const columns = { "tsc 7": await perQueryCost(), "tsc 6": await perQueryCost(ts6, []) }
console.log(`| Query shape | ${Object.keys(columns).join(" | ")} |`)
console.log(
	`|---|${Object.keys(columns)
		.map(() => "---:")
		.join("|")}|`,
)
for (const shape of Object.keys(columns["tsc 7"]) as QueryShape[]) {
	console.log(
		`| ${shape} | ${Object.values(columns)
			.map(c => c[shape])
			.join(" | ")} |`,
	)
}

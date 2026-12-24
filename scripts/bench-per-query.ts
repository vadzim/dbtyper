// npm run bench:query (#231): instantiations one more query costs, per query shape, with TypeScript 7 (the project's
// tsc). The fixture and the method are in test/bench/per-query-cost.ts.
import { perQueryCost } from "../test/bench/per-query-cost.ts"

console.log("| Query shape | tsc 7 |")
console.log("|---|---:|")
for (const [shape, count] of Object.entries(await perQueryCost())) console.log(`| ${shape} | ${count} |`)

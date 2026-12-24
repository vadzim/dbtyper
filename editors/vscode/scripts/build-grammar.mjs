import { writeFileSync } from "node:fs"
import { buildGrammar } from "./grammar.mjs"

writeFileSync(
	new URL("../syntaxes/dbtyper-sql.tmLanguage.json", import.meta.url),
	JSON.stringify(buildGrammar(), null, "\t") + "\n",
)

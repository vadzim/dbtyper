import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import vscodeOniguruma from "vscode-oniguruma"
import vscodeTextmate from "vscode-textmate"

const require = createRequire(import.meta.url)
export const root = join(dirname(fileURLToPath(import.meta.url)), "..")
export const tmGrammars = join(dirname(require.resolve("tm-grammars/grammars/typescript.json")))
export const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const injectionPath = join(root, "syntaxes", "dbtyper-sql.tmLanguage.json")
const hostScopes = { "source.ts": "typescript", "source.tsx": "tsx", "source.js": "javascript", "source.js.jsx": "jsx" }

// A vscode-textmate registry over the real TypeScript grammars, with or without the extension's injection grammar.
export async function createTokenizer(withInjection, hostScope = "source.ts") {
	const wasm = readFileSync(join(dirname(require.resolve("vscode-oniguruma")), "onig.wasm")).buffer
	await vscodeOniguruma.loadWASM(wasm)
	const registry = new vscodeTextmate.Registry({
		onigLib: Promise.resolve({
			createOnigScanner: patterns => new vscodeOniguruma.OnigScanner(patterns),
			createOnigString: s => new vscodeOniguruma.OnigString(s),
		}),
		loadGrammar: async scopeName => {
			const file =
				scopeName === "inline.dbtyper-sql" ? injectionPath : join(tmGrammars, `${hostScopes[scopeName]}.json`)
			return hostScopes[scopeName] || scopeName === "inline.dbtyper-sql"
				? vscodeTextmate.parseRawGrammar(readFileSync(file, "utf8"), file)
				: null
		},
		getInjections: scopeName => (withInjection && hostScopes[scopeName] ? ["inline.dbtyper-sql"] : []),
	})
	const grammar = await registry.loadGrammar(hostScope)
	return {
		// Every token of every line as [text, scopes].
		tokenize(text) {
			let ruleStack = vscodeTextmate.INITIAL
			const tokens = []
			for (const line of text.split("\n")) {
				const result = grammar.tokenizeLine(line, ruleStack)
				for (const t of result.tokens) tokens.push([line.slice(t.startIndex, t.endIndex), t.scopes])
				ruleStack = result.ruleStack
			}
			return tokens
		},
	}
}

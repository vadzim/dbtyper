// The text of a chain's record as `tsc --declaration` prints it (nested plain literals, src/core/schema-cache.ts
// `CacheRecordsOf`), read back and written in the form the cache stores (#457, #444): every object as
// `ObjectOf<["key", value] | …>`, a schema as `TypedSchemaOf<sets_entries, sets_order, types>` (its `sets` dropped:
// `SchemaOf` builds it from the entries). The writers are fast only on these forms; plain literals replay 30–60x slower.
// The printed record holds only literals, tuples, unions and objects; anything else is an error (the chain gets no entry).

export type TypeNode =
	| { kind: "object"; props: [key: string, value: TypeNode][] }
	| { kind: "tuple"; readonly: boolean; items: TypeNode[] }
	| { kind: "union"; items: TypeNode[] }
	| { kind: "atom"; text: string }

const TOKEN = /\s*("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?n?|[\p{L}_$][\p{L}\p{N}_$]*|\S)/guy

/** The type text (`{ root: …; sql: […]; state: {…} }`) as a tree. */
export function parseType(text: string): TypeNode {
	const tokens: string[] = []
	TOKEN.lastIndex = 0
	for (let m = TOKEN.exec(text); m !== null; m = TOKEN.exec(text)) tokens.push(m[1]!)
	let at = 0
	const peek = () => tokens[at]
	const take = (expected?: string) => {
		const token = tokens[at++]
		if (token === undefined || (expected !== undefined && token !== expected))
			throw new Error(
				`unexpected ${token ?? "end"} in the printed schema${expected ? ` (wanted ${expected})` : ""}`,
			)
		return token
	}
	const union = (): TypeNode => {
		if (peek() === "|") take()
		const items = [single()]
		while (peek() === "|") {
			take()
			items.push(single())
		}
		return items.length === 1 ? items[0]! : { kind: "union", items }
	}
	const single = (): TypeNode => {
		const token = take()
		if (token === "{") {
			const props: [string, TypeNode][] = []
			while (peek() !== "}") {
				if (peek() === "readonly" && tokens[at + 1] !== ":") take()
				const key = take()
				take(":")
				props.push([key.startsWith('"') ? key : JSON.stringify(key), union()])
				if (peek() === ";" || peek() === ",") take()
			}
			take("}")
			return { kind: "object", props }
		}
		if (token === "readonly" || token === "[") {
			if (token === "readonly") take("[")
			const items: TypeNode[] = []
			while (peek() !== "]") {
				items.push(union())
				if (peek() === ",") take()
			}
			take("]")
			return { kind: "tuple", readonly: token === "readonly", items }
		}
		if (/^("|-?\d)/.test(token) || ["null", "true", "false", "never", "undefined"].includes(token))
			return { kind: "atom", text: token }
		throw new Error(`unsupported type ${token} in the printed schema`)
	}
	const result = union()
	if (at !== tokens.length) throw new Error(`unexpected ${tokens[at]} after the printed schema`)
	return result
}

export const propOf = (node: TypeNode, key: string): TypeNode | undefined =>
	node.kind === "object" ? node.props.find(p => p[0] === JSON.stringify(key))?.[1] : undefined

const SCHEMA_KEYS = ["sets", "sets_entries", "sets_order", "types"].map(k => JSON.stringify(k))

/** The stored form of a state (see the header). */
export function storedForm(node: TypeNode): string {
	switch (node.kind) {
		case "atom":
			return node.text
		case "union":
			return node.items.map(storedForm).join(" | ")
		case "tuple":
			return `${node.readonly ? "readonly " : ""}[${node.items.map(storedForm).join(", ")}]`
		case "object": {
			if (node.props.length === 0) return "{}"
			const entries = propOf(node, "sets_entries")
			const order = propOf(node, "sets_order")
			if (entries !== undefined && order !== undefined && node.props.every(p => SCHEMA_KEYS.includes(p[0]))) {
				const types = propOf(node, "types")
				return types === undefined
					? `SchemaOf<${storedForm(entries)}, ${storedForm(order)}>`
					: `TypedSchemaOf<${storedForm(entries)}, ${storedForm(order)}, ${storedForm(types)}>`
			}
			return `ObjectOf<${node.props.map(([k, v]) => `[${k}, ${storedForm(v)}]`).join(" | ")}>`
		}
	}
}

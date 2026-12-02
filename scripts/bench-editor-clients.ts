// The editor clients of `npm run bench:editor` (#219): one session drives TypeScript 6's tsserver over its stdio
// protocol (what VS Code's built-in TypeScript uses), the other TypeScript 7's language server (`tsc --lsp --stdio`,
// the native preview). Both answer the same three calls: open a file, hover a position, complete a position, and
// edit the file (insert or delete one character), each timed by the caller.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

/** A position as a 0-based line and character. */
export type Position = { line: number; character: number }

export interface EditorSession {
	/** Starts the server and waits until it answers (not timed). */
	start(): Promise<void>
	/** Opens the file; the first request after it pays for loading and checking the project. */
	open(): Promise<void>
	hover(at: Position): Promise<string>
	completion(at: Position): Promise<string[]>
	/** SPIKE (completions): the server's whole answer to a completion request at `at`, invoked or by a trigger character. */
	completionRaw(at: Position, triggerCharacter?: string): Promise<any>
	/** Inserts `text` at `at` (empty `text` with `deleteOne`: deletes the character at `at`). */
	edit(at: Position, text: string, deleteOne: boolean): Promise<void>
	/** Peak resident memory of the server process in MB (Linux /proc), or undefined. */
	peakMemoryMb(): number | undefined
	close(): Promise<void>
}

/** Reads `Content-Length`-framed JSON messages from a stream (both protocols frame their output this way). */
function framedReader(proc: ChildProcessWithoutNullStreams, onMessage: (message: any) => void) {
	let buffer = Buffer.alloc(0)
	proc.stdout.on("data", (chunk: Buffer) => {
		buffer = Buffer.concat([buffer, chunk])
		for (;;) {
			const headerEnd = buffer.indexOf("\r\n\r\n")
			if (headerEnd < 0) return
			const match = /Content-Length: (\d+)/i.exec(buffer.subarray(0, headerEnd).toString())
			if (!match) throw new Error("bench:editor: a message without Content-Length")
			const length = Number(match[1])
			if (buffer.length < headerEnd + 4 + length) return
			const body = buffer.subarray(headerEnd + 4, headerEnd + 4 + length).toString()
			buffer = buffer.subarray(headerEnd + 4 + length)
			onMessage(JSON.parse(body))
		}
	})
}

function peakMemory(proc: ChildProcessWithoutNullStreams): number | undefined {
	try {
		const status = readFileSync(`/proc/${proc.pid}/status`, "utf8")
		const kb = /VmHWM:\s+(\d+) kB/.exec(status)?.[1]
		return kb === undefined ? undefined : Math.round(Number(kb) / 1024)
	} catch {
		return undefined
	}
}

/** A request/response map keyed by sequence number. */
function pending() {
	const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
	let seq = 0
	return {
		next: () => ++seq,
		wait: (id: number) => new Promise<any>((resolve, reject) => waiting.set(id, { resolve, reject })),
		settle(id: number, error: unknown, value: unknown) {
			const w = waiting.get(id)
			if (!w) return
			waiting.delete(id)
			if (error) w.reject(new Error(`bench:editor: ${JSON.stringify(error)}`))
			else w.resolve(value)
		},
	}
}

/** TypeScript 6 tsserver (`node_modules/typescript/lib/tsserver.js`), protocol requests one JSON per line. */
export function tsserverSession(tsserverJs: string, file: string, projectRoot: string): EditorSession {
	const proc = spawn(
		process.execPath,
		["--max-old-space-size=8192", tsserverJs, "--disableAutomaticTypingAcquisition", "--suppressDiagnosticEvents"],
		{ stdio: "pipe" },
	)
	const p = pending()
	framedReader(proc, m => {
		if (m.type === "response") p.settle(m.request_seq, m.success ? undefined : m.message, m.body)
	})
	const request = (command: string, args: unknown) => {
		const seq = p.next()
		proc.stdin.write(JSON.stringify({ seq, type: "request", command, arguments: args }) + "\n")
		return p.wait(seq)
	}
	const loc = (at: Position) => ({ file, line: at.line + 1, offset: at.character + 1 })
	return {
		async start() {
			await request("configure", { preferences: {} })
		},
		async open() {
			// `open` has no response; the next request is answered after the project is loaded.
			proc.stdin.write(
				JSON.stringify({
					seq: p.next(),
					type: "request",
					command: "open",
					arguments: { file, projectRootPath: projectRoot },
				}) + "\n",
			)
		},
		async hover(at) {
			const body = await request("quickinfo", loc(at))
			return String(body?.displayString ?? "")
		},
		async completion(at) {
			const body = await request("completionInfo", { ...loc(at), triggerCharacter: "." })
			return (body?.entries ?? []).map((e: { name: string }) => e.name)
		},
		completionRaw(at, triggerCharacter) {
			return request(
				"completionInfo",
				triggerCharacter === undefined
					? { ...loc(at), triggerKind: 1 }
					: { ...loc(at), triggerKind: 2, triggerCharacter },
			)
		},
		async edit(at, text, deleteOne) {
			const end = deleteOne
				? { endLine: at.line + 1, endOffset: at.character + 2 }
				: { endLine: at.line + 1, endOffset: at.character + 1 }
			await request("updateOpen", {
				changedFiles: [
					{
						fileName: file,
						textChanges: [
							{
								start: { line: at.line + 1, offset: at.character + 1 },
								end: { line: end.endLine, offset: end.endOffset },
								newText: text,
							},
						],
					},
				],
			})
		},
		peakMemoryMb: () => peakMemory(proc),
		async close() {
			proc.kill()
		},
	}
}

/** TypeScript 7 language server (`tsc --lsp --stdio`), JSON-RPC with `Content-Length` frames both ways. */
export function lspSession(tscExe: string, file: string, projectRoot: string): EditorSession {
	const proc = spawn(tscExe, ["--lsp", "--stdio"], { stdio: "pipe" })
	const uri = pathToFileURL(file).href
	let version = 1
	let text = readFileSync(file, "utf8")
	const p = pending()
	const send = (message: object) => {
		const body = JSON.stringify({ jsonrpc: "2.0", ...message })
		proc.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
	}
	framedReader(proc, m => {
		if (m.method !== undefined && m.id !== undefined)
			send({
				id: m.id,
				result: m.method === "workspace/configuration" ? (m.params?.items ?? []).map(() => null) : null,
			})
		else if (m.id !== undefined) p.settle(m.id, m.error, m.result)
	})
	const request = (method: string, params: unknown) => {
		const id = p.next()
		send({ id, method, params })
		return p.wait(id)
	}
	const offsetOf = (at: Position) => {
		const lines = text.split("\n")
		return lines.slice(0, at.line).reduce((n, l) => n + l.length + 1, 0) + at.character
	}
	return {
		async start() {
			await request("initialize", {
				processId: process.pid,
				rootUri: pathToFileURL(projectRoot).href,
				capabilities: {
					textDocument: {
						hover: { contentFormat: ["plaintext"] },
						// what VS Code declares, as far as it shapes the answer (the edit range of the list)
						completion: {
							completionItem: { insertReplaceSupport: true, labelDetailsSupport: true },
							completionList: { itemDefaults: ["commitCharacters", "editRange", "insertTextFormat"] },
						},
					},
				},
				workspaceFolders: [{ uri: pathToFileURL(projectRoot).href, name: "fixture" }],
			})
			send({ method: "initialized", params: {} })
		},
		async open() {
			send({
				method: "textDocument/didOpen",
				params: { textDocument: { uri, languageId: "typescript", version, text } },
			})
		},
		async hover(position) {
			const result = await request("textDocument/hover", { textDocument: { uri }, position })
			const contents = result?.contents
			return typeof contents === "string" ? contents : String(contents?.value ?? "")
		},
		async completion(position) {
			const result = await request("textDocument/completion", {
				textDocument: { uri },
				position,
				context: { triggerKind: 2, triggerCharacter: "." },
			})
			const items = Array.isArray(result) ? result : (result?.items ?? [])
			return items.map((i: { label: string }) => i.label)
		},
		completionRaw(position, triggerCharacter) {
			return request("textDocument/completion", {
				textDocument: { uri },
				position,
				context: triggerCharacter === undefined ? { triggerKind: 1 } : { triggerKind: 2, triggerCharacter },
			})
		},
		async edit(at, insert, deleteOne) {
			const start = offsetOf(at)
			text = text.slice(0, start) + insert + text.slice(start + (deleteOne ? 1 : 0))
			send({
				method: "textDocument/didChange",
				params: { textDocument: { uri, version: ++version }, contentChanges: [{ text }] },
			})
		},
		peakMemoryMb: () => peakMemory(proc),
		async close() {
			proc.kill()
		},
	}
}

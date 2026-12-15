// The editor clients of `npm run bench:editor` (#219): one session drives TypeScript 6's tsserver over its stdio
// protocol (what VS Code's built-in TypeScript uses), the other TypeScript 7's language server (`tsc --lsp --stdio`,
// the native preview). Both answer the same three calls: open a file, hover a position, complete a position, and
// edit the file (insert or delete one character), each timed by the caller.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { readFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import * as z from "zod"

/** A position as a 0-based line and character. */
export type Position = { line: number; character: number }

export interface EditorSession {
	/** Starts the server and waits until it answers (not timed). */
	start(): Promise<void>
	/** Opens the file; the first request after it pays for loading and checking the project. */
	open(): Promise<void>
	hover(at: Position): Promise<string>
	/** Completion after the trigger character `.`, or (`invoked`) as Ctrl+Space sends it: no trigger character. */
	completion(at: Position, invoked?: boolean): Promise<string[]>
	/** Inserts `text` at `at` (empty `text` with `deleteOne`: deletes the character at `at`). */
	edit(at: Position, text: string, deleteOne: boolean): Promise<void>
	/** Peak resident memory of the server process in MB (Linux /proc), or undefined. */
	peakMemoryMb(): Promise<number | undefined>
	close(): Promise<void>
}

/** A tsserver message: responses carry the request's sequence number (events do not). */
const TsserverMessage = z.object({
	type: z.string(),
	request_seq: z.number().optional(),
	success: z.boolean().optional(),
	message: z.string().optional(),
	body: z.unknown().optional(),
})
const TsserverQuickInfo = z.object({ displayString: z.string() }).optional()
const TsserverCompletions = z.object({ entries: z.array(z.object({ name: z.string() })) }).optional()

/** A JSON-RPC message of the language server: a request to the client (method and id), a response or a notification. */
const LspMessage = z.object({
	id: z.union([z.number(), z.string()]).optional(),
	method: z.string().optional(),
	params: z
		.object({ items: z.array(z.unknown()).optional() })
		.loose()
		.optional(),
	result: z.unknown().optional(),
	error: z.unknown().optional(),
})
const LspHover = z
	.object({ contents: z.union([z.string(), z.object({ value: z.string() }), z.array(z.unknown())]).optional() })
	.nullable()
	.optional()
const LspCompletionItems = z.array(z.object({ label: z.string() }))
const LspCompletion = z.union([LspCompletionItems, z.object({ items: LspCompletionItems }), z.null(), z.undefined()])

/** Reads `Content-Length`-framed JSON messages from a stream (both protocols frame their output this way). */
function framedReader(proc: ChildProcessWithoutNullStreams, onMessage: (message: unknown) => void) {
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
			const message: unknown = JSON.parse(body)
			onMessage(message)
		}
	})
}

async function peakMemory(proc: ChildProcessWithoutNullStreams): Promise<number | undefined> {
	try {
		const status = await readFile(`/proc/${proc.pid}/status`, "utf8")
		const kb = /VmHWM:\s+(\d+) kB/.exec(status)?.[1]
		return kb === undefined ? undefined : Math.round(Number(kb) / 1024)
	} catch {
		return undefined
	}
}

/** A request/response map keyed by sequence number. */
function pending() {
	const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
	let seq = 0
	return {
		next: () => ++seq,
		wait: (id: number) => new Promise<unknown>((resolve, reject) => waiting.set(id, { resolve, reject })),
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
	framedReader(proc, raw => {
		const m = TsserverMessage.parse(raw)
		if (m.type === "response" && m.request_seq !== undefined)
			p.settle(m.request_seq, m.success ? undefined : m.message, m.body)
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
			const body = TsserverQuickInfo.parse(await request("quickinfo", loc(at)))
			return body?.displayString ?? ""
		},
		async completion(at, invoked) {
			const body = TsserverCompletions.parse(
				await request(
					"completionInfo",
					invoked ? { ...loc(at), triggerKind: 1 } : { ...loc(at), triggerKind: 2, triggerCharacter: "." },
				),
			)
			return (body?.entries ?? []).map(e => e.name)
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
export async function lspSession(tscExe: string, file: string, projectRoot: string): Promise<EditorSession> {
	const proc = spawn(tscExe, ["--lsp", "--stdio"], { stdio: "pipe" })
	const uri = pathToFileURL(file).href
	let version = 1
	let text = await readFile(file, "utf8")
	const p = pending()
	const send = (message: object) => {
		const body = JSON.stringify({ jsonrpc: "2.0", ...message })
		proc.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
	}
	framedReader(proc, raw => {
		const m = LspMessage.parse(raw)
		if (m.method !== undefined && m.id !== undefined)
			send({
				id: m.id,
				result: m.method === "workspace/configuration" ? (m.params?.items ?? []).map(() => null) : null,
			})
		else if (typeof m.id === "number") p.settle(m.id, m.error, m.result)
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
				capabilities: { textDocument: { hover: { contentFormat: ["plaintext"] }, completion: {} } },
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
			const result = LspHover.parse(await request("textDocument/hover", { textDocument: { uri }, position }))
			const contents = result?.contents
			if (typeof contents === "string") return contents
			return contents === undefined || Array.isArray(contents) ? "" : contents.value
		},
		async completion(position, invoked) {
			const result = LspCompletion.parse(
				await request("textDocument/completion", {
					textDocument: { uri },
					position,
					context: invoked ? { triggerKind: 1 } : { triggerKind: 2, triggerCharacter: "." },
				}),
			)
			const items = Array.isArray(result) ? result : (result?.items ?? [])
			return items.map(i => i.label)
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

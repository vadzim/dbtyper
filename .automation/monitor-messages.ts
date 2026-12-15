// The data the label monitor (monitor-github-labels.ts) reads from outside, as Zod schemas (#347): `gh` output, GitHub
// webhook payloads, worker lines, and the messages of its own stream.
import * as z from "zod"

export const Issue = z.object({ number: z.number(), title: z.string(), labels: z.array(z.string()) })
export type Issue = z.infer<typeof Issue>

export const Message = z.discriminatedUnion("type", [
	z.object({ type: z.enum(["startup-scan", "poll", "webhook"]), issue: Issue }),
	z.object({ type: z.literal("worker-complete"), issueNumber: z.number(), success: z.boolean() }),
])
export type Message = z.infer<typeof Message>

/** An issue as `gh issue list --json` and the GitHub webhook payload give it. */
export const GitHubIssue = z
	.object({ number: z.number(), title: z.string(), labels: z.array(z.object({ name: z.string() })) })
	.transform(issue => ({ number: issue.number, title: issue.title, labels: issue.labels.map(l => l.name) }))

export const WebhookPayload = z.object({
	action: z.string().optional(),
	label: z.object({ name: z.string() }).optional(),
	issue: GitHubIssue.optional(),
})

/** The line a worker prints when it is done. */
export const WorkerComplete = z.object({ type: z.literal("complete"), issueNumber: z.number(), success: z.boolean() })

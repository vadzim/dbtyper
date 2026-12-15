// The command line of the label monitor (monitor-github-labels.ts), read with node:util parseArgs and checked by a Zod
// schema (#347).
import { parseArgs } from "node:util"
import * as z from "zod"

export interface MonitorOptions {
	mode: "polling" | "webhook"
	maxConcurrent: number
	pollInterval: number
	smeeUrl?: string
	smeePort: number
	approvedLabel: string
	inProgressLabel: string
}

const CliOptions = z
	.object({
		mode: z.enum(["polling", "webhook"]),
		"max-concurrent": z.coerce.number().int().min(1),
		"poll-interval": z.coerce.number().int().min(1),
		"smee-url": z.string().min(1).optional(),
		"smee-port": z.coerce.number().int().min(1).max(65535),
		approved: z.string().min(1),
		"in-progress": z.string().min(1),
		help: z.boolean(),
	})
	.refine(o => o.mode !== "webhook" || o["smee-url"] !== undefined, {
		message: "--smee-url is required for webhook mode; either provide --smee-url or use polling mode (default)",
	})

export function readOptions(): MonitorOptions {
	const { values } = parseArgs({
		options: {
			mode: { type: "string", default: "polling" },
			"max-concurrent": { type: "string", default: "1" },
			"poll-interval": { type: "string", default: "30" },
			"smee-url": { type: "string" },
			"smee-port": { type: "string", default: "7149" },
			approved: { type: "string", default: "approved" },
			"in-progress": { type: "string", default: "in-progress" },
			help: { type: "boolean", short: "h", default: false },
		},
	})
	const parsed = CliOptions.safeParse(values)
	if (!parsed.success) {
		console.error(`Error: ${z.prettifyError(parsed.error)}`)
		printHelp()
		process.exit(1)
	}
	const o = parsed.data
	if (o.help) {
		printHelp()
		process.exit(0)
	}
	return {
		mode: o.mode,
		maxConcurrent: o["max-concurrent"],
		pollInterval: o["poll-interval"],
		...(o["smee-url"] === undefined ? {} : { smeeUrl: o["smee-url"] }),
		smeePort: o["smee-port"],
		approvedLabel: o.approved,
		inProgressLabel: o["in-progress"],
	}
}

function printHelp(): void {
	console.log(`
GitHub Label Monitor

Usage:
  npm run monitor [options]

Options:
  --mode <polling|webhook>     Monitoring mode (default: polling)
  --max-concurrent <number>    Max parallel implementations (default: 1)
  --poll-interval <seconds>    Polling interval in seconds (default: 30)
  --smee-url <url>            Smee.io URL for webhook mode
  --smee-port <port>          Port for webhook server (default: 7149)
  --approved <label>          Approval label name (default: approved)
  --in-progress <label>       In-progress label name (default: in-progress)
  --help, -h                  Show this help message

Examples:
  # Polling mode (default)
  npm run monitor

  # Polling with 3 concurrent implementations
  npm run monitor -- --max-concurrent 3

  # Webhook mode (provide smee URL)
  npm run monitor -- --mode webhook --smee-url https://smee.io/YOUR_CHANNEL

  # Webhook mode with custom port
  npm run monitor -- --mode webhook --smee-url https://smee.io/YOUR_CHANNEL --smee-port 8080

  # Custom labels
  npm run monitor -- --approved "auto-implement" --in-progress "implementing"

Environment Variables:
  GITHUB_TOKEN    GitHub personal access token (required)
`)
}

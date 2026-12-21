import "reflect-metadata"

import { NestFactory } from "@nestjs/core"
import * as z from "zod"

import { AppModule } from "./app.module.ts"

async function bootstrap() {
	const app = await NestFactory.create(AppModule)
	const { PORT: port } = z
		.object({ PORT: z.coerce.number().int().min(0).max(65535).default(3000) })
		.parse(process.env)
	await app.listen(port)
	console.error(`Nest listening on http://127.0.0.1:${port}`)
}

bootstrap().catch(err => {
	console.error(err)
	process.exit(1)
})

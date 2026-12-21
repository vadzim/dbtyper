# dbtyper-nest

NestJS integration for [dbtyper](../../README.md): registers a compiled logical database by id and exposes a matching injection decorator.

## Install

Node >= 22.13 (`engines`). Developing this package needs Node 26.

Peer dependencies: `@nestjs/common` and `@nestjs/core` ^10, ^11 or ^12, `dbtyper`, and **`postgres`** when using **`postgresSqlDriver`** from **`dbtyper/postgres`**.

```bash
npm install dbtyper-nest @nestjs/common @nestjs/core dbtyper postgres
```

The decorators need `"experimentalDecorators": true` in `tsconfig.json`. A complete setup, from an empty folder to a typed row, is the NestJS section of the [Quick start](../../docs/QUICK-START.md).

## Usage

The database is whatever your migration chain returns. Build it from a driver:

```ts
// src/example-schema.ts
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"
import type { Sql } from "postgres"

export async function exampleDb(sql: Sql) {
	return sqlMigrations({ driver: postgresSqlDriver({ sql }) })
		.apply("create table users (id serial primary key, email text not null)")
		.database()
}

// The type of the database is whatever your migration chain returns; no type is written by hand.
export type ExampleDb = Awaited<ReturnType<typeof exampleDb>>
```

Create and close the `postgres` client in your app module or a dedicated provider; `dbtyper-nest` only consumes the connected instance to build the typed database:

```ts
// src/postgres.module.ts
import { Module } from "@nestjs/common"
import postgres from "postgres"

export const POSTGRES = "POSTGRES"

@Module({
	providers: [{ provide: POSTGRES, useFactory: () => postgres(process.env["DATABASE_URL"] ?? "") }],
	exports: [POSTGRES],
})
export class PostgresModule {}
```

Register the database with `DbtyperModule.forRootAsync`:

```ts
// src/app.module.ts
import { Module } from "@nestjs/common"
import { DbtyperModule } from "dbtyper-nest"
import type { Sql } from "postgres"

import { exampleDb } from "./example-schema.ts"
import { POSTGRES, PostgresModule } from "./postgres.module.ts"
import { UsersService } from "./users.service.ts"

export const DBTYPER_ID = "EXAMPLE_DB_ID"

@Module({
	imports: [
		DbtyperModule.forRootAsync({
			id: DBTYPER_ID,
			imports: [PostgresModule], // some module providing the postgres client
			inject: [POSTGRES], // the id the client is provided under
			useFactory: (sql: Sql) => exampleDb(sql),
		}),
	],
	providers: [UsersService],
})
export class AppModule {}
```

If you omit `id`, the module and decorator use the built-in default id internally.

Inject the database with `@InjectDbtyper`:

```ts
// src/users.service.ts
import { Injectable } from "@nestjs/common"
import { InjectDbtyper } from "dbtyper-nest"

import type { ExampleDb } from "./example-schema.ts"

@Injectable()
export class UsersService {
	constructor(@InjectDbtyper("EXAMPLE_DB_ID") private readonly db: ExampleDb) {}

	async listEmails() {
		const rows = await this.db.query("select email from users")
		// rows: { email: string }[]
		return rows
	}
}
```

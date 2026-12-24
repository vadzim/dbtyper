# typed-postgres example

End-to-end flow: **Docker Postgres** → **TS migrations** (dbtyper `migration(sql)` + `.sql` export) → **`postgres.js`** runner → **typed queries** via `sqlMigrations({ driver: postgresSqlDriver(…) }).apply(…).database()` with **`postgresSqlDriver`** from **`dbtyper/postgres`**.

## Prerequisites

- Docker with Compose v2 (`docker compose`)
- Node 26 or newer (the example is tooling; the library itself needs Node >= 22.13)

## One-time / env

Copy env and adjust if needed:

```bash
cp .env.example .env
# Default URL targets docker-compose (port 54333).
```

## Scripts (run from repo root or this folder)

| Script                     | Purpose                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run docker:up`        | Start Postgres in the background                                                                                                       |
| `npm run docker:down`      | Stop container **and remove** the named volume (fresh DB next time)                                                                    |
| `npm run db:migrate`       | Export TS migrations to a temp dir as `.sql`, then execute them in order against `DATABASE_URL`                                        |
| `npm run app`              | Print seeded users from `auth.users` (compile-time typed `SELECT`)                                                                     |
| `npm run demo`             | Same DB access + sample `stream()`                                                                                                     |
| `npm test`                 | Typecheck plus Node tests ([`test/types.test.ts`](test/types.test.ts); integration tests skip unless CI or `RUN_TYPED_PG_INTEGRATION`) |
| `npm run test:integration` | Docker reset → up → migrate → assert seeded users (requires Docker; sets `RUN_TYPED_PG_INTEGRATION`)                                   |

From repository root (workspace aliases):

```bash
npm run example:docker:up
export $(grep -v '^#' examples/typed-postgres/.env.example | xargs)
npm run example:db:migrate
npm run example:app
npm run example:test
npm run example:test:integration
npm run example:docker:down
```

`db:migrate` prints the temp export directory on stderr (override with `DBTYPER_MIGRATIONS_OUT=/path` to pin a folder).

## Layout

- [`docker-compose.yml`](docker-compose.yml) — Postgres 16, DB `dbtyper_example`, port **54333**
- `migrations/*.js` — SQL strings via `migration(\`...\`)`, exported as `generateSql()`
- [`scripts/migrate.ts`](scripts/migrate.ts) — writes ordered `.sql` files with `postgres`, then runs them (no separate Flyway/Sqitch dependency)
- [`src/example-schema.ts`](src/example-schema.ts) — `exampleDb()` chains DDL + seed migrations for **types**
- [`scripts/migrate.ts`](scripts/migrate.ts) — uses `postgrator` directly over `migrations/*.do.*.js`

### Patches vs migrations (exception)

Some SQL should update the dbtyper catalog (`apply` → `database`) and runtime migrations together by keeping the same `migrations/*.do.*.js` modules in the chain and in postgrator.

## An untyped migration (RUN-45)

dbtyper does not parse `PARTITION BY` / `PARTITION OF`. [`migrations/005.do.events.js`](migrations/005.do.events.js) exports the real SQL as `generateSql()` (postgrator runs it) and its schema effect as `effect()`; the chain reads both:

```ts
.applyUntyped((await import("../migrations/005.do.events.js")).generateSql(), {
	effect: (await import("../migrations/005.do.events.js")).effect(),
	name: "005",
})
// effect: create table public.events (id bigint not null, at timestamptz not null);

const rows = await app.query("select id, at from events")
// rows: { id: string; at: Date }[]
```

The integration test inserts into `events` and checks the row, so the declared effect matches the real table. See [docs/MIGRATIONS.md](../../docs/MIGRATIONS.md) "Untyped migration steps".

## dbtyper limitations touched here

- Earlier caveats around **`ORDER BY`** typing are largely addressed in the library; this example uses `ORDER BY` in integration tests.
- **Seed `INSERT`** migrations are included in `exampleDb()` so compile-time checks align with what `db:migrate` applies.

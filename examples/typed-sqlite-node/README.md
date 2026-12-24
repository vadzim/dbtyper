# typed-sqlite-node example

SQLite through Node's built-in `node:sqlite` (`DatabaseSync`), typed by dbtyper's `dbtyper/sqlite` entry point. No Docker, no server: the tests migrate a real in-memory or temp-file database. Spec: RUN-25.

```bash
npm install
npm test        # build dbtyper if needed, typecheck, node --test, prettier check
npm run demo    # insert, then stream rows
```

Needs Node 26 or newer (`node:sqlite`).

## Layout

- `migrations/*.do.*.ts` — SQL strings via `migration(...)`; one `generateSql()` per file
- [`src/example-schema.ts`](src/example-schema.ts) — the list of modules, and `exampleDb(driver)`, which feeds the same SQL to `sqlMigrations(...).apply(...)` for the types
- [`src/migrate.ts`](src/migrate.ts) — the runtime runner: runs the same modules against the file, `PRAGMA user_version` counts what was applied
- [`src/sample-app.ts`](src/sample-app.ts) — opens the database, migrates it, wires `nodeSqliteDriver(db)`
- [`test/app.test.ts`](test/app.test.ts) — migrates, runs typed queries, checks rows and (with `assertType`) the inferred types

## The code and its typed results

Schema ([`migrations/001.do.users.ts`](migrations/001.do.users.ts)): `users (id integer primary key, name text not null, email text, profile json not null)`.

```ts
import { DatabaseSync } from "node:sqlite"
import { nodeSqliteDriver } from "dbtyper/sqlite"

const sqlite = new DatabaseSync(":memory:")
await migrate(sqlite)
const app = await exampleDb(nodeSqliteDriver(sqlite))
```

`?` parameters (an array), `INSERT … RETURNING`:

```ts
const rows = await app.query("insert into users (name, email, profile) values (?, ?, ?) returning id, name", [
	"ann",
	null, // email is nullable: null is accepted
	JSON.stringify({ theme: "dark" }),
])
// rows: { id: number; name: string }[]
```

`:name` parameters (an object keyed by the bare name), a nullable column and a JSON column:

```ts
const [user] = await app.query("select id, name, email, profile from users where id = :id", { id: 1 })
// user: { id: number; name: string; email: string | null; profile: string } | undefined
JSON.parse(user.profile) // a JSON column is TEXT in SQLite: typed string, parse it yourself
```

`@name` parameters and the the rowid (an unaliased `rowid` is keyed by the INTEGER PRIMARY KEY column, SQLT-15):

```ts
const byName = await app.query("select rowid, email from users where name = @name", { name: "bob" })
// byName: { id: number; email: string | null }[]
```

`stream` gives an async iterable of typed rows:

```ts
for await (const row of await app.stream("select id, name from users order by id")) {
	// row: { id: number; name: string }
}
```

## An untyped migration (RUN-45)

dbtyper does not parse an R-Tree `CREATE VIRTUAL TABLE` (only FTS5 tables are typed). [`migrations/003.do.spots.js`](migrations/003.do.spots.js) exports the real SQL as `generateSql()` (the runner runs it) and its schema effect as `effect()`; the chain reads both:

```ts
.applyUntyped(spots.generateSql(), { effect: spots.effect(), name: "003" })
// effect: create table spots (id integer, min_x real, max_x real);

const rows = await app.query("select min_x from spots")
// rows: { min_x: number | null }[]
```

The test inserts into the R-Tree table and checks the rows, so the declared effect matches the real table. See [docs/MIGRATIONS.md](../../docs/MIGRATIONS.md) "Untyped migration steps".

## Notes

- `node:sqlite` rows have a null prototype; the tests copy them with `{ ...row }` before `deepEqual`.
- The `test` script builds the root package once (`dist/`), because the runtime import of `dbtyper` resolves to the built files; the type check uses the sources through `paths`.

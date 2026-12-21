# Setup

Using dbtyper needs Node >= 22.13. Developing dbtyper itself (tests, lint, examples, benchmarks) needs Node 26: the repository tooling runs `.ts` files directly and uses newer APIs. CI builds and runs the runtime tests of the library on Node 22 and 26 (TEST-9).

```bash
npm install
npm run build
npm test
```

Database drivers are optional peer dependencies: install `postgres` for `dbtyper/postgres`, and `better-sqlite3` (or use Node's built-in `node:sqlite`) for `dbtyper/sqlite`.

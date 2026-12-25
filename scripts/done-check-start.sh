#!/bin/sh
# Start script of the Done-Checker (spec-driven METHOD §6.7, #307): builds dbtyper, makes a scratch consumer project
# (strict tsconfig, a link to the built dist, one starter file per dialect, a real SQLite file), optionally starts a
# postgres:16 container, writes a ready file and keeps running until it is stopped (the harness kills it when the check
# ends; the trap then removes the container).
#
#   scripts/done-check-start.sh [--run DIR] [--no-pg] [--no-wait]    start (foreground)
#   scripts/done-check-start.sh --stop [--run DIR]                    stop the container of an earlier start
#
# --run DIR   the Done-Checker run directory ({run}): scratch is DIR/done-check/scratch, ready file DIR/ready.
#             Without it: .done-check/scratch and .done-check/ready inside the checkout (gitignored).
# --no-pg     do not start PostgreSQL even when Docker is available (SQLite only).
#             With --run (the Done-Checker's bwrap sandbox: loopback-only network namespace) PostgreSQL is never started:
#             a container's published port lives in the host namespace and is unreachable from inside, and no postgres
#             binary is installed to run in the sandbox. List the psql-only clauses in the harness's --notes file
#             (briefs/done-check-notes.txt).
# --no-wait   write the ready file and exit; the container keeps running (stop it with --stop).
# The checker's command paths are relative to its working directory (the run directory with --run, else the checkout).
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
run=""; stop=0; pg=1; wait=1; sandboxed=0
while [ $# -gt 0 ]; do
	case "$1" in
	--run) run=$2; shift ;;
	--stop) stop=1 ;;
	--no-pg) pg=0 ;;
	--no-wait) wait=0 ;;
	*) echo "unknown argument: $1" >&2; exit 2 ;;
	esac
	shift
done

if [ -n "$run" ]; then
	run=$(cd "$run" && pwd)
	sandboxed=1; pg=0
	scratch="$run/done-check/scratch"; ready="$run/ready"; rel="done-check/scratch"
	tsc="code/node_modules/.bin/tsc"
else
	scratch="$root/.done-check/scratch"; ready="$root/.done-check/ready"; rel=".done-check/scratch"
	tsc="npx tsc"
fi
state="$(dirname "$ready")"
container_file="$state/pg-container"

stop_container() {
	if [ -f "$container_file" ]; then
		docker rm -fv "$(cat "$container_file")" >/dev/null 2>&1 || true
		rm -f "$container_file"
	fi
}
if [ "$stop" = 1 ]; then stop_container; echo "stopped"; exit 0; fi

mkdir -p "$state" "$scratch/src" "$scratch/node_modules/@types"
rm -f "$ready"

cd "$root"
echo "building dbtyper"
npm run build >"$state/build.log" 2>&1 || { tail -30 "$state/build.log" >&2; echo "build failed" >&2; exit 1; }

# The scratch project's own node_modules: the built package (the exports map and dist/, as a user sees it) and the
# dependencies of the starter files, linked from the checkout's node_modules (which the harness links in).
ln -sfn "$root" "$scratch/node_modules/dbtyper"
ln -sfn "$root/node_modules/postgres" "$scratch/node_modules/postgres"
ln -sfn "$root/node_modules/@types/node" "$scratch/node_modules/@types/node"
cat >"$scratch/package.json" <<'JSON'
{ "name": "done-check-scratch", "private": true, "type": "module" }
JSON
cat >"$scratch/tsconfig.json" <<'JSON'
{
	"compilerOptions": {
		"module": "nodenext",
		"target": "esnext",
		"types": ["node"],
		"allowImportingTsExtensions": true,
		"noEmit": true,
		"strict": true,
		"noUncheckedIndexedAccess": true,
		"exactOptionalPropertyTypes": true,
		"verbatimModuleSyntax": true,
		"isolatedModules": true,
		"moduleDetection": "force",
		"skipLibCheck": true
	},
	"include": ["src/**/*.ts"]
}
JSON

# Starter files: edit them (add migrations, queries); typecheck, then run.
cat >"$scratch/src/sqlite.ts" <<'TS'
// SQLite: a migration chain plus a query. Typecheck: tsc --noEmit -p <scratch>; run: node <scratch>/src/sqlite.ts
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { migration, sqlMigrations } from "dbtyper"
import { nodeSqliteDriver } from "dbtyper/sqlite"

const m1 = migration(`create table items (id integer primary key, name text not null, note text);`)
const m2 = migration(`alter table items add column qty integer not null default 0;`)

// Same SQL runs against the real file (app.db next to this folder); user_version counts the applied migrations.
const file = join(import.meta.dirname, "..", "app.db")
const sqlite = new DatabaseSync(file)
const chain = [m1, m2]
const done = (sqlite.prepare("pragma user_version").get() as { user_version: number }).user_version
for (const [i, sql] of chain.entries()) if (i >= done) sqlite.exec(sql + `;pragma user_version = ${i + 1}`)

const db = await sqlMigrations({ driver: nodeSqliteDriver(sqlite) })
	.apply(m1)
	.apply(m2)
	.database()

await db.query("insert into items (name, qty) values (?, ?)", ["a", 1])
const rows = await db.query("select id, name, note, qty from items order by id") // row type: see tsc / hover
console.log(rows)
sqlite.close()
TS
cat >"$scratch/src/postgres.ts" <<'TS'
// PostgreSQL: a migration chain plus a query; needs the URL in <scratch>/pg-url (written when Docker is available).
// Typecheck: tsc --noEmit -p <scratch>; run: node <scratch>/src/postgres.ts
import { readFileSync } from "node:fs"
import { join } from "node:path"
import postgres from "postgres"
import { migration, sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const m1 = migration(`create table items (id serial primary key, name text not null, note text);`)
const m2 = migration(`alter table items add column qty integer not null default 0;`)

const url = process.env["PG_URL"] ?? readFileSync(join(import.meta.dirname, "..", "pg-url"), "utf8").trim()
const sql = postgres(url, { max: 1, onnotice: () => {} })
try {
	await sql.unsafe("drop table if exists items")
	for (const m of [m1, m2]) await sql.unsafe(m)
	const db = await sqlMigrations({ driver: postgresSqlDriver({ sql }) })
		.apply(m1)
		.apply(m2)
		.database()
	await db.query("insert into items (name, qty) values ($1, $2)", ["a", 1])
	const rows = await db.query("select id, name, note, qty from items order by id")
	console.log(rows)
} finally {
	await sql.end({ timeout: 5 })
}
TS
# Create the real SQLite file with the starter schema (the starter re-applies nothing: user_version is set).
rm -f "$scratch/app.db"
sqlite3 "$scratch/app.db" "create table items (id integer primary key, name text not null, note text); alter table items add column qty integer not null default 0; pragma user_version = 2;"

pg_url=""
rm -f "$scratch/pg-url"
if [ "$pg" = 1 ] && command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
	stop_container
	port=$(node -e 'const s=require("node:net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
	name="dbtyper-done-check-$$"
	if docker run -d --rm --name "$name" -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=dbtyper \
		-p "127.0.0.1:$port:5432" postgres:16-alpine >"$state/pg-docker.log" 2>&1; then
		echo "$name" >"$container_file"
		n=0
		until docker exec "$name" pg_isready -U postgres -d dbtyper -h 127.0.0.1 >/dev/null 2>&1 && \
			PGPASSWORD=postgres psql "postgres://postgres:postgres@127.0.0.1:$port/dbtyper" -c "select 1" >/dev/null 2>&1; do
			n=$((n + 1)); [ "$n" -lt 60 ] || { echo "postgres not ready" >&2; stop_container; break; }
			sleep 1
		done
		if [ -f "$container_file" ]; then
			pg_url="postgres://postgres:postgres@127.0.0.1:$port/dbtyper"
			printf '%s\n' "$pg_url" >"$scratch/pg-url"
		fi
	else
		echo "docker run failed: $(tail -3 "$state/pg-docker.log")" >&2
	fi
fi

# The ready file is written last and atomically: the harness waits for it to be non-empty.
tmp="$ready.tmp"
{
	echo "Scratch consumer project of dbtyper (strict tsconfig; the built package is linked as \"dbtyper\"): $rel"
	echo "Files: $rel/src/sqlite.ts, $rel/src/postgres.ts (starters: a migration chain plus a query per dialect; edit them,"
	echo "or add files under $rel/src/)."
	echo "Typecheck (the row types are reported by tsc errors or by assigning to a wrong type): $tsc --noEmit -p $rel"
	if [ "$sandboxed" = 1 ]; then
		echo "Run a file (Node strips the types): the node wrapper runs only files under done-check/probes/; write a probe there that"
		echo "imports the scratch files or uses the built package (import from \"../scratch/node_modules/dbtyper/dist/...\" or"
		echo "\"../scratch/src/sqlite.ts\"); the scratch folder is read-write."
	else
		echo "Run a file (Node strips the types): node $rel/src/sqlite.ts"
	fi
	echo "SQLite file: $rel/app.db (starter schema: table items; inspect with: sqlite3 $rel/app.db \".schema\")"
	if [ -n "$pg_url" ]; then
		echo "PostgreSQL 16 URL: $pg_url (also in $rel/pg-url; node $rel/src/postgres.ts; inspect: psql \"$pg_url\" -c '\\d items')"
	else
		echo "PostgreSQL: not available ($([ "$sandboxed" = 1 ] && echo "no network outside the sandbox" || echo "no Docker")); only the typecheck of PostgreSQL migrations and queries is possible."
	fi
} >"$tmp"
mv "$tmp" "$ready"
echo "ready: $ready"

[ "$wait" = 1 ] || exit 0
trap 'stop_container; exit 0' TERM INT HUP
trap 'stop_container' EXIT
while :; do sleep 3600 & wait $!; done

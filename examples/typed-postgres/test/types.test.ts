import assert from "node:assert/strict"
import { test } from "node:test"

import { exampleDb } from "../src/example-schema.ts"
import type { PostgresDriver } from "dbtyper/postgres"
import { createDriver, jsonType, parseJsonText, sqlMigrations, type JsonText, type JsonValue } from "dbtyper"

test("exampleDb(..) resolves and exposes database()", async () => {
	const db = await exampleDb(createDriver<PostgresDriver>({ query: async () => [] }))
	assert.equal(typeof db.query, "function")
	assert.equal(typeof db.stream, "function")
})

// RUN-20, JSON-9: the typed-JSON exports of `dbtyper` type-check in a project that depends on it
test("jsonType, parseJsonText, JsonText and JsonValue come from dbtyper", async () => {
	const db = sqlMigrations({
		driver: createDriver<PostgresDriver>({ query: async () => [] }),
		jsonTypes: { "t.doc": jsonType<{ a: number }>() },
	})
		.apply("create table t (doc jsonb not null, raw json)")
		.database()
	const rows = await db.query("select doc, raw from t")
	const doc: { a: number } | undefined = rows[0]?.doc
	const raw: JsonValue | undefined = rows[0]?.raw
	assert.deepEqual([doc, raw], [undefined, undefined])
	assert.deepEqual(parseJsonText('{"a":1}' as JsonText<{ a: number }>).a, 1)
})

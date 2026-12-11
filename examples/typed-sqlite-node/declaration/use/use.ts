// #312: a consumer of the emitted .d.ts files (tsconfig.declaration-use.json): the exported db keeps its schema.
import { altered, countsByMood, getUsers } from "../../.logs/declaration/declaration/postgres.js"
import { db as sqliteDb } from "../../.logs/declaration/declaration/sqlite.js"

export async function useEmitted() {
	const users = await getUsers("00000000-0000-0000-0000-000000000000")
	const email: string = users[0]!.email
	const quantity: number | null = users[0]!.quantity
	const moods = await countsByMood()
	const mood: "happy" | "sad" = moods[0]!.m
	const rows = await altered.query(`select id, s, c from t3`)
	const s: "a" | "b" | "c" | null = rows[0]!.s
	const named = await sqliteDb.query(`select name, bio from users`)
	const name: string = named[0]!.name
	// @ts-expect-error: no such column in the emitted schema
	await sqliteDb.query(`select nope from users`)
	return { email, quantity, mood, s, name }
}

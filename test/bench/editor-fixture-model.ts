// The schema history of the editor-speed fixture (#219): 200 migrations over 40 tables, the same history for
// PostgreSQL and SQLite. Ten "core" tables have fixed columns the queries use (editor-fixture-queries.ts); thirty
// other tables and extra columns of the core tables come from a seeded generator, so every run writes the same files.
// The mix is shaped like an application's history: CREATE TABLE with foreign keys, ADD / RENAME / DROP COLUMN,
// CREATE / DROP INDEX, views, and a few data fixes.

/** What differs between the two engines, as data. */
export type FixtureDialect = {
	readonly name: "postgres" | "sqlite"
	readonly id: string
	readonly int: string
	readonly text: string
	readonly money: string
	readonly bool: string
	readonly time: string
	readonly trueLit: string
	readonly falseLit: string
	readonly now: string
	/** `ALTER TABLE t ALTER COLUMN c …` forms the engine has; empty when it has none. */
	readonly alterColumn: readonly string[]
}

export const fixtureDialects: readonly FixtureDialect[] = [
	{
		name: "postgres",
		id: "serial primary key",
		int: "integer",
		text: "text",
		money: "numeric(12, 2)",
		bool: "boolean",
		time: "timestamptz",
		trueLit: "true",
		falseLit: "false",
		now: "now()",
		alterColumn: ["drop not null", "set default 0"],
	},
	{
		name: "sqlite",
		id: "integer primary key",
		int: "integer",
		text: "text",
		money: "real",
		bool: "integer",
		time: "text",
		trueLit: "1",
		falseLit: "0",
		now: "CURRENT_TIMESTAMP",
		alterColumn: [],
	},
]

type ColumnKind = "int" | "text" | "money" | "bool" | "time"
type Column = { name: string; kind: ColumnKind; notNull: boolean; ref?: string }
type CoreTable = { name: string; columns: Column[]; later: Column[] }

const col = (name: string, kind: ColumnKind, notNull = false, ref?: string): Column =>
	ref === undefined ? { name, kind, notNull } : { name, kind, notNull, ref }

/** The core tables: `columns` come with CREATE TABLE, `later` with ADD COLUMN migrations. */
const CORE: readonly CoreTable[] = [
	{
		name: "users",
		columns: [col("email", "text", true), col("display_name", "text"), col("created_at", "time", true)],
		later: [col("country_code", "text"), col("is_active", "bool", true)],
	},
	{
		name: "categories",
		columns: [col("name", "text", true), col("parent_id", "int", false, "categories")],
		later: [],
	},
	{
		name: "products",
		columns: [
			col("category_id", "int", true, "categories"),
			col("sku", "text", true),
			col("title", "text", true),
			col("price", "money", true),
		],
		later: [col("is_archived", "bool", true)],
	},
	{ name: "warehouses", columns: [col("name", "text", true), col("region", "text", true)], later: [] },
	{
		name: "orders",
		columns: [col("user_id", "int", true, "users"), col("status", "text", true), col("created_at", "time", true)],
		later: [col("total", "money"), col("shipped_at", "time")],
	},
	{
		name: "order_items",
		columns: [
			col("order_id", "int", true, "orders"),
			col("product_id", "int", true, "products"),
			col("quantity", "int", true),
			col("unit_price", "money", true),
		],
		later: [col("discount", "money")],
	},
	{
		name: "payments",
		columns: [col("order_id", "int", true, "orders"), col("amount", "money", true), col("method", "text", true)],
		later: [col("paid_at", "time")],
	},
	{
		name: "shipments",
		columns: [col("order_id", "int", true, "orders"), col("warehouse_id", "int", true, "warehouses")],
		later: [col("carrier", "text"), col("delivered_at", "time")],
	},
	{
		name: "reviews",
		columns: [
			col("product_id", "int", true, "products"),
			col("user_id", "int", true, "users"),
			col("rating", "int", true),
		],
		later: [col("body", "text")],
	},
	{
		name: "addresses",
		columns: [col("user_id", "int", true, "users"), col("city", "text", true), col("postcode", "text")],
		later: [col("is_default", "bool", true)],
	},
]

// prettier-ignore
const NOUNS = ["audit", "badge", "campaign", "device", "export", "feature", "gift", "invoice", "job", "kiosk", "ledger", "mailing", "note", "offer", "partner", "quota", "refund", "session", "tag", "upload", "voucher", "webhook", "zone", "alert", "bundle", "coupon", "draft", "event", "flag", "group"]
const STEMS = ["owner", "label", "batch", "sync", "token", "source", "target", "retry", "state", "scope"]
const TAILS: readonly [string, ColumnKind][] = [
	["_id", "int"],
	["_count", "int"],
	["_text", "text"],
	["_note", "text"],
	["_at", "time"],
	["_flag", "bool"],
	["_amount", "money"],
]

/** mulberry32: the same sequence on every run. */
function random(seed: number) {
	let s = seed
	const next = () => {
		s = (s + 0x6d2b79f5) | 0
		let t = Math.imul(s ^ (s >>> 15), 1 | s)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
	const int = (n: number) => Math.floor(next() * n)
	const pick = <T>(list: readonly T[]): T => list[int(list.length)] as T
	return { int, pick }
}

/** The SQL text of each of the 200 migrations of one dialect, in order. */
export function fixtureMigrations(d: FixtureDialect): string[] {
	const { int, pick } = random(219)
	const type = (kind: ColumnKind) => d[kind]
	const defaultOf = (c: Column) =>
		!c.notNull || c.ref !== undefined
			? ""
			: ` default ${c.kind === "text" ? "''" : c.kind === "bool" ? d.falseLit : c.kind === "time" ? d.now : "0"}`
	const columnSql = (c: Column, withDefault: boolean) =>
		`${c.name} ${type(c.kind)}${c.notNull ? " not null" : ""}${withDefault ? defaultOf(c) : ""}` +
		(c.ref === undefined ? "" : ` references ${c.ref} (id)`)

	/** Every table and its extra (generated) columns: only these are renamed or dropped. */
	const extras = new Map<string, Column[]>()
	const tables: string[] = []
	const out: string[] = []
	let indexNo = 0
	const indexes: string[] = []
	let viewNo = 0
	const views: string[] = []

	const newExtra = (table: string): Column => {
		const [tail, kind] = pick(TAILS)
		let name = `${pick(STEMS)}${tail}`
		const core = CORE.find(t => t.name === table)
		const taken = new Set(
			[...(extras.get(table) ?? []), ...(core ? [...core.columns, ...core.later] : [])].map(c => c.name),
		)
		while (taken.has(name)) name = `${name}_${int(10)}`
		return col(name, kind, int(4) === 0)
	}
	/** `own`: the columns of a filler table, which later migrations may rename or drop (core columns stay). */
	const createTable = (name: string, columns: Column[], own: boolean) => {
		tables.push(name)
		extras.set(name, own ? columns.filter(c => c.ref === undefined).map(c => ({ ...c })) : [])
		const lines = [`id ${d.id}`, ...columns.map(c => columnSql(c, false))]
		return `create table ${name} (\n\t${lines.join(",\n\t")}\n);`
	}
	const addExtra = (table: string) => {
		const c = newExtra(table)
		extras.get(table)?.push(c)
		return `alter table ${table} add column ${columnSql(c, true)};`
	}
	const createIndex = () => {
		const table = pick(tables)
		const cols = extras.get(table) ?? []
		const target = cols.length > 0 && int(2) === 0 ? pick(cols).name : "id"
		const name = `ix_${table}_${++indexNo}`
		indexes.push(name)
		return `create index ${name} on ${table} (${target});`
	}

	// The thirty other tables: two to six columns each, some with a foreign key to a core table.
	const fillers = NOUNS.map((noun, i) => {
		const columns: Column[] = []
		const n = 2 + int(5)
		for (let k = 0; k < n; k++) {
			const [tail, kind] = pick(TAILS)
			const name = `${pick(STEMS)}${tail}`
			if (!columns.some(c => c.name === name)) columns.push(col(name, kind, int(3) === 0))
		}
		if (i % 3 === 0) columns.push(col("user_id", "int", false, "users"))
		return { name: `${noun}s`, columns }
	})

	// 1..40: every table (the core ones first), each CREATE TABLE with an index.
	for (const t of CORE) out.push(`${createTable(t.name, t.columns, false)}\n${createIndex()}`)
	for (const t of fillers) out.push(`${createTable(t.name, t.columns, true)}\n${createIndex()}`)

	// The core ADD COLUMNs, spread over the history; the rest is a seeded mix.
	const coreAdds = CORE.flatMap(t => t.later.map(c => `alter table ${t.name} add column ${columnSql(c, true)};`))
	while (out.length < 200) {
		const step = out.length
		if (step % 12 === 3 && coreAdds.length > 0) {
			out.push(coreAdds.shift() as string)
			continue
		}
		const table = pick(tables)
		const cols = extras.get(table) ?? []
		const roll = int(20)
		if (roll < 6 || cols.length === 0) out.push(`${addExtra(table)}\n${addExtra(table)}`)
		else if (roll < 9) {
			const c = pick(cols)
			const to = `${c.name}_v${step}`
			out.push(`alter table ${table} rename column ${c.name} to ${to};`)
			c.name = to
		} else if (roll < 11) {
			const c = cols.splice(int(cols.length), 1)[0] as Column
			out.push(`alter table ${table} drop column ${c.name};`)
		} else if (roll < 15) out.push(`${createIndex()}\n${createIndex()}`)
		else if (roll < 16 && indexes.length > 0) out.push(`drop index ${indexes.splice(int(indexes.length), 1)[0]};`)
		else if (roll < 18) {
			const name = `v_report_${++viewNo}`
			views.push(name)
			out.push(viewSql(name, viewNo))
		} else if (roll < 19 && d.alterColumn.length > 0 && cols.some(c => c.kind === "int" && c.notNull)) {
			const c = cols.find(k => k.kind === "int" && k.notNull) as Column
			out.push(`alter table ${table} alter column ${c.name} ${pick(d.alterColumn)};`)
			c.notNull = false
		} else out.push(`delete from ${table} where id < 0;`)
	}
	if (coreAdds.length > 0) throw new Error("editor fixture: core columns left over")
	return out
}

/** A reporting view over core columns that no later migration changes. */
function viewSql(name: string, n: number): string {
	const shapes = [
		`select o.id, o.user_id, o.status, o.created_at from orders o where o.status <> 'cancelled'`,
		`select p.id, p.sku, p.title, c.name as category from products p join categories c on c.id = p.category_id`,
		`select u.id, u.email, count(o.id) as order_count from users u left join orders o on o.user_id = u.id group by u.id, u.email`,
		`select w.region, count(s.id) as shipment_count from shipments s join warehouses w on w.id = s.warehouse_id group by w.region`,
		`select r.product_id, avg(r.rating) as avg_rating, count(*) as review_count from reviews r group by r.product_id`,
	]
	const body = shapes[n % shapes.length] as string
	return `create view ${name} as ${body};`
}

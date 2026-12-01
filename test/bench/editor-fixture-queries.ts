// The queries of the editor-speed fixture (#219), over the core tables of editor-fixture-model.ts.
import type { FixtureDialect } from "./editor-fixture-model.ts"

/** The 30-line report query: a CTE, five joins (plus two left joins), GROUP BY, HAVING and a window function. */
export function bigQuery(d: FixtureDialect): string {
	return `
		with recent_orders as (
			select o.id, o.user_id, o.created_at, o.total
			from orders o
			where o.created_at >= :since and o.status <> 'cancelled'
		)
		select
			u.id as user_id,
			u.email,
			u.country_code,
			c.name as category_name,
			w.region,
			count(distinct ro.id) as order_count,
			sum(oi.quantity * oi.unit_price) as revenue,
			avg(r.rating) as avg_rating,
			max(s.delivered_at) as last_delivery,
			rank() over (partition by w.region order by sum(oi.quantity * oi.unit_price) desc) as region_rank
		from recent_orders ro
		join users u on u.id = ro.user_id
		join order_items oi on oi.order_id = ro.id
		join products p on p.id = oi.product_id
		join categories c on c.id = p.category_id
		join shipments s on s.order_id = ro.id
		left join warehouses w on w.id = s.warehouse_id
		left join reviews r on r.product_id = p.id and r.user_id = u.id
		where u.is_active = ${d.trueLit} and p.is_archived = ${d.falseLit}
		group by u.id, u.email, u.country_code, c.name, w.region
		having count(distinct ro.id) > :minOrders
		order by revenue desc
		limit 50
	`
}

/** Twenty everyday queries: lookups, inserts with RETURNING, updates, deletes, small joins. */
export function crudQueries(d: FixtureDialect): readonly { sql: string; params?: string }[] {
	return [
		{ sql: `select id, email, display_name from users where id = :id`, params: `{ id: 1 }` },
		{ sql: `select id, email from users where email = :email`, params: `{ email: "a@b.c" }` },
		{
			sql: `insert into users (email, display_name, created_at) values (:email, :name, ${d.now}) returning id`,
			params: `{ email: "a@b.c", name: "A" }`,
		},
		{ sql: `update users set display_name = :name where id = :id`, params: `{ name: "B", id: 1 }` },
		{ sql: `delete from addresses where user_id = :userId`, params: `{ userId: 1 }` },
		{ sql: `select id, name, parent_id from categories order by name` },
		{
			sql: `select id, sku, title, price from products where category_id = :categoryId and is_archived = ${d.falseLit} order by title limit 20`,
			params: `{ categoryId: 1 }`,
		},
		{
			sql: `insert into products (category_id, sku, title, price) values (:categoryId, :sku, :title, :price) returning id, sku`,
			params: `{ categoryId: 1, sku: "S", title: "T", price: 1 }`,
		},
		{ sql: `update products set price = :price where id = :id`, params: `{ price: 2, id: 1 }` },
		{
			sql: `select o.id, o.status, o.total, o.created_at from orders o where o.user_id = :userId order by o.created_at desc limit 10`,
			params: `{ userId: 1 }`,
		},
		{
			sql: `insert into orders (user_id, status, created_at) values (:userId, 'new', ${d.now}) returning id, status`,
			params: `{ userId: 1 }`,
		},
		{ sql: `update orders set status = :status where id = :id`, params: `{ status: "paid", id: 1 }` },
		{
			sql: `select oi.id, oi.quantity, oi.unit_price, p.title from order_items oi join products p on p.id = oi.product_id where oi.order_id = :orderId`,
			params: `{ orderId: 1 }`,
		},
		{
			sql: `insert into order_items (order_id, product_id, quantity, unit_price) values (:orderId, :productId, :quantity, :price)`,
			params: `{ orderId: 1, productId: 1, quantity: 1, price: 1 }`,
		},
		{
			sql: `select id, amount, method, paid_at from payments where order_id = :orderId`,
			params: `{ orderId: 1 }`,
		},
		{
			sql: `insert into payments (order_id, amount, method) values (:orderId, :amount, :method) returning id`,
			params: `{ orderId: 1, amount: 1, method: "card" }`,
		},
		{
			sql: `select s.id, s.carrier, s.delivered_at, w.name as warehouse from shipments s join warehouses w on w.id = s.warehouse_id where s.order_id = :orderId`,
			params: `{ orderId: 1 }`,
		},
		{
			sql: `select r.id, r.rating, r.body, u.display_name from reviews r join users u on u.id = r.user_id where r.product_id = :productId order by r.id desc`,
			params: `{ productId: 1 }`,
		},
		{
			sql: `select count(*) as n from orders where status = :status`,
			params: `{ status: "new" }`,
		},
		{
			sql: `select id, city, postcode from addresses where user_id = :userId and is_default = ${d.trueLit}`,
			params: `{ userId: 1 }`,
		},
	]
}

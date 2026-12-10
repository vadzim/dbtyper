import Database from 'better-sqlite3'
import { DatabaseSync } from 'node:sqlite'
import postgres from 'postgres'
let pg; try { pg = (await import('pg')).default } catch { console.log('pg not installed') }
const t = async (n, f) => { try { console.log(n, 'OK', JSON.stringify(await f())) } catch (e) { console.log(n, 'THROWS', e.constructor.name, e.message.slice(0,120)) } }
const b = new Database(':memory:'); b.exec('create table u(id int, email text)'); b.exec("insert into u values (1,'x')")
await t('better-sqlite3 named', () => { b.prepare('update u set email=@e where id=@id').run({e: undefined, id: 1}); return b.prepare('select email from u').get() })
await t('better-sqlite3 positional', () => { b.prepare('update u set email=? where id=?').run(undefined, 1); return b.prepare('select email from u').get() })
const n = new DatabaseSync(':memory:'); n.exec('create table u(id int, email text)'); n.exec("insert into u values (1,'x')")
await t('node:sqlite named', () => { n.prepare('update u set email=:e where id=:id').run({e: undefined, id: 1}); return n.prepare('select email from u').get() })
await t('node:sqlite positional', () => { n.prepare('update u set email=? where id=?').run(undefined, 1); return n.prepare('select email from u').get() })
const url = 'postgres://postgres:pg@127.0.0.1:55433/postgres'
if (pg) { const c = new pg.Client({connectionString: url}); await c.connect(); await c.query('create temp table u(id int, email text)'); await c.query("insert into u values (1,'x')")
 await t('pg', async () => { await c.query('update u set email=$1 where id=$2', [undefined, 1]); return (await c.query('select email from u')).rows }); await c.end() }
const s = postgres(url, {max:1}); await s.unsafe('create temp table u(id int, email text)'); await s.unsafe("insert into u values (1,'x')")
await t('postgres.js default', async () => { await s.unsafe('update u set email=$1 where id=$2', [undefined, 1]); return await s.unsafe('select email from u') })
await t('postgres.js tagged', async () => { await s`update u set email=${undefined} where id=${1}`; return await s`select email from u` })
await s.end()

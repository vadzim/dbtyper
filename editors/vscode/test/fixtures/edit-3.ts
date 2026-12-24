// SYNTAX TEST "source.ts" "EDIT-3: calls that take SQL as the first literal argument"
db.query("select id from users")
//        ^^^^^^ keyword.other.sql
//                       ^^^^^ meta.embedded.block.sql
//                       ^^^^^ - string.quoted.double.ts
db.query('select id from users')
//        ^^^^^^ keyword.other.sql
//                       ^^^^^ - string.quoted.single.ts
db.query(`select id from users`)
//        ^^^^^^ keyword.other.sql
//                       ^^^^^ - string.template.ts
db.queryUntyped("select id from users")
//               ^^^^^^ keyword.other.sql
//                              ^^^^^ meta.embedded.block.sql
//                              ^^^^^ - string.quoted.double.ts
db.queryUntyped('select id from users')
//               ^^^^^^ keyword.other.sql
//                              ^^^^^ - string.quoted.single.ts
db.queryUntyped(`select id from users`)
//               ^^^^^^ keyword.other.sql
//                              ^^^^^ - string.template.ts
db.stream("select id from users")
//         ^^^^^^ keyword.other.sql
//                        ^^^^^ meta.embedded.block.sql
//                        ^^^^^ - string.quoted.double.ts
db.stream('select id from users')
//         ^^^^^^ keyword.other.sql
//                        ^^^^^ - string.quoted.single.ts
db.stream(`select id from users`)
//         ^^^^^^ keyword.other.sql
//                        ^^^^^ - string.template.ts
db.streamUntyped("select id from users")
//                ^^^^^^ keyword.other.sql
//                               ^^^^^ meta.embedded.block.sql
//                               ^^^^^ - string.quoted.double.ts
db.streamUntyped('select id from users')
//                ^^^^^^ keyword.other.sql
//                               ^^^^^ - string.quoted.single.ts
db.streamUntyped(`select id from users`)
//                ^^^^^^ keyword.other.sql
//                               ^^^^^ - string.template.ts
db.apply("select id from users")
//        ^^^^^^ keyword.other.sql
//                       ^^^^^ meta.embedded.block.sql
//                       ^^^^^ - string.quoted.double.ts
db.apply('select id from users')
//        ^^^^^^ keyword.other.sql
//                       ^^^^^ - string.quoted.single.ts
db.apply(`select id from users`)
//        ^^^^^^ keyword.other.sql
//                       ^^^^^ - string.template.ts
db.applyUntyped("select id from users")
//               ^^^^^^ keyword.other.sql
//                              ^^^^^ meta.embedded.block.sql
//                              ^^^^^ - string.quoted.double.ts
db.applyUntyped('select id from users')
//               ^^^^^^ keyword.other.sql
//                              ^^^^^ - string.quoted.single.ts
db.applyUntyped(`select id from users`)
//               ^^^^^^ keyword.other.sql
//                              ^^^^^ - string.template.ts
migration("create table t (id int)")
//         ^^^^^^ keyword.other.sql
//                ^^^^^ keyword.other.sql
migration('create table t (id int)')
//         ^^^^^^ keyword.other.sql
migration(`create table t (id int)`)
//         ^^^^^^ keyword.other.sql
db?.query(
  "select 1")
// ^^^^^^ keyword.other.sql
db.queryUntyped<Row>("select 1")
//                    ^^^^^^ keyword.other.sql
this.db?.stream<Row>("select 1")
//                    ^^^^^^ keyword.other.sql
fn.apply(thisArg, ["select"])
//                  ^^^^^^ - keyword.other.sql
//                  ^^^^^^ string.quoted.double.ts
db.query(sqlText)
//       ^^^^^^^ - keyword.other.sql
db.query2("select 1")
//         ^^^^^^ - keyword.other.sql
//         ^^^^^^ string.quoted.double.ts
remigration("select 1")
//           ^^^^^^ - keyword.other.sql
//           ^^^^^^ string.quoted.double.ts
db.query("select id from users where " + cond)
//        ^^^^^^ keyword.other.sql
//                             ^^^^^ keyword.other.sql
//                                     ^ keyword.operator.arithmetic.ts
//                                       ^^^^ variable.other.readwrite.ts
//                                       ^^^^ - meta.embedded.block.sql
db.query(`
  select id
//^^^^^^ keyword.other.sql
  from users
//^^^^ keyword.other.sql
  where id = :id
//^^^^^ keyword.other.sql
//           ^^^ variable.parameter.named.sql
`, { id })
//   ^^ - meta.embedded.block.sql
//   ^^ variable.other.readwrite.ts
// ^ - meta.embedded.block.sql

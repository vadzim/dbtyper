// SYNTAX TEST "source.ts" "EDIT-7: SQL scopes"
db.query("select a from b where x = 'a''b' or y = :id")
//        ^^^^^^ keyword.other.sql
//                                  ^^^^^^ string.quoted.single.sql
//                                                ^^^ variable.parameter.named.sql
db.query(`select E'a\n', $$x$$, $fn$x$fn$, "Col", arr[1], 42, 1.5e3`)
//               ^^^^^^ string.quoted.single.sql
//                       ^^^^^ string.quoted.other.dollar.sql
//                              ^^^^^^^^^ string.quoted.other.dollar.sql
//                                         ^^^^^ meta.identifier.quoted.sql
//                                         ^^^^^ - string.quoted.single.sql
//                                                   ^^^ - variable
//                                                   ^^^ - entity
//                                                        ^^ constant.numeric.sql
//                                                            ^^^^^ constant.numeric.sql
db.query(`select 1 -- c
//                 ^^ comment.line.double-dash.sql
//                 ^^^^ comment.line.double-dash.sql
  /* c */ :id, @id, $id, $1, ?, ?1, a::int, a || b`)
//^^^^^^^ comment.block.sql
//        ^^^ variable.parameter.named.sql
//             ^^^ variable.parameter.named.sql
//                  ^^^ variable.parameter.named.sql
//                       ^^ variable.parameter.positional.sql
//                           ^ variable.parameter.positional.sql
//                              ^^ variable.parameter.positional.sql
//                                   ^^ keyword.operator.cast.sql
//                                            ^^ keyword.operator.sql

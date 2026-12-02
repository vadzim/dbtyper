// SYNTAX TEST "source.ts" "EDIT-5: ${...} stays TypeScript, SQL goes on after }"
db.query(`select ${col} from users where id = ${ids.map(f)}`)
//        ^^^^^^ keyword.other.sql
//                 ^^^ meta.template.expression.ts
//                 ^^^ variable.other.readwrite.ts
//                 ^^^ - keyword.other.sql
//                      ^^^^ keyword.other.sql
//                           ^^^^^ meta.embedded.block.sql
//                                              ^^^ variable.other.object.ts
//                                                  ^^^ meta.function-call.ts
//                                 ^^^^^ keyword.other.sql

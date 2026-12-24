// SYNTAX TEST "source.tsx" "EDIT-3: .tsx files"
db.query("select id from users")
//        ^^^^^^ keyword.other.sql
//                       ^^^^^ - string.quoted.double.ts
db.queryUntyped<Row>("select 1")
//                    ^^^^^^ keyword.other.sql
fn.apply(thisArg, ["select"])
//                  ^^^^^^ - keyword.other.sql

// SYNTAX TEST "source.js" "EDIT-3: .js files"
db.query("select id from users")
//        ^^^^^^ keyword.other.sql
//                       ^^^^^ - string.quoted.double.ts
db.stream("select 1")
//         ^^^^^^ keyword.other.sql
fn.apply(thisArg, ["select"])
//                  ^^^^^^ - keyword.other.sql

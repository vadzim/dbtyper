// SYNTAX TEST "source.ts" "EDIT-4: a literal after /* sql */"
const q = /* sql */ "select 1"
//                   ^^^^^^ keyword.other.sql
const q2 = /*sql*/ `select 1`
//                  ^^^^^^ keyword.other.sql
const q3 = /* SQL */ 'select 1'
//                    ^^^^^^ keyword.other.sql
const q4 = /* sqlx */ "select 1"
//                     ^^^^^^ - keyword.other.sql
//                     ^^^^^^ string.quoted.double.ts

// #400 (a bug fix, by the implementer): ERR-24's suggestion is the first column in declaration order (SEL-9's rule);
// a table that keeps no order (built by hand) gives the alphabetically first, whatever order TypeScript lists its
// columns in (tsc 6 and tsc 7 may differ).
import type { SqlTypeShape } from "../../src/core/sql-type-shape.ts"
import type { SortedNames, WithTableColumnSuggestion } from "../../src/parser/name-suggest.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

expectType<SortedNames<"nane" | "name" | "nama">>(toBe<["nama", "name", "nane"]>())
expectType<SortedNames<"nama" | "nane" | "name">>(toBe<["nama", "name", "nane"]>())

type Col = SqlTypeShape
type Ab = { kind: "table"; columns: { name: Col; nama: Col } }
type Ba = { kind: "table"; columns: { nama: Col; name: Col } }
type Suggested<T> = T extends { __sql_error_suggestion__: infer N } ? N : null
// `namx` is one edit from both `name` and `nama`
expectType<Suggested<WithTableColumnSuggestion<{}, Ab, "namx">>>(toBe<"nama">())
expectType<Suggested<WithTableColumnSuggestion<{}, Ba, "namx">>>(toBe<"nama">())

// #400 (a bug fix, by the implementer): ERR-23 suggests one word when two clause keywords are one edit from the
// misspelling, and that word does not depend on the order TypeScript lists a union in (tsc 6 and tsc 7 may differ):
// the alphabetically first, a fixed rule as SEL-9 and ERR-24 take the first declared.
import type { AlphabeticallyFirst, ClosestName } from "../../src/parser/name-suggest.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

// the same two words, declared in either order, give the same one
type Natural = "natural" | "lateral"
type Lateral = "lateral" | "natural"
expectType<AlphabeticallyFirst<Natural>>(toBe<"lateral">())
expectType<AlphabeticallyFirst<Lateral>>(toBe<"lateral">())
// a tie between words as ERR-23 sees them: `nateral` is one edit from both
type NearEach<W extends string, K extends string> = K extends string ? ClosestName<W, [K]> : never
expectType<AlphabeticallyFirst<NearEach<"nateral", "natural" | "lateral">>>(toBe<"lateral">())
expectType<AlphabeticallyFirst<NearEach<"nateral", "lateral" | "natural">>>(toBe<"lateral">())
// a prefix before the longer word, one word as itself, none as never
expectType<AlphabeticallyFirst<"limits" | "limit" | "offset">>(toBe<"limit">())
expectType<AlphabeticallyFirst<"where">>(toBe<"where">())
expectType<[AlphabeticallyFirst<never>] extends [never] ? true : false>(toBe<true>())

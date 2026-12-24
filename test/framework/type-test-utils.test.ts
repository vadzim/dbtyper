import { describe, it } from "node:test"
import { expectType, toBe, type Matches } from "../test-utils/type-test-utils.ts"
import type { ErrorCode, ErrorMessage } from "../test-utils/error-test-utils.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"

type A1 = { a: 1 }
type A2 = { a: 2 }
type AAny = { a: any }
type ANever = { a: never }
type AUnknown = { a: unknown }

expectType<A1>(toBe<A1>())

expectType<A1>(
	// @ts-expect-error
	toBe<A2>(),
)

expectType<A1>(
	// @ts-expect-error
	toBe<AUnknown>(),
)

expectType<AUnknown>(
	// @ts-expect-error
	toBe<A1>(),
)

expectType<A1>(
	// @ts-expect-error
	toBe<AAny>(),
)

expectType<AAny>(
	// @ts-expect-error
	toBe<A1>(),
)

expectType<AAny>(
	// @ts-expect-error
	toBe<AAny>(),
)

expectType<ANever>(
	// @ts-expect-error
	toBe<ANever>(),
)

expectType<ANever>(
	// @ts-expect-error
	toBe<AAny>(),
)

expectType<AAny>(
	// @ts-expect-error
	toBe<ANever>(),
)

// #438: the never-safe helpers. `never` in (a `GetQueryError` on the migrations, not `.database()`) must not turn into
// the `true`, `false`, `null` or code an assertion expects.
type E2300 = DbtyperError<2300, "Unknown column x">
expectType<ErrorCode<E2300>>(toBe<2300>())
expectType<ErrorCode<null>>(toBe<null>())
expectType<ErrorMessage<E2300>>(toBe<"Unknown column x">())
expectType<ErrorMessage<null>>(toBe<null>())
expectType<Matches<E2300, DbtyperError<2300, string>>>(toBe<true>())
expectType<Matches<null, DbtyperError<2300, string>>>(toBe<false>())

expectType<ErrorCode<never>>(
	// @ts-expect-error
	toBe<null>(),
)
expectType<ErrorMessage<never>>(
	// @ts-expect-error
	toBe<null>(),
)
expectType<Matches<never, DbtyperError<2300, string>>>(
	// @ts-expect-error
	toBe<true>(),
)
expectType<Matches<[E2300, never], [E2300, E2300]>>(
	// @ts-expect-error
	toBe<true>(),
)

describe("type test utils", () => {
	it("should run", () => {})
})

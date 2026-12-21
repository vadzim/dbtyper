/**
 * PGT-36: `postgres` 4 clients are created with `infer: true` (4's default is `false`, which the driver rejects).
 * Spread into the options of a test client: `postgres 3` ignores the key, and the spread keeps `postgres` 3's
 * `Options` type from rejecting it as an unknown property.
 */
export const pgInferOptions = { infer: true }

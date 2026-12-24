/**
 * What a `json` / `jsonb` value holds when dbtyper knows no shape for it (PGT-11, PGT-Q1 option A). A structural
 * JSON type (JSON-2) is carried in the shape's `arg` as `{ json: T }` (see src/core/sql-type-shape.ts).
 */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

/**
 * PGT-43: the schema changes a DO body holds (text only, no monad): `CREATE`, `ALTER` or `DROP` of a TABLE, TYPE, VIEW
 * or SCHEMA (after OR REPLACE, TEMP, TEMPORARY, UNLOGGED, MATERIALIZED), where an `ALTER TABLE` counts only when it
 * renames the table or adds, drops, renames or alters a column, or adds a primary key. Case-insensitive, comments
 * ignored, text inside string literals included (`EXECUTE 'alter table …'`). Read only for a DO block PGT-42 does not
 * unwrap, so its cost is off the common path.
 */
export type DoBodySchemaChanges<Body extends string> = SchemaChangesIn<` ${Spaced<NoComments<Lowercase<Body>>>} `>

/** The phrases found, as the message names them (`CREATE TABLE, ALTER TABLE`), or `never`. */
type SchemaChangesIn<S extends string> = VerbHits<S, "create"> | VerbHits<S, "alter"> | VerbHits<S, "drop">

type VerbHits<S extends string, Verb extends string> = S extends `${string} ${Verb} ${infer Rest}`
	? ObjectAfterVerb<SkipModifiers<TrimSpaces<Rest>>, Verb> | VerbHits<Rest, Verb>
	: never

type Modifier = "or replace" | "temporary" | "temp" | "unlogged" | "materialized" | "if exists" | "if not exists"

type SkipModifiers<S extends string> = S extends `${Modifier} ${infer R}` ? SkipModifiers<TrimSpaces<R>> : S

type SchemaObject = "table" | "type" | "view" | "schema"

type ObjectAfterVerb<S extends string, Verb extends string> = S extends `${infer O extends SchemaObject} ${infer Rest}`
	? Verb extends "alter"
		? O extends "table"
			? AlterTableChangesSchema<StatementPart<Rest>> extends true
				? "ALTER TABLE"
				: never
			: `ALTER ${Uppercase<O>}`
		: `${Uppercase<Verb>} ${Uppercase<O>}`
	: never

/** The text of one statement: up to the next `;`. */
type StatementPart<S extends string> = S extends `${infer P};${string}` ? ` ${P} ` : ` ${S} `

type ConstraintWord = "constraint" | "primary" | "unique" | "foreign" | "check" | "exclude"

/** An ALTER TABLE that renames the table, adds / drops / renames / alters a column, or adds a primary key. */
type AlterTableChangesSchema<S extends string> =
	RenameChangesSchema<S> extends true
		? true
		: S extends `${string} primary key${string}`
			? S extends `${string} drop ${string}`
				? true
				: S extends `${string} add ${string}`
					? true
					: false
			: S extends `${string} alter ${infer W} ${string}`
				? W extends "constraint"
					? false
					: true
				: AddOrDropColumn<S, "add"> extends true
					? true
					: AddOrDropColumn<S, "drop">

/** `RENAME TO` (the table) or `RENAME [COLUMN] a TO b`; `RENAME CONSTRAINT` does not count. */
type RenameChangesSchema<S extends string> = S extends `${string} rename ${infer Rest}`
	? TrimSpaces<Rest> extends `constraint ${string}`
		? RenameChangesSchema<Rest>
		: true
	: false

type AddOrDropColumn<S extends string, Verb extends string> = S extends `${string} ${Verb} ${infer Rest}`
	? TrimSpaces<Rest> extends `${ConstraintWord} ${string}` | `${ConstraintWord}(${string}`
		? AddOrDropColumn<Rest, Verb>
		: true
	: false

type TrimSpaces<S extends string> = S extends ` ${infer R}` ? TrimSpaces<R> : S

/** Line and block comments dropped (a `--` comment ends at the line end). */
type NoComments<S extends string, Acc extends string = ""> = S extends `${infer A}--${infer B}`
	? B extends `${string}\n${infer C}`
		? NoComments<C, `${Acc}${A} `>
		: `${Acc}${A}`
	: S extends `${infer A}/*${infer B}`
		? B extends `${string}*/${infer C}`
			? NoComments<C, `${Acc}${A} `>
			: `${Acc}${A}`
		: `${Acc}${S}`

/** Line breaks, tabs, quotes and brackets as spaces, so words are separated by spaces only. */
type Spaced<S extends string> = Replace<Replace<Replace<Replace<Replace<Replace<S, "\n">, "\r">, "\t">, "'">, "(">, ")">

type Replace<S extends string, C extends string, Acc extends string = ""> = S extends `${infer A}${C}${infer B}`
	? Replace<B, C, `${Acc}${A} `>
	: `${Acc}${S}`

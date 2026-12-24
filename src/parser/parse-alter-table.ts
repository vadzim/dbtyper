import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetTable, JsqlDbGetData } from "../core/jsql-utils.ts"
import type { ErrorAt, ErrorUpTo, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape, TokenPlace } from "../dbtyper-error.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { SkipBracketedUntil } from "./skip-statement.ts"
import type { ParseAlterAddColumn, ParseAlterDropColumn } from "./parse-alter-table-add-drop.ts"
import type { ParseAlterColumnAfterAlterKw, ParseAlterConstraintSkip } from "./parse-alter-table-alter-column.ts"
import type { ParseAlterRenameColumn } from "./parse-alter-table-rename.ts"
import type {
	ParseAlterFollowed,
	ParseAlterPartitionMove,
	ParseAlterStorageOptions,
} from "./parse-alter-table-partition.ts"

export type SkipUntilCommaOrSemi<Tokens extends ParserMonad> = SkipBracketedUntil<
	Tokens,
	TokenKey<","> | TokenKey<";"> | TokenEot
>

type AlterTableNameRow = {
	name: FormatError<Errors["EXPECTED_TABLE_NAME"], ["in ALTER TABLE"]>
	afterDot: FormatError<Errors["EXPECTED_TABLE_NAME"], ["after `.` in ALTER TABLE"]>
	ends: never
	plain: null
	qualified: null
	skip: false
	home: "lookup"
	changes: true
}

/** `[rest, null, schema, table]`, or `[rest, error, never, never]`. */
type ParseQualifiedAlterTableName<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = ParseNameParts<
	Tokens,
	Db,
	AlterTableNameRow
>

export type FinishAlterStatement<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<";"> | TokenEot
		? [SkipToken<Tokens>, Db, null]
		: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["ALTER TABLE"]>>

export type ParseAlterActions<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	PeekToken<Tokens> extends TokenKey<";"> | TokenEot
		? FinishAlterStatement<Tokens, Db>
		: PeekToken<Tokens> extends TokenKey<",">
			? ParseAlterActions<SkipToken<Tokens>, Db, Sch, Tab>
			: ParseAlterOneAction<Tokens, Db, Sch, Tab>

export type ParseAlterAfterOptionalColumnKw<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"column"> ? [SkipToken<Tokens>, null] : [Tokens, null]

/** The rest of an action that changes no type is skipped up to `,` or `;`. */
export type ParseAlterSkipAction<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	SkipUntilCommaOrSemi<Tokens> extends [infer R extends ParserMonad, unknown]
		? ParseAlterActions<R, Db, Sch, Tab>
		: never

type ParseAlterOneAction<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	JsqlDbGetTable<Db, Sch, Tab> extends JsqlDataShape<"table">
		? PeekToken<Tokens> extends TokenKey<"add">
			? ParseAlterAddColumn<Tokens, Db, Sch, Tab>
			: PeekToken<Tokens> extends TokenKey<"drop">
				? ParseAlterDropColumn<Tokens, Db, Sch, Tab>
				: PeekToken<Tokens> extends TokenKey<"rename">
					? ParseAlterRenameColumn<Tokens, Db, Sch, Tab>
					: PeekToken<Tokens> extends TokenKey<"alter">
						? ParseAlterColumnAfterAlterKw<Tokens, Db, Sch, Tab>
						: PeekToken<Tokens> extends TokenIdent<"validate">
							? ParseAlterConstraintSkip<Tokens, Db, Sch, Tab>
							: PeekToken<Tokens> extends
										TokenIdent<"enable" | "disable" | "force" | "owner"> | TokenKey<"no">
								? // PGT-21: row level security and ownership change no type; SQLite has neither
									DbDialectOnlyError<Db, "pg-alter-table-owner"> extends infer OnlyErr extends
										DbtyperErrorShape
									? SkipFailedStatement<Tokens, Db, ErrorAt<OnlyErr, PeekToken<Tokens, "place">>> // ERR-18 (#393)
									: ParseAlterSkipAction<Tokens, Db, Sch, Tab>
								: PeekToken<Tokens> extends TokenIdent<"attach" | "detach">
									? ParseAlterPartitionMove<Tokens, Db, Sch, Tab>
									: PeekToken<Tokens> extends TokenIdent<"reset"> | TokenKey<"set">
										? // PGT-50: `SET (…)`, `RESET (…)`, `SET TABLESPACE`
											SkipToken<Tokens> extends infer R1 extends ParserMonad
											? ParseAlterStorageOptions<R1, Db, Sch, Tab>
											: never
										: SkipFailedStatement<
												Tokens,
												Db,
												FormatError<Errors["UNSUPPORTED_ALTER_TABLE_ACTION"], []>
											>
		: JsqlDbGetData<Db, Sch, Tab> extends null
			? // ERR-14 (#390): 3504 and 3503 point at the action that cannot be applied
				[
					Tokens,
					Db,
					ErrorAt<FormatError<Errors["TABLE_KEY_MISMATCH_IN_ALTER_TABLE"], []>, PeekToken<Tokens, "place">>,
				]
			: SkipFailedStatement<
					Tokens,
					Db,
					ErrorAt<
						FormatError<Errors["ALTER_TABLE_APPLIES_ONLY_TO_BASE_TABLES"], []>,
						PeekToken<Tokens, "place">
					>
				>

/**
 * `StartAt`: the text after the name's first token (or after `ONLY` before it), where an unknown table points (ERR-14,
 * #391; read on the error path only).
 */
type ParseAlterAfterQualified<
	R extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Err,
	Sch extends string,
	Tab extends string,
	StartAt extends string,
	Only extends boolean,
> = Err extends null
	? JsqlDbGetTable<Db, Sch, Tab> extends object
		? Sch extends keyof Db["schemas"]
			? JsqlDbGetTable<Db, Sch, Tab> extends { fts5: string }
				? // SQLT-64: no ALTER TABLE of an FTS5 table, RENAME TO included (its shadow tables would follow it)
					SkipFailedStatement<
						R,
						Db,
						FormatError<Errors["SQLITE_UNSUPPORTED_STATEMENT"], ["ALTER TABLE on an FTS5 table"]>
					>
				: PeekToken<R> extends TokenKey<";"> | TokenEot
					? // `alter table users;`: an ALTER TABLE needs at least one action
						SkipFailedStatement<R, Db, FormatError<Errors["EXPECTED_ALTER_TABLE_ACTION"], []>>
					: // PGT-49: the partitions of a partitioned table follow its change
						ParseAlterFollowed<R, Db, Sch & string, Tab & string, Only>
			: never
		: SkipFailedStatement<
				R,
				Db,
				ErrorUpTo<
					FormatError<Errors["TABLE_DOES_NOT_EXIST"], []>,
					TokenPlace<StartAt, "token">,
					PeekToken<R, "place">
				>
			>
	: [R, Db, Err extends DbtyperErrorShape ? Err : FormatError<Errors["INVALID_ALTER_TABLE_NAME"], []>]

/**
 * The table name of ALTER TABLE, after an optional `ONLY` (#241; what ONLY changes: PGT-73, `ParseAlterInherited`).
 * SQLite has no ONLY: the phrase `alter table only` is the other-dialect error (DSEL-5). One step for both forms, with
 * and without IF EXISTS (#281).
 */
type ParseAlterTableNameAfterOnly<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<"only">
		? ParseQualifiedAlterTableName<SkipToken<Tokens>, Db>
		: ParseQualifiedAlterTableName<Tokens, Db>

/** `ALTER TABLE IF EXISTS t …`: a no-op (skipped to `;`) when `t` does not exist. */
type ParseAlterIfExists<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	ParseAlterTableNameAfterOnly<Tokens, Db> extends [
		infer R extends ParserMonad,
		infer E,
		infer Sch extends string,
		infer Tab extends string,
	]
		? E extends null
			? JsqlDbGetTable<Db, Sch, Tab> extends object
				? ParseAlterAfterQualified<
						R,
						Db,
						E,
						Sch,
						Tab,
						PeekToken<Tokens, "after">,
						PeekToken<Tokens> extends TokenKey<"only"> ? true : false
					>
				: SkipBracketedUntil<R> extends [infer Rest extends ParserMonad, unknown]
					? [SkipToken<Rest>, Db, null]
					: never
			: ParseAlterAfterQualified<
					R,
					Db,
					E,
					Sch,
					Tab,
					PeekToken<Tokens, "after">,
					PeekToken<Tokens> extends TokenKey<"only"> ? true : false
				>
		: never

type ParseAlterAfterTableKeyword<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<"if">
		? SkipToken<Tokens> extends infer A0 extends ParserMonad
			? PeekToken<A0> extends TokenKey<"exists">
				? ParseAlterIfExists<SkipToken<A0>, Db>
				: SkipFailedStatement<A0, Db, FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_IN_ALTER_TABLE"], []>>
			: never
		: ParseAlterNamed<Tokens, Db>

type ParseAlterNamed<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	ParseAlterTableNameAfterOnly<Tokens, Db> extends [
		infer R extends ParserMonad,
		infer E,
		infer Sch extends string,
		infer Tab extends string,
	]
		? ParseAlterAfterQualified<
				R,
				Db,
				E,
				Sch,
				Tab,
				PeekToken<Tokens, "after">,
				PeekToken<Tokens> extends TokenKey<"only"> ? true : false
			>
		: never

/**
 * `ALTER TABLE` for base tables: `ADD COLUMN`, `DROP COLUMN`, `RENAME COLUMN`, `ALTER COLUMN … TYPE`,
 * `SET NOT NULL` / `DROP NOT NULL`. `SET DEFAULT` / `DROP DEFAULT`, `ADD CONSTRAINT`, etc. are no-ops
 * (skipped until the next `,` or `;`).
 */
export type ParseAlterTable<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<"table">
		? ParseAlterAfterTableKeyword<SkipToken<Tokens>, Db>
		: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_TABLE_AFTER_ALTER"], []>>

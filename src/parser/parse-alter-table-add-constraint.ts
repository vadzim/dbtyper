import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type {
	DefaultPrimaryKeyName,
	JsqlDbGetTable,
	JsqlDbReplaceColumnNullability,
	JsqlDbAddConstraintName,
	JsqlDbAddDefaultConstraint,
	JsqlDbSetConstraintColumns,
	JsqlDbSetPrimaryKey,
	JsqlPrimaryKey,
	JsqlTablePrimaryKey,
} from "../core/jsql-utils.ts"
import type { PeekToken, SkipToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenIdent, AsIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { JoinColumnNames, SingleName } from "../core/jsql-constraint-names.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { MultiplePrimaryKeys } from "./parse-create-table.ts"
import type { ParseNameList } from "./parse-table-constraints.ts"
import type { ErrorAtListedName } from "./error-at-listed-name.ts"
import type { ParenGroupNames } from "./parse-column-constraints.ts"
import type { ParseReferences } from "./parse-column-references.ts"
import type { ParseAlterSkipAction } from "./parse-alter-table.ts"

/**
 * `ADD [CONSTRAINT name] PRIMARY KEY | UNIQUE | FOREIGN KEY | CHECK …` (PGT-19): a primary key makes its columns
 * NOT NULL, the other constraints change no type; the rest of the action is skipped.
 */
export type ParseAlterAddConstraint<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	PeekToken<Tokens> extends TokenKey<"constraint">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<PeekToken<R1>> extends TokenIdent<infer CName extends string>
				? ParseAlterConstraintBody<SkipToken<R1>, Db, Sch, Tab, CName> // the body records the name
				: ParseAlterConstraintBody<SkipToken<R1>, Db, Sch, Tab>
			: never
		: ParseAlterConstraintBody<Tokens, Db, Sch, Tab>

/**
 * The constraint after `ADD [CONSTRAINT name]`, checked as in CREATE TABLE (CORE-15, CORE-17): the columns of
 * PRIMARY KEY, UNIQUE and FOREIGN KEY must exist, the REFERENCES target too; CHECK and the rest are skipped.
 */
type ParseAlterConstraintBody<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	CName extends string = never,
> =
	PeekToken<Tokens> extends TokenKey<"primary" | "foreign">
		? [PeekToken<Tokens>, JsqlTablePrimaryKey<JsqlDbGetTable<Db, Sch, Tab>>] extends [
				TokenKey<"primary">,
				JsqlPrimaryKey,
			]
			? MultiplePrimaryKeys<Tokens, Db, Tab>
			: SkipToken<SkipToken<Tokens>> extends infer R1 extends ParserMonad
				? ParseAlterConstraintColumns<
						R1,
						Db,
						Sch,
						Tab,
						PeekToken<Tokens> extends TokenKey<"primary"> ? "PRIMARY KEY" : "FOREIGN KEY",
						CName
					>
				: never
		: PeekToken<Tokens> extends TokenKey<"unique">
			? ParseAlterConstraintColumns<SkipToken<Tokens>, Db, Sch, Tab, "UNIQUE", CName>
			: [PeekToken<Tokens>, CName, DialectFact<Db, "defaultConstraintNames">] extends [
						TokenKey<"check">,
						never,
						false,
				  ]
				? ParseAlterSkipAction<Tokens, Db, Sch, Tab>
				: PeekToken<Tokens> extends TokenKey<"check">
					? // #179: a CHECK involves the table's columns its expression names (#207: unnamed, its default name)
						ParenGroupNames<SkipToken<Tokens>> extends [infer R extends ParserMonad, infer E]
						? [E] extends [DbtyperErrorShape] // E is a union of names: no distribution
							? [R, Db, E]
							: Extract<E, keyof JsqlTableColumns<Db, Sch, Tab> & string> extends infer Used extends
										string
								? ParseAlterSkipAction<
										R,
										[CName] extends [never]
											? JsqlDbAddDefaultConstraint<Db, Sch, Tab, SingleName<Used>, "check", Used>
											: JsqlDbSetConstraintColumns<Db, Sch, Tab, CName, Used>,
										Sch,
										Tab
									>
								: never
						: never
					: ParseAlterSkipAction<Tokens, WithConstraintName<Db, Sch, Tab, CName>, Sch, Tab>

/** The name of `ADD CONSTRAINT name …` where no column list records it (PGT-25). */
type WithConstraintName<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string, CName extends string> = [
	CName,
] extends [never]
	? Db
	: JsqlDbAddConstraintName<Db, Sch, Tab, CName>

/** At the `(` of the column list (a form without one, `UNIQUE USING INDEX i`, is skipped). */
type ParseAlterConstraintColumns<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Kind extends "PRIMARY KEY" | "FOREIGN KEY" | "UNIQUE",
	CName extends string = never,
> =
	PeekToken<R1> extends TokenKey<"(">
		? ParseNameList<SkipToken<R1>, readonly []> extends [infer R2 extends ParserMonad, infer Names]
			? Names extends DbtyperErrorShape
				? [R2, Db, Names]
				: Names extends readonly string[]
					? Exclude<Names[number], keyof JsqlTableColumns<Db, Sch, Tab>> extends infer Missing extends string
						? [Missing] extends [never]
							? (
									[CName] extends [never]
										? Kind extends "UNIQUE"
											? // #207: an unnamed UNIQUE is `<table>_<columns>_key`
												JsqlDbAddDefaultConstraint<
													Db,
													Sch,
													Tab,
													JoinColumnNames<Names>,
													"key",
													Names[number]
												>
											: Db
										: Kind extends "FOREIGN KEY"
											? Db // recorded with the columns it references
											: JsqlDbSetConstraintColumns<Db, Sch, Tab, CName, Names[number]>
								) extends infer Db1 extends JsqlDatabaseShape
								? Kind extends "PRIMARY KEY"
									? ParseAlterSkipAction<
											R2,
											AlterPrimaryKeyNotNull<
												JsqlDbSetPrimaryKey<
													Db1,
													Sch,
													Tab,
													{
														columns: Names[number]
														name: [CName] extends [never]
															? DefaultPrimaryKeyName<Db, Sch, Tab>
															: CName
													}
												>,
												Sch,
												Tab,
												Names
											>,
											Sch,
											Tab
										>
									: Kind extends "FOREIGN KEY"
										? ParseAlterForeignKeyTarget<R2, Db1, Sch, Tab, CName, Names>
										: ParseAlterSkipAction<R2, Db1, Sch, Tab>
								: never
							: SkipFailedStatement<
									R2,
									Db,
									ErrorAtListedName<
										FormatError<Errors["UNKNOWN_COLUMN"], [Missing, Kind]>,
										PeekToken<R1, "after">,
										Missing
									>
								>
						: never
					: never
			: never
		: ParseAlterSkipAction<R1, WithConstraintName<Db, Sch, Tab, CName>, Sch, Tab>

/**
 * `REFERENCES target [(cols)] …` after the FOREIGN KEY columns: the target must exist (CORE-17). The constraint
 * records its columns and the ones it references (#207); unnamed, it is `<table>_<columns>_fkey`.
 */
type ParseAlterForeignKeyTarget<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	CName extends string,
	Names extends readonly string[],
> =
	PeekToken<Tokens> extends TokenKey<"references">
		? ParseReferences<SkipToken<Tokens>, Db, "", ""> extends [infer R extends ParserMonad, infer E]
			? E extends { refs: infer Refs extends string }
				? ParseAlterSkipAction<
						R,
						[CName] extends [never]
							? JsqlDbAddDefaultConstraint<
									Db,
									Sch,
									Tab,
									JoinColumnNames<Names>,
									"fkey",
									Names[number],
									Refs
								>
							: JsqlDbSetConstraintColumns<Db, Sch, Tab, CName, Names[number], Refs>,
						Sch,
						Tab
					>
				: [R, Db, E]
			: never
		: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_REFERENCES_AFTER_FOREIGN_KEY"], []>>

type JsqlTableColumns<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> =
	JsqlDbGetTable<Db, Sch, Tab> extends { columns: infer C } ? C : {}

type AlterPrimaryKeyNotNull<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Names extends readonly string[],
> = Names extends readonly [infer N extends string, ...infer Rest extends readonly string[]]
	? AlterPrimaryKeyNotNull<JsqlDbReplaceColumnNullability<Db, Sch, Tab, N, "not_null">, Sch, Tab, Rest>
	: Db

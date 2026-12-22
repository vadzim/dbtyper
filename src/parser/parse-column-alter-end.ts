import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { DialectFact } from "../core/dialect.ts"
import type {
	JsqlDbGetTable,
	JsqlDbOmitProps,
	JsqlDbSetPrimaryKey,
	JsqlPrimaryKey,
	JsqlTablePrimaryKey,
} from "../core/jsql-utils.ts"
import type { MultiplePrimaryKeys, PendingPkName } from "./parse-create-table.ts"
import type { SqlTypeOf } from "../core/sql-type-shape.ts"
import type { FinishAlterStatement, ParseAlterActions } from "./parse-alter-table.ts"
import type { JsqlColumnFactsOf, JsqlDbAddColumn } from "../core/jsql-add-column.ts"
import type { JsqlDbViewsAddColumn } from "../core/jsql-view-follow.ts"
import type { JsqlDbViewsWidth } from "../core/jsql-view-breaks.ts"
import type { ColumnFail } from "./parse-column-constraint-clauses.ts"
import type { ColumnCtx, ColumnState } from "./parse-column-constraints.ts"

/**
 * `ALTER TABLE … ADD COLUMN <definition>` of a SQLite chain ends here (SQLT-20, SQLT-21): NOT NULL needs a default (a generated column's expression is one, #193, in any constraint order);
 * the column joins the table with the facts a CREATE TABLE gives it.
 */
export type AlterColumnDone<
	Tokens extends ParserMonad,
	C extends ColumnCtx,
	S extends ColumnState,
> = S["nn"] extends true
	? [S["def"], S["gen"], FullAddColumn<C>] extends [false, false, never]
		? ColumnFail<
				Tokens,
				C,
				FormatError<Errors["SQLITE_ADD_COLUMN_RESTRICTED"], ["NOT NULL without a non-null DEFAULT"]>
			>
		: AlterColumnStore<Tokens, C, S>
	: AlterColumnStore<Tokens, C, S>

type AlterColumnStore<Tokens extends ParserMonad, C extends ColumnCtx, S extends ColumnState> = [
	S["pk"],
	JsqlTablePrimaryKey<JsqlDbGetTable<C["db"], C["schema"], C["table"]>>,
] extends ["single", JsqlPrimaryKey]
	? MultiplePrimaryKeys<Tokens, C["db"], C["table"]>
	: AlterColumnFinish<
			Tokens,
			C,
			// SQLT-84: SQLite's `*` views gain the column; SQLT-86: a column-list or set-operation view whose `*`
			// widens no longer reads
			JsqlDbViewsWidth<
				JsqlDbViewsAddColumn<
					JsqlDbAddColumn<
						S["pk"] extends false
							? C["db"]
							: JsqlDbSetPrimaryKey<
									C["db"] extends { pendingPkName: string }
										? JsqlDbOmitProps<C["db"], "pendingPkName">
										: C["db"],
									C["schema"],
									C["table"],
									{ columns: C["name"]; name: PendingPkName<C["db"], C["schema"], C["table"]> }
								>,
						C["schema"],
						C["table"],
						C["name"],
						// CORE-1: NOT NULL by a constraint makes the type non-null
						SqlTypeOf<
							C["type"]["type"],
							C["type"]["arg"],
							S["nn"] extends true ? false : C["type"]["nullable"]
						>,
						JsqlColumnFactsOf<S["nn"], S["def"], S["gen"]>
					>,
					C["schema"],
					C["table"],
					C["name"]
				>,
				`${C["schema"]}.${C["table"]}`,
				"add"
			>
		>

/** Full `ADD COLUMN` (PGT-19, fact `addColumn`): it takes the full column definition and may be followed by `, <action>`. */
export type FullAddColumn<C extends ColumnCtx> = DialectFact<C["db"], "addColumn"> extends "full" ? true : never

/** SQLite: the definition ends the statement (SQLT-21); PostgreSQL goes on with the next action. */
type AlterColumnFinish<Tokens extends ParserMonad, C extends ColumnCtx, Db extends JsqlDatabaseShape> =
	DialectFact<C["db"], "addColumn"> extends "restricted"
		? FinishAlterStatement<Tokens, Db>
		: ParseAlterActions<Tokens, Db, C["schema"], C["table"]>

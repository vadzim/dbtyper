import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, UnqualifiedSchema } from "../core/jsql-utils.ts"
import type { ErrorUpTo, ParserMonad, PeekToken } from "../lexer/parser-monad.ts"
import type { DbtyperError, FormatError, Errors, TokenPlace } from "../dbtyper-error.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { MissingQualifiedTableError, MissingTableError } from "./name-suggest.ts"
import type { BuiltinSchemaView } from "./builtin-schema.ts"

type TableRefRow<Ctx extends string, Verb extends string | null> = {
	name: FormatError<Errors["EXPECTED_TABLE_NAME"], [`in ${Ctx}`]>
	afterDot: FormatError<Errors["EXPECTED_TABLE_NAME"], [`after \`.\` in ${Ctx}`]>
	ends: never
	plain: null
	qualified: null
	skip: false
	home: "none"
	changes: Verb extends string ? true : false
}

/** What a table reference found: the schema it lives in, its name and its shape. */
export type TableRefTarget<Sch extends string, Tab extends string, Tbl extends JsqlDataShape> = {
	schema: Sch
	table: Tab
	tbl: Tbl
}

/**
 * The lookup after the name: not there, a view where `Verb` writes (`null`: views are fine), or the table. `NameAt`:
 * the text after the name's first token; an error points at the name, up to `Rest` (#384, ERR-Q10 A).
 */
type LookUpTableRef<
	Rest extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Written extends string | null,
	Sch extends string,
	Tab extends string,
	Ctx extends string,
	Verb extends string | null,
	NameAt extends string,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer Tbl
		? [Tbl] extends [never]
			? TableRefNotFound<Rest, Db, Written, Sch, Tab, Ctx, NameAt>
			: Tbl extends JsqlDataShape
				? // #370: a view and a table resolve alike (a view read by DELETE USING keeps its columns); only a write differs
					[Tbl, Verb] extends [JsqlDataShape<"view">, string]
					? [
							Rest,
							ErrorUpTo<
								FormatError<Errors["CANNOT_WRITE_VIEW"], [Tab, Verb & string]>,
								TokenPlace<NameAt, "token">,
								PeekToken<Rest, "place">
							>,
							ParserRefErrorThirdSentinel,
						]
					: [Rest, null, TableRefTarget<Sch, Tab, Tbl>]
				: TableRefNotFound<Rest, Db, Written, Sch, Tab, Ctx, NameAt>
		: never

/** No such relation in `Db`: a typed view of a built-in schema read by DELETE USING (PGT-65; a write was 3649), else the error. */
type TableRefNotFound<
	Rest extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Written extends string | null,
	Sch extends string,
	Tab extends string,
	Ctx extends string,
	NameAt extends string,
> = [Written, BuiltinSchemaView<Db, Sch, Tab>] extends [string, infer View extends JsqlDataShape]
	? [Rest, null, TableRefTarget<Sch, Tab, View>]
	: [
			Rest,
			ErrorUpTo<
				TableRefMissing<Db, Written, Sch, Tab, Ctx>,
				TokenPlace<NameAt, "token">,
				PeekToken<Rest, "place">
			>,
			ParserRefErrorThirdSentinel,
		]

/** A written schema: {@link MissingQualifiedTableError} (#311); else a table of the default schema (SEL-9). */
type TableRefMissing<
	Db extends JsqlDatabaseShape,
	Written extends string | null,
	Sch extends string,
	Tab extends string,
	Ctx extends string,
> = Written extends string ? MissingQualifiedTableError<Db, Sch, Tab, Ctx> : MissingTableError<Db, Tab, Ctx>

/**
 * `[schema.]table` of INSERT INTO, UPDATE, DELETE FROM and DELETE USING, looked up in `Db`:
 * `[rest, null, TableRefTarget]`, or `[rest, error, ParserRefErrorThirdSentinel]`. `Ctx` names the clause in the
 * messages, `Verb` the statement for "cannot write a view" (`null`: a view may be read there).
 */
export type ParseTableRef<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Ctx extends string,
	Verb extends string | null,
> =
	ParseNameParts<Tokens, Db, TableRefRow<Ctx, Verb>> extends [
		infer R extends ParserMonad,
		infer E,
		infer Sch,
		infer Tab,
	]
		? E extends null
			? Tab extends string
				? Sch extends string
					? LookUpTableRef<R, Db, Sch, Sch, Tab, Ctx, Verb, PeekToken<Tokens, "after">>
					: LookUpTableRef<
							R,
							Db,
							null,
							UnqualifiedSchema<Db, Tab>,
							Tab,
							Ctx,
							Verb,
							PeekToken<Tokens, "after">
						>
				: never
			: [R, BuiltinWriteAt<E, PeekToken<Tokens, "place">, PeekToken<R, "place">>, ParserRefErrorThirdSentinel]
		: never

/** ERR-14 (#393): 3649 of the name reader placed at the whole name, `▶information_schema.tables◀`. */
type BuiltinWriteAt<E, At extends TokenPlace, Next extends TokenPlace> =
	E extends DbtyperError<Errors["BUILTIN_SCHEMA_READ_ONLY"]["code"], string> ? ErrorUpTo<E, At, Next> : E

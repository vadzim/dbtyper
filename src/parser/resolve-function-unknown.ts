import type { OtherDialectTitle } from "../core/dialect.ts"
import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"

type PgHint<Hint extends string> = Hint extends "" ? "" : `; ${Hint}`

/**
 * FN-1; SQLT-52, PGT-34: a name of the other dialect's catalog names its replacement. Every caller is behind the
 * PGT-55 extension test of `ResolveCatalogFunctionCall` (resolve-function.ts), so a pgvector name never gets here.
 */
export type UnknownFunction<
	Db,
	C extends FunctionCatalogFacts,
	Name extends string,
	L extends string,
> = L extends keyof C["hints"]
	? C["hints"][L] extends infer Hint extends string | { note: string }
		? FormatError<
				Errors["UNKNOWN_FUNCTION"],
				[
					Hint extends { note: infer Note extends string }
						? `${Name}. ${Note}` // PGT-64: a sentence of its own
						: Hint extends ""
							? Name
							: `${Name}. ${Name}() is ${OtherDialectTitle<Db>}-only${PgHint<Hint & string>}`,
				]
			>
		: never
	: FormatError<Errors["UNKNOWN_FUNCTION"], [Name]>

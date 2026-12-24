import type { DbtyperError, Errors, FormatError, WithoutPlace } from "../dbtyper-error.ts"
import type { ApplyStatements } from "../parser/parse-sql-statement.ts"
import type { EffectOnlyFlag, ParserSyntaxOf } from "./dialect.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DriverConfig, ParamsDriverConfig } from "./sql-driver.ts"
import type { SqlMigrations } from "./sql-migrations.ts"
import type { CacheResolve } from "./schema-cache.ts"

type FormatErrorText<E> = E extends DbtyperError<infer Code, infer Msg> ? `error [dbtyper:${Code}]: ${Msg}` : never

/** SCHEMA-34: an `effect` is parsed with the chain's syntax, as `apply` parses it, plus the `effect-only` flag (SCHEMA-35). */
type EffectSyntax<Config extends DriverConfig> =
	ParserSyntaxOf<ParamsDriverConfig<Config, null, false>> | EffectOnlyFlag

/**
 * SCHEMA-35: the error an `effect` text gives, or `null`: 6001 for a `string` that is not a literal, the `apply`
 * error of its DDL or 6000 for a row or data statement (from the parser), 6002 when it holds no statement.
 */
type EffectError<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Effect extends string,
> = string extends Effect
	? FormatError<Errors["UNTYPED_EFFECT_NOT_LITERAL"], []>
	: ApplyStatements<Db, Effect, null, EffectSyntax<Config>> extends [unknown, infer Error, infer Result, ...unknown[]]
		? Error extends DbtyperError<number, string>
			? Error
			: // a DDL or skipped statement marks the result `ddl`; a text with no statement leaves it unmarked
				Result extends { ddl: true }
				? null
				: FormatError<Errors["UNTYPED_EFFECT_EMPTY"], []>
		: never

/** UX-6: the parameter type of an `effect`: the text itself when valid, else the error text, so the error sits on the `effect` argument. */
export type CheckEffect<Config extends DriverConfig, Db extends JsqlDatabaseShape, Effect extends string> =
	EffectError<Config, Db, Effect> extends infer E ? ([E] extends [null] ? Effect : FormatErrorText<E>) : never

/** SCHEMA-33, SCHEMA-34: the schema after a step with this `effect`; unchanged without one (`never`) or for a non-literal. */
export type EffectSchema<Config extends DriverConfig, Db extends JsqlDatabaseShape, Effect extends string> = [
	Effect,
] extends [never]
	? Db
	: string extends Effect
		? Db
		: ApplyStatements<Db, Effect, null, EffectSyntax<Config>>[0]

/**
 * The error of an `effect` of `applyUntyped` or `declare` on chain `D`, or `null` (SCHEMA-35; the counterpart of
 * `GetApplyError`, also without the place: ERR-13).
 */
export type GetEffectError<D, Effect extends string> =
	D extends SqlMigrations<infer Db, infer Config, infer C>
		? WithoutPlace<EffectError<Config, CacheResolve<Db, Config, C>, Effect>>
		: never

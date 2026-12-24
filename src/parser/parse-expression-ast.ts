import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { EnumComparisonCheck } from "./parse-enum-checks.ts"
import type { ScopeMap } from "./parser-scope.ts"

/** Caller-supplied `:name` bindings (names must match lexer param identifiers). */
export type ExpressionParamsShape = Record<string, SqlTypeShape> | readonly SqlTypeShape[]

/** Default `Params` for parsers: `keyof` is `never` (plain `{}` widens against `Record<string, …>`). */
export type EmptyExpressionParams = Record<never, never>

/** Threaded through scalar parse for subqueries: catalog, `:param` bindings, outer aliases visible inside `(SELECT …)`. */
export type ExprParseEnv = {
	db: JsqlDatabaseShape
	params: ExpressionParamsShape
	outerScope: ScopeMap
	/** Set while parsing an unparenthesized column DEFAULT: a following `NOT` is `NOT NULL`, not `NOT LIKE`. */
	noPostfixNot?: true
	/** Parenthesis nesting (one element per level), see ParenNestingLimit in parse-expression-primary.ts. */
	depth?: readonly unknown[]
	/** Set while parsing a WHERE or JOIN ON condition: only there may `MATCH` stand (SQLT-59, {@link ConditionEnvOf}). */
	condition?: true
	/** Set while parsing a SELECT list item: LIM-4 counts the scalar subqueries in it ({@link ListEnvOf}). */
	list?: true
}

/**
 * AST nodes are built as instances of these interfaces, not as object literal types (#231). TypeScript instantiates an
 * object literal type written inside a generic alias again every time a value that holds it passes through another
 * alias (it "could contain type variables"); an interface instance with concrete arguments is known to be final, so a
 * finished AST costs nothing to hand on. The shapes are the same as the members of {@link ScalarExprAst}.
 */
export interface AstCol<Parts, W, At = string | null, Pos = null> {
	kind: "col"
	parts: Parts
	written: W
	/**
	 * #384, ERR-Q10 A: where the name is written, for an error about it (`ErrorAtName`, src/lexer/parser-monad.ts):
	 * the text after its first token, in a text parsed again for the place of an error only (else `null`).
	 */
	at: At
	/**
	 * SQLT-84, #426: in the SELECT of a SQLite CREATE VIEW, the text from the name's first token on (its leading
	 * whitespace included), for the place of the name in the view's text (`NameMark`, src/core/jsql-view-text.ts);
	 * else `null`.
	 */
	pos: Pos
}
export interface AstNumber<Raw> {
	kind: "number"
	raw: Raw
}
/** `at`: where the parameter is written, as in {@link AstCol} (#389: 2400, 2404 point at it). */
export interface AstParam<N, At = string | null> {
	kind: "param"
	name: N
	at: At
}
interface AstPositionalParam<I, At> {
	kind: "positional-param"
	index: I
	at: At
}
/**
 * The same node for an index that is computed at the place of use. An interface reference whose argument is an alias
 * call (`AstPositionalParam<Dec<…>>`) is a deferred reference to TypeScript and is instantiated again on every use;
 * through this alias the argument is resolved first.
 */
export type AstPositionalParamAt<I, At = string | null> = AstPositionalParam<I, At>
export interface AstCmp<Op, L, R> {
	kind: "cmp"
	op: Op
	left: L
	right: R
}
export interface AstBinary<K, L, R> {
	kind: K
	left: L
	right: R
}
/** `at`: where the right operand is written, as in {@link AstCol} (#389: an unknown JSON key, 2309, points at it). */
export interface AstCustomOp<Op, L, R, At = null> {
	kind: "custom_op"
	op: Op
	left: L
	right: R
	at: At
}
/** `true`, `false`, `sql_null`, and the `star` of `count(*)` and of a select list. */
export interface AstLeaf<K> {
	kind: K
}
/** CORE-27: the right side of PostgreSQL `IS [NOT] TRUE | FALSE | UNKNOWN` (`sql_null` for UNKNOWN); `truth` for 5002 / 5003. */
export interface AstTruth<K, Not> {
	kind: K
	truth: Not
}
export interface AstString<V> {
	kind: "string"
	value: V
}
export interface AstBlob<V> extends AstString<V> {
	blob: true
}
/** `neg`, `not`. */
export interface AstUnary<K, I> {
	kind: K
	inner: I
}
/** `is_null`, `is_not_null`. */
export interface AstNullTest<K, E> {
	kind: K
	expr: E
}
/** `any_op`, `all_op`, `some_op`. */
export interface AstQuantified<K, Op, L, R> {
	kind: K
	op: Op
	left: L
	right: R
}
export interface AstInList<E, Items> {
	kind: "in_list"
	expr: E
	items: Items
}
export interface AstInSubquery<E, Sub> {
	kind: "in_subquery"
	expr: E
	sub: Sub
}
export interface AstScalarSubquery<Sel> {
	kind: "scalar_subquery"
	sel: Sel
}
/** #284: PostgreSQL `ARRAY(subquery)`, an array of the subquery's one column. */
export interface AstArraySubquery<Sel> {
	kind: "array_subquery"
	sel: Sel
}
export interface AstExists<Sub> {
	kind: "exists_subquery"
	sub: Sub
}
export interface AstBetween<E, Lo, Hi> {
	kind: "between"
	expr: E
	low: Lo
	high: Hi
}
/** `like`, `pg_regex_match`. */
export interface AstMatch<K, E, P, CI> {
	kind: K
	expr: E
	pattern: P
	case_insensitive: CI
}
/** SQLT-59: SQLite's `x MATCH e`; `condition`: it stands in a WHERE or JOIN ON condition. */
export interface AstFts5Match<E, P, C> {
	kind: "fts5_match"
	expr: E
	pattern: P
	condition: C
}
export interface AstCaseArm<W, T> {
	when: W
	then: T
}
export interface AstCaseSearched<Arms, Else> {
	kind: "case_searched"
	arms: Arms
	else_: Else
}
export interface AstCaseSimple<Disc, Arms, Else> {
	kind: "case_simple"
	discriminant: Disc
	arms: Arms
	else_: Else
}
/** `pg_cast`, `sql_cast`. */
export interface AstCast<K, E, Parts> {
	kind: K
	expr: E
	type_parts: Parts
}
/** #252: a row value `(a, b, …)`; only a comparison with another row reads it (parse-expression-row.ts). */
export interface AstRow<Items> {
	kind: "row"
	items: Items
}
export interface AstArrayCtor<Els> {
	kind: "array_ctor"
	elements: Els
}
export interface AstArrayIndex<B, I> {
	kind: "array_index"
	base: B
	index: I
}
export interface AstCall<Name, Args> {
	kind: "function_call"
	name: Name
	args: Args
}
export interface AstFromCall<Name, Args> extends AstCall<Name, Args> {
	from: true
}
export interface AstWindowCall<Name, Args, Over> {
	kind: "window_function"
	name: Name
	args: Args
	over: Over
}
/** `at`: where `alias.*` is written, as at {@link AstCol}. */
export interface AstAliasStar<Al, At = string | null> {
	kind: "alias_table_star"
	alias: Al
	at: At
}
/** `at`: where `schema.table.*` is written, as at {@link AstCol}. */
export interface AstQualifiedStar<Sch, Tab, At = string | null> {
	kind: "qualified_table_star"
	schema: Sch
	table: Tab
	at: At
}

/** The plain {@link ExprParseEnv} a statement parser starts an expression with; an interface for the reason given at `AstCol`. */
export interface ExprEnvOf<Db, Params, Scope> {
	db: Db
	params: Params
	outerScope: Scope
}

/** The {@link ExprParseEnv} of a SELECT list item (LIM-4: its scalar subqueries nest at most 4 deep). */
export interface ListEnvOf<Db, Params, Scope> {
	db: Db
	params: Params
	outerScope: Scope
	list: true
}

/** The {@link ExprParseEnv} of a WHERE or JOIN ON condition (SQLT-59: `MATCH` may stand there). */
export interface ConditionEnvOf<Db, Params, Scope> {
	db: Db
	params: Params
	outerScope: Scope
	condition: true
}

/** Identifier chain in a scalar expression AST (syntax only until {@link ResolveExpressionAST}). */
export type ScalarIdentParts = readonly [string] | readonly [string, string] | readonly [string, string, string]

/** Comparison operator in {@link ScalarExprAst} `cmp` (resolved like PostgreSQL class rules). */
export type ScalarCmpOp = "eq" | "ne" | "lt" | "le" | "gt" | "ge"

/**
 * Expression AST for SELECT-list parsing (arithmetic, boolean `AND`/`OR`/`NOT`, comparisons, `IS [NOT] NULL`, `IN (...)`, simple and searched `CASE`, etc.).
 * Resolve with {@link ResolveExpressionAST} when `FROM` scope is known.
 */
export type ScalarExprAst =
	| { kind: "true" }
	| { kind: "false" }
	| { kind: "sql_null" }
	| { kind: "string"; value: string }
	| { kind: "number"; raw: string }
	| { kind: "param"; name: string }
	| { kind: "positional-param"; index: number }
	| { kind: "col"; parts: ScalarIdentParts; written?: string }
	/** `alias.*` in a SELECT list item (resolved against JOIN scope). */
	| { kind: "alias_table_star"; alias: string }
	/** `schema.table.*` in a SELECT list item (resolved against catalog + JOIN scope). */
	| { kind: "qualified_table_star"; schema: string; table: string }
	| { kind: "neg"; inner: ScalarExprAst }
	| { kind: "add"; left: ScalarExprAst; right: ScalarExprAst }
	| { kind: "sub"; left: ScalarExprAst; right: ScalarExprAst }
	| { kind: "mul"; left: ScalarExprAst; right: ScalarExprAst }
	| { kind: "not"; inner: ScalarExprAst }
	| { kind: "and"; left: ScalarExprAst; right: ScalarExprAst }
	| { kind: "or"; left: ScalarExprAst; right: ScalarExprAst }
	| { kind: "cmp"; op: ScalarCmpOp; left: ScalarExprAst; right: ScalarExprAst }
	/** SQLite `a IS [NOT] [DISTINCT FROM] b`: null-safe comparison (SQLT-33). */
	| { kind: "is_cmp"; left: ScalarExprAst; right: ScalarExprAst }
	| { kind: "is_null"; expr: ScalarExprAst }
	| { kind: "is_not_null"; expr: ScalarExprAst }
	| { kind: "in_list"; expr: ScalarExprAst; items: readonly ScalarExprAst[] }
	| { kind: "in_subquery"; expr: ScalarExprAst; sub: JsqlSelectStatementResult }
	| { kind: "scalar_subquery"; sel: JsqlSelectStatementResult }
	| { kind: "exists_subquery"; sub: JsqlSelectStatementResult }
	/** #284: PostgreSQL `ARRAY(subquery)`. */
	| { kind: "array_subquery"; sel: JsqlSelectStatementResult }
	/** PostgreSQL `= ANY(array_expr)` or `= ANY(subquery)` */
	| { kind: "any_op"; op: string; left: ScalarExprAst; right: ScalarExprAst | JsqlSelectStatementResult }
	/** PostgreSQL `= ALL(array_expr)` or `= ALL(subquery)` */
	| { kind: "all_op"; op: string; left: ScalarExprAst; right: ScalarExprAst | JsqlSelectStatementResult }
	/** PostgreSQL `= SOME(array_expr)` or `= SOME(subquery)` (alias for ANY) */
	| { kind: "some_op"; op: string; left: ScalarExprAst; right: ScalarExprAst | JsqlSelectStatementResult }
	/** PostgreSQL `ARRAY[` … `]` constructor (comma-separated scalar expressions). */
	| { kind: "array_ctor"; elements: readonly ScalarExprAst[] }
	/** One-based or zero-based semantics are dialect-specific at runtime; MVP element access typing. */
	| { kind: "array_index"; base: ScalarExprAst; index: ScalarExprAst }
	/** PostgreSQL `expr::typename` (supports multi-word types and `varchar(`…`)` modifiers). */
	| { kind: "pg_cast"; expr: ScalarExprAst; type_parts: readonly string[] }
	/** Standard `CAST(expr AS typename)`. */
	| { kind: "sql_cast"; expr: ScalarExprAst; type_parts: readonly string[] }
	| { kind: "between"; expr: ScalarExprAst; low: ScalarExprAst; high: ScalarExprAst }
	| { kind: "like"; expr: ScalarExprAst; pattern: ScalarExprAst; case_insensitive: boolean }
	/** PostgreSQL `~` / `~*` (regex match; `case_insensitive` from `~*`). */
	| { kind: "pg_regex_match"; expr: ScalarExprAst; pattern: ScalarExprAst; case_insensitive: boolean }
	/** SQLite `x MATCH e` (SQLT-59). */
	| { kind: "fts5_match"; expr: ScalarExprAst; pattern: ScalarExprAst; condition: boolean }
	/** `CASE WHEN … THEN … [WHEN … THEN …]* [ELSE …] END` (searched form). */
	| {
			kind: "case_searched"
			arms: readonly { when: ScalarExprAst; then: ScalarExprAst }[]
			else_: ScalarExprAst | null
	  }
	/** `CASE expr WHEN … THEN … [WHEN … THEN …]* [ELSE …] END` (simple form; `WHEN` values compare to `expr` like `=`). */
	| {
			kind: "case_simple"
			discriminant: ScalarExprAst
			arms: readonly { when: ScalarExprAst; then: ScalarExprAst }[]
			else_: ScalarExprAst | null
	  }
	| { kind: "custom_op"; op: string; left: ScalarExprAst; right: ScalarExprAst }
	| { kind: "row"; items: readonly ScalarExprAst[] }
	| { kind: "exp"; left: ScalarExprAst; right: ScalarExprAst }
	| { kind: "mod"; left: ScalarExprAst; right: ScalarExprAst }
	| {
			kind: "function_call"
			name: string
			args: readonly (ScalarExprAst | { kind: "star" })[]
			/** The call is a FROM item (a table-valued function, SQLT-69; set by parse-select-from.ts only). */
			from?: true
			/** FN-54: the terms of an aggregate ORDER BY; FN-55: the FILTER condition. Resolved with the call. */
			order?: readonly { expr: ScalarExprAst; direction: "asc" | "desc" | null }[]
			/** PGT-51: the ORDER BY terms of WITHIN GROUP. */
			within?: readonly { expr: ScalarExprAst; direction: "asc" | "desc" | null }[]
			/** FN-55: the FILTER condition (CORE-30: a filtered aggregate stays nullable under GROUP BY). */
			filter?: ScalarExprAst
	  }
	| {
			kind: "window_function"
			name: string
			args: readonly (ScalarExprAst | { kind: "star" })[]
			over: WindowSpecAst
			filter?: ScalarExprAst
	  }

/**
 * The content of an OVER clause or of a `WINDOW w AS (…)` definition (FN-27, FN-30, FN-31). `ref`: the named window
 * it starts from (`OVER w` is `bare`, `OVER (w …)` is not); `partition_by` empty = none; `frame`: the offset
 * expressions of a frame clause (`ROWS 2 PRECEDING` → `[2]`), `null` = no frame. `empty_frame` (#320): the frame may
 * hold no row, as it may not reach the current row (a start bound `FOLLOWING`, an end bound `PRECEDING`) or it
 * excludes it (`EXCLUDE CURRENT ROW` / `GROUP`); `first_value` / `last_value` are then nullable.
 */
export type WindowSpecAst = {
	ref: string | null
	bare: boolean
	partition_by: readonly ScalarExprAst[]
	order_by: readonly { expr: ScalarExprAst; direction: "asc" | "desc" | null }[]
	frame: readonly ScalarExprAst[] | null
	empty_frame?: boolean
}

/** PGT-14: both bounds of `BETWEEN` against an enum operand. */
export type EnumBetweenCheck<
	Db,
	E extends SqlTypeShape,
	EAst,
	Lo extends SqlTypeShape,
	LoAst,
	Hi extends SqlTypeShape,
	HiAst,
> =
	EnumComparisonCheck<Db, E, EAst, Lo, LoAst> extends infer C1
		? C1 extends true
			? EnumComparisonCheck<Db, E, EAst, Hi, HiAst>
			: C1
		: never

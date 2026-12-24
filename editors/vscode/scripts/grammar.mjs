// Builds the TextMate injection grammar of "dbtyper SQL" (EDIT-1, EDIT-3..EDIT-8).
// The literal rules and the token rules are adapted from TypeSQL's sql-injection.tmLanguage.json (MIT, see LICENSE-TypeSQL):
// one set of rules per kind of TypeScript literal ("…", '…', `…`), each ending at the literal's own closing quote (EDIT-6).
// `npm run build-grammar` writes syntaxes/dbtyper-sql.tmLanguage.json from this file; test/package.test.mjs checks they agree.

const CALLS = ["query", "queryUntyped", "stream", "streamUntyped", "apply", "applyUntyped"]
const KEYWORDS =
	"abort add after all alter always analyze and any array as asc asymmetric at attach authorization autoincrement before begin between both by cascade case cast check collate column commit concurrently conflict constraint create cross cube current_catalog current_date current_role current_schema current_time current_timestamp current_user database declare default deferrable deferred delete desc detach distinct do domain drop each else end enum escape except exclude execute exists explain extension fail fetch filter first following for foreign from full function generated glob grant group grouping having identity if ignore ilike immediate in include index indexed initially inner insert instead intersect into is isnull join key language last lateral leading left like limit localtime localtimestamp lock locked match materialized matched merge natural next no not nothing notnull nowait nulls of offset on only or order ordinality outer over overlaps overriding partition placing plan pragma preceding primary procedure raise range recursive references regexp reindex release rename replace restrict returning returns revoke right rollback rollup row rowid rows savepoint schema select sequence session_user set sets share similar skip some stored strict symmetric system_user table tablesample temp temporary then ties to trailing transaction trigger truncate unbounded union unique unlogged update user using vacuum values variadic verbose view virtual when where window with within without zone".split(
		" ",
	)
const TYPES =
	"bigint bigserial bit blob bool boolean box bytea char character cidr circle date daterange decimal double float float4 float8 inet int int2 int4 int4range int8 int8range integer interval json jsonb jsonpath line lseg macaddr macaddr8 money numeric numrange path point polygon precision real record regclass regtype serial serial2 serial4 serial8 smallint smallserial text time timestamp timestamptz timetz tsquery tsrange tstzrange tsvector uuid varbit varchar varying void xml".split(
		" ",
	)

const ID = "[A-Za-z_\\u0080-\\uffff][\\w$\\u0080-\\uffff]*"
const WORD_START = "(?<![\\w$\\u0080-\\uffff])"
// Each kind of literal: how its quote is written, what stops a rule inside it (EDIT-6), the quote of an SQL string and of a name.
const KINDS = {
	double: { open: '"', stop: '(?=")|(?<![\\\\\\n])$', str: "'", ident: '"', identEsc: '\\\\"', strEsc: "'" },
	single: { open: "'", stop: "(?=')|(?<![\\\\\\n])$", str: "\\\\'", ident: '"', identEsc: '"', strEsc: "\\\\'" },
	template: { open: "`", stop: "(?=`)", str: "'", ident: '"', identEsc: '"', strEsc: "'" },
}
const LITERAL_SCOPE = {
	double: "string.quoted.double.ts",
	single: "string.quoted.single.ts",
	template: "string.template.ts",
}
const subst = k => (k === "template" ? [{ include: "source.ts#template-substitution-element" }] : [])
const cap = name => ({ 0: { name } })

function perKind(k) {
	const { stop } = KINDS[k]
	const dq = k === "double"
	const stringBegin = dq
		? "(?:[eEbBxXnN]|[uU]&)?'"
		: k === "single"
			? "(?:[eEbBxXnN]|[uU]&)?\\\\'"
			: "(?:[eEbBxXnN]|[uU]&)?'"
	const stringEnd = dq ? "'(?!')" : k === "single" ? "\\\\'(?!\\\\')" : "'(?!')"
	const identQuote = k === "double" ? '\\\\"' : '"'
	const rules = {}
	rules[`line-comment-${k}`] = {
		begin: "--",
		beginCaptures: cap("punctuation.definition.comment.sql"),
		end: k === "template" ? "(?=`)|$" : stop,
		name: "comment.line.double-dash.sql",
		patterns: [...subst(k), { include: "#escape" }],
	}
	rules[`block-comment-${k}`] = {
		begin: "/\\*",
		end: `\\*/|${stop}`,
		captures: cap("punctuation.definition.comment.sql"),
		name: "comment.block.sql",
		patterns: [{ include: `#block-comment-${k}` }, ...subst(k), { include: "#escape" }],
	}
	rules[`string-${k}`] = {
		begin: stringBegin,
		beginCaptures: cap("punctuation.definition.string.begin.sql"),
		end: `${stringEnd}|${stop}`,
		endCaptures: cap("punctuation.definition.string.end.sql"),
		name: "string.quoted.single.sql",
		patterns: [
			k === "single"
				? { match: "\\\\'\\\\'", name: "constant.character.escape.sql" }
				: { match: "''", name: "constant.character.escape.sql" },
			...subst(k),
			{ include: "#escape" },
		],
	}
	rules[`identifier-${k}`] = {
		begin: identQuote,
		end: `${identQuote}|${stop}`,
		captures: cap("punctuation.definition.identifier.sql"),
		name: "meta.identifier.quoted.sql",
		patterns: [...subst(k), { include: "#escape" }],
	}
	rules[`dollar-string-${k}`] = {
		begin: `\\$(${ID.replace("[\\w$", "[\\w")}|)\\$`,
		end: `\\$\\1\\$|${stop}`,
		captures: cap("punctuation.definition.string.sql"),
		name: "string.quoted.other.dollar.sql",
		patterns: [...subst(k), { include: "#escape" }],
	}
	rules[`literal-${k}`] = {
		begin: KINDS[k].open,
		beginCaptures: cap(`${LITERAL_SCOPE[k]} punctuation.definition.string.begin.ts`),
		end: `(${KINDS[k].open})|${k === "template" ? "(?!)" : "(?<![\\\\\\n])$"}`,
		endCaptures: { 1: { name: `${LITERAL_SCOPE[k]} punctuation.definition.string.end.ts` } },
		contentName: "meta.embedded.block.sql",
		patterns: [
			...subst(k),
			...["line-comment", "block-comment", "string", "identifier", "dollar-string"].map(r => ({
				include: `#${r}-${k}`,
			})),
			{ include: "#tokens" },
		],
	}
	return rules
}

const LOOKAHEAD = "(?=\\s*\\(\\s*(?:[`\"']|$))"
const TYPE_ARGS = "(?:\\s*(<[^()]*>))?"
const FIRST_ARG = {
	begin: "\\G\\s*(\\()",
	beginCaptures: { 1: { name: "meta.brace.round.ts" } },
	end: "(?<=[`\"'])|(?=[^\\s`\"'])",
	patterns: [{ include: "#literal" }],
}
const CALL_BODY = {
	end: "\\)",
	endCaptures: cap("meta.brace.round.ts"),
	patterns: [
		{ include: "#first-argument" },
		{ include: "source.ts#expression" },
		{ include: "source.ts#punctuation-comma" },
	],
}

const tokens = [
	{ include: "#escape" },
	{ match: "\\$\\d+", name: "variable.parameter.positional.sql" },
	{ match: "\\?\\d*", name: "variable.parameter.positional.sql" },
	{
		match: `(?<![:\\w$\\u0080-\\uffff])(:)(${ID})`,
		captures: { 1: { name: "punctuation.definition.variable.sql" } },
		name: "variable.parameter.named.sql",
	},
	{
		match: `(?<![@\\w$\\u0080-\\uffff])(@)(${ID})`,
		captures: { 1: { name: "punctuation.definition.variable.sql" } },
		name: "variable.parameter.named.sql",
	},
	{
		match: `(?<![\\w$\\u0080-\\uffff])(\\$)([A-Za-z_\\u0080-\\uffff][\\w\\u0080-\\uffff]*)(?!\\$)`,
		captures: { 1: { name: "punctuation.definition.variable.sql" } },
		name: "variable.parameter.named.sql",
	},
	{
		match: `(::)\\s*(${ID})`,
		captures: { 1: { name: "keyword.operator.cast.sql" }, 2: { name: "storage.type.sql" } },
	},
	{
		match: `${WORD_START}(?:0[xX][0-9A-Fa-f_]+|(?:\\d[\\d_]*(?:\\.[\\d_]*)?|\\.\\d[\\d_]*)(?:[eE][+-]?\\d+)?)(?![\\w$\\u0080-\\uffff])`,
		name: "constant.numeric.sql",
	},
	{ match: `(?i)${WORD_START}(?:true|false|null)(?![\\w$])`, name: "constant.language.sql" },
	{ match: `(?i)${WORD_START}(?:${TYPES.join("|")})(?![\\w$])`, name: "storage.type.sql" },
	{ match: `(?i)${WORD_START}(?:${KEYWORDS.join("|")})(?![\\w$])`, name: "keyword.other.sql" },
	{ match: `${ID}(?=\\()`, name: "entity.name.function.sql" },
	{ match: "(?:(?!--|/\\*)[+\\-*/<>=~!@#%^&|])+", name: "keyword.operator.sql" },
	{ match: ",", name: "punctuation.separator.comma.sql" },
	{ match: ";", name: "punctuation.terminator.statement.sql" },
	{ match: "\\.", name: "punctuation.accessor.sql" },
	{ match: ID },
]

export function buildGrammar() {
	return {
		$comment:
			"SQL inside the first string of dbtyper's query, queryUntyped, stream, streamUntyped, apply, applyUntyped and migration calls and after /* sql */. Generated by scripts/grammar.mjs (npm run build-grammar); adapted from TypeSQL's MIT grammar, see LICENSE-TypeSQL.",
		scopeName: "inline.dbtyper-sql",
		injectTo: ["source.ts", "source.tsx", "source.js", "source.js.jsx"],
		injectionSelector: "L:source -comment -string",
		patterns: [{ include: "#call" }, { include: "#migration-call" }, { include: "#marked" }],
		repository: {
			call: {
				$comment:
					"`.name(` where a quote (or the line's end) follows the `(`. The receiver (`db.`, `this.db?.`) is matched too, so TypeScript's own callee rule does not open first.",
				begin: `(?:(?<![\\w$.#])((?:#?[A-Za-z_$][\\w$]*\\s*\\??\\.\\s*)+)|(\\??\\.)\\s*)(${CALLS.join("|")})(?![\\w$])${TYPE_ARGS}${LOOKAHEAD}`,
				beginCaptures: {
					1: { patterns: [{ include: "#receiver" }] },
					2: { name: "punctuation.accessor.ts" },
					3: { name: "entity.name.function.ts" },
					4: { patterns: [{ include: "source.ts#type-arguments" }] },
				},
				...CALL_BODY,
			},
			"migration-call": {
				$comment: "The bare function migration(…); remigration(…) and x.migration(…) stay TypeScript's.",
				begin: `(?<![\\w$.#])(migration)(?![\\w$])${TYPE_ARGS}${LOOKAHEAD}`,
				beginCaptures: {
					1: { name: "entity.name.function.ts" },
					2: { patterns: [{ include: "source.ts#type-arguments" }] },
				},
				...CALL_BODY,
			},
			receiver: {
				patterns: [
					{ match: "\\bthis\\b", name: "variable.language.this.ts" },
					{ match: "(?<=\\.)\\s*#?[A-Za-z_$][\\w$]*", name: "variable.other.object.property.ts" },
					{ match: "#?[A-Za-z_$][\\w$]*", name: "variable.other.object.ts" },
					{ match: "\\?\\.", name: "punctuation.accessor.optional.ts" },
					{ match: "\\.", name: "punctuation.accessor.ts" },
				],
			},
			"first-argument": FIRST_ARG,
			marked: {
				$comment: "EDIT-4: a literal right after a /* sql */ comment.",
				begin: "(/\\*)\\s*(?i:sql)\\s*(\\*/)(?=\\s*[`\"'])",
				beginCaptures: {
					0: { name: "comment.block.ts" },
					1: { name: "punctuation.definition.comment.ts" },
					2: { name: "punctuation.definition.comment.ts" },
				},
				end: "(?<=[`\"'])|(?=[^\\s`\"'])",
				patterns: [{ include: "#literal" }],
			},
			literal: { patterns: Object.keys(KINDS).map(k => ({ include: `#literal-${k}` })) },
			...Object.assign({}, ...Object.keys(KINDS).map(perKind)),
			escape: { include: "source.ts#string-character-escape" },
			tokens: { patterns: tokens },
		},
	}
}

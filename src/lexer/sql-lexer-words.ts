import type { TokenIdent, TokenKey } from "./sql-lexer-tokens.ts"
import type { LexerFact } from "../core/dialect.ts"

type ServiceWordsMap = {
	add: true
	all: true
	alter: true
	always: true
	and: true
	any: true
	as: true
	asc: true
	begin: true
	between: true
	by: true
	case: true
	cast: true
	check: true
	column: true
	conflict: true
	constraint: true
	create: true
	cross: true
	current_date: true
	current_time: true
	current_timestamp: true
	database: true
	declare: true
	default: true
	delete: true
	else: true
	enum: true
	desc: true
	distinct: true
	do: true
	drop: true
	end: true
	except: true
	exclude: true
	extension: true
	exists: true
	false: true
	fetch: true
	first: true
	foreign: true
	from: true
	full: true
	function: true
	generated: true
	grant: true
	group: true
	having: true
	if: true
	in: true
	index: true
	inner: true
	insert: true
	intersect: true
	into: true
	is: true
	join: true
	key: true
	ilike: true
	language: true
	lateral: true
	left: true
	like: true
	limit: true
	natural: true
	array: true
	next: true
	not: true
	null: true
	offset: true
	on: true
	only: true
	or: true
	order: true
	outer: true
	over: true
	partition: true
	primary: true
	references: true
	rename: true
	replace: true
	return: true
	returning: true
	returns: true
	right: true
	row: true
	rows: true
	schema: true
	select: true
	set: true
	similar: true
	some: true
	stored: true
	table: true
	then: true
	to: true
	true: true
	type: true
	union: true
	unique: true
	update: true
	use: true
	using: true
	values: true
	virtual: true
	view: true
	when: true
	where: true
	window: true
}

export type ServiceWords = keyof ServiceWordsMap

/** Words in {@link ServiceWordsMap} that PostgreSQL does not reserve: accepted as unquoted names (STMT-3). */
type NonReservedWords =
	| "alter"
	| "always"
	| "begin"
	| "conflict"
	| "database"
	| "declare"
	| "delete"
	| "enum"
	| "exclude"
	| "extension"
	| "first"
	| "function"
	| "generated"
	| "index"
	| "insert"
	| "key"
	| "language"
	| "next"
	| "partition"
	| "rename"
	| "replace"
	| "rows"
	| "schema"
	| "stored"
	| "type"
	| "update"
	| "use"
	| "view"
	| "virtual"

/**
 * A token at a name position: a keyword that PostgreSQL does not reserve, or a word the chain's dialect marks as a
 * name (`nameMark: "name"`, #253), is seen as an identifier; a word the dialect marks as no name (`"reserved"`) is a
 * keyword there; everything else is unchanged.
 */
export type AsIdent<Tok> = Tok extends { nameMark: infer M; value: infer V extends string }
	? M extends "name"
		? TokenIdent<V>
		: TokenKey<V>
	: Tok extends TokenKey<infer K extends NonReservedWords>
		? TokenIdent<K>
		: Tok

/**
 * #253: the token with the dialect's mark (the lexer facts `nameKeywords` and `reservedNames`, src/core/dialect.ts):
 * `nameMark: "name"` on a keyword that is also a name there, `"reserved"` on a word that is not. The lexer asks only for
 * the words of `NameMarkWords`, so no other token pays for it.
 */
export type NameMark<Token, Syntax extends string> = Token extends { kind: "key" | "ident"; value: infer K }
	? K extends LexerFact<Syntax, "reservedNames">
		? Token & { nameMark: "reserved" }
		: Token extends TokenKey<string>
			? K extends LexerFact<Syntax, "nameKeywords">
				? Token & { nameMark: "name" }
				: Token
			: Token
	: Token

// #389 (ERR-14, ERR-Q10 A): the place of a name of a parenthesized list (`(a, ghost)`) that a check after the list
// found unknown. The list parsers keep only the names (a valid statement pays nothing for a place, ERR-21), and the
// stream of the list is consumed by then (a monad is read once); so on the error path the name is looked up in the
// text after the list's `(`, as a whole word (`id` is not found inside `idx`).
import type { ErrorAt } from "../lexer/parser-monad.ts"
import type { IdentChar } from "../lexer/sql-lexer-chars.ts"
import type { DbtyperErrorShape, TokenPlace } from "../dbtyper-error.ts"

/**
 * Error `E` placed at the first word `Name` of `Text`, the text after the list's `(` (`PeekToken<M, "after">` there).
 * A name written otherwise (another case, quoted with other letters) is not found: `E` stays unplaced.
 */
export type ErrorAtListedName<E extends DbtyperErrorShape, Text extends string, Name extends string> =
	WordEnd<Text, Name> extends infer After extends string ? ErrorAt<E, TokenPlace<After, "token">> : E

/**
 * Error `E` placed at the second whole word `Name` of `Text` (a name given twice in a list, #391), else unplaced.
 */
export type ErrorAtRepeatedName<E extends DbtyperErrorShape, Text extends string, Name extends string> =
	WordEnd<Text, Name> extends infer After extends string ? ErrorAtListedName<E, After, Name> : E

/** The text after the first whole word `Name` of `Text` (up to the list's end), `null` when there is none. */
type WordEnd<
	Text extends string,
	Name extends string,
	Before extends string = "",
> = Text extends `${infer Pre}${Name}${infer Post}`
	? Pre extends `${string})${string}`
		? null
		: [LastChar<`${Before}${Pre}`>, Post] extends [IdentChar, string] | [string, `${IdentChar}${string}`]
			? WordEnd<Post, Name, Name>
			: Post
	: null

type LastChar<S extends string> = S extends `${infer _}${infer R}` ? (R extends "" ? S : LastChar<R>) : ""

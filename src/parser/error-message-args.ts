import type { DbtyperError } from "../dbtyper-error.ts"

/**
 * The first two arguments of the error `E` of the registry entry `ED` (`Errors[…]`), `null` for any other error (not
 * `never`, which a test `ErrorLeadArgs<…> extends [infer A, infer B]` would take as a match): the message is split at
 * the entry's own first two fragments, so a reworded registry message keeps the reading in step (#372; a hand-written
 * copy of the text would silently stop matching). The second argument runs to the end of the message (it takes the
 * fragments after it too).
 */
export type ErrorLeadArgs<E, ED extends { code: number; msg: readonly string[] }> =
	E extends DbtyperError<ED["code"], `${ED["msg"][0]}${infer A}${ED["msg"][1]}${infer B}`> ? [A, B] : null

/**
 * #387: the text of token `Tok` as an error message names it: the end of the text (a token with no text) is
 * `end of text`, never an empty word (1007 read `Unexpected token at: ` with nothing after it).
 */
export type TokenText<Tok> = Tok extends { value: infer V extends string }
	? V extends ""
		? "end of text"
		: V
	: "end of text"

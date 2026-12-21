import type { DbtyperError } from "../dbtyper-error.ts"

/**
 * The first two arguments of the error `E` of the registry entry `ED` (`Errors[…]`), `never` for any other error:
 * the message is split at the entry's own first two fragments, so a reworded registry message keeps the reading in
 * step (#372; a hand-written copy of the text would silently stop matching). The second argument runs to the end of
 * the message (it takes the fragments after it too).
 */
export type ErrorLeadArgs<E, ED extends { code: number; msg: readonly string[] }> =
	E extends DbtyperError<ED["code"], `${ED["msg"][0]}${infer A}${ED["msg"][1]}${infer B}`> ? [A, B] : never

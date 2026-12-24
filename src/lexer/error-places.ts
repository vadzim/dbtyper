import type { DbtyperErrorShape, ErrorPlace, ErrorPlaceFrom, TokenPlace } from "../dbtyper-error.ts"

/**
 * EREG-5: where an error is placed. A place is read from the stream with `PeekToken<M, "place" | "name" | "after">`
 * (src/lexer/parser-monad.ts, which re-exports these); the types here only add it to the error, never read a token.
 */

/**
 * EREG-5: error `E` placed at the token of place `At`, the marker spanning to the end of the token of `End` (a phrase
 * or a qualified name; by default the token itself); places are read with `PeekToken<M, "place">`. An error that has
 * a place already keeps it (the first place found wins). Built on the error path only.
 */
export type ErrorAt<E extends DbtyperErrorShape, At extends TokenPlace, End extends TokenPlace = At> = E extends
	ErrorPlace | ErrorPlaceFrom
	? E
	: E & ErrorPlace<At["kind"] extends "end" ? null : At["after"], End["after"]>

/**
 * #384, ERR-Q10 A: error `E` placed at a name from the token of place `At` up to the token before the one of place
 * `Next` (the stream after the name: `▶public.ghost◀`). Places are read with `PeekToken<M, "place">`; built on the
 * error path only.
 */
export type ErrorUpTo<E extends DbtyperErrorShape, At extends TokenPlace, Next extends TokenPlace> = E extends
	ErrorPlace | ErrorPlaceFrom
	? E
	: E & ErrorPlace<At["after"], Next["kind"] extends "end" ? "" : { next: Next["after"] }>

/**
 * #384, ERR-Q10 A: error `E` placed at a name of `Tokens` tokens (`a.b` three) whose first token has the text `At`
 * after it: read with `PeekToken<M, "name">` by a node of the parsed statement, or `PeekToken<M, "after">`. Built on
 * the error path only.
 */
export type ErrorAtName<E extends DbtyperErrorShape, At extends string, Tokens extends number = 1> = E extends
	ErrorPlace | ErrorPlaceFrom
	? E
	: E & ErrorPlace<At, Tokens extends 1 ? At : { tokens: Tokens }>

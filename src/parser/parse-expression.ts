import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { ExprParseEnv } from "./parse-expression-ast.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"

/**
 * Scalar expression parser: the entry file. The grammar lives in the `parse-expression-*.ts` files (the module map is in
 * the spec, codebase/modules.md). Every other name has one import path: the file that defines it (the AST and env types
 * in parse-expression-ast.ts, the operator levels in their split files). This file re-exports nothing: the monad check
 * does not follow a re-export, so the entry name is an alias.
 */
export type ParseExpressionAST<Tokens extends ParserMonad, Env extends ExprParseEnv> = ParseOrScalarUntyped<Tokens, Env>

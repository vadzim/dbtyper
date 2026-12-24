# Editors

Errors and row types need no editor setup. dbtyper is plain TypeScript, so every editor that shows TypeScript's own errors and types (VS Code, Neovim with `tsserver` or `tsgo`, Helix, Zed, the JetBrains IDEs) shows dbtyper's errors under the SQL string and the row type when you hover a query. This page adds only what the compiler cannot give: colors for the SQL inside the string, and how to read a dbtyper error.

dbtyper ships no TypeScript plugin and no language server. Every setup below is a coloring rule for SQL text; none of them type-checks anything.

SQL is colored in the first string or template literal of these calls: `.query(`, `.queryUntyped(`, `.stream(`, `.streamUntyped(`, `.apply(`, `.applyUntyped(` and the function `migration(`, and in any literal right after a `/* sql */` comment.

## VS Code (and VSCodium, Cursor, other editors that read Open VSX)

Install the extension "dbtyper SQL" (publisher `dbtyper`) from the VS Code Marketplace, or from Open VSX in VSCodium, Cursor and other editors that read it. It only colors: one TextMate injection grammar, no code that runs in the editor, no setting, so it works the same with every TypeScript version, TypeScript 7 included. Its source is [`editors/vscode`](../editors/vscode).

## Neovim

Put this in `queries/typescript/injections.scm` of your configuration (for example `~/.config/nvim/queries/typescript/injections.scm`), and the same text in `queries/tsx/injections.scm` and `queries/javascript/injections.scm`. The first line `;; extends` keeps the injections `nvim-treesitter` already has. The `sql` parser must be installed (`:TSInstall sql`).

```scm
;; extends
((call_expression
  function: (member_expression
    property: (property_identifier) @_method)
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#any-of? @_method "query" "queryUntyped" "stream" "streamUntyped" "apply" "applyUntyped")
  (#set! injection.language "sql")
  (#set! injection.combined))

((call_expression
  function: (identifier) @_function
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#eq? @_function "migration")
  (#set! injection.language "sql")
  (#set! injection.combined))

((comment) @_comment
  .
  [
    (string (string_fragment) @injection.content)
    (template_string (string_fragment) @injection.content)
  ]
  (#lua-match? @_comment "^/%*%s*[sS][qQ][lL]%s*%*/$")
  (#set! injection.language "sql")
  (#set! injection.combined))
```

A `${…}` inside a template is left out of the SQL text.

## Helix

Helix reads `runtime/queries/<language>/injections.scm` from your configuration folder (`~/.config/helix/runtime/queries/`). Make one file per language. Each starts with the `; inherits:` line of Helix's own file for that language, so the built-in injections stay. The patterns after it are the same in all four; they use `#match?`, because Helix cannot compile Neovim's `#lua-match?`. The `sql` grammar comes with Helix.

`runtime/queries/typescript/injections.scm`:

```scm
; inherits: _typescript,ecma
((call_expression
  function: (member_expression
    property: (property_identifier) @_method)
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#any-of? @_method "query" "queryUntyped" "stream" "streamUntyped" "apply" "applyUntyped")
  (#set! injection.language "sql")
  (#set! injection.combined))

((call_expression
  function: (identifier) @_function
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#eq? @_function "migration")
  (#set! injection.language "sql")
  (#set! injection.combined))

((comment) @_comment
  .
  [
    (string (string_fragment) @injection.content)
    (template_string (string_fragment) @injection.content)
  ]
  (#match? @_comment "^/\\*\\s*[sS][qQ][lL]\\s*\\*/$")
  (#set! injection.language "sql")
  (#set! injection.combined))
```

`runtime/queries/tsx/injections.scm`:

```scm
; inherits: _jsx,_typescript,ecma
((call_expression
  function: (member_expression
    property: (property_identifier) @_method)
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#any-of? @_method "query" "queryUntyped" "stream" "streamUntyped" "apply" "applyUntyped")
  (#set! injection.language "sql")
  (#set! injection.combined))

((call_expression
  function: (identifier) @_function
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#eq? @_function "migration")
  (#set! injection.language "sql")
  (#set! injection.combined))

((comment) @_comment
  .
  [
    (string (string_fragment) @injection.content)
    (template_string (string_fragment) @injection.content)
  ]
  (#match? @_comment "^/\\*\\s*[sS][qQ][lL]\\s*\\*/$")
  (#set! injection.language "sql")
  (#set! injection.combined))
```

`runtime/queries/javascript/injections.scm`:

```scm
; inherits: _javascript,ecma
((call_expression
  function: (member_expression
    property: (property_identifier) @_method)
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#any-of? @_method "query" "queryUntyped" "stream" "streamUntyped" "apply" "applyUntyped")
  (#set! injection.language "sql")
  (#set! injection.combined))

((call_expression
  function: (identifier) @_function
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#eq? @_function "migration")
  (#set! injection.language "sql")
  (#set! injection.combined))

((comment) @_comment
  .
  [
    (string (string_fragment) @injection.content)
    (template_string (string_fragment) @injection.content)
  ]
  (#match? @_comment "^/\\*\\s*[sS][qQ][lL]\\s*\\*/$")
  (#set! injection.language "sql")
  (#set! injection.combined))
```

`runtime/queries/jsx/injections.scm`:

```scm
; inherits: _jsx,_javascript,ecma
((call_expression
  function: (member_expression
    property: (property_identifier) @_method)
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#any-of? @_method "query" "queryUntyped" "stream" "streamUntyped" "apply" "applyUntyped")
  (#set! injection.language "sql")
  (#set! injection.combined))

((call_expression
  function: (identifier) @_function
  arguments: (arguments
    .
    [
      (string (string_fragment) @injection.content)
      (template_string (string_fragment) @injection.content)
    ]))
  (#eq? @_function "migration")
  (#set! injection.language "sql")
  (#set! injection.combined))

((comment) @_comment
  .
  [
    (string (string_fragment) @injection.content)
    (template_string (string_fragment) @injection.content)
  ]
  (#match? @_comment "^/\\*\\s*[sS][qQ][lL]\\s*\\*/$")
  (#set! injection.language "sql")
  (#set! injection.combined))
```

## Zed

Zed already colors a literal after a `/* sql */` comment, with no setup, so write `db.query(/* sql */ "select …")` or `const q = /* sql */ \`select …\``. Coloring by call name would need a Zed extension, and Zed extensions cannot add injections to a built-in language today ([zed#65382](https://github.com/zed-industries/zed/issues/65382)), so there is none.

## JetBrains IDEs

Put a `// language=PostgreSQL` or `// language=SQLite` comment before the literal:

```ts
// language=PostgreSQL
const q = `select id, name from users where id = :id`
```

Or add one language injection rule for the first argument of the calls above: Settings, Editor, Language Injections, Import, and choose [`editors/jetbrains/dbtyper-sql-injection.xml`](../editors/jetbrains/dbtyper-sql-injection.xml).

If you configure a data source, the IDE's own SQL inspection checks the SQL against the live database, while dbtyper checks it against the migration chain. The two can disagree (a migration not applied yet, a table another tool made). The dbtyper error is the one `tsc` and CI see.

## Reading a dbtyper error in the editor

A dbtyper error is TypeScript's TS2345, "Argument of type '<your SQL>' is not assignable to parameter of type '<the dbtyper error>'". The second quoted text is the one to read: it is the dbtyper error, with its code in `[dbtyper:NNNN]`. For example, with a typo in a column name:

```ts
// @ts-expect-error dbtyper:2300
await db.query("select id, nme from users")
```

```text
error TS2345: Argument of type '"select id, nme from users"' is not assignable to parameter of type '"error [dbtyper:2300]: Unknown column nme in SELECT list"'.
```

- The whole SQL argument is underlined, and the place of the problem is in the text of the error.
- A long SQL argument is shortened in the first quoted text. Set `"noErrorTruncation": true` in the `compilerOptions` of `tsconfig.json` to see it in full. The dbtyper error text itself is never cut.
- On a migration's `.apply(…)` line the same error comes as TS2769, "No overload matches this call", with the dbtyper error in its last part ("The last overload gave the following error"): `apply` has a second signature, for a step the schema cache holds ([Install](../README.md#install)). The code and message are the same as in TS2345.
- TS2589, "Type instantiation is excessively deep and possibly infinite", on a dbtyper call means the statement or the migration chain is past the compiler's limits. Split it, or use `queryUntyped`.

The codes and messages are listed in [ERROR_CODES.md](ERROR_CODES.md); this page does not repeat them.

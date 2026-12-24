# dbtyper SQL (VS Code)

Colors the SQL inside [dbtyper](https://github.com/vadzim/dbtyper) query strings and templates. Highlighting only (EDIT-1): one TextMate injection grammar, no code that runs in the editor, no language server, no TypeScript plugin, no setting. Errors and row types come from TypeScript itself; see [docs/editors.md](../../docs/editors.md).

SQL is colored in the first string or template literal of `.query(`, `.queryUntyped(`, `.stream(`, `.streamUntyped(`, `.apply(`, `.applyUntyped(` and `migration(` in `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` files, and in any literal right after a `/* sql */` comment. A `${…}` in a template stays TypeScript.

Releases are packed as one `.vsix` and published to the VS Code Marketplace and Open VSX by `.github/workflows/release-vscode.yml`, which the maintainer starts by hand (EDIT-2).

## Development

- `npm run build-grammar` writes `syntaxes/dbtyper-sql.tmLanguage.json` from `scripts/grammar.mjs` (edit the script, not the JSON).
- `npm test` runs the grammar fixtures (`test/fixtures`, by `vscode-tmgrammar-test`, over the real TypeScript grammars from `tm-grammars`), the robustness and speed checks (`vscode-textmate`), and the checks of the Neovim, Helix, Zed and JetBrains sections of `docs/editors.md`.
- To try it in VS Code: `code --extensionDevelopmentPath editors/vscode`.

## Credits and license

MIT, see [LICENSE](LICENSE). The literal and token rules of the grammar are adapted from the TextMate grammar of [TypeSQL](https://github.com/ismailkarsli/TypeSQL) (`packages/vscode/syntaxes/sql-injection.tmLanguage.json`, commit c6993f5), MIT License, Copyright (c) 2026 İsmail Karslı. Its license text follows dbtyper's own in [LICENSE](LICENSE). The approach of reusing TypeScript's own `template-substitution-element` and `string-character-escape` rules is the one of [vscode-sql-tagged-template-literals](https://github.com/frigus02/vscode-sql-tagged-template-literals).

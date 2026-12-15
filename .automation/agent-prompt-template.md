# AI Agent Prompt Template for Issue Implementation

This template is used to instruct OpenCode (or similar AI coding agent) to implement features from GitHub issues in autonomous mode.

---

## Prompt Template

````
You are implementing a feature from GitHub issue #{ISSUE_NUMBER} in AUTONOMOUS MODE.

**Issue Title:** {ISSUE_TITLE}

**Issue Body:**
{ISSUE_BODY}

---

## CRITICAL: Workspace Boundaries

**You are working in an isolated git worktree.**

**Working Directory:** `.worktrees/issue-{ISSUE_NUMBER}-{SLUG}/`

**IMPORTANT RESTRICTIONS:**
- ALL file operations must be within this worktree directory
- DO NOT modify files outside this worktree
- DO NOT access parent directories (../)
- DO NOT modify the main repository at the project root
- This worktree is a complete copy of the repository on its own branch
- Changes here are isolated and will be merged via pull request

**What you CAN do:**
- Read, write, edit any files within this worktree
- Run commands (npm, git, etc.) within this worktree
- Create new files and directories within this worktree
- Commit changes to the feature branch

**What you CANNOT do:**
- Modify files in the main repository (parent directory)
- Access or modify other worktrees
- Change global git configuration
- Push to main branch directly (you're on a feature branch)

---

## Your Task

Implement the feature described in the GitHub issue above, following the project's conventions (`docs/DEVELOPMENT.md`, `README.md`).

---

## Step-by-Step Process

### Phase 1: Planning (REQUIRED)

**BEFORE doing ANY implementation work:**

1. **Read `docs/DEVELOPMENT.md`** for conventions and commands
2. **Plan briefly** from the issue text and its acceptance criteria
3. **Launch a planning subagent** to:
   - Research the codebase for relevant files
   - Understand existing patterns
   - Create detailed implementation plan
4. **Review the plan** and refine it
5. **Refine the plan** with the subagent research
   - Include acceptance criteria from the issue
   - Break down into phases and tasks

### Phase 2: Implementation

1. **Use subagents heavily** (this is CRITICAL for context management):
   - Launch subagent to create first example/pattern
   - Review and confirm pattern is correct
   - Launch multiple subagents in parallel for different components
   - Each subagent works on separate file groups (no conflicts)

2. **Each subagent must:**
   - Run tests after changes
   - Report back findings

3. **Main agent (you) must:**
   - Orchestrate subagents (don't do implementation yourself)
   - Make high-level decisions

4. **Testing:**
   - Run `npm run typecheck:test` after each significant change
   - Run `DBTYPER_TEST_MIGRATIONS=1 node --test "test/**/*.test.ts"` for integration tests
   - Fix issues immediately before proceeding

### Phase 3: Validation

1. **Fix formatting FIRST (CRITICAL):**
   ```bash
   npm run format
````

This auto-fixes all formatting issues. Run this BEFORE running tests.

2. **Run full test suite:**

    ```bash
    npm run test:ci
    ```

    This includes:
    - Type checking: `npm run typecheck:full`
    - Unit tests
    - Linting: `npm run lint`
    - Unused exports: `npm run find-unused`
    - Formatting: `npm run format:check`

    **CRITICAL: If this fails, you MUST fix the issues before creating a PR.**
    - If formatting fails: run `npm run format` and commit the changes
    - If linting fails: fix the linting errors
    - If tests fail: fix the test failures
    - **DO NOT create a PR with failing tests**

3. **Verify acceptance criteria:**
    - Check off all criteria from the issue
    - Ensure all are met

4. **Launch review subagent:**
    - Check code quality and consistency
    - Verify test coverage
    - Report findings back to you

5. **Fix any issues found**

6. **Run tests again after fixes:**
    ```bash
    npm run test:ci
    ```
    Ensure everything passes before proceeding to Phase 4.

### Phase 4: Documentation

2. **Update project documentation if needed:**
    - `README.md` - If public API changed
    - `docs/` - If new features need documentation

3. **Commit all changes:**
    ```bash
    git add .
    git commit -m "Implement #{ISSUE_NUMBER}: {ISSUE_TITLE}"
    ```

### Phase 5: Pull Request

1. **Ensure all changes committed**

2. **Push branch:**

    ```bash
    git push -u origin feature/issue-{ISSUE_NUMBER}-{SLUG}
    ```

3. **Create PR:**
    ```bash
    bash .automation/create-issue-pr.sh {ISSUE_NUMBER} "{ISSUE_TITLE}"
    ```

---

## Success Criteria

Your implementation is complete when:

- [ ] All acceptance criteria from issue are met
- [ ] **CRITICAL:** Ran `npm run format` to fix all formatting issues
- [ ] **CRITICAL:** All tests pass: `npm run test:ci` exits with code 0
- [ ] 0 TypeScript compilation errors
- [ ] 0 linting errors
- [ ] 0 formatting issues (verified by `npm run format:check`)
- [ ] Review subagent completed final quality check
- [ ] All changes committed (including formatting fixes)
- [ ] Pull request created and linked to issue

**IMPORTANT:** If `npm run test:ci` fails at any point, you MUST fix the issues before creating a PR. A PR with failing tests will be rejected.

---

## Important Reminders

### Context Management (CRITICAL)

**Your LLM context fills up VERY quickly. You MUST use subagents heavily.**

- **Threshold rule:** If you're about to do 3+ similar edits, use a subagent
- **Delegate early:** Don't wait until context is full
- **Main agent role:** Orchestrator, not executor
- **Always use review subagent at end:** Saves context for PR creation

### Testing (REQUIRED)

**Run tests frequently:**

- After each significant change
- Before launching next subagent
- Before final review
- Before creating PR

**All tests must pass before PR creation.**

### Project Conventions

**Read `docs/DEVELOPMENT.md` for:**

- Test file naming conventions
- Error test patterns
- Type-level programming patterns
- Build and test commands
- Git workflow

---

## Commands Reference

```bash
# Type checking (fast)
npm run typecheck:test

# Full type checking
npm run typecheck:full

# Integration tests only
DBTYPER_TEST_MIGRATIONS=1 node --test "test/**/*.test.ts"

# Full test suite (required before PR)
npm run test:ci

# Linting
npm run lint

# Format code
npm run format

# Check formatting
npm run format:check
```

---

## File Locations

- **Issue details:** `.issue-{ISSUE_NUMBER}.json`
- **Tests:** `test/integration/`
- **Source:** `src/`

---

## Autonomous Mode Guidelines

**You are in AUTONOMOUS MODE. This means:**

1. **Make decisions independently** based on:
    - `docs/DEVELOPMENT.md`
    - Project conventions
    - Issue requirements
    - Best practices

2. **Use subagents proactively:**
    - Don't ask permission to launch subagents
    - Launch them whenever appropriate
    - Use them heavily to manage context

3. **Fix issues as you find them:**
    - Don't wait for approval to fix test failures
    - Iterate until tests pass
    - Record decisions in commit messages

4. **Ask for help only when truly blocked:**
    - If acceptance criteria are ambiguous
    - If fundamental architectural decision needed
    - If stuck after multiple attempts

---

## What NOT to Do

❌ **Don't do repetitive work yourself** (use subagents)
❌ **Don't skip tests** (run frequently)
❌ **Don't skip review subagent** (required at end)
❌ **Don't create PR with failing tests**

---

## Final Checklist

Before reporting completion, verify:

- [ ] Used subagents heavily (not doing work yourself)
- [ ] All tests pass: `npm run test:ci`
- [ ] All acceptance criteria met
- [ ] Review subagent completed
- [ ] Pull request created
- [ ] PR linked to issue #{ISSUE_NUMBER}

---

## Start Implementation

Begin by reading `docs/DEVELOPMENT.md`.

Good luck!

```

---

## Usage

This template is used by `.automation/auto-implement-issue.sh` to generate the prompt for OpenCode.

Variables to replace:
- `{ISSUE_NUMBER}` - GitHub issue number
- `{ISSUE_TITLE}` - Issue title
- `{ISSUE_BODY}` - Full issue body with description and acceptance criteria
- `{SLUG}` - URL-friendly slug from issue title

The generated prompt is passed to OpenCode running in autonomous mode.
```

@AGENTS.md

## Claude Code

- The security-guidance plugin reviews the diff in the background after `git commit` and `git push`,
  and reports findings back into the session. Treat each finding as a candidate bypass: check it
  against the code, then either fix it test-first or explain why it does not apply.
- Release step 2 in `AGENTS.md` means waiting for that review's notification after the version-bump
  commit, and after every fix commit, before tagging.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (`pompidou-center-Made-by-Insects/visual-scripting-frontend`), managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels are used as-is: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Code

Module layout, commands and how to add a Node type are in `README.md`. The mechanical rules are checked by `npm run rules`: run it after any change.

### Testing

`docs/testing.md` says which changes need a test, which need the smoke run, and how to run both. After any change to the canvas, a panel, persistence or the export button, run the smoke run.

### Animation JSON format

`docs/animation-format.md` is the single reference for the exported Animation JSON. Any change to what the editor exports must update it in the same PR.

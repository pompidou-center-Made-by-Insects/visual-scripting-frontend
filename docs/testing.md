# Testing

Pure modules have tests; the editor has a smoke run.

| | Tests | Smoke run |
| --- | --- | --- |
| Command | `npm test` | `npm run smoke` |
| Lives in | `src/**/*.test.ts` | `smoke/*.smoke.ts` |
| Runs | in Node, in seconds, with no browser | the built site, in headless Chromium |
| Answers | is each rule of the language right? | does the editor really edit the Script, and show what the Analyser returns? |

## Which one a change needs

**A rule of the language belongs in a test of a pure module**: what a Node exports, what is a problem, how the Loop Length adds up. `README.md` shows the pattern. Do this for every case of a rule. Never check a rule's cases through the browser.

**What only a browser can show belongs in the smoke run**: that a wire can be dragged between two sockets, that typing in a field changes the Script, that a problem appears in the problems list, that Export downloads a file. One case of each is enough.

## The smoke run

Once on each machine, download the Chromium that Playwright uses (again after Playwright is upgraded; about 150 MB):

```sh
npm run smoke:install
```

This is the headless Chromium only. On a Linux machine that lacks the libraries it needs, use `npm run smoke:install -- --with-deps`.

Then:

```sh
npm run smoke                    # build the site, serve it, run every flow
npm run smoke -- firstAnimation  # only the flows in files whose name matches
```

To watch a run in a browser window, download the full Chromium (`npx playwright install chromium`) and add `-- --headed`.

It exits non-zero if the build or any flow fails. The build typechecks the flows too. It always builds first, so it never runs against an old build. The site is served on port 14173 for the length of the run. If that port is taken, the run stops and says so: another smoke run is probably under way, perhaps in another worktree.

### What it covers

| File in `smoke/` | What the artist does, and what is checked |
| --- | --- |
| `firstAnimation` | Builds and exports Start → Set Brightness → Wait. |
| `dataWire` | Wires a Random Number into a Set and varies it per Cocoon: the range is inlined in the Animation. The socket where a Path arrives refuses the data wire. |
| `setDuration` | Changes how long a Set takes, typed and random: its Easing shows only while it takes time, and both are exported. |
| `parallelPaths` | Starts parallel Paths from one output, brings them together at a Wait for All, adds an option to a Random Choice, and wires a Repeat's Body and Done. |
| `problems` | Empties a field: an error, a mark on the Node, and no Export until it is fixed. Leaves a Node unwired: a warning only. Tries to wire a cycle: refused. |
| `mobileSetup` | Renames, removes and moves Cocoons: the Target lists, the question before removing a Target, the error after it, and the exported layout. |
| `feedbackPanels` | Builds a Script whose Loop Length and board budget are known, and reads both panels. |
| `persistence` | Save, New and Open bring back the Script; so does a reload; an Animation opened as a Script is refused. |
| `undoCopyPaste` | Undoes and redoes an added Node, a wire and a field edit by keyboard. Copies and pastes wired Nodes, without Start. The minimap shows the Nodes. |

### Screenshots

Each flow saves screenshots at its key moments to its own folder in `smoke-results/`, named after its file and numbered in order. A flow that fails also leaves `test-failed-1.png`, the page as it was at the failure. Open the PNG files to see the canvas; agents can read them as images. They are only for looking at. Nothing compares them with stored images, so a flow passes or fails on its assertions alone.

`smoke-results/` is ignored by git and emptied at the start of each run.

### Adding a flow

Add `smoke/<name>.smoke.ts`, starting from `smoke/firstAnimation.smoke.ts`. Import `test` and `expect` from `./editor`, not from Playwright: that `test` gives the flow `editor`, the editor open on a new Script, and fails the flow if the page logs an error or throws.

- Flows are independent. Each has its own browser context, so nothing is autosaved from one to the next, and they may run at the same time.
- Build the Script as an artist would, with the methods of `Editor` in `smoke/editor.ts` (add from the catalog, drag, type). Never inject a Script. A new kind of action goes there as a method, so flows read as what the artist does.
- Say where each Node goes when adding it, or the next one lands on top of it, and keep the Node that `addNode` returns: titles are not unique, and the order of Nodes on the page changes as they are picked.
- Assert on what the artist sees and on the exported Animation, written out as a literal. Take a screenshot at each moment worth looking at.
- Wait with Playwright's assertions (`await expect(…).toHaveCount(3)`), never for a fixed time.
- If a flow finds a bug too large to fix with it, leave the flow in place as `test.skip`, with the number of the issue that describes the bug.

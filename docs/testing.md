# Testing

Pure modules have tests; the editor has a smoke run. The pure modules are plain data and pure functions: the Analyser (`src/analyser/`) and the Script model (`src/script/`), which includes the undo and redo history. Their tests sit beside them.

| | Tests | Smoke run |
| --- | --- | --- |
| Command | `npm test` | `npm run smoke` |
| Lives in | `src/analyser/` and `src/script/`, as `*.test.ts` | `smoke/*.smoke.ts` |
| Runs | in Node, in seconds, with no browser | the built site, in headless Chromium |
| Answers | is each rule of the language right? | does the editor really edit the Script, and show what the Analyser returns? |

## Which one a change needs

**A rule of the language belongs in a test of a pure module**: what a Node exports, what is a problem, how the Loop Length adds up. `README.md` shows the pattern. Do this for every case of a rule. Never check a rule's cases through the browser.

After changing a rule about Paths, Wait for All, collisions, the limit warning, the Loop Length or the board budget, also run `npm run fuzz`, about a minute: `npm test` only has a short, fixed run of it. `README.md` describes [the fuzz](../README.md#the-fuzz).

**After a change to what the editor exports**, `src/analyser/examples.test.ts` fails if a file in `docs/examples/` is no longer what its Script exports. If the change is meant, open the `.script.json` in the editor, export it, and put the download in the place of the `.animation.json` beside it. The test also asks for every new Node type and easing to be shown there, and plays both Animations in the fuzz's simulator, to check the Sections that show that the latest command wins and that a Change stops at its limits.

**What only a browser can show belongs in the smoke run**: that a wire can be dragged between two sockets, that typing in a field changes the Script, that a problem appears in the problems list, that Export downloads a file. One case of each is enough.

## What gates a change

Every pull request runs these, and shows the result of each (`.github/workflows/checks.yml`). A push to `main` runs the same checks before the deploy, and a failure in any of them stops it.

| Check | Locally |
| --- | --- |
| Automated tests | `npm test` |
| Rule checks | `npm run rules` |
| Typecheck, build and smoke run | `npm run smoke` |

When the smoke run fails there, its screenshots are kept with the run. Open the failed run from the check on the pull request, go to its Summary and download the `smoke-screenshots` artifact at the bottom, or use `gh run download <run id> -n smoke-screenshots`. Nothing is kept when the smoke run passes.

## The rule checks

```sh
npm run rules
```

It fails, naming the file, when a change breaks one of these:

- **The Script model stays pure.** Nothing in `src/script/` imports Rete, React or the editor, or uses JSX, `require`, `globalThis` or a browser global, even one Node.js has too (`fetch`, timers, `console`). It does not see browser types (`HTMLElement`) or what an imported module imports in turn: leave those out too.
- **The fuzz's simulator stays apart.** Nothing outside `src/analyser/fuzz/` but the tests of the Analyser imports the fuzz, and the simulator imports only the shape of an Animation and its random source.
- **Tests live where they belong**, in the places the table at the top gives. A file named as a test, or importing a test runner, anywhere else is one the commands above would not run, or a test of something the smoke run should cover. `smoke/` holds only `editor.ts` and flows named `*.smoke.ts`: Playwright would skip any other without saying so.
- **The Mobile is not called by the last word `GLOSSARY.md` says to avoid for it**, in any file of the repo, on its own or within an identifier. The ADRs, the glossary's own entry, `package-lock.json` and the check itself are exempt.

ESLint checks the first two, with `eslint.config.js`; a comment cannot switch them off. The last two are in `checks/files.js`. Neither file has tests, so after changing one, break each rule on purpose and see it fail.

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
| `dataWire` | Wires a Random Number into two Sets: both read one shared number in the Animation, until it is set to vary per use and each holds the range. The socket where a Path arrives refuses the data wire. |
| `setDuration` | Changes how long a Set takes, typed and random: its Easing shows only while it takes time, and both are exported. |
| `changeLevel` | Drops a wire from Start on empty canvas, where a Change is offered beside each Set. Picks Down, types an amount and a duration, and exports. |
| `effects` | Drops a wire on empty canvas to add a Pulse, wires a Random Number into it, then adds, picks, moves and removes places: its number of Nodes follows, its wires stay on their sockets, and only the Nodes it stands for are exported. Expands one into as many Nodes as it said, wired on, selected and exporting the same, and undoes it. Does the same with a Flicker, its beat random, whose own Random Number appears. Takes away a Pulse's places: it shows no number, and Expand is greyed out and says why, by mouse and keyboard. Adds a Wave on a wire: it lists every Cocoon, and cut down to two it is exported, and expands into Nodes that do not overlap. Fills in both sides of a Drain, and switches Motor Speed on and Brightness off, which hides its amount and drops the wire into it. |
| `parallelPaths` | Starts parallel Paths from one output, brings them together at a Wait for All, adds an option to a Random Choice, and wires a Repeat's Body and Done. |
| `problems` | Empties a field: an error, a mark on the Node, and no Export until it is fixed. Leaves a Node unwired: a warning only. Tries to wire a cycle: refused. |
| `mobileSetup` | Renames, removes and moves Cocoons: the Target lists, the question before removing a Target, the error after it, and the exported layout. |
| `feedbackPanels` | Builds a Script whose Loop Length and board budget are known, and reads both panels. Has its Repeat run for some seconds: the field shown changes, the wire into the other goes, one undo brings both back, and the Loop Length and the Animation follow. |
| `persistence` | Save, New and Open bring back the Script; so does a reload; an Animation opened as a Script is refused. |
| `undoCopyPaste` | Undoes and redoes an added Node, a wire and a field edit by keyboard. Copies and pastes wired Nodes, without Start. The minimap shows the Nodes. |
| `contextMenu` | Right-clicks the canvas, Nodes, a wire and a number box: adds, cuts, pastes and deletes from the menu, by mouse and keyboard. Drops new wires on empty canvas: the Nodes that fit are offered, and one is added wired on. |
| `sections` | Puts Nodes in a Section, names, moves, stretches and recolours it: a Node about to join lights up, the Animation stays the same, and a reload keeps it. Folds it: its Nodes and inner wires are hidden, what is beside it slides in, the box shows an error inside, and undo brings the layout back. Adds options to a Node inside, and the Section grows in the same undo step. Copies one, deletes one open, folded and alone, and adds an empty one. Drags a Node into one, and moves one together with a Node outside it. |
| `shortWindow` | Turns the wheel over the catalog, past its end, in a window too short for the panels: the page stays still. Over the right-hand column, it brings the end of the problems list into view. |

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

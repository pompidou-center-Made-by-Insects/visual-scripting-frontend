# visual-scripting-frontend

The editor artists use to choreograph the light and motion of the Mobile, the artwork for the Pompidou. An artist builds a Script on a canvas and exports an Animation: a JSON file the firmware repo converts and the Mobile plays on a loop.

Vocabulary is defined in [`GLOSSARY.md`](GLOSSARY.md); decisions are recorded in [`docs/adr/`](docs/adr/).

## The editor

**<https://pompidou-center-made-by-insects.github.io/visual-scripting-frontend/>**

Open the link in a desktop browser. There is nothing to install and no account.

Every push to `main` runs the checks, builds the site and publishes it to GitHub Pages (`.github/workflows/deploy.yml`). If any check fails, the last published version stays up; [`docs/testing.md`](docs/testing.md) lists them. The site is built with relative asset paths, so it works from the Pages sub-path.

## Running it

Needs Node.js 22.13 or later, on an even-numbered release: 22, 24, or 26 and up.

```sh
npm install
npm run dev        # the editor, served locally
npm test           # the automated tests, no browser needed, with a short run of the fuzz
npm run fuzz       # a long hunt with the fuzz, about a minute
npm run typecheck
npm run build      # typecheck, then a static site in dist/
npm run rules      # the rule checks: the project's mechanical rules
npm run smoke      # the smoke run: the built editor, driven in a real browser
```

## How the code is organised

| Folder          | What it holds |
| --------------- | ------------- |
| `src/script/`   | The **Script model**: a Script as plain data (Nodes, wires, Mobile Setup), the Node catalog, what each field accepts, what each Effect stands for, the Sections that organise the canvas, the operations that edit a Script, and its undo and redo history. |
| `src/analyser/` | The **Analyser**: `analyse(script, board)`, one pure function from a Script and a board profile to everything the editor knows about it (the Animation JSON, the problems list, the Loop Length and the board budget). Every rule about a whole Script lives here: what it exports, what is a problem in it, how long it takes. What a single field accepts and what an Effect stands for it reads from the Script model. |
| `src/boards/`   | **Board profiles**: the known boards and their limits, which the board budget is measured against. Moving to another board is a new profile here. |
| `src/editor/`   | The React app. `store.ts` holds the Script being edited, with its history, for React. `canvas/` is a thin Rete v2 layer that shows the Script and turns what the artist does into Script model operations. `MobileSetupPanel.tsx` edits the Mobile Setup through the operations in `src/script/mobile.ts`. |
| `smoke/`        | The **smoke run**: the built editor, driven in a real browser. |

[`docs/testing.md`](docs/testing.md) says what has tests and what has a smoke run, how to run each, and which of them a change belongs in. It also covers the rule checks (`eslint.config.js` and `checks/`).

A test states its input as plain data and asserts on what the function returns; `src/analyser/testing.ts` has helpers for stating a Script. See `src/analyser/export.test.ts` and `src/script/operations.test.ts` for the pattern.

### Adding a Node type

1. Add its fields to `NodeFields` in `src/script/types.ts`.
2. Describe it in the catalog, `src/script/catalog.ts`: label, category, ports, fields. The canvas renders it from this. A Node's outputs are read with `outputsOf(node)`, not from its definition, because a Random Choice has one output per option. A field shown only under a condition on the Node's other fields and data wires says so with `shownWhen` in its definition, as the Easing of a Set or a Change does while the duration is 0; the canvas reads a Node's fields with `fieldsOf(script, node)` and the hidden field keeps its value, and is still checked and exported. A field that only counts under a condition on the other fields says so with `usedWhen`, as a Repeat's Count and Seconds do: out of use it is not shown, checked or exported, and `setField` removes the data wire into it. Anything that checks, wires or exports fields reads them with `fieldsInUse(node)`. A field of kind `choice` picks one of a few names, given with their labels in its definition.
3. Add its encoder to `src/analyser/encoders.ts` and its Animation form to `src/analyser/animation.ts`, test-first. An encoder reads a number field through its context (`ctx.number`), never from the Node.
4. Add its Loop Length rule to `src/analyser/loopLength.ts`, test-first: how long it is from the moment a Path begins the Node until every Path that continues from it has ended.
5. Say which property of a Cocoon it acts on, if any, in `propertyOf` in `src/analyser/collisions.ts`, so the collision warning knows it.
6. Describe its Animation form in [`docs/animation-format.md`](docs/animation-format.md).
7. Give the fuzz its run-time behaviour in `src/analyser/fuzz/simulator.ts` and a place in the Scripts of `generator.ts` there.
8. Show it in both Scripts in [`docs/examples/`](docs/examples/) and export them again: `src/analyser/examples.test.ts` fails until they use it.

The compiler points at steps 2, 3, 4 and 5 once step 1 is done. A new kind of field (beyond those in `FieldDefinition`) also needs a case in `src/editor/canvas/fields.tsx`.

### Adding an Effect

An Effect is a Node that stands for a ready-made arrangement of ordinary Nodes, and exists only in the editor (ADR 6). It needs one definition and no rule in the Analyser:

1. Add its fields to `EffectFields` in `src/script/types.ts`.
2. Describe it in the catalog, in the category `effects`, like any other Node. A list of places is a field of kind `places`. A number the Effect calculates with is `typedOnly`, so that no Random Number can be wired into it. Fields that start with something of the Mobile Setup, as a Wave's places do with every Cocoon, are given by `defaultsFor`; `newFieldsOf` reads it for every Node added, and `defaults` still needs a value for them.
3. Say what it stands for in `src/script/effects.ts`, in `expansions`. The definition is a pure function of the Script and the Effect. It returns the reasons the Effect cannot be expanded, each a sentence for the artist, or an `Arrangement`: the ordinary Nodes and the wires between them, the Nodes a Path begins, the one output it leaves by, and in `feeds` which fields of those Nodes each number field of the Effect goes to. Every number field belongs in `feeds`, typed only or not: data wires follow it, and problems are reported under the name it gives. Read a number to calculate with through `numberOf(script, effect, field)`, which knows of a Random Number wired in. A number that goes to a bound of a Random Number, as the Flicker's Lowest does, needs its limits checked in the definition: a bound takes any number. An arrangement can also hold `warnings`, sentences the Analyser shows on the Effect without stopping the export, as a Drain does when its two sides would not change equally.
4. Test what it exports, its Loop Length and its errors through `analyse`, as `src/analyser/effects.test.ts` does for the Pulse and `flicker.test.ts` for the Flicker. Give it an entry in `cases` in `src/analyser/expand.test.ts`, which shows that it plays the same collapsed and expanded: a few sets of fields and Random Numbers. The compiler insists on the entry.
5. Give it a place in the Scripts of the fuzz (`src/analyser/fuzz/generator.ts`). The simulator needs nothing: it never meets an Effect. Nor does the Animation format doc mention one. Show the Effect in the Scripts in [`docs/examples/`](docs/examples/) too, as step 8 above says; one that needs several Cocoons goes only in the showcase, and in `leftOut` for the other in the test.

The compiler points at steps 2 and 3 once step 1 is done. Everything about an Effect reads the one definition, through `expansionOf`: the number of Nodes shown on it (`nodesStoodFor`), the Analyser, Expand and the reason it is greyed out. `replaceEffect` puts an arrangement in the Effect's place, keeping the order of the wires.

Expanding is one edit. `expandEffect` in `src/script/expand.ts` gives the Nodes new ids and lays them out from the wires between them (`arrangeLeftToRight`), so a definition says nothing about where its Nodes go. The canvas calls it through `expandInPlace` (`src/script/sectionLayout.ts`), which also keeps the Nodes in the Section the Effect was in, growing it to hold them.

`analyse` starts by replacing every Effect with its Nodes (`src/analyser/effects.ts`), and every rule runs on the result. The types say so: a rule sees an `AnalysedNode`, which is never an Effect, and its tables have no entry for Effects. A rule must name a Node with `labelOf(node)` and a field with `fieldLabelOf(node, field)`, not from the catalog, so that a problem inside an Effect is told in the Effect's words; `onEffects` then moves the problem to the Effect and drops the repeats. Each of the `warnings` of an arrangement is a warning on the Effect. An Effect that cannot be expanded has an error for each reason, and a step that takes no time stands in for it, so that the rest of the Script is still checked.

### What a field accepts, and the problems list

`src/script/limits.ts` is the one definition of what each kind of field accepts: which numbers when typed (`acceptedBy`) and when a Random Number is wired in (`acceptedWhenRandom`: a random duration moves in steps of 0.05 seconds), which easings exist. The encoders, the Loop Length and the problems list (`src/analyser/problems.ts`) all read a field through it (`numberOf` in `src/script/values.ts`), so a value the export refuses is always one the problems list reports. A new limit goes there, not into an encoder. Both files are part of the Script model, so that an Effect that calculates with a number reads it the same way.

`analyse` returns no Animation only when the problems list holds an error. As a guarantee, a Node whose encoder gives up with no error to account for it gets a `cannotExport` error (`unexplainedRefusals`); seeing one means a rule is missing from `problems.ts`.

### The store: undo, redo, copy and paste

The Script is the single source of truth, held in the store (`src/editor/store.ts`). Every edit is `store.update(operation, mergeKey?)` with an operation from the Script model, and the store keeps the Scripts it has held, as a history that is plain data (`src/script/history.ts`): `undo()`, `redo()`, `canUndo()` and `canRedo()` (`useHistory` for React). Each edit is one undo step. Edits passed the same `mergeKey` within a second of each other are one step; fields use it for continuous edits only (typing a number), never for a click. What follows from an edit by itself, and is not an edit of the artist's, goes through `store.amend(operation)` instead: it changes the Script as part of the last undo step.

Copy and paste are Script model operations (`copyNodes`, `pasteNodes` and `clearOffset` in `src/script/clipboard.ts`); the canvas only supplies the selection and the shortcuts. Undo and redo are Ctrl+Z and Ctrl+Shift+Z or Ctrl+Y, copy, cut and paste Ctrl+C, Ctrl+X and Ctrl+V, and Delete removes the selected Nodes or the selected wire. The canvas also shows a minimap (`rete-minimap-plugin`) for finding the way around a large Script.

Because undo, redo, paste and opening a file all just replace the Script, the canvas needs no code to show them: it changes Rete's Nodes and connections to match whatever Script the store holds. The one thing it must know is that nothing follows from an undo, so a Section does not grow while there is something to redo.

### Selecting and moving wires

Clicking a wire selects it, one at a time and never together with Nodes; Escape or a click on empty canvas selects nothing. Dragging from an input takes off the selected wire if it ends there, and otherwise the first wire into that input. The drag is one edit, made on the drop (`moveWire` or `disconnect`): until then the wire stays in the Script and is only hidden (`src/editor/canvas/moveWireFlow.ts`). The selection belongs to the canvas and is never saved.

### Sections

A Section is a named area that organises the canvas and nothing else (ADR 8). Its data is in the Script (`sections`), and everything it does is a Script model operation:

- `src/script/sections.ts` says what belongs to what (`layoutOf`: the smallest open Section a Node or Section lies fully inside, except that a Section which lay across a border does not join by folding or shrinking, which `over` remembers until the artist moves it), and holds the plain edits: adding, moving, resizing, naming.
- `src/script/sectionLayout.ts` holds the edits that make other things give way. Folding slides in what is to the right and below, unfolding slides it back out and pushes away what is in the way, and a Section grows around what gets larger inside it. None of them may change what belongs to which Section. `sectionLayout.test.ts` checks that on random canvases, and that folding and unfolding in any order ends at the same layout (`atRest` in the Script).
- Only the canvas knows how large Nodes are, so these take a `SizeOf`.

In `src/editor/canvas/`, `SectionsView.tsx` draws the Sections under the wires, but for the bar and edges of a selected one, which are in front of the Nodes, and `sectionControls.ts` turns the pointer into those operations; Rete knows nothing of them. During a drag the canvas shows what the operation would give (`preview`), and the edit is made at the drop. A Node in a folded Section stays on the canvas, invisible but with its size, and its wires are drawn to the side of the box (`foldedWires.ts`). When a Node grows because of an edit, its Section grows with `store.amend`, which makes that part of the same undo step.

### The context menu

Right-clicking a Node offers Cut, Copy, Delete and Put in a Section, and on an Effect Expand too, a Section what can be done with it, a wire Delete, and empty canvas Paste, the Nodes to add, by category, and Add Section. `src/editor/canvas/menus.ts` says what each menu holds, `createCanvas.ts` opens it and does what is chosen, and `src/editor/ContextMenu.tsx` only shows the entries it is given and handles the pointer and keyboard. The menu acts on the selection, so a Node that is not selected becomes the only one that is. What is added or pasted lands where the menu was opened. Text and number boxes and the minimap keep the browser's own menu. Presses of the right button are kept from Rete, which would clear the selection. The menu closes whenever the Script or the view changes.

An item can say why it is greyed out, with `disabledBecause`, as Expand does while the Effect cannot be expanded or several Nodes are selected. The reason shows while the item is pointed at or has the keyboard's focus. The browser gives a `disabled` button neither, so such an item is only marked with `aria-disabled`, and choosing it does nothing.

Dropping a new wire on empty canvas, or clicking a socket and then empty canvas, opens the same list, with only the Nodes that fit (`nodeTypesFitting`). The one chosen is added already wired, as one edit (`addWiredNode`), and closing the list discards the wire. A new Node type is listed in both without further work.

### Value Nodes and data wires

A Value Node (Random Number) is a catalog entry with `supplies` set and no control-flow ports. A data wire is an ordinary `Wire` from a Value Node's `value` output to a field of another Node, with the field's name as `to.input`; it is told apart from a control-flow wire by starting at a Value Node. Number and seconds fields accept one (`wiredValueKind`), and `canConnect` is the one place that decides what may be wired to what. A wired field keeps its typed value, which the wire overrides. The Analyser never exports a Value Node as a Node: a field it feeds holds a range when the Random Number's "Vary per use" is on, and otherwise reads a shared number.

`src/analyser/sharedNumbers.ts` gives each shared number a slot and says where it is drawn: at the start of the Body of every Repeat with a Node in it that reads the number, and after Start if a Node outside every Body does (ADR 5). The export adds a `draw` step at each of those places. The Loop Length needs no rule for sharing: with every Random Number at its least, or at its most, the loop is still at its shortest or longest.

### Paths: forks, joins and the Wait for All check

`src/analyser/flow.ts` is the control flow of a Script: the Nodes wired on from Start and the wires that carry Paths between them (`flowOf`), with each Node's exits and the wires into it. `analyse` builds it once, from the single Start (`singleStart`), and hands it to every rule. Its header says how each Node type fires its exits. Any rule about Paths (where they split, where they join, what runs at once) starts from it.

`src/analyser/waitForAll.ts` is the never-completes check. For each Wait for All it follows the flow from Start and works out every way the wires into it can turn out: how many Paths each brings, given every Random Choice. The Wait for All is accepted only if they always bring exactly one Path each or none at all, in the whole Animation or in every pass of one Repeat Body that encloses it. The check is strict on purpose: it may refuse a Script that would have worked, never accept one that hangs. For a Wait for All inside an Effect the error is worded for the Effect, by its label: parallel Paths into it have to meet at a Wait for All before it.

`src/analyser/parallel.ts` says which Nodes can run at the same time (`parallelIn(flow).together(a, b)`), from the flow alone and with no durations compared. It builds up the pairs of places two Paths can be at once: wires begun together start such a pair, a Path stays alongside whatever another Path moves on to, and a Wait for All only lets a Path be alongside what follows it if that Path can be alongside every Path waiting at it. Exits are taken one at a time, so the options of a Random Choice, and a Repeat's Body and Done, are never alongside each other. It errs towards "together".

`src/analyser/collisions.ts` is the collision warning, built on it: one warning for every two Nodes that may run at the same time and act on the same property of a Cocoon their Targets share, by the Mobile Setup. It is a warning because the Mobile's rule is predictable (the later command wins). When one of the two is a Change, it also says that the earlier one stops part-way and that the amounts do not add up (ADR 7). A Node that parallel Paths both lead to is warned about on its own, since it may run twice at once. The Nodes of one Effect are taken together: one warning for each property it shares with another Node, and none about its Nodes among themselves. A new Node type says which property it acts on, if any, in `propertyOf` there; the compiler asks for it.

### The limit warning

`src/analyser/changeLimits.ts` warns when the amount of a Change could take a Cocoon past 0 or 255, where it would stop before it has moved by the full amount (ADR 7). Landing exactly on 0 or 255 is no problem. For each property of each Cocoon it follows the Paths from Start and works out the least and the most the level can be at each Change, from the Sets and Changes before it in the same loop:

- a random value or amount can be anything in its range, but a shared number is the same number wherever it is read until it is drawn again, so going up by it and then down by it comes back to the same level;
- where the options of a Random Choice come back together, the level is as low and as high as any of them can leave it;
- a Repeat moves it on every pass, for the most and the fewest passes there can be. For a Repeat for some seconds those follow from its time and the shortest and longest a pass can be.

An unknown level gives no warning. It is unknown until a Set in the same loop, on every way to the Change, makes it known: what an earlier loop left does not count, and there is no warning about levels that drift from loop to loop. It is also unknown while a Node that may run at the same time (`parallelIn`) acts on the same property of the Cocoon, and after such Nodes until a Set that nothing runs beside, because which of them comes last is not known. Which ways there are is read from the flow, and durations are only compared to count passes: a way there would never be time for still leaves a level unknown.

The warning is on the Change and names its amount. For the Changes inside an Effect it is on the Effect, once for each of its fields and each direction, whichever of its Changes it is about.

### Loop Length

The Loop Length is calculated from the graph, with no simulation (ADR 3), in `src/analyser/loopLength.ts`. It is in seconds, like the Animation's durations. Each Node type has one rule in `loopLengthRules`, which answers for that Node and everything after it by asking the calculation for `ctx.after(output)` (parallel Paths already taken as the longest) and combining lengths with `inSequence`, `longestOf` and `oneOf` (a Random Choice's options). A rule reads a field that a Random Number may feed through the context, never from the Node: `ctx.duration(field)` for seconds, `ctx.number(field)` for a whole number such as a Repeat count. Shortest, longest and typical are worked out side by side, so a rule states each of the three. Shortest and longest are exact, typical is an approximation.

A Repeat runs a number of times or for some seconds (ADR 7). Counted, its passes take the count times the Body. For some seconds, it begins passes until the time is up and finishes the one under way, so its passes take:

- at the shortest, the shortest time, or the shortest pass if that is longer;
- at the longest, the longest time plus the longest pass. This is a bound that may not quite be reached, the one case where the longest is not exact;
- typically, the typical time plus half a typical pass, or one typical pass if that is longer.

A pass of such a Repeat that could take no time, an empty Body included, is an error (`repeatsThatCouldStick`), because the Repeat might never get past that moment.

The Loop Length is `null` while it cannot be known: there is not exactly one Start, a duration, count or weight on the way from Start is empty or invalid, a pass of a Repeat for some seconds could take no time, an Effect on the way cannot be expanded, or a Wait for All might never complete. Each of those is an error in the problems list, which is where the panel sends the artist. A Wait for All needs no arithmetic of its own: each Path into it already counts what follows it, and parallel Paths take the longest, which is the latest arrival plus what follows.

### Board budget

The board budget (`src/analyser/boardBudget.ts`) says whether the Script fits on the board: two figures, each beside its limit from the board profile (`src/boards/profiles.ts`). Going over either is an error, so it blocks export. Only Nodes wired on from Start count. There is no budget while there is not exactly one Start.

- **Estimated flash use** is the number of exported Nodes (those an Effect stands for, not the Effect), `draw` steps not counted, times the profile's `flashBytesPerNode`, against `animationFlashBytes`. It is an estimate because the real byte layout belongs to the firmware repo (ADR 2).
- **The most Paths at once** is worked out from the flow in `src/analyser/pathCount.ts`, against `maxPaths`. Wires begun together add up, a Random Choice counts its busiest option, a Repeat counts the busier of Body and Done, and what follows a Wait for All is counted beside only the Paths that were never on their way to it. It takes no account of how long anything lasts, so it may say more than can really happen, never fewer. A Node type that begins its exits in a new way needs a case there.

The Uno R3's three limits are conservative choices explained in the profile, not measurements; the firmware developer should confirm them.

### The fuzz

`src/analyser/fuzz/` checks the Analyser's promises against a simulator of the Mobile. `generator.ts` makes random Scripts from a seed, `simulator.ts` plays the Animation of each accepted one many times, following [`docs/animation-format.md`](docs/animation-format.md), and `comparison.ts` fails if anything it sees contradicts the Analyser: a Path left waiting, more Paths at once than counted, a collision without a warning, a loop outside the Loop Length, a shared number read before its pass drew it, a Change that goes past 0 or 255 from a known level without a warning. The simulator also keeps the level of each property of each Cocoon, and records every move a Set or a Change makes (`moves`), with where it would have gone without limits and which Nodes moved the level since its latest Set. It is all test code: only the tests of the Analyser may import it, never the editor (ADR 3), and the simulator imports no rule of the Analyser, so that the two cannot share a mistake.

`npm test` plays the same Scripts every time. `npm run fuzz` plays many more from a new seed; the environment variables `FUZZ_SEED`, `FUZZ_SCRIPTS` and `FUZZ_PLAYS` choose others. A failure prints its seed and the smallest failing Script as code: paste it into an ordinary Analyser test, and fix the Analyser with it.

## Script files and autosave

A Script is kept in two ways, both in the Script file format (`src/script/file.ts`): autosaved in the browser's local storage as it is edited, and saved by the artist as `mobile.script.json`. A Script file holds the whole Script model, canvas positions included, wrapped as `{ "format": "mobile-script", "version": 3, "script": … }`. It is not the Animation JSON: the Animation is for the Mobile and cannot be opened for editing.

The Script file has its own version. A Node type or field added to the Script model needs no new version (a file lacking a field gets the catalog default). A change older files do not satisfy raises `SCRIPT_FILE_VERSION` and either adds a step to `migrations` in the same file or, as for versions 2 (ADR 4) and 3 (ADR 5), leaves the step out so that such files are refused as an old format.

## The Animation JSON

[`docs/animation-format.md`](docs/animation-format.md) is the reference for the exported file, written for the firmware developer. Any change to what the editor exports updates that document in the same PR.

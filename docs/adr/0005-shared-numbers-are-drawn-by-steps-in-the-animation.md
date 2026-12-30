# A Random Number gives one shared number, drawn by a step in the Animation

Until now every Node wired to a Random Number drew its own value (ADR 2), and an artist who wanted two Sets to land on the same number could not have it. So a Random Number now gives one shared number to every Node wired to it, unless its "Vary per use" is on. The number is drawn again when the Animation restarts, and at the start of every pass of a Repeat with one of those Nodes in its Body. "Vary per use" replaces "Vary per Cocoon" on the Sets: with it on, every use draws a new number, and each Cocoon of a Set's Target is a use of its own.

The Mobile keeps each shared number in a slot. The editor works out where it has to change and puts a `draw` step there in the exported file; a field reads the slot with `{ "shared": 0 }`.

## Considered Options

- **The Repeat lists the slots to draw again**: the firmware would draw every slot at the start, and the listed ones at every pass. Rejected because drawing becomes a special case in two places of the interpreter, instead of one more kind of step.
- **The file only says which numbers are shared**: the simplest file, but the converter would have to work out which Nodes are in which Body, so the redraw rule would live in both repos and could drift apart.
- **Draw again only on passes of a Repeat that holds every Node wired to the number**: rejected because wiring one more Node, outside the Repeat, would silently stop the number changing inside it.

## Consequences

- The Animation holds steps the artist never placed: a `draw` is not a Node on the canvas.
- Shared numbers cost a little RAM for each slot. The board budget does not count slots or `draw` steps; no Script is expected to have enough of them to matter.
- When parallel Repeats read the same shared number, a pass of either changes it for both.
- One Random Number cannot feed one Node a shared number and another a number of its own. That takes two Random Numbers.
- `perCocoon` is gone from the Animation JSON, which stays version 1 because no converter had been written.
- Script files of version 2 are refused, not migrated: none were worth keeping.

# Sections only organise the canvas

A Section is a named area of the canvas. It is saved with the Script and undone like any edit, but the Analyser ignores it: it never changes the Animation, the problems list, the Loop Length or the board budget. What belongs to a Section is whatever lies fully inside it, worked out from the layout and not stored, and only the artist puts things into one. Whatever moves by itself (folding, unfolding, a Section growing with its Nodes) pushes other things aside rather than take them in.

## Considered Options

- **A Section that means something when played**, such as a unit that can be reused or repeated: rejected for now. It would be a language feature with rules in the Analyser and the format, where what was missing was order on the canvas.
- **Nodes assigned to a Section by hand**, with the border drawn around them: rejected because what an artist sees could then differ from what belongs.
- **Leaving the freed room empty when a Section is folded**: rejected because folding is there to make a large Script smaller to look at.

## Consequences

- What belongs to a Section depends on how large Nodes are, which only the canvas knows, so the operations that need it are given the sizes.
- A folded Section does store what it hides, since its box no longer says.
- One case is not read from the layout alone. A Section that lies across the border of another can end up fully inside it just by folding or shrinking. That is not the artist putting it there, so the smaller Section remembers that it lay across (`over`), and stays out until the artist moves it.
- How far things can slide depends on what else is folded, so sliding back does not always end where it began. The Script therefore remembers the layout as the artist left it, and goes back to that once the same Sections are folded as then.
- Folding is an undo step, so that an undo never changes something out of sight in a folded Section.

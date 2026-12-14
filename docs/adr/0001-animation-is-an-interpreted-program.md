# The Animation is an interpreted program, not a baked timeline

Scripts contain randomness (random values, random choice between paths), and the piece should feel alive over months in a gallery rather than repeat. So the exported Animation is a small program — nodes, wires, random ranges — that the hardware interprets, rolling the dice at play time on every loop.

## Considered Options

- **Bake at export**: the editor resolves randomness and exports a long flat timeline of timed values. Trivial firmware, exact loop length, but the piece repeats exactly once the timeline runs out and the file grows with its length. Rejected because repetition defeats the point of the randomness.

## Consequences

- The firmware must be an interpreter, not a player.
- Loop length cannot be a single number; the editor reports a range and a typical value.
- The editor cannot show "the" animation, only one possible run of it.

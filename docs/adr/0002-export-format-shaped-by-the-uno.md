# The Animation JSON is flat and index-based, and the firmware repo converts it

The Mobile runs on an Arduino Uno R3 (2 KB RAM, 32 KB flash), which cannot parse JSON text at run time. So the Animation JSON is the only thing this editor exports, shaped to be mechanically convertible — a flat array of nodes referenced by index, values inlined as a number or a `{min, max}` range, Cocoons numbered from 0 — and the firmware repo turns it into a flash table at build time.

## Considered Options

- **Editor also exports a ready-made C header**: one click for the artist, but it puts the firmware's byte layout in this repo. Rejected as outside this project's scope.
- **A readable JSON** (string ids, surviving Value Nodes, `"2s..6s"` durations): nicer to read and diff, and it would allow one rolled value to be shared between Nodes. Deferred; the build-time converter means it can be adopted later without the board noticing, except shared rolled values, which also cost RAM.

## Consequences

- Pin assignments are not in the JSON; the firmware owns which pin drives which Cocoon.
- Value Nodes do not exist in the export, so every consumer rolls its own value. (Superseded by [ADR 5](0005-shared-numbers-are-drawn-by-steps-in-the-animation.md): consumers share one rolled value unless the artist asks otherwise.)
- The editor's board budget is an estimate, because the real byte layout lives in the firmware repo.

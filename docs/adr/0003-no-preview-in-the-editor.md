# The editor has no preview or simulator

How an Animation reads depends on the real Diffusers, the room and the light around the Mobile, so artists have to watch the hardware to judge it anyway. The editor therefore has no preview and no interpreter of its own; Loop Length is calculated from the graph instead of by running the Script.

## Consequences

- The firmware is the only implementation of the language's run-time behaviour; there is no reference interpreter to compare it against.
- The typical Loop Length is an approximation (range midpoints, weighted averages); only the shortest and longest are exact. With a Repeat that runs for a time ([ADR 7](0007-levels-can-change-by-an-amount.md)) the longest is a bound that may not quite be reached.

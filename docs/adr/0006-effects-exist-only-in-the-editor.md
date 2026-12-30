# Effects exist only in the editor

An Effect (Drain, Flicker, Pulse, Wave) is one Node to the artist, but the Mobile never hears of it: the editor replaces every Effect with the Nodes it stands for before anything is analysed or exported. An Effect therefore plays exactly the same collapsed or expanded, it has one definition, and the firmware needs no code for it.

## Considered Options

- **Effects as Node types in the Animation**: an Effect would take the flash of one Node instead of many. Rejected because each Effect would be defined twice, here and in the firmware, and the two could drift apart; an artist who expanded one could then see it change.
- **Keep every past version of each Effect**, so that a saved Script always exports the same: rejected because the old versions would have to be carried for ever. Expanding an Effect fixes it as it is.

## Consequences

- An Effect costs the board as much as the Nodes inside it, so the board budget counts those and the Effect shows how many there are.
- A Script file holds only the Effect and its fields. When an Effect's definition is improved, existing Scripts get the new one at their next export.
- Expanding is one-way. Nothing records that Nodes came from an Effect, because there is no saying what collapsing them would mean once they have been edited.

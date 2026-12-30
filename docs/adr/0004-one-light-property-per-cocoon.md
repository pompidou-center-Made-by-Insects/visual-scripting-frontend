# A Cocoon has one light property, Brightness, and the editor has no notion of colour

The Mobile's Cocoons were designed with six SK6812 RGBW pixels each, so the editor gave a Cocoon three light properties: White Level, Color and Brightness as a master dimmer over the two. In December 2026 the hardware changed to one high-power orange LED per Cocoon on a constant-current driver, dimmed by PWM from the hub (Backend repo, issue #12 and its ADR-0005). The LED has one fixed hue, so the editor keeps Brightness alone, a plain 0–255 level where 0 is off, and deletes White Level, Color, Random Color and the colour picker rather than keeping them dormant.

## Considered Options

- **Keep the colour Nodes, hidden or disabled**, in case RGB hardware returns: rejected because the Animation format doc describes only what the editor exports today, and dormant Node types in the catalog and analyser would have to be carried through every future change and test. Git history keeps them.
- **Keep White Level as the surviving property**: rejected because the light is orange, so the name would have to change anyway, while `setBrightness` and `rampBrightness` already exist in the Script and the Animation JSON and match the word the firmware uses.

## Consequences

- The dimming curve is the firmware's: it maps 1–255 through a gamma curve between a bench-measured visible floor and full, under a global cap. The editor knows none of that, as ADR 2 leaves pin- and byte-level facts to the firmware.
- The Animation JSON stays version 1 with fewer Node types, since the new files are a strict subset of the old ones and no converter had been written.
- The "room for individual LEDs" left in the Animation format is gone with the LEDs it was for; Targets remain objects so a later version can still add keys.

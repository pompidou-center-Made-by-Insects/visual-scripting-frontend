# Levels can change by an amount, and a Repeat can run for a time

Until now every value in the Animation was absolute and every Repeat was counted. A Drain needs some Cocoons to go down by an amount while others go up by it, whatever level each is at, and a Flicker needs to last a given time although its beat is random. The editor can work out neither beforehand, so the Mobile has to: a Change moves a property up or down by an amount from where it is, and a Repeat can start passes until a time is up.

A Change has a direction and an amount that is never negative, not one signed amount, so that a single shared number (ADR 5) can feed the side that goes up and the side that goes down.

## Considered Options

- **Drain between typed high and low levels**, with absolute Sets: nothing new for the firmware, but every Drain would begin with a jump to its starting levels.
- **A signed amount**: one field fewer, and one random range could go either way. Rejected because a wire cannot flip a sign, so a random Drain could not be equal.
- **Changes that overlap add up**: rejected because the Mobile would have to keep several changes in progress for one property. The later one wins, as with Sets.
- **A Flicker with its number of beats worked out from the longest beat**: rejected because with a beat of 0.05 to 0.3 seconds it would stop a little over half way through its time.

## Consequences

- What a Change comes to depends on what ran before it, in earlier loops too, since nothing resets when the Animation restarts. The editor warns that a level could reach 0 or 255 only where Sets earlier in the same loop make the level known.
- A Change cut short by a later one leaves the level part-way.
- A Repeat that runs for a time finishes the pass under way, so it ends up to one pass late, and a Body that could take no time is an error.

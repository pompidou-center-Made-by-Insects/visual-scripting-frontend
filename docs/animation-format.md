# The Animation JSON format

This document is for the firmware developer who builds the converter from an Animation JSON file to the Mobile's flash table. It is the single reference for the format.

**Keeping this document true.** It describes exactly what the editor exports today, and nothing the editor does not yet export. Every change that adds to or alters the Animation JSON (a new Node type, a new field, a new Target kind, a new value form) must update this document in the same PR. If the editor and this document disagree, that is a bug in whichever changed last.

Words such as Mobile, Branch, Cocoon, Node, Target, Path and Set are defined in [`GLOSSARY.md`](../GLOSSARY.md). Why the format is flat and index-based is explained in [ADR 2](adr/0002-export-format-shaped-by-the-uno.md); why the Animation is a program the hardware interprets, not a timeline, in [ADR 1](adr/0001-animation-is-an-interpreted-program.md). The run-time behaviour the firmware must implement is specified in the "Run-time semantics" section of the editor spec (issue #1); this document covers only the file.

## An example

Start, then set the Brightness of Branch 2 to 120, then wait 2.5 seconds:

```json
{
  "version": 1,
  "mobile": {
    "cocoons": 5,
    "branches": [[0, 1, 2], [3, 4]]
  },
  "start": 0,
  "nodes": [
    { "type": "start", "next": [1] },
    { "type": "setBrightness", "target": { "branch": 1 }, "value": 120, "duration": 0, "easing": "linear", "next": [2] },
    { "type": "wait", "duration": 2.5, "next": [] }
  ]
}
```

## Complete examples

Two files in [`examples/`](examples/) each use every Node type, easing and kind of Target, and every number that can be random, on every Node type that has it, as a typed one, a range and a slot. Both are real exports, and a test keeps them so. What they do not show is a layout with an empty Branch or a Cocoon on none.

| Animation | Mobile | One loop |
| --- | --- | --- |
| [`showcase.animation.json`](examples/showcase.animation.json) | As built: 5 Cocoons, on Branches of 3 and 2 | About 2 minutes |
| [`single-cocoon.animation.json`](examples/single-cocoon.animation.json) | 1 Cocoon on 1 Branch | About 1 minute |

Each has the Script it was exported from beside it, as a `.script.json`. Opened in the editor, it shows the same Animation as named Sections, one for each thing it demonstrates, in the order they play. On the Mobile, nearly all are set apart by a moment of darkness.

Three of the Sections are there to look wrong if the interpreter is:

- **The latest command wins.** A light sets off on a 6-second rise to full, and 2 seconds in another Path takes it down to 0. It must stay dark until the next Section. In the showcase the rest of its Branch goes on to full beside it.
- **A Change stops at 255.** From 200, up by 100 and down by 200: the light stops at 255 and then at 55. A second later a Set takes it to 55, where it should already be. If the light jumps, the limit did not hold; a level kept as 300 inside, and only cut to 255 on its way to the LED, gives 100 there.
- **A Change stops at 0.** From 60, down by 100 and up by 80: the light stops at 0 and then at 80, and a Set to 80 must not make it jump either.

## Top level

| Field     | Type    | Meaning |
| --------- | ------- | ------- |
| `version` | integer | The format version. Currently `1`. See [Versioning](#versioning). |
| `mobile`  | object  | The Mobile's layout. See [The Mobile's layout](#the-mobiles-layout). |
| `start`   | integer | Index in `nodes` of the Node where the Animation begins. |
| `nodes`   | array   | Every Node of the Animation. See [Nodes](#nodes). |

## Conventions

- **Everything is numbered from 0**: Cocoons, Branches and Nodes.
- **Durations are seconds**, as a decimal number rounded to three places, so multiplying by 1000 gives a whole number of milliseconds. The artist types seconds; the editor rounds them.
- **Levels are integers from 0 to 255**: Motor Speed and Brightness.
- **Any level, amount, duration or Repeat count can be random.** The `seconds` of a Repeat are a duration. Where this document says a field holds a level, an amount, a duration or a count, it holds one number, a `{ "min": …, "max": … }` range or a `{ "shared": … }` slot. See [Random values](#random-values).
- **Every value is absolute, except the `amount` of a Change.** Every other Node says what something is or becomes ("to 200"). The two [Change Nodes](#the-change-nodes) alone say by how much a level moves, from wherever it is; their `direction` says which way, so an amount is never negative.
- **There are no pins.** Which pin drives which Cocoon is the firmware's concern. The file only says "Cocoon 3".
- **There are no names.** The names an artist gives Cocoons and Branches stay in the editor.
- **Unknown fields.** A version 1 file contains only the fields described here. A converter should reject a `version` it does not know, and may reject unknown `type` values and unknown fields.

## Versioning

`version` is an integer and is present in every file. A converter must refuse a file whose `version` it does not understand.

The version goes up when a file could be misread by a converter written for the previous version: a field changes meaning, or a file uses a form the previous version did not define (for example a new Target form). While the editor and the firmware are being built together towards the first release, new Node types are added to version 1 and recorded here.

The field `perCocoon` on a Set, and the types `setWhite`, `rampWhite`, `setColor`, `rampColor`, `rampMotor` and `rampBrightness` appeared in earlier drafts of this document and must never be emitted or accepted.

## The Mobile's layout

```json
"mobile": { "cocoons": 5, "branches": [[0, 1, 2], [3, 4]] }
```

| Field      | Type                       | Meaning |
| ---------- | -------------------------- | ------- |
| `cocoons`  | integer                    | How many Cocoons the Mobile has. They are numbered `0` to `cocoons - 1`. |
| `branches` | array of arrays of integer | One entry per Branch, numbered by position. Each entry lists the numbers of the Cocoons that Branch holds. |

The layout is in the file so that a Branch Target can be resolved to its Cocoons. The example above is the Mobile as built: Branch 0 holds Cocoons 0–2, Branch 1 holds Cocoons 3–4.

The layout is whatever the artist set in the editor's Mobile Setup, so a converter must read it from the file and not assume that one:

- `cocoons` may be any whole number from 0 up, and `branches` may have any number of entries, including none.
- A Branch may hold no Cocoons (`[]`). A Target naming it acts on nothing.
- A Cocoon is listed in at most one Branch when the layout is set in the editor, and may be in none. It is still part of the whole Mobile and can be a Target on its own.
- Every number in `branches` is a valid Cocoon number, less than `cocoons`. Within a Branch they are in ascending order when the layout is set in the editor; the order carries no meaning.
- Every Target in `nodes` names a Cocoon or Branch that is in the layout. The editor does not export while a Node's Target has been removed.

## Nodes

`nodes` is a flat array. A Node is referred to by its position in the array, and nowhere else: there are no ids. Every reference to a Node, in `start`, in every `next` and in the `body` and `done` of a [`repeat`](#repeat), is such an index. A [`waitForAll`](#waitforall) says how many such references there are to it.

Every Node is an object with a `type` string that says which fields it has.

- **Only Nodes reachable from Start are present.** A Node is reachable when wires lead to it from Start, directly or through other Nodes. Nodes the artist left unconnected to Start are omitted, along with the wires between them; the editor warns the artist about each, but still exports. Indexes are assigned after omitting them, so there are no gaps: every index from `0` to `nodes.length - 1` is in use, every `next`, `body` and `done` entry points at a Node that is present, and every Node in the file is reachable from `start`. A converter never sees a Node that cannot run.
- **The order of `nodes` carries no meaning.** Today the editor places Start at index 0 and the rest breadth-first along the wires, with every [`draw`](#draw) after them, but a converter must rely only on `start` and the indexes in `next`, `body` and `done`.
- **Value Nodes do not appear.** The artist's Random Number Nodes are not in `nodes` and have no index. The fields they feed hold a range, or read a slot. See [Random values](#random-values).
- **One type is not a Node the artist placed.** The editor adds a [`draw`](#draw) wherever a shared number has to change. To the converter and the firmware it is a Node like any other.

### `next`

`next` is an array of Node indexes: the Nodes to begin when this Node finishes (for a [`waitForAll`](#waitforall), when the last Path it waits for arrives). Every Node has one except two. [`repeat`](#repeat) has `body` and `done` in its place, and [`randomChoice`](#randomchoice) has a `next` on each of its options instead of one of its own. All of these are arrays of the same kind and read the same way.

- `[]`: the Path ends here.
- one index: the Path continues with that Node.
- several indexes: each begins at the same moment, as parallel Paths.

There is no fork Node: an artist starts parallel Paths by wiring one output to several Nodes, and the file says so only by `next` holding several indexes. Any Node's `next` can, including Start's. The entries are in the order the artist drew the wires; the order carries no meaning, because all of them begin together.

Here a Set of the motors over 3 seconds finishes, and then a Set Brightness, a Set Motor Speed and a Wait all begin at once:

```json
{ "type": "setMotor", "target": { "mobile": true }, "value": 120, "duration": 3, "easing": "easeIn", "next": [2, 3, 4] }
```

Paths may also meet again: two Nodes can name the same index in their `next`. The Node at that index is in the array once. It runs once for every Path that begins it, each run on its own; only a [`waitForAll`](#waitforall) makes several Paths into one.

The wires never form a cycle: following `next`, `body` and `done` from any Node never leads back to it. The only repetition inside one loop of the Animation is a [`repeat`](#repeat).

The Animation restarts from `start` once every Path has ended.

### Node types

These are all the Node types that exist so far.

#### `start`

Where the Animation begins. There is exactly one, and `start` at the top level is its index. It does nothing itself and takes no time.

```json
{ "type": "start", "next": [1] }
```

| Field  | Type             | Meaning |
| ------ | ---------------- | ------- |
| `next` | array of integer | The Nodes to begin when the Animation starts. See [`next`](#next). |

Start is a Node in the array, not just an index at the top level, so that several Paths can begin at once (several entries in its `next`) and so that an Animation with nothing wired to Start is still a well-formed file (`"next": []`).

#### `wait`

Wait: holds its Path for a duration, changing nothing.

```json
{ "type": "wait", "duration": 2.5, "next": [] }
{ "type": "wait", "duration": { "min": 2, "max": 6.5 }, "next": [] }
```

| Field      | Type             | Meaning |
| ---------- | ---------------- | ------- |
| `duration` | number ≥ 0 with at most three decimals, or a [random one](#random-durations) in steps of 0.05 | How long to wait, in seconds. |
| `next`     | array of integer | See [`next`](#next). |

#### `randomChoice`

Random Choice: continues down exactly one of its options, picked by weighted chance. It changes nothing and takes no time: the Nodes of the option taken begin at the moment the Random Choice runs.

```json
{ "type": "randomChoice", "options": [{ "weight": 3, "next": [4] }, { "weight": 1, "next": [5] }] }
```

| Field     | Type            | Meaning |
| --------- | --------------- | ------- |
| `options` | array of option | What can be taken. One or more entries; it is never empty. |

Each option is an object with exactly two keys:

| Field    | Type             | Meaning |
| -------- | ---------------- | ------- |
| `weight` | integer, 1–255   | The option's share of the chance. |
| `next`   | array of integer | The Nodes to begin when this option is the one taken. See [`next`](#next). |

- **The choice.** An option is taken with probability `weight` divided by the sum of all the options' weights. Above, the first option is taken 3 times in 4. Exactly one option is taken each time; a weight is never 0, so every option can be.
- **It is drawn by the Mobile, afresh every time the Node runs**: on every loop of the Animation, and again each time within a loop if the Node runs more than once.
- **There is no `next` on the Node itself**, only on its options. The Path continues only through the option taken. The Nodes in the other options' `next` are not begun by this run (they may still be begun by another Node that names them).
- **An option's `next` is always an array, exactly like [`next`](#next) on every other Node**, with the same three cases:
  - `[]`: nothing is wired to the option. If it is taken, the Path ends here.
  - one index: the Path continues with that Node.
  - several indexes: the artist wired the option to several Nodes. If it is taken, all of them begin at the same moment, as parallel Paths. There is no fork Node in between.

  It is an array even when it holds one index, so that a converter reads one form everywhere a Node is referred to, and so that an option wired to nothing needs no special value.
- Two options may name the same index, and an option may name a Node that other Nodes also lead to.
- The sum of the weights can be more than 255: the editor does not limit how many options there are. Weights are not normalised; `[{ "weight": 2, … }, { "weight": 2, … }]` and two weights of `1` mean the same.
- The order of `options` is the order the artist sees them in. It carries no meaning.

An option wired to several Nodes, and one wired to nothing. Three times in ten, Nodes 2 and 3 begin together; otherwise the Path ends:

```json
{ "type": "randomChoice", "options": [{ "weight": 3, "next": [2, 3] }, { "weight": 7, "next": [] }] }
```

#### `repeat`

Repeat: runs a section a number of times, or again and again until some seconds are up, then carries on. It has no `next`: it has two lists of Nodes to begin, `body` and `done`.

```json
{ "type": "repeat", "count": 3, "body": [4], "done": [7] }
{ "type": "repeat", "count": { "min": 2, "max": 5 }, "body": [4, 5], "done": [] }
{ "type": "repeat", "count": { "shared": 0 }, "body": [4], "done": [] }
{ "type": "repeat", "seconds": 10, "body": [4], "done": [7] }
{ "type": "repeat", "seconds": { "min": 5, "max": 7.25 }, "body": [4], "done": [] }
```

| Field     | Type             | Meaning |
| --------- | ---------------- | ------- |
| `count`   | integer, 1–255, or a [random one](#random-values) | How many passes to run. |
| `seconds` | number ≥ 0 with at most three decimals, or a [random one](#random-durations) | How long to go on beginning passes, in seconds. |
| `body`    | array of integer | The Nodes to begin at the start of every pass. Read like [`next`](#next): several indexes begin at the same moment, as parallel Paths. |
| `done`    | array of integer | The Nodes to begin once the last pass has ended. Read like [`next`](#next); `[]` ends the Path here. |

**A `repeat` holds exactly one of `count` and `seconds`**, never both and never neither. Which one it holds says how the Mobile decides whether to run another pass; everything else about the two is the same.

What the Mobile does when a Path begins a `repeat`:

1. It settles the count or the seconds. A range is drawn, or a slot read, once, now, and the number holds for all the passes of this run of the Repeat, even if the slot changes during them. It is settled again the next time the Repeat begins: on the next loop of the Animation, or on the next pass of a Repeat this one is inside.
2. It begins every Node in `body`. That is the start of a pass.
3. **A pass ends when every Path started from `body` has ended**, including every Path those Paths went on to start. The Paths of a pass are not wired back to the Repeat; they simply end (their last Node has `"next": []`), and the Repeat is what notices that none is left.
4. It decides whether to run another pass:
   - with `count`, if fewer than `count` passes have run;
   - with `seconds`, if less than that time has gone by since the Repeat began (since step 1, not since the pass or the Animation began).

   If so, it begins every Node in `body` again. Otherwise it begins every Node in `done`.

So with `"count": 3` the Nodes in `body` are begun three times, one pass after another and never two passes at once, and then the Nodes in `done` once.

With `"seconds": 5` and a Body that takes 2 seconds, passes begin at 0, 2 and 4 seconds, and `done` begins at 6. The time is looked at only when a pass ends:

- **A pass is never cut off.** One begun just before the time is up runs to its end, so the Repeat can take longer than `seconds`, by less than one pass.
- **There is always at least one pass**, even when `seconds` is 0. `count` is never 0 either.
- When exactly `seconds` have gone by as a pass ends, no other begins.
- **With `seconds`, a pass always takes some time**, at least a millisecond, so the time is always up in the end. The editor refuses to export a Script in which a pass of such a Repeat could take none, an empty Body included.

And of both forms:

- With `count`, `body` may be `[]`. Every pass then ends the moment it starts, so `done` begins at once.
- A Repeat takes no time itself. The time it occupies is that of its passes.
- A `repeat` may be among the Nodes reached from the `body` of another. The inner one runs all its passes, and its `done` Paths, within each pass of the outer one: the Paths started from an inner `done` are still Paths started from the outer `body`.
- Nothing is reset between passes. Every property carries over from one pass to the next, as it does from one loop of the Animation to the next.
- The file does not mark which Nodes belong to a Body. They are the Nodes the Paths begun from `body` run through, and nothing stops a Node from also being pointed at from elsewhere; what counts towards a pass is the Paths begun from `body`, not the Nodes.

#### `waitForAll`

Wait for All: lets something happen only once several parallel Paths have finished. Every Path that begins it ends there; when enough have, it begins its `next`.

```json
{ "type": "waitForAll", "arrivals": 2, "next": [6] }
```

| Field      | Type             | Meaning |
| ---------- | ---------------- | ------- |
| `arrivals` | integer ≥ 1      | How many Paths to wait for. |
| `next`     | array of integer | The Nodes to begin once the last of them has arrived. See [`next`](#next); `[]` ends the Path here. |

There is no list of the Nodes it waits for. A `waitForAll` is referred to like any other Node, by its index in the `next`, `body`, `done` or option `next` of the Nodes that lead to it, and **`arrivals` is the number of those references in the file**: one for each wire the artist drew into it. Here Node 0 starts two Paths, and Node 3 continues to Node 4 once both have arrived, 3 seconds in:

```json
"nodes": [
  { "type": "start", "next": [1, 2] },
  { "type": "wait", "duration": 1, "next": [3] },
  { "type": "wait", "duration": 3, "next": [3] },
  { "type": "waitForAll", "arrivals": 2, "next": [4] },
  { "type": "setBrightness", "target": { "mobile": true }, "value": 255, "duration": 0, "easing": "linear", "next": [] }
]
```

What the Mobile does when a Path begins a `waitForAll`:

1. That Path ends. The Mobile counts it as one arrival at this Node.
2. If fewer than `arrivals` Paths have arrived, nothing more happens.
3. Otherwise the count goes back to 0 and every Node in `next` begins, at that moment, as with any other [`next`](#next). So it continues at the time of the latest arrival.

A counter per `waitForAll` is all the Mobile needs: it does not have to know which reference a Path came by. The editor guarantees what makes a bare count safe, and refuses to export a Script that breaks any of it:

- **It always completes.** From one start of the Animation to its restart, either a Path arrives by every reference exactly once, or none arrives by any. A [`randomChoice`](#randomchoice) never leaves it with some arrivals and not the rest, and no reference brings two Paths. The count is therefore 0 whenever the Animation restarts and never needs resetting.
- **Inside a `repeat` it completes within every pass.** If any Path begun from a `body` can reach a `waitForAll`, every arrival at it comes from within that `body`, and the same holds for each pass on its own: all of them arrive, or none. A Path that has arrived has ended, as far as the end of the pass is concerned; the Paths begun from the `waitForAll`'s `next` belong to the pass like any others. A pass therefore never ends with a `waitForAll` part-way through its count, and the count is 0 at the start of each pass.
- **It is never in use twice at once.** Two sets of Paths never head for the same `waitForAll` at the same time.

- `arrivals` may be 1: one wire in. It then continues at once, like a Node that does nothing.
- A `waitForAll` changes nothing and takes no time itself: the time it occupies is the wait for the last arrival.
- It may be among the Nodes another `waitForAll` waits for. Its `next` then brings that one a single arrival.
- When a `randomChoice` before it can take the Animation another way entirely, no Path arrives and the count stays 0 for that loop.

#### `draw`

Draw: draws a random number and keeps it in a slot, for other Nodes to read. It takes no time. The artist never sees it: the editor adds it wherever a [shared number](#shared-numbers) has to change.

```json
{ "type": "draw", "slot": 0, "min": 80, "max": 200, "step": 1, "next": [3] }
```

| Field  | Type             | Meaning |
| ------ | ---------------- | ------- |
| `slot` | integer          | Which slot to keep the number in, replacing what it held. |
| `min`  | number           | The least the number can be. A multiple of `step`. |
| `max`  | number           | The most the number can be. A multiple of `step`, and ≥ `min`. |
| `step` | `1` or `0.05`    | The number drawn is a multiple of this: a whole number, or a duration on a [step of 0.05 seconds](#random-durations). |
| `next` | array of integer | The Nodes to begin once the number is in the slot. See [`next`](#next). |

#### The Set Nodes

A Cocoon has two properties, and each has a Set:

| Property     | `type`          | `value` |
| ------------ | --------------- | ------- |
| Motor Speed  | `setMotor`      | integer, 0–255. 0 is stopped; the motor turns one way only. |
| Brightness   | `setBrightness` | integer, 0–255. 0 is off, 255 is full; a linear level, see [Brightness](#brightness). |

A Set changes the property from whatever value it has when the Set begins to `value`, over `duration` seconds, paced by `easing`. It occupies its Path for that time: its `next` begins when the Set ends. With a `duration` of 0 the property takes `value` at once and `next` begins at the same moment.

Each `value` can instead be [random](#random-values): a range of integers 0–255, from which each Cocoon draws its own, or a slot, which gives every Cocoon the same number.

The two properties are independent: a Node changes only the one its `type` names, on every Cocoon in its Target.

```json
{ "type": "setBrightness", "target": { "cocoon": 3 }, "value": 255, "duration": 0, "easing": "linear", "next": [2] }
{ "type": "setMotor", "target": { "branch": 0 }, "value": 200, "duration": 2.5, "easing": "easeInOut", "next": [1, 2] }
{ "type": "setBrightness", "target": { "cocoon": 1 }, "value": 0, "duration": 0.75, "easing": "easeOut", "next": [] }
{ "type": "setBrightness", "target": { "mobile": true }, "value": 64, "duration": 0, "easing": "linear", "next": [] }
```

| Field       | Type             | Meaning |
| ----------- | ---------------- | ------- |
| `target`    | object           | What to act on. See [Targets](#targets). |
| `value`     | see the table above | The value the property has when the Set ends. |
| `duration`  | number ≥ 0 with at most three decimals, or a [random one](#random-durations) in steps of 0.05 | How long the change takes, in seconds. 0 is instant. |
| `easing`    | string           | How the change is paced. See [Easing](#easing). Ignored when `duration` is 0. |
| `next`      | array of integer | See [`next`](#next). |

Every Set has the same fields, `duration` and `easing` included, so that the flash record and the interpreter have one case: an instant Set is a Set whose `duration` is 0, not a Node of its own, and a converter must not drop the two fields from it.

#### The Change Nodes

Each property also has a Change, which moves it up or down by an amount from wherever it is ([ADR 7](adr/0007-levels-can-change-by-an-amount.md)):

| Property     | `type`             |
| ------------ | ------------------ |
| Motor Speed  | `changeMotor`      |
| Brightness   | `changeBrightness` |

```json
{ "type": "changeBrightness", "target": { "branch": 0 }, "direction": "down", "amount": 50, "duration": 5, "easing": "linear", "next": [2] }
{ "type": "changeMotor", "target": { "mobile": true }, "direction": "up", "amount": { "min": 10, "max": 40 }, "duration": 0, "easing": "linear", "next": [] }
{ "type": "changeBrightness", "target": { "cocoon": 4 }, "direction": "up", "amount": { "shared": 0 }, "duration": { "shared": 1 }, "easing": "easeInOut", "next": [] }
```

| Field       | Type             | Meaning |
| ----------- | ---------------- | ------- |
| `target`    | object           | What to act on. See [Targets](#targets). |
| `direction` | `"up"` or `"down"` | Whether the amount is added to the level or taken from it. |
| `amount`    | integer, 0–255, or a [random one](#random-values) | How far to move the level. Never negative. |
| `duration`  | as on a Set      | How long the change takes, in seconds. 0 is instant. |
| `easing`    | as on a Set      | How the change is paced. See [Easing](#easing). Ignored when `duration` is 0. |
| `next`      | array of integer | See [`next`](#next). |

What the Mobile does when a Path begins a Change:

1. For each Cocoon of the Target it takes the level the property has at that moment, adds the `amount` (`"up"`) or takes it away (`"down"`), and holds the result to 0–255. That is the Cocoon's end level, settled now and not worked out again.
2. From then on the Change is a Set to that level, with the same `duration` and `easing`. It occupies its Path for the whole duration, also when the level has nowhere to go.

- Each Cocoon starts from its own level, so the Cocoons of one Target can end at different ones.
- A Cocoon at 230 told to go up by 50 ends at 255, having moved by 25. Going down by 50 afterwards takes it to 205, not back to 230.
- An `amount` that is a range is drawn by each Cocoon for itself; a slot gives every Cocoon the same amount. The direction is beside the amount, not a sign on it, so that one slot can feed a Change up and a Change down.
- A level is a whole number part-way through a Set or a Change too, rounded as the firmware chooses.

#### When Sets and Changes overlap

Two Paths running at once can address the same property of the same Cocoon. The file does nothing to prevent it. The run-time rule is that **the latest command wins, Set or Change**: when one begins, it cancels any Set or Change still in progress on that property of that Cocoon. Other properties and other Cocoons are unaffected, those of the cancelled command's own Target included.

- A cancelled command leaves the level where it had got to, and its end level is never reached. A Set or a Change that takes its place starts from there.
- **Amounts never add up.** If a Cocoon at 0 begins to go up by 100 over 10 seconds, and 4 seconds in another Change up by 10 begins, it is at 40 then and ends at 50, not at 110.
- A cancelled command still occupies its Path for its whole duration: its `next` begins when it would have.
- One with a `duration` of 0 completes at once, so it can cancel but never be cancelled.

Nothing is reset when the Animation restarts: every property carries over from one loop to the next, so what a Change comes to can depend on earlier loops.

## Easing

`easing` is present on every Set and Change, is ignored when the `duration` is 0, and is one of four strings:

| `easing`      | The change… |
| ------------- | ----------- |
| `"linear"`    | runs at a constant rate. |
| `"easeIn"`    | starts slowly and speeds up. |
| `"easeOut"`   | starts quickly and slows down. |
| `"easeInOut"` | starts slowly, speeds up, and slows down again. |

The file names the easing; the exact curve behind each name is the firmware's to choose.

## Random values

The Animation is a program the Mobile interprets, and its random values are drawn by the Mobile, never by the editor (ADR 1).

In the editor a random value comes from a Value Node, a Random Number, which the artist wires into fields of other Nodes. **Value Nodes are not in the file.** The field holds one of two things instead, depending on the Random Number's "Vary per use":

| "Vary per use" | The field holds | Meaning |
| -------------- | --------------- | ------- |
| off, as the artist gets it | a slot, `{ "shared": 0 }` | A [shared number](#shared-numbers): every Node wired to the Random Number reads the same one. |
| on | a range, `{ "min": 80, "max": 200 }` | A new number is drawn for every use. See [Ranges](#ranges). |

Four kinds of field can be random: a level, an amount, a duration (the `seconds` of a Repeat included) and a Repeat count. (Which Path is taken can be random too, but that is a Node, not a value: see [`randomChoice`](#randomchoice).)

### Shared numbers

A shared number is kept in a slot, a place in the Mobile's memory for one number. A [`draw`](#draw) puts a number there, and any number of fields read it, as an object with exactly one key:

```json
"value": { "shared": 0 }
```

Here is Start, then a Repeat whose Body sets the motors and then the lights to one number, a new one in each of the 3 passes:

```json
"nodes": [
  { "type": "start", "next": [1] },
  { "type": "repeat", "count": 3, "body": [4], "done": [] },
  { "type": "setMotor", "target": { "mobile": true }, "value": { "shared": 0 }, "duration": 0, "easing": "linear", "next": [3] },
  { "type": "setBrightness", "target": { "mobile": true }, "value": { "shared": 0 }, "duration": 2, "easing": "linear", "next": [] },
  { "type": "draw", "slot": 0, "min": 80, "max": 200, "step": 1, "next": [2] }
]
```

The Mobile needs no rule for when a shared number changes: it changes when a Path runs a `draw`. The editor places them so that it is drawn again when the Animation restarts and at the start of every pass of a Repeat with a Node in its Body that reads it ([ADR 5](adr/0005-shared-numbers-are-drawn-by-steps-in-the-animation.md)).

- **Slots are numbered from 0**, with no gaps. How many there are is one more than the highest `slot` in the file; a file with no `draw` has none.
- **A slot is never read before it is drawn.** Every Path to a Node that reads a slot runs a `draw` for that slot first.
- Several `draw`s can name the same slot. They then have the same `min`, `max` and `step`.
- A Node reads the slot when it begins, and keeps what it read until it ends: a Set or a Change under way does not change course when the slot is drawn again.
- What a slot holds always fits every field that reads it. `step` is 1 when any of them is a level, an amount or a count, and 0.05 when all of them are durations. A duration read from a slot is in seconds, like any other.
- Slots are shared by all Paths. When two Repeats side by side read the same one, a pass of either changes it for both.

### Ranges

A number that varies per use is an object with exactly two keys, and is drawn afresh for every use: every time the Node holding it runs, on every loop of the Animation and again each time within a loop. **In the `value` of a Set and the `amount` of a Change, each Cocoon of the Target is a use of its own**, so each draws its own number. A `duration`, a `count` or the `seconds` of a Repeat is drawn once each time its Node runs.

```json
"value": { "min": 80, "max": 200 }
```

| Field | Type    | Meaning |
| ----- | ------- | ------- |
| `min` | number | The least the value can be. |
| `max` | number | The most the value can be. `max` ≥ `min`. |

- The Mobile draws a value from `min` to `max`, **both included**. For a level, an amount or a count, both ends and the value drawn are whole numbers. For a duration, both ends and the value drawn are multiples of 0.05 seconds; see [Random durations](#random-durations). How the draw is distributed is the firmware's to choose; the artist expects every value to be about as likely as any other.
- A range is told apart from a plain number by being an object, and from a slot by its keys.
- The same range in two Nodes means nothing: nothing is shared between them.
- `min` and `max` are always within what the field accepts: 0–255 for the `value` of a Set and the `amount` of a Change, 1–255 for the `count` of a Repeat, a multiple of 0.05 from 0 up for a `duration` or the `seconds` of a Repeat. The editor refuses to export a range that is not.
- `min` and `max` may be equal. The range is then still an object, and always draws that one number.

### Random durations

`duration`, on `wait` and on every Set and Change, and `seconds`, on [`repeat`](#repeat), can be a slot or a range in the same forms:

```json
{ "type": "wait", "duration": { "min": 0.05, "max": 0.3 }, "next": [] }
```

`min` and `max` are **seconds in steps of 0.05**, and ≥ 0. The editor refuses to export a random duration with an end that is not on a step. A single, fixed duration has no such limit. The Mobile draws in the same steps: multiply both ends by 20 and round each to the nearest whole number, draw a whole number between them, both included, and count it in units of 0.05 seconds, which is 50 milliseconds. The rounding matters: a decimal such as 0.15 is rarely stored exactly, and cutting off the fraction instead can lose a step. The range above gives 0.05, 0.1, 0.15, 0.2, 0.25 or 0.3 seconds, and nothing in between. The duration is drawn once each time the Node runs, and holds for that run: for a Repeat, until its last pass has ended.

### Random counts

`count`, on [`repeat`](#repeat), can be a slot or a range in the same forms:

```json
{ "type": "repeat", "count": { "min": 2, "max": 5 }, "body": [4], "done": [7] }
```

`min` and `max` are whole numbers from 1 to 255. The count is settled once each time the Repeat begins, not once per pass, and holds until its last pass has ended.

### All of it together

A Set in which every Cocoon of the Branch goes to a speed of its own, over a duration read from a slot:

```json
{ "type": "setMotor", "target": { "branch": 0 }, "value": { "min": 80, "max": 200 }, "duration": { "shared": 0 }, "easing": "easeInOut", "next": [1, 2] }
```

## Targets

A Target is always an object with exactly one key, and the key says which kind of Target it is:

| Target           | Encoding           | Meaning |
| ---------------- | ------------------ | ------- |
| One Cocoon       | `{ "cocoon": 3 }`  | The Cocoon with that number. |
| One Branch       | `{ "branch": 1 }`  | Every Cocoon listed in `mobile.branches[1]`. |
| The whole Mobile | `{ "mobile": true }` | Every Cocoon, `0` to `mobile.cocoons - 1`, whether or not it is on a Branch. |

The whole Mobile is `{ "mobile": true }` rather than, say, a bare string or a list of every Cocoon, so that every Target has the same shape: an object whose one key names its kind. A converter can switch on that key. The value `true` carries no information; there is only one Mobile.

A Target is an object rather than a bare number or string so that a later version can add keys to it without changing what a version 1 Target means.

## Brightness

A Brightness `value` is a linear level from 0 to 255: 0 is off, 255 is full, and the steps between are equal shares of the way from off to full. It is not a duty cycle, a current or a perceived brightness. The dimming curve that turns the level into what the LED driver receives (the gamma, the lowest visible level and any global cap) is the firmware's, and never appears in the file ([ADR 4](adr/0004-one-light-property-per-cocoon.md)). The same holds for a range: the Mobile draws a level and the firmware maps it.

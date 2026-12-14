# The Animation JSON format

This document is for the firmware developer who builds the converter from an Animation JSON file to the Mobile's flash table. It is the single reference for the format.

**Keeping this document true.** It describes exactly what the editor exports today, and nothing the editor does not yet export. Every change that adds to or alters the Animation JSON (a new Node type, a new field, a new Target kind, a new value form) must update this document in the same PR. If the editor and this document disagree, that is a bug in whichever changed last.

Words such as Mobile, Branch, Cocoon, Node, Target, Path, Set and Ramp are defined in [`GLOSSARY.md`](../GLOSSARY.md). Why the format is flat and index-based is explained in [ADR 2](adr/0002-export-format-shaped-by-the-uno.md); why the Animation is a program the hardware interprets, not a timeline, in [ADR 1](adr/0001-animation-is-an-interpreted-program.md). The run-time behaviour the firmware must implement is specified in the "Run-time semantics" section of the editor spec (issue #1); this document covers only the file.

## An example

Start, then set the White Level of Branch 2 to 120, then wait 2.5 seconds:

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
    { "type": "setWhite", "target": { "branch": 1 }, "value": 120, "next": [2] },
    { "type": "wait", "duration": 2500, "next": [] }
  ]
}
```

## Top level

| Field     | Type    | Meaning |
| --------- | ------- | ------- |
| `version` | integer | The format version. Currently `1`. See [Versioning](#versioning). |
| `mobile`  | object  | The Mobile's layout. See [The Mobile's layout](#the-mobiles-layout). |
| `start`   | integer | Index in `nodes` of the Node where the Animation begins. |
| `nodes`   | array   | Every Node of the Animation. See [Nodes](#nodes). |

## Conventions

- **Everything is numbered from 0**: Cocoons, Branches and Nodes.
- **Durations are whole milliseconds.** The artist types seconds; the editor multiplies by 1000 and rounds to the nearest millisecond.
- **Levels are integers from 0 to 255**: Motor Speed, White Level, Brightness, and each channel of a Color.
- **Any level, Color, duration or Repeat count can be random.** Where this document says a field holds a level, a duration or a count, it holds either one number or a `{ "min": …, "max": … }` range; where it says a Color, either one Color or a list of them. See [Random values](#random-values).
- **Every value is absolute.** A Node says what a property becomes ("to 200"), never by how much it changes.
- **There are no pins.** Which pin drives which Cocoon is the firmware's concern. The file only says "Cocoon 3".
- **There are no names.** The names an artist gives Cocoons and Branches stay in the editor.
- **Unknown fields.** A version 1 file contains only the fields described here. A converter should reject a `version` it does not know, and may reject unknown `type` values and unknown fields.

## Versioning

`version` is an integer and is present in every file. A converter must refuse a file whose `version` it does not understand.

The version goes up when a file could be misread by a converter written for the previous version: a field changes meaning, or a file uses a form the previous version did not define (for example a new Target form, see [Room for individual LEDs](#room-for-individual-leds)). While the editor and the firmware are being built together towards the first release, new Node types are added to version 1 and recorded here.

## The Mobile's layout

```json
"mobile": { "cocoons": 5, "branches": [[0, 1, 2], [3, 4]] }
```

| Field      | Type                       | Meaning |
| ---------- | -------------------------- | ------- |
| `cocoons`  | integer                    | How many Cocoons the Mobile has. They are numbered `0` to `cocoons - 1`. |
| `branches` | array of arrays of integer | One entry per Branch, numbered by position. Each entry lists the numbers of the Cocoons that Branch holds. |

The layout is in the file so that a Branch Target can be resolved to its Cocoons. The example above is this piece: Branch 0 holds Cocoons 0–2, Branch 1 holds Cocoons 3–4.

The layout is whatever the artist set in the editor's Mobile Setup, so a converter must read it from the file and not assume this piece's:

- `cocoons` may be any whole number from 0 up, and `branches` may have any number of entries, including none.
- A Branch may hold no Cocoons (`[]`). A Target naming it acts on nothing.
- A Cocoon is listed in at most one Branch when the layout is set in the editor, and may be in none. It is still part of the whole Mobile and can be a Target on its own.
- Every number in `branches` is a valid Cocoon number, less than `cocoons`. Within a Branch they are in ascending order when the layout is set in the editor; the order carries no meaning.
- Every Target in `nodes` names a Cocoon or Branch that is in the layout. The editor does not export while a Node's Target has been removed.

## Nodes

`nodes` is a flat array. A Node is referred to by its position in the array, and nowhere else: there are no ids. Every reference to a Node, in `start`, in every `next` and in the `body` and `done` of a [`repeat`](#repeat), is such an index. A [`waitForAll`](#waitforall) says how many such references there are to it.

Every Node is an object with a `type` string that says which fields it has.

- **Only Nodes reachable from Start are present.** A Node is reachable when wires lead to it from Start, directly or through other Nodes. Nodes the artist left unconnected to Start are omitted, along with the wires between them; the editor warns the artist about each, but still exports. Indexes are assigned after omitting them, so there are no gaps: every index from `0` to `nodes.length - 1` is in use, every `next`, `body` and `done` entry points at a Node that is present, and every Node in the file is reachable from `start`. A converter never sees a Node that cannot run.
- **The order of `nodes` carries no meaning.** Today the editor places Start at index 0 and the rest breadth-first along the wires, but a converter must rely only on `start` and the indexes in `next`, `body` and `done`.
- **Value Nodes do not appear.** The artist's Random Number and Random Color Nodes are not in `nodes` and have no index. Each is inlined into every Node it feeds, as a range or a list of Colors in that Node's own field. See [Random values](#random-values).

### `next`

`next` is an array of Node indexes: the Nodes to begin when this Node finishes (for a [`waitForAll`](#waitforall), when the last Path it waits for arrives). Every Node has one except two. [`repeat`](#repeat) has `body` and `done` in its place, and [`randomChoice`](#randomchoice) has a `next` on each of its options instead of one of its own. All of these are arrays of the same kind and read the same way.

- `[]`: the Path ends here.
- one index: the Path continues with that Node.
- several indexes: each begins at the same moment, as parallel Paths.

There is no fork Node: an artist starts parallel Paths by wiring one output to several Nodes, and the file says so only by `next` holding several indexes. Any Node's `next` can, including Start's. The entries are in the order the artist drew the wires; the order carries no meaning, because all of them begin together.

Here a Ramp of the motors finishes, and then a Set Color, a Set Brightness and a Wait all begin at once:

```json
{ "type": "rampMotor", "target": { "mobile": true }, "value": 120, "duration": 3000, "easing": "easeIn", "next": [2, 3, 4] }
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
{ "type": "wait", "duration": 2500, "next": [] }
{ "type": "wait", "duration": { "min": 2000, "max": 6500 }, "next": [] }
```

| Field      | Type             | Meaning |
| ---------- | ---------------- | ------- |
| `duration` | integer ≥ 0, or a [range](#random-values) of them | How long to wait, in milliseconds. |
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
- **It is drawn by the Mobile, afresh every time the Node runs**, like every [random value](#random-values): on every loop of the Animation, and again each time within a loop if the Node runs more than once.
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

Repeat: runs a section several times, then carries on. It has no `next`: it has two lists of Nodes to begin, `body` and `done`.

```json
{ "type": "repeat", "count": 3, "body": [4], "done": [7] }
{ "type": "repeat", "count": { "min": 2, "max": 5 }, "body": [4, 5], "done": [] }
```

| Field   | Type             | Meaning |
| ------- | ---------------- | ------- |
| `count` | integer, 1–255, or a [range](#random-values) of them | How many passes to run. |
| `body`  | array of integer | The Nodes to begin at the start of every pass. Read like [`next`](#next): several indexes begin at the same moment, as parallel Paths. |
| `done`  | array of integer | The Nodes to begin once the last pass has ended. Read like [`next`](#next); `[]` ends the Path here. |

What the Mobile does when a Path begins a `repeat`:

1. It settles the count. A range is drawn once, now, and holds for all the passes of this run of the Repeat. It is drawn again the next time the Repeat begins: on the next loop of the Animation, or on the next pass of a Repeat this one is inside.
2. It begins every Node in `body`. That is the start of a pass.
3. **A pass ends when every Path started from `body` has ended**, including every Path those Paths went on to start. The Paths of a pass are not wired back to the Repeat; they simply end (their last Node has `"next": []`), and the Repeat is what notices that none is left.
4. If fewer than `count` passes have run, it begins every Node in `body` again. Otherwise it begins every Node in `done`.

So with `"count": 3` the Nodes in `body` are begun three times, one pass after another and never two passes at once, and then the Nodes in `done` once.

- `count` is never 0: the Body always runs at least once.
- `body` may be `[]`. Every pass then ends the moment it starts, so `done` begins at once.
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
  { "type": "wait", "duration": 1000, "next": [3] },
  { "type": "wait", "duration": 3000, "next": [3] },
  { "type": "waitForAll", "arrivals": 2, "next": [4] },
  { "type": "setWhite", "target": { "mobile": true }, "value": 255, "next": [] }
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

#### The Set and Ramp Nodes

A Cocoon has four properties, and each has a Set and a Ramp:

| Property     | Set             | Ramp             | `value` |
| ------------ | --------------- | ---------------- | ------- |
| Motor Speed  | `setMotor`      | `rampMotor`      | integer, 0–255. 0 is stopped; the motor turns one way only. |
| White Level  | `setWhite`      | `rampWhite`      | integer, 0–255. |
| Color        | `setColor`      | `rampColor`      | a Color, see [Colors](#colors). |
| Brightness   | `setBrightness` | `rampBrightness` | integer, 0–255. A master dimmer over White Level and Color together. |

Each `value` can instead be random: a [range](#random-values) of integers 0–255, or for Color a list of Colors. The Node then also has `perCocoon`.

The four properties are independent: a Node changes only the one its `type` names, on every Cocoon in its Target.

**A Set** changes the property instantly and takes no time: its `next` begins at the same moment.

```json
{ "type": "setWhite", "target": { "cocoon": 3 }, "value": 255, "next": [2] }
{ "type": "setMotor", "target": { "branch": 0 }, "value": 180, "next": [] }
{ "type": "setColor", "target": { "mobile": true }, "value": [255, 128, 0], "next": [5] }
{ "type": "setBrightness", "target": { "mobile": true }, "value": 64, "next": [] }
```

| Field       | Type             | Meaning |
| ----------- | ---------------- | ------- |
| `target`    | object           | What to act on. See [Targets](#targets). |
| `value`     | see the table above | The value the property takes. |
| `perCocoon` | boolean          | Present exactly when `value` is random. See [`perCocoon`](#percocoon). |
| `next`      | array of integer | See [`next`](#next). |

**A Ramp** changes the property gradually, from whatever value it has when the Ramp begins to `value`, over `duration`. It occupies its Path for that time: its `next` begins when the Ramp ends. A Ramp has every field of a Set, plus two:

```json
{ "type": "rampMotor", "target": { "branch": 0 }, "value": 200, "duration": 2500, "easing": "easeInOut", "next": [1, 2] }
{ "type": "rampWhite", "target": { "cocoon": 1 }, "value": 0, "duration": 750, "easing": "easeOut", "next": [] }
{ "type": "rampColor", "target": { "branch": 1 }, "value": [0, 10, 200], "duration": 4000, "easing": "linear", "next": [] }
{ "type": "rampBrightness", "target": { "mobile": true }, "value": 255, "duration": 10000, "easing": "easeIn", "next": [3] }
```

| Field       | Type             | Meaning |
| ----------- | ---------------- | ------- |
| `target`    | object           | What to act on. See [Targets](#targets). |
| `value`     | see the table above | The value the property has when the Ramp ends. |
| `perCocoon` | boolean          | Present exactly when `value` is random. See [`perCocoon`](#percocoon). |
| `duration`  | integer ≥ 0, or a [range](#random-values) of them | How long the Ramp takes, in milliseconds. |
| `easing`    | string           | How the change is paced. See [Easing](#easing). |
| `next`      | array of integer | See [`next`](#next). |

Two Paths running at once can address the same property of the same Cocoon. The file does nothing to prevent it. The run-time rule (editor spec, issue #1) is that the latest command wins and cancels any Ramp still running on that property of that Cocoon; other properties and other Cocoons are unaffected. Nothing is reset when the Animation restarts: every property carries over from one loop to the next.

## Easing

`easing` is present on every Ramp and is one of four strings:

| `easing`      | The change… |
| ------------- | ----------- |
| `"linear"`    | runs at a constant rate. |
| `"easeIn"`    | starts slowly and speeds up. |
| `"easeOut"`   | starts quickly and slows down. |
| `"easeInOut"` | starts slowly, speeds up, and slows down again. |

The file names the easing; the exact curve behind each name is the firmware's to choose.

## Colors

A Color is an array of three integers, each 0–255, in the order red, green, blue:

```json
"value": [255, 128, 0]
```

- It is the colour the artist picked in the editor's colour picker (`#ff8000` above).
- It holds no white channel. White Level is a separate property with its own Nodes, and a Color Node leaves it alone.
- It is an array, not an object with `r`, `g` and `b` keys or a `"#rrggbb"` string, so that it converts to three bytes of a flash table without parsing, in keeping with the rest of the format.

The `value` of `setColor` and `rampColor` can instead be a list of Colors, for the Mobile to pick from: see [Random colours](#random-colours).

## Random values

The Animation is a program the Mobile interprets, and its random values are drawn by the Mobile, never by the editor (ADR 1). **A random value is drawn afresh every time the Node holding it runs**: on every loop of the Animation, and again each time within a loop if the Node runs more than once.

In the editor a random value comes from a Value Node, a Random Number or a Random Color, which the artist wires into a field of another Node. **Value Nodes are not in the file.** Each is inlined into every field it feeds: the field holds the range or the list of Colors itself, in place of the single value it would otherwise hold. One Value Node wired into three Nodes becomes three separate copies, and each of those Nodes draws its own value: nothing is shared between Nodes, and the Mobile keeps no random state between them (ADR 2).

Four kinds of field can be random: a level, a duration, a Repeat count and a Color. (Which Path is taken can be random too, but that is a Node, not a value: see [`randomChoice`](#randomchoice).)

### Ranges

A random number is an object with exactly two keys:

```json
"value": { "min": 80, "max": 200 }
```

| Field | Type    | Meaning |
| ----- | ------- | ------- |
| `min` | integer | The least the value can be. |
| `max` | integer | The most the value can be. `max` ≥ `min`. |

- The Mobile draws a whole number from `min` to `max`, **both included**. How the draw is distributed is the firmware's to choose; the artist expects every value to be about as likely as any other.
- A range is told apart from a plain number by being an object rather than a number.
- `min` and `max` are always within what the field accepts: 0–255 for the `value` of a Motor Speed, White Level or Brightness Node, 1–255 for the `count` of a Repeat. The editor refuses to export a range that is not.
- `min` and `max` may be equal. The range is then still an object, and always draws that one number.

### Random durations

`duration`, on `wait` and on every Ramp, can be a range in the same form:

```json
{ "type": "wait", "duration": { "min": 2000, "max": 6500 }, "next": [] }
```

`min` and `max` are **whole milliseconds**, like every duration: the artist gives the range in seconds and the editor converts each end. Both are ≥ 0. The duration is drawn once each time the Node runs, and holds for that run.

### Random counts

`count`, on [`repeat`](#repeat), can be a range in the same form:

```json
{ "type": "repeat", "count": { "min": 2, "max": 5 }, "body": [4], "done": [7] }
```

`min` and `max` are whole numbers from 1 to 255. The count is drawn once each time the Repeat begins, not once per pass, and holds until its last pass has ended.

### Random colours

A random Color is a list of Colors: the palette the artist picked. The Mobile picks one entry each time it draws.

```json
"value": [[255, 0, 0], [0, 0, 255], [255, 128, 0]]
```

- It is an array of one or more [Colors](#colors); it is never empty. It may hold a single Color, and may hold the same Color more than once, which makes that Color more likely.
- It is told apart from a single Color by its entries being arrays rather than numbers.
- The Mobile picks one whole entry. It does not mix entries or draw each channel separately. Every entry is equally likely.

### `perCocoon`

A Set or a Ramp whose `value` is random also has `perCocoon`, which says how many draws a Target of several Cocoons gets:

| `perCocoon` | Meaning |
| ----------- | ------- |
| `false`     | One value is drawn and every Cocoon in the Target takes it, so a Branch moves as one. This is what the artist gets unless they ask otherwise. |
| `true`      | Each Cocoon in the Target draws its own value. |

```json
{ "type": "setWhite", "target": { "branch": 0 }, "value": { "min": 0, "max": 255 }, "perCocoon": true, "next": [2] }
{ "type": "rampColor", "target": { "mobile": true }, "value": [[255, 0, 0], [0, 0, 255]], "perCocoon": false, "duration": 4000, "easing": "linear", "next": [] }
```

- `perCocoon` is present exactly when `value` is a range or a list of Colors, and absent when `value` is a single number or Color, where there is nothing to draw.
- It applies to `value` only. A random `duration` is always drawn once for the Node, whatever `perCocoon` says, because a Ramp occupies its Path for one duration; a Node with a fixed `value` and a random `duration` has no `perCocoon`.
- On a Target of one Cocoon the two mean the same.

All of it together, a Ramp whose value and duration are both random:

```json
{ "type": "rampMotor", "target": { "branch": 0 }, "value": { "min": 80, "max": 200 }, "perCocoon": false, "duration": { "min": 2000, "max": 6000 }, "easing": "easeInOut", "next": [1, 2] }
```

## Targets

A Target is always an object with exactly one key, and the key says which kind of Target it is:

| Target           | Encoding           | Meaning |
| ---------------- | ------------------ | ------- |
| One Cocoon       | `{ "cocoon": 3 }`  | The Cocoon with that number. |
| One Branch       | `{ "branch": 1 }`  | Every Cocoon listed in `mobile.branches[1]`. |
| The whole Mobile | `{ "mobile": true }` | Every Cocoon, `0` to `mobile.cocoons - 1`, whether or not it is on a Branch. |

The whole Mobile is `{ "mobile": true }` rather than, say, a bare string or a list of every Cocoon, so that every Target has the same shape: an object whose one key names its kind. A converter can switch on that key. The value `true` carries no information; there is only one Mobile.

In version 1 a Target always means all of a Cocoon's light: all six LEDs act as one.

## Light values

In version 1 a light value (the `value` of a White Level, Color or Brightness Node) is an integer from 0 to 255 or a [range](#ranges) of them, or for Color a [Color](#colors) or a [list of Colors](#random-colours). Whatever is drawn for a Cocoon applies to all six of its LEDs: `perCocoon` varies a random value between Cocoons, never between the LEDs of one.

## Room for individual LEDs

Version 1 treats the six LEDs of a Cocoon as one light. Addressing them individually is wanted later. The format is shaped so that this can be added without restructuring it and without changing what any version 1 file means. This section describes how it would fit; none of it is exported today.

**Targets gain an optional `leds` key.** A Target stays an object with one kind key. A later version may add a second, optional key listing which LEDs of each targeted Cocoon are meant, numbered 0–5:

```json
{ "cocoon": 3, "leds": [0, 2, 4] }
{ "branch": 1, "leds": [5] }
{ "mobile": true, "leds": [0, 1] }
```

A Target with no `leds` key means all six LEDs, which is exactly what every version 1 Target means. So a version 1 Target is already a valid later-version Target with the same meaning, and this is the reason Targets are objects rather than bare numbers or strings.

**Light values gain a per-LED form.** A light value is today a number or a Color. A later version may also allow an object that gives one value per LED:

```json
"value": { "leds": [255, 200, 150, 100, 50, 0] }
```

A plain number, Color, range or list of Colors keeps meaning "this value on every targeted LED". The object form is told apart from a number, a Color or a list of Colors by being an object rather than a number or an array, and from a [range](#ranges) by its key: a range has `min` and `max`, never `leds`. The entries of `leds` could themselves be numbers, Colors or ranges.

**What stays as it is.** `mobile` does not need to change, because every Cocoon has the same six LEDs; if that ever stopped being true, `mobile` could gain an optional LED count the same way. Nodes, `next` and indexes are untouched: per-LED addressing changes what a Node acts on, not how Nodes are wired.

**The version goes up when the new forms are used.** A version 1 converter does not know `leds` and must not silently ignore it, so a file that uses either new form carries a higher `version`. Files that do not use them mean the same under either version.

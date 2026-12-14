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
- **Levels are integers from 0 to 255.**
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

`nodes` is a flat array. A Node is referred to by its position in the array, and nowhere else: there are no ids. Every reference to a Node, in `start` and in every `next`, is such an index.

Every Node is an object with a `type` string that says which fields it has.

- **Only Nodes reachable from Start are present.** A Node is reachable when wires lead to it from Start, directly or through other Nodes. Nodes the artist left unconnected to Start are omitted, along with the wires between them; the editor warns the artist about each, but still exports. Indexes are assigned after omitting them, so there are no gaps: every index from `0` to `nodes.length - 1` is in use, every `next` entry points at a Node that is present, and every Node in the file is reachable from `start`. A converter never sees a Node that cannot run.
- **The order of `nodes` carries no meaning.** Today the editor places Start at index 0 and the rest breadth-first along the wires, but a converter must rely only on `start` and the indexes in `next`.
- **Nodes that only supply values do not appear.** (None exist yet; when Value Nodes arrive they are inlined into the Nodes that use them, see ADR 2.)

### `next`

`next` is an array of Node indexes: the Nodes to begin when this Node finishes.

- `[]`: the Path ends here.
- one index: the Path continues with that Node.
- several indexes: each begins at the same moment, as parallel Paths.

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

#### `setWhite`

Set White Level: instantly sets the White Level of every Cocoon in the Target. Takes no time.

```json
{ "type": "setWhite", "target": { "cocoon": 3 }, "value": 255, "next": [2] }
```

| Field    | Type             | Meaning |
| -------- | ---------------- | ------- |
| `target` | object           | What to act on. See [Targets](#targets). |
| `value`  | integer, 0–255   | The White Level to set. See [Light values](#light-values). |
| `next`   | array of integer | See [`next`](#next). |

#### `wait`

Wait: holds its Path for a duration, changing nothing.

```json
{ "type": "wait", "duration": 2500, "next": [] }
```

| Field      | Type             | Meaning |
| ---------- | ---------------- | ------- |
| `duration` | integer, ≥ 0     | How long to wait, in milliseconds. |
| `next`     | array of integer | See [`next`](#next). |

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

In version 1 a light value such as `setWhite`'s `value` is a single integer from 0 to 255, applied to every Cocoon in the Target and to all six LEDs of each.

## Room for individual LEDs

Version 1 treats the six LEDs of a Cocoon as one light. Addressing them individually is wanted later. The format is shaped so that this can be added without restructuring it and without changing what any version 1 file means. This section describes how it would fit; none of it is exported today.

**Targets gain an optional `leds` key.** A Target stays an object with one kind key. A later version may add a second, optional key listing which LEDs of each targeted Cocoon are meant, numbered 0–5:

```json
{ "cocoon": 3, "leds": [0, 2, 4] }
{ "branch": 1, "leds": [5] }
{ "mobile": true, "leds": [0, 1] }
```

A Target with no `leds` key means all six LEDs, which is exactly what every version 1 Target means. So a version 1 Target is already a valid later-version Target with the same meaning, and this is the reason Targets are objects rather than bare numbers or strings.

**Light values gain a per-LED form.** A light value is today a number. A later version may also allow an object that gives one value per LED:

```json
"value": { "leds": [255, 200, 150, 100, 50, 0] }
```

A plain number keeps meaning "this value on every targeted LED". The object form is told apart from a number by being an object, and from other object forms by its key (the editor spec already reserves `{ "min": …, "max": … }` for a random range; `leds` does not collide with it, and the entries of `leds` could themselves be numbers or ranges).

**What stays as it is.** `mobile` does not need to change, because every Cocoon has the same six LEDs; if that ever stopped being true, `mobile` could gain an optional LED count the same way. Nodes, `next` and indexes are untouched: per-LED addressing changes what a Node acts on, not how Nodes are wired.

**The version goes up when the new forms are used.** A version 1 converter does not know `leds` and must not silently ignore it, so a file that uses either new form carries a higher `version`. Files that do not use them mean the same under either version.

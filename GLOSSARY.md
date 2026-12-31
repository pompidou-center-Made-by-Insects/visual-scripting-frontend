# Visual Scripting Frontend

The editor artists use to choreograph the light and motion of the Mobile, and the language they do it in.

## Language

### The artwork

**Mobile**:
The hanging artwork as a whole, made of several **Branches**.
_Avoid_: Sculpture, installation, piece

**Branch**:
One arm of the **Mobile**, holding a fixed set of **Cocoons** that can be animated together as a single unit.
_Avoid_: Arm, limb, group

**Cocoon**:
The unit at the end of a **Branch** that is animated: one motor turning a **Diffuser**, lit by one orange LED.
_Avoid_: Pod, node, lamp, fixture

**Diffuser**:
The uneven translucent body spun by a **Cocoon**'s motor, which its LED shines through.
_Avoid_: Shade, defuser

### The language

**Script**:
The graph of **Nodes** an artist edits to choreograph the **Mobile**.
_Avoid_: Program, visual script, project

**Node**:
One step or value in a **Script**, such as changing a motor speed or picking a random number.
_Avoid_: Block

**Effect**:
A **Node** that stands for a ready-made arrangement of other **Nodes**, such as a flicker. Expanding it replaces it with those **Nodes**, for good; until then it plays exactly as they would.
_Avoid_: Premade animation, preset, macro, template

**Drain**:
An **Effect** in which some places go down by an amount while others go up by the same amount, counted per **Cocoon**.

**Flicker**:
An **Effect** in which each **Cocoon** jumps between random **Brightness** levels at irregular moments, and stays at the last one.
_Avoid_: Sparkle, strobe

**Pulse**:
An **Effect** in which all its places rise and fall together, a number of times.
_Avoid_: Breathe

**Wave**:
An **Effect** in which its places rise and fall one after another, in the order the artist lists them.
_Avoid_: Chase

**Animation**:
The exported file the **Mobile**'s hardware plays, produced from a **Script**; it repeats as a loop.
_Avoid_: Animation guide, loop (as a noun for the file)

**Target**:
What a **Node** acts on: one **Cocoon**, one **Branch**, or the whole **Mobile**.

**Mobile Setup**:
The description of which **Branches** exist and which **Cocoons** each holds, defined once per **Script** outside the graph.
_Avoid_: Config, configuration nodes

**Path**:
One chain of **Nodes** running in sequence; a **Script** can have several running at once.
_Avoid_: Track, thread, lane

**Set**:
A change of one property of a **Target** to a given value over a duration; a duration of 0 makes it instant.
_Avoid_: Ramp, fade, increase, decrease

**Change**:
A move of one property of a **Target** up or down by an amount, from wherever each **Cocoon** is, over a duration. It stops at the property's limits.
_Avoid_: Increase, decrease, relative Set

**Loop Length**:
How long one pass of the **Animation** takes from start until every **Path** has finished; a range, because of randomness.
_Avoid_: Estimate, duration (of the whole Animation)

**Random Choice**:
A **Node** that continues down exactly one of its outgoing **Paths**, picked by weighted chance each time it runs.
_Avoid_: Branch (reserved for the artwork), switch

**Repeat**:
A **Node** that runs its Body a number of times, or again and again until a given time is up, then continues from Done; a pass under way is always finished. One pass ends when every **Path** started from Body has ended.
_Avoid_: Loop (reserved for the **Animation** restarting)

**Wait for All**:
A **Node** that continues only once every **Path** wired into it has arrived.
_Avoid_: Join, merge, sync

**Value Node**:
A **Node** that supplies a random number to the **Nodes** wired to it. Either they all share one number, or every use draws a new one.

**Shared number**:
The one number a **Value Node** gives to every **Node** wired to it. It is drawn again when the **Animation** restarts, and at the start of every pass of a **Repeat** that has one of those **Nodes** in its Body.

**Data wire**:
A wire from a **Value Node** into a field of another **Node**, which then draws its value from the **Value Node** instead of holding a typed one. Every other wire is a control-flow wire, carrying a **Path** from one **Node** to the next.
_Avoid_: Value wire, link

**Collision**:
Two **Nodes** on **Paths** that may run at the same time acting on the same property of the same **Cocoon**; the later one wins. Reported as a warning.
_Avoid_: Conflict, clash, race

### The editor

**Script file**:
A **Script** saved for editing again later, canvas layout included. Not the **Animation**, which is for the **Mobile** and cannot be opened for editing.
_Avoid_: Project file, save file

**Section**:
A named, coloured area of the canvas that keeps **Nodes** together: what lies fully inside it moves with it, and folds away with it. It only organises the canvas and never changes the **Animation**.
_Avoid_: Frame, group, scene, animation

**Fold**, **unfold**:
To shrink a **Section** to a small box that hides what is inside, and to open it again. Not to be confused with expanding an **Effect**, which is for good.
_Avoid_: Collapse, expand (of a Section)

**Problems list**:
Everything the editor finds wrong with a **Script**: errors, which block export of the **Animation**, and warnings, which do not.
_Avoid_: Errors panel, validation, diagnostics

**Board profile**:
The description of one microcontroller board the **Mobile** can run on, with the limits an **Animation** must fit within.
_Avoid_: Board config, hardware settings

**Board budget**:
Whether a **Script** fits on the board: what it needs (flash for the **Animation**, **Paths** running at once) beside what the **Board profile** allows. Going over is an error.
_Avoid_: Memory estimate, capacity

### A Cocoon's properties

**Motor Speed**:
How fast a **Cocoon**'s motor turns its **Diffuser**, from 0 (stopped) to 255, in one direction only.

**Brightness**:
How brightly a **Cocoon**'s LED shines, from 0 (off) to 255 (full).
_Avoid_: White Level, Color, intensity, dimmer

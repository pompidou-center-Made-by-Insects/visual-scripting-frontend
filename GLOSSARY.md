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
The unit at the end of a **Branch** that is animated: one motor turning a **Diffuser**, lit by six LEDs.
_Avoid_: Pod, node, lamp, fixture

**Diffuser**:
The uneven translucent body spun by a **Cocoon**'s motor, which the LEDs shine through.
_Avoid_: Shade, defuser

### The language

**Script**:
The graph of **Nodes** an artist edits to choreograph the **Mobile**.
_Avoid_: Program, visual script, project

**Node**:
One step or value in a **Script**, such as changing a motor speed or picking a random number.
_Avoid_: Block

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
An instant change of one property of a **Target** to a given value.

**Ramp**:
A gradual change of one property of a **Target** to a given value over a duration.
_Avoid_: Increase, decrease, fade

**Loop Length**:
How long one pass of the **Animation** takes from start until every **Path** has finished; a range, because of randomness.
_Avoid_: Estimate, duration (of the whole Animation)

**Random Choice**:
A **Node** that continues down exactly one of its outgoing **Paths**, picked by weighted chance each time it runs.
_Avoid_: Branch (reserved for the artwork), switch

**Repeat**:
A **Node** that runs its Body a number of times, then continues from Done; one pass ends when every **Path** started from Body has ended.
_Avoid_: Loop (reserved for the **Animation** restarting)

**Wait for All**:
A **Node** that continues only once every **Path** wired into it has arrived.
_Avoid_: Join, merge, sync

**Value Node**:
A **Node** that supplies a range or palette to other **Nodes**; each consumer draws its own value every time it runs.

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

**White Level**:
The intensity of a **Cocoon**'s warm-white light, 0–255.
_Avoid_: W, warm

**Color**:
The red, green and blue light of a **Cocoon**, separate from its **White Level**.

**Brightness**:
A master dimmer over a **Cocoon**'s **White Level** and **Color** together, 0–255.

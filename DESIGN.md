# Patchscore — Design

A deterministic (no LLM) web app that turns *the gear you own* + *a musical direction*
into a phased, at-the-machine production guide with real parameter values.

Next.js App Router on Vercel. No backend, no database in v1.

---

## 0. Premises

The user picks the hardware they own, picks a genre, nudges a few mood controls, and gets
back a build guide: song structure, voice assignments across their actual devices, step
patterns, sound design with concrete parameter values, and rig integration notes.

Everything is authored data plus a resolver. Variety comes from combinatorics and seeded
selection, not from a model.

**The engine is small. The content library is the product.** The engine is a few days of
work; a well-covered device is a day of reading a 200-page PDF and typing verified numbers.
Build the engine so that adding content requires touching exactly one folder.

### Who this is for

The reader owns a synth or a drum machine and can operate it. They have little keyboard technique
and little formal theory. They have the manual, which explains what every control does but not
what to set it to, and they have videos, which usually assume experience they do not have yet.

Patchscore answers two questions: what to set, and in what order. Concrete values, on the devices
they own, sequenced into passes they can work through at the front panel.

That does not make it a teaching tool. A guide carries a brief *why* only where the reason
explains this choice in this track, such as a short decay leaving room for the sub. It never
explains what a decay envelope is. General concepts are the manual's job, and invariant 7 holds:
a hint is a jog, and a why that needs a paragraph is a manual reference instead.

### Invariants

These are load-bearing. If one stops being true, stop and fix the architecture.

1. No LLM calls anywhere. Deterministic by design.
2. Adding a device = adding one folder under `lib/devices/`, plus **regenerating** the registry.
   No *authored* edit outside that folder: no engine, UI, or switch-statement edits, and
   `registry.generated.ts` (§9) is machine-written and never hand-edited.
   A folder **may import a sibling** where two boxes genuinely share a document (#196), and the
   importer must fail the build rather than drift when the sibling moves. A shared
   module under `lib/devices/` is *not* the alternative: the loader treats every directory there
   as a device, so a `_shared/` folder would be loaded as one and fail validation. Making that
   work would mean editing the engine to accommodate how devices are organised, which is the
   change this invariant exists to prevent.
3. Templates never reference device IDs. Devices never reference genres. The shared vocabulary is
   a closed set of controlled unions — `Role`, `Character`, `MoodAxis`, `PatternSlot` — and
   nothing else. Neither side ever names the other.
4. Every **resolved** parameter value carries explicit provenance: `authored` (manual-verified
   point), `derived` (a verified point moved inside a manual-verified range, §3.2), or
   `provisional` (the point is unverified, whether or not mood moved it). **This is a guarantee
   about the model, held by the compiler and the audit — not about ink.**
   `ResolvedParam.provenance` is non-optional, so a value whose provenance nobody decided cannot
   be constructed (§3.1), and `npm run audit` (§9) counts provisional points, unverified ranges
   and mood-inert params on their own lines, so the debt stays measurable whether or not anything
   renders it. **The guides render none of it** — no provenance mark, no citation — and that is
   settled (§8/#394). **A device page renders the per-value answer**, because its reader is at a
   desk rather than at a rack: for every authored parameter, the citation in force on the point,
   on a numeric range and on an enum's option set, one row per recipe, under the parameter's own
   name (§3.2/#410). It carries the counts, the documents that box's ranges cite and four
   device-level citations as it always did. Nothing is presented as manual-verified unless it is;
   what keeps that honest is the compiler and the audit, and what a reader can now *check* it
   against is the device page.
5. Gaps are shown honestly. Never invent an assignment to fill a hole.
6. Same inputs + same seed + same resolver version → byte-identical guide **on any platform**.
   `Math.random()` appears nowhere in the resolver, and neither does any locale-dependent
   comparison or formatting (§7.2).
7. Hints are jogs, not documentation. If a hint needs a paragraph, it should be a manual reference.

Invariants 2, 3, 4 and 6 are the **repaired** forms. Each one contradicted the body of this
document as first written; `DESIGN-REVIEW.md` records the conflicts and why each repair is a
scoping fix rather than a weakening. An invariant that is quietly false is worse than a narrow
one, because the rule above says to stop and fix the architecture when one stops being true.

### Non-goals for v1

User-authored devices, community recipe sharing, SysEx / project-file generation,
multiple arrangement variations per guide, accounts.

---

## 1. Layer 0 — Roles

A closed, controlled vocabulary, and the primary contract between templates and devices.
Templates request roles; devices declare which roles their voices can serve.
Neither side ever names the other. (`Role` is not the *only* shared vocabulary — `Character`
§3.4, `MoodAxis` §6 and `PatternSlot` §4.3 cross the same boundary. See invariant 3.)

```ts
type Role =
  // low
  | 'kick' | 'sub' | 'bass-mid'
  // backbeat
  | 'snare' | 'clap' | 'rim' | 'ghost-perc'
  // metal
  | 'closed-hat' | 'open-hat' | 'ride' | 'metallic'
  // body
  | 'tom' | 'noise' | 'texture'
  // tonal
  | 'pad' | 'lead' | 'stab' | 'arp' | 'acid' | 'vox-chop'
  // transitional — see §4.2, these are section-scoped, not permanent parts
  | 'riser' | 'impact' | 'sweep'
```

Keep it closed and small. Every addition multiplies the recipe surface
(roles x characters x devices).

**Resolved (§12.1): two roles, kept separate.** Not one role plus a register modifier. They take
different recipes on the same voice — a sub is a filtered sine with the harmonic content
deliberately removed, a bass-mid carries the harmonic and is the part that actually answers the
`bright`/`dark` axis — so collapsing them makes one of the two sounds unauthorable. A register
modifier would also become a fourth recipe-lookup dimension, which is the combinatorial growth
this closed union exists to bound. Templates request them independently. Many small rigs will
fill one and leave the other as an honest gap; that is the correct outcome.

---

## 2. Layer 1 — Devices

One self-contained module per device. Devices know their own capabilities and their own
recipes. They know nothing about genres, templates, or other devices.

### 2.1 Two authored shapes

Some devices have fixed, named voices (TR-1000: BD, SD, LT...). Others have fungible
capacity (Tracker Mini: 16 tracks in two pools — 1-8 sample, synth or MIDI, 9-16 synth or MIDI
only; Deluge: as many synth and kit tracks as CPU allows). Modelling only the first shape does not
survive contact with the second. A device may declare *several* pools of differing capability;
that needed no change here, because a pool is a voice like any other.

**`count` bounds what the resolver may consider, not what the hardware has.** The two are
different numbers and must not be conflated. The resolver can never occupy more assignables than
the template has role requests, and templates ask for roughly five to fifteen. `expand()`
materialises `count` assignables and the §7.1 search ranges over all of them, so a device with no
hard track limit takes a *finite* number with headroom above any template's demand: above that
headroom the extra members are unreachable, and no guide exists that a larger count could produce
and a smaller one could not. Whether the box is *happy* at a given load is a separate question and
belongs to `comfortableVoices` (§12.4) — the crowding key, not the capacity one.

```ts
type TriggerNote = { note: string; midi: number; withMiddleC?: string; verified: Cite }

type VoiceSpec =
  | { kind: 'fixed'; id: string; label: string; roles: Role[]; polyphony: number;
      triggerNote?: TriggerNote }
  | { kind: 'pool';  id: string; label: string; count: number;
      roles: Role[]; polyphony: number; triggerNote?: TriggerNote }
```

**`triggerNote` is which note plays the voice's sound as it is, where that is not the reader's
free choice.** A synth track plays the note you write and the note *is* the pitch. A sample track
is not like that: the Tracker Mini's `track-sample` plays a loaded sample at its recorded pitch
only at `C5`, and writing anything else there gets the same sample transposed.

It sits on the voice because both alternatives fail on that same box. A device-wide field cannot
say it — `track-sample` addresses a sample that way and `track-synth` has nothing loaded to
address, and one field per device would be wrong about one of them. Per recipe would repeat one
fact about the track on every sample recipe the folder ever gains, which is the duplication
`poolId ?? voiceId` lookup exists to prevent. Nothing overrides it: it flows from the voice,
through `Assignable`, to the page.

**Where a pool's members are not addressed alike, the note sits on a mode instead of on the
voice, and both Polyend boxes are why (#421/#422/#86).** The Mini's `track-sample` holds sample
instruments, synths and MIDI (p.22), and even among the samples a `TUNE` off zero, a Beat Slice
and a granular instrument each make *"plays it as recorded"* false. So a pool-wide `C5` there was
a true sentence fastened to the wrong object: it was authored, declined at #422, and is back on
the one `TrackMode` p.90's sentence is true of. See §2.2. The full-size Tracker still authors
none — its manual does not say what a written step note does under either sliced mode.

**Where the box declares where it puts middle C, the pair is checked against it (#571).** `note`
and `midi` are two spellings of one mapping, `Device.middleC` is a third citation about the same
mapping, and §4.1 says how the schema compares them. A folder may carry a trigger note and no
`middleC`, and then the pair stands on its own citation as it always has.

**On a box where middle C is a setting, the pair is true under one option and `withMiddleC` names
it, as the menu prints it.** The Tracker Mini's screen calls the note that plays a sample as
recorded `C5` whatever the setting says (p.90); what the setting moves is the MIDI number that
screen note sends — 60 with Middle C at `C-5`, 72 at `C-4`. So `C5 · MIDI 60` with no condition
on it reads as unconditional, and the device block beside it tells the reader to choose `C-4`,
which is how the two lines came to contradict each other. `withMiddleC` is required on every
trigger note of a `setting` box and refused on a `fixed` or undeclared one; the schema checks that
the option exists on the menu and that its octave is the one the pair implies. Every surface that
prints the line — §8's, the riff page's and the sample page's, in both renderers — prints the
condition after the MIDI number: `C5 · MIDI 60 · with middle C set to C-5`. Authored rather than
derived, because a derived condition is a guess about which option a manifest's author read the
number under, and the whole point is that the citation says.

**It models the whole-sample case only, and that boundary is settled rather than provisional
(#369).** A *sliced* instrument is addressed by note as well, and that is not the same fact: under
the Tracker Mini's Beat Slice mode `C2` selects the first slice and the next semitone the next
slice, so the note is an ordinal rather than a pitch or an original-pitch marker. Authoring a slice
base in this field would give two different kinds of value one name — which reads as correct until
the first sliced instrument somebody uses for something pitched. §4.1 decides it: a slice ordinal
is not this guide's business, so `triggerNote` carries an original pitch and nothing else, on every
box, and a sliced voice authors none. That is what the field means, not a hole waiting on a shape,
and every folder whose manual prints a slice-select note records it as read and declined.

**What such a voice states instead is `noteAddressing: { kind: 'slice-ordinal', verified: Cite }`**
(§4.1), which says a note here is not a pitch and carries no slice number. The two are mutually
exclusive and the schema enforces it: one claims a note plays the sound as it is, the other that no
note is a pitch, and a mode asserting both is asserting that one `C5` is an original pitch and
slice 49 at once.

It is a value a device authors about itself, in the class of `polyphony` or a cited range, and not
a fifth shared vocabulary (invariant 3): no template names it and none can.

**`note` and `midi` are two spellings of one addressing fact, and they are not interchangeable.**
Octave numbering is a convention each maker picks (§4.1), so the MIDI number cannot be derived
from the note name by habit. The Tracker Mini proves it: its `Middle C` setting ships as `C-5`, so
the `C5` its screen prints is MIDI **60**, where scientific pitch notation would have said 72.
An author must find the box's own octave mapping and cite it beside the note.

**`verified` is a `Cite`, so an uncited trigger note cannot be authored — invariant 5, not
invariant 4.** Most authored values are a starting point and `false` is the honest word for one
nobody has checked. This is not that kind of value: a note that does not address the voice does
not sound it, so a guess is an instruction that fails at the machine rather than a rough setting,
and it fails invisibly because nothing distinguishes a guessed `C5` from a read one on the page.
There is no state between "the manual says which note" and "we do not model this voice's
addressing", so the schema refuses `false` exactly as it refuses omission.

### 2.2 One resolved shape

The registry flattens both before the resolver ever runs. The resolver knows only this:

```ts
type Assignable = {
  deviceId: DeviceId
  voiceId:  string      // 'bd'   |  'track-3'
  poolId?:  string      // undefined | 'track'
  label:    string      // 'BD'   |  'Track 3'
  ordinal?: number      // 1..count, for pool members
  roles:    Role[]
  polyphony: number
  triggerNote?: TriggerNote   // §2.1, carried through unchanged; a pool's members share the pool's
                              // own, and nothing downstream overrides it
  modes?: readonly TrackMode[]  // the pool's whole mode *table*, where its members are not
                                // addressed alike. A table, never a selection — see below
}

function expand(device: Device): Assignable[]
```

**`polyphony` means notes, never roles (§12.4).** It is how many simultaneous *notes* one
assignable can sound while serving *one* role — 3 for a triad pad, 1 for a monophonic bass. It
never means "this voice can carry two roles at once". Multitimbrality is already modelled without
it: a device that hosts several independent parts declares a `pool` with `count > 1` and each
member is its own assignable. Overloading polyphony to mean this too would give a Deluge synth
track and a Deluge track pool two encodings of the same fact.

**Load-bearing detail:** recipe lookup keys on `poolId ?? voiceId`. You author one Tracker
Mini recipe for `track` and it applies to whichever ordinal wins. Without this, pools just
move the 8x duplication from the voice list to the recipe list.

#### Track modes: a pool whose members are not addressed alike (#86)

A pool's `triggerNote` reaches every member, which is right where the ordinals are
interchangeable *and* addressed the same way. Some boxes let one track be several different kinds
of thing. The Digitakt II is the case that forced this: p.17 makes any of its sixteen tracks an
audio track or a MIDI track, and its `SRC MACHINE` set splits the audio ones again into
whole-sample machines and sliced ones. `C5` is printed, cited on two pages and true of the first
group only, so before modes existed the box could state nothing at all — the one device in the
library whose manual supplied the whole fact and whose model had no shape to hold it.

A pool may therefore declare `modes`, and a recipe on that pool names the one it puts the track
in. **Choosing a recipe chooses the mode**, so this needs no rig state, no new permalink field and
no question asked of the reader: it is a consequence of an allocation the resolver already makes.

```ts
type TrackMode = {
  id: string                  // device-local: 'whole-sample' | 'beat-sliced' | 'midi'
  label: string               // 'ONESHOT / WERP / STRETCH / REPITCH'
  triggerNote?: TriggerNote   // §2.1, where this mode has one
  noteAddressing?: NoteAddressing    // §4.1/#369, where a note here is not a pitch at all
  selectedBy?: { param: string; values: string[] }   // the param that puts it in force
}
```

**A table, never a selection, and that distinction is the whole design.** `Assignable.modes`
carries the pool's entire table — identical on every member, identical for every guide ever
resolved — so `expand` stays a pure function of device data and sixteen tracks stay sixteen
assignables. Putting the *chosen* mode on the assignable instead would make expansion depend on
the recipe, multiply sixteen members by three modes, and hand §7.1 a different tree for nothing.
Which mode is in force is decided where the recipe and the assignable meet (`triggerNoteFor`) and
lands on the resolved part. Nothing in the search reads either field.

**`selectedBy` exists because the mode is not new information.** The recipe already names its
machine as an ordinary cited-option param, so `mode` beside `SRC MACHINE` is one fact with two
spellings, and the drift is silent: switch a recipe to `SLICE`, forget the mode, and the guide
prints `C5` for a slice address. `DeviceSchema` refuses the disagreement, which is the same repair
`CLAUDE.md` records for the TR-8S's tone-dependent ranges and the minilogue xd's `SHAPE` — the
recipe carries the switch, so the pairing cannot come apart. A schema also refuses a pool
declaring both a `triggerNote` and `modes`, and a recipe naming no mode on a moded voice: the
second matters because the omission would resolve to silence, which is indistinguishable from the
honest gap it is not. It refuses two more of the same family for `noteAddressing` (§4.1): a mode
claiming both that and a `triggerNote`, and the field on a recipe whose voice has a mode table —
where the mode is its home, for the reason `selectedBy` exists.

**A mode is not one of invariant 3's shared vocabularies.** Mode ids are device-local strings
validated inside the folder, the same class as `poolId` and a recipe id. No template names one and
none can.

**This is deliberately not all of #86.** See §12.4.

### 2.3 Device manifest

```ts
export const device: Device = {
  id: 'roland-tr-1000',
  name: 'Roland TR-1000',
  maker: 'Roland',
  kind: 'drum-machine',   // | 'groovebox' | 'sampler' | 'sequencer' | 'synth'
                          // | 'semi-modular' | 'mixer-recorder' | 'fx-processor'

  clock: {
    canSendClock: true, canReceiveClock: true, transport: ['midi-din', 'usb'],
    // §2.3. `transport` is every wire this box carries clock on, **in either direction**, and on
    // almost every box that is the whole answer. Where the two directions differ, two optional
    // subsets say which is which; both omitted means symmetric, which is what this box is.
    //   sendTransport: ['analog-clock'],              // the Mother-32: pulses at OUT · ASSIGN
    //   receiveTransport: ['midi-din', 'analog-clock'],  // and it takes MIDI clock as well
    // §7.4/#104. Optional, and only for a box whose clock output is behind a setting. Per
    // transport, in the box's own words, with a page. The Tracker Mini's reads
    //   { transport: 'midi-din', path: 'Config > MIDI > Clock Out',
    //     value: 'MIDI Out jack', verified: cite(54) }
    // This box needs none, so it declares none.
  },

  io: { main: 'stereo', individualOuts: 8, audioIn: false, usbAudio: true },
                          // main: 'mono' | 'stereo' | 'none'

  // §10. Front-panel horizontal span in mm, cited like any other checked value. Required: the
  // rack draws panels at realistic relative width, so a missing span would have to be invented.
  physical: {
    panelSpanMm: 486,
    verified: { kind: 'manual', source: 'TR-1000 Reference Manual eng02, p.74 (Main specifications)' },
  },

  // §10. A simplified *original* drawing of the panel, read off the manual's hardware overview.
  // Optional: a box nobody has drawn still gets a generated panel. Lives in its own file in the
  // device folder, because it is long and it is data, not logic.
  panel: {
    panelRiseMm: 311,
    verified: { kind: 'manual', source: "TR-1000 Owner's Manual eng02, p.9 (Top panel)" },
    features: [
      { kind: 'group',  x: 88,  y: 24,  w: 318, h: 40 },
      { kind: 'knob',   x: 114, y: 38,  d: 11, label: 'LEVEL' },
      { kind: 'grid',   x: 92,  y: 150, w: 312, h: 62, cols: 11, rows: 1, shape: 'fader' },
      { kind: 'voices', x: 90,  y: 218, w: 314, h: 22, label: 'INSTRUMENT' },
      { kind: 'screen', x: 411, y: 28,  w: 70,  h: 40 },
      /* ...and the rest of the clusters */
    ],
  },

  voices: [
    { kind: 'fixed', id: 'bd', label: 'BD', roles: ['kick'], polyphony: 1 },
    { kind: 'fixed', id: 'sd', label: 'SD', roles: ['snare', 'clap'], polyphony: 1 },
    { kind: 'fixed', id: 'lt', label: 'LT', roles: ['sub', 'bass-mid', 'tom'], polyphony: 1 },
    { kind: 'fixed', id: 'ch', label: 'CH', roles: ['closed-hat'], polyphony: 1 },
  ],

  // How many *occupied assignables* this device is comfortable carrying before it feels
  // over-subscribed (§12.4). An assignable counts once if it is occupied in at least one
  // section — regardless of how many notes its role plays, or how many sections it spans.
  // Defaults to the assignable count. Cascadia declares 1.
  comfortableVoices: 8,

  // §2.3/#25. Device-global budgets that recipes consume, distinct from the voices they occupy.
  // The Tracker Mini declares
  //   resources: [{ id: 'synth-slot', limit: 3, label: 'synth slots' }],
  // Omitted by nearly every box, this one included: nothing behind its voices runs out.

  features: {
    perStep: ['velocity', 'probability', 'substep', 'cycle', 'start-timing'],
    // §3/#514. The subset of the line above an `ArticulationEntry` may not set — a claim about
    // our model, not about the box, which is why the lane stays declared above and needs no
    // evidence of its own. Omitted here: everything this sequencer does, a `set` can say.
    // perStepUnreachable: ['automation'],
    sidechain: { internal: true, fromExternalAudio: false },
    lfo: { count: 1, syncable: true, destinations: ['filter', 'pitch', 'amp'] },
    // §2.6/§12.4/#645. `true` or omitted, and refused without a citation at
    // `features.arpeggiator`: it is the one feature a riff reads, since a chord held under an
    // arpeggiator costs one voice. A drum machine declares none.
    // arpeggiator: true,
  },

  hints: {
    'apply-cycle':     'Hold STEP, MENU, C5 knob',
    'set-probability': 'Hold STEP, MENU, C3 knob',
    'set-substep':     'Hold STEP, SUB',
    'open-inst':       'Select instrument, press INST',
    'open-comp':       'INST, PAGE > twice',
    'fine-adjust':     'Hold SHIFT while turning',
  },

  // §2.6. Who checked the capability facts above, keyed by field path. Optional; silence is the
  // honest default. Required for every declared jack and every declared clock setup.
  capabilityEvidence: {
    'clock.transport':  { kind: 'manual', source: "TR-1000 Owner's Manual (eng02), p.12" },
    voices:             { kind: 'manual', source: "TR-1000 Owner's Manual (eng02), p.14" },
    'features.lfo':     { kind: 'unknown', reason: 'the manual prints no target list' },
  },

  // §2.3/#480. An optional `currentEditionConfirmedOn` records the day somebody checked that
  // this edition is still the one the maker publishes. Absent here, because nobody has checked
  // `eng02` against Roland's downloads page.
  manual: { title: 'TR-1000 Owner\'s Manual', edition: 'eng02' },

  recipes: [ /* §3 */ ],
}
```

`hints` is a flat lookup keyed by action, authored once per device and referenced by
recipes. A few words to jog you, nothing more. Every string under ~8 words.

#### The edition, and whether it is still the current one (#480)

`edition` names the printing a manifest's citations were read against: a firmware string, a
Roland `eng02`, a version and date off the cover. It cannot say whether the maker has since
published a newer one, and that blindness cost the Cascadia. It cited `v1.1 (2023.04.18)` on all
175 of its citations while Intellijel published v1.4, three firmware releases later, whose
Entropic Sequence Generator gives `RISE`, `FALL` and `SHAPE` different jobs on Env B. Every
citation was correct against the document it named, the manifest was complete and internally
consistent, and it described an older instrument. It failed in the direction nobody files: the
guide said less than the box could do.

`currentEditionConfirmedOn` is the missing third number, recorded by hand as an ISO date. On that
day somebody opened the maker's downloads page and found this edition to be the one on offer. A
date and not a boolean, because the claim decays and only a date lets a reader judge by how much.
The schema refuses it on a manual with no `edition`, since there would be no printing for it to
be about.

Two manifests carry a date, and the Cascadia is one of them:

```ts
// lib/devices/intellijel-cascadia
manual: {
  title: 'Intellijel Cascadia Manual',
  edition: 'v1.4 (2026.04.13)',
  currentEditionConfirmedOn: '2026-09-08',
},
```

The other forty-four have no date, which is the ordinary state. A date nobody earned is worse
than no date, because it reads as a check that happened.

The day a link answered is a different fact and lives elsewhere. `manuals/README.md` records that
per file under `link checked`, and a live link to a superseded PDF is exactly the state the
Cascadia was in.

Nothing fetches. Makers publish manuals at unstable URLs, return 403 rather than 404 for a wrong
filename, and version them in the filename, the cover, a changelog page or nowhere, so a
fetch-and-diff across a dozen makers is a larger project than the debt it would measure. The date
is a person, a downloads page and one line of manifest. What the repo does mechanically is count:
`npm run audit`'s `EDITIONS` block (§9) prints the split and names every manifest still unchecked.

#### Device-global resources

The Tracker Mini has **three project-global synth slots shared across all sixteen tracks**: every
track can play, and only three distinct synth patches can be loaded at once. Nothing above can say
that. `expand()` produces sixteen assignables and `comfortableVoices` bounds *occupied tracks*,
not a shared thing sitting behind them, so the resolver could hand out four distinct synth recipes
and print a guide the box cannot hold. Two more boxes want the same missing thing — the Digitone
II's sixteen voices across sixteen tracks, the Muse's eight shared between two timbres — which is
what made it a gap in the model rather than one box's quirk (#25).

```ts
// on Device
resources: [{ id: 'synth-slot', limit: 3, label: 'synth slots' }],
// on Recipe
consumes: [{ resource: 'synth-slot' }],          // amount defaults to 1
                                                 // sharedAs defaults to the recipe id
```

**The unit is the loaded patch, not the assignment**, and that is the whole subtlety: the same
patch on three tracks is one slot, three different patches on one track apiece is three. It is
also why the constraint was checkable at authoring time before it was expressible at all — "at
most three distinct synth recipes authored" was the Tracker Mini's containment, guaranteeing every
resolvable guide was realisable without the resolver knowing anything.

**What that containment cost was expressiveness**, and the manifest now says the thing instead of
obeying it: the Tracker Mini declares its three slots, every synth recipe consumes one, and
`acid + dirty` on ACD — wanted under the cap and dropped to fit — is authored as a fourth patch.
The resolver loads three of the four and reports the rest as `no-room` naming the slots (§7.3), on
a box whose other thirteen tracks are free.

**A recipe id is only *usually* the name of one patch, and `sharedAs` is where the two come
apart.** Recipe lookup keys on `poolId ?? voiceId` (§2.2), so a synth recipe authored for one of
the Tracker Mini's pools cannot reach the other, and `onBothPools` writes every synth-based recipe
twice — identical but for `id`, `voice` and a routing line. Those twins are one patch. Counted as
two they would refuse a fourth part on a box holding three patches while only two are loaded,
which is this field's own failure pointing the other way. So consumption is counted per
`(device, resource, sharing key)`, the key defaults to the recipe's id, and twins written from one
source declare that source's id and cost one between them. It is declared per *consumption* rather
than per recipe because one recipe may spend two resources whose identity is shared differently.
The schema refuses two recipes that share a key for one resource and disagree about the amount:
the pair claims to be one thing, and one thing has one cost — and a charge that depended on which
of the two the search placed first would make a guide depend on traversal order (invariant 6).

**It is a feasibility constraint and never a cost** (§7.1). `Score` ranks allocations; this one
excludes them, so it enters no key of the vector and reorders none. `label` is the box's own word
for the thing, plural and in a reader's language — `synth slots`, never `synth-slot` — because
§7.3 puts it in a sentence read at the machine when a part could not be made for want of one.

**It does not subsume `comfortableVoices`, and #14 stays its own work.** The two look alike from a
distance — both are per-device numbers a rig can run out of — and they differ on both halves of
what a limit is. A resource is **hard feasibility**, counted by *loaded sharing keys*: over the
limit is not an allocation at all, and one patch on twelve tracks counts once. `comfortableVoices`
is a **soft objective cost**, counted by *occupied assignables*: over it is a worse guide the
objective may still choose, and one patch on twelve tracks counts twelve. Expressing the second as
the first would have to give up either the softness or the counting rule, and neither is a detail.
So the Deluge's CPU ceiling (#14) is still an open question with its own answer to find, and this
field is not it.

The schema refuses what an author cannot have meant: two resources under one id, a recipe
consuming a resource its device never declared, and a recipe spending more than the whole limit.
The last of those is refused because it could never be assigned in any rig under any direction, so
it would present forever as a gap with no reachable fix, and the author would be told nothing at
the one moment the mistake is cheap. A limit is a manual-read number like any other capability
fact, so `capabilityEvidence` takes a citation for it at `resources` (§2.6).

`physical.panelSpanMm` is **the front-panel horizontal span in normal playing orientation** —
how much room the box takes up in a row of panels sitting in front of a player. It is deliberately
not called `width`, because a spec sheet calls the long axis the width regardless of which way up
the box is played, and the two disagree.

They disagree in the seed set already. The Tracker Mini is portrait: Polyend's specifications call
170 mm its width, but that is the panel's *vertical* span as played, and its horizontal span is
130 mm. A rack rendering it at 170 mm across would be showing it on its side. So a manufacturer's
stated width is a *candidate* for this field and never automatically the answer — confirm the
orientation against a panel diagram before authoring, and prefer citing that diagram, since it is
the thing actually measured. The TR-1000 (486 mm) and the Deluge (305 mm) were both checked the
same way and do happen to agree with their spec sheets; the check is what establishes that, not
the convention.

The contrast this buys is information, not pedantry: in a row of landscape boxes a portrait one
should read as narrow and tall, because it is, and that is exactly what "realistic relative width"
was asking for. The alternative is a rack that looks entirely plausible and is wrong, which is the
failure mode hardest to notice later.

`physical.verified` is the **same `Verified` a numeric range carries** (§3.1), and it means the
same thing: a `Cite` names a document and page anybody can turn to, `false` says nobody checked.
A panel span is citable device data exactly like a parameter range — manufacturers publish the
dimensions and draw the panels. Note that `pdftotext` scrambles the columns of a specifications
table and extracts nothing at all from a dimension callout inside a drawing, so a grep over the
text dump is neither a safe reading of a table nor evidence that a manual is silent; the page has
to be rendered and read.

#### The panel drawing

`panel` is the same idea one level up: **a simplified original drawing of the front panel, as
data**. `panelRiseMm` is the vertical span in playing orientation, `verified` cites the drawing it
was read off, and `features` is a list of shapes in panel-local millimetres — `screen`, `knob`,
`button`, `grid`, `label`, `group`, and exactly one `voices` region.

Three rules make this safe to have.

**It is data, not a component.** Invariant 2 forbids a UI edit when a device is added, and a
`tr-1000-panel.tsx` would be precisely that. One renderer switches on `PanelFeature['kind']` — a
closed vocabulary that does not grow when a manifest does — and never on a device id. A test
asserts no device id appears anywhere under `components/rack/`.

**It is optional.** A manifest with no `panel` gets a generated one: name plate, jacks, voice
field. A fourth box works on day one and looks like itself the day somebody draws it. The rack
labels which is which rather than letting a plain panel read as a drawn one.

**The parts that make claims are still generated.** The jacks are the ones `clock` and `io`
declare, and the `voices` region is filled with one cell per *assignable* the resolver could have
used, lit where this guide occupies it. The authored geometry says where things sit; it never says
what this rig is doing.

`panelRiseMm` springs the `panelSpanMm` trap from the other side, and it is worth stating plainly.
For a desktop box lying flat, the surface you play is the top panel, so its vertical span is the
figure the manufacturer calls **depth** — the Deluge is 305 × 208 on the desk and its
specifications read "305 x 208 x 46". Read it off the drawing and check the aspect before
believing either number.

Manual artwork stays reference, never asset (§10). Look at the hardware-overview figure, measure
the clusters, draw our own in our own line weights. Two practical notes from doing it: the
Tracker Mini's figure carries its own dimension lines and is the easiest of the three, and the
Deluge's is **split across two pages with each page clipping it**, so the halves have to be
extracted separately and joined on a feature visible in both.

`false` is therefore reserved for a box whose figure genuinely is not published, and it renders
provisional like anything else unverified. It is never the place to park a guess. A fabricated
span would be the first plausible fiction in this codebase, and one honestly-provisional panel is
worth more than that.

Span only, and no depth or height: depth does not exist in a front-panel view and height only
matters if the rack ever stacks rows. A field nothing reads is a field nobody keeps accurate.

### 2.4 Devices that are not instruments

The Tascam Model 2400 is a device with `kind: 'mixer-recorder'` — no voices, but real I/O
that participates in routing instructions. Empress ZOIA Euroburo is `kind: 'fx-processor'`.
Model them properly rather than special-casing; a device with no voices simply contributes
no assignables and still appears in rig integration.

**Not every device has an audio output**, and `io.main: 'none'` is how one says so. This dropped
an assumption that had been true of every manifest until a Eurorack sequencer arrived: pitch,
gate, modulation and clock outputs, and nothing to plug into a mixer. `mono` would have made both
renderers print a main out that does not exist and made §10's rack draw a jack nobody can plug
into — invariant 5 forbids inventing an assignment to fill a hole, and a fictional output is the
same fault in different clothes.

`none` says there is no *main bus*, not that there is no audio anywhere: a box may declare
`individualOuts`, `audioIn` or `usbAudio` alongside it, and consumers handle that combination
rather than treating `none` as a synonym for silence. The rig block prints `no audio I/O` only
when nothing at all is declared.

**The cost is that "every device has an audio output" is no longer a fact anything may assume**,
and it was being assumed in three places rather than one. `ioText` and `mixerText` — which exist
twice, see below — interpolated `io.main` straight into prose, so `none` would have printed *one
none channel for all*. §10's `jacksFor` branched `main === 'stereo' ? [L, R] : [OUT]`, a two-way
test on a field that now has three values, so `none` fell to the else and drew the very jack this
change exists to prevent. That one is now a lookup keyed by the whole union, so the next value
added fails the build rather than falling through.

**`sequencer` is the third of these, and it is the one that had to be added rather than found.**
A Eurorack sequencer — pitch and gate tracks, modulation lanes, no sound engine and no audio
voice — has no kind in the original list that is merely a loose fit. Both candidates state
something false:

- `semi-modular` implies a **normalised audio instrument**. The Cascadia's defining property is
  that it makes a sound with nothing patched into it; a sequencer makes none however it is
  patched. The kind would also imply voices, assignables and recipes for a box with none of them.
- `groovebox` implies **self-contained sound generation**, which is precisely what such a box is
  defined by not doing.

**The cost is that the closed kind vocabulary and the picker's filter both got one wider.** `kind`
drives a user-visible filter, so every addition is a term someone has to scan past. A kind earns
its place only when the alternatives would make a manifest *say something false* — never when they
would merely fit loosely. That test is the whole reason this is a separate decision from the
device that motivated it, and the reason the list is otherwise unchanged since the first draft.

### 2.5 Seed order

1. Roland TR-1000 (fixed voices — proves the base case)
2. Polyend Tracker Mini (pool — proves §2.1 was necessary)
3. Synthstrom Deluge (pool, larger)
4. Intellijel Cascadia (semi-modular — proves `patch`, §3.3)
5. Roland MC-101
6. Tascam Model 2400 (`mixer-recorder`)
7. Empress ZOIA Euroburo (`fx-processor`)

Manuals live in `manuals/` (gitignored — copyright and size), and **the set is not complete and
not stable**. This said "manuals for all seven" and had stopped being true; a first repair
enumerated the three that were missing and one of them arrived during the same piece of work. So
no roster here: `ls manuals/` is the only answer that stays right, and a manifest naming its own
source file at the top (the Cascadia's does) is worth more than a list in a spec.

The rule that does not change is what a missing file means. **A citation to a document nobody can
currently open is not evidence, and the absence of the document is not evidence that the manifest
around it is wrong.** What was cited while the manual was present stays cited — those pages were
read — and *new* claims wait for the file rather than being inferred from the pages a manifest
already quotes. #80 is the worked example in both directions: one decision was written as
explicitly open for want of a document, and became a real decision within the same piece of work
once the file appeared — which is the whole reason the rule is about the file rather than about a
roster of which files there are.

---

### 2.6 Capability provenance

`clock`, `io`, `voices` and `features` are read off a manual exactly as a parameter range is, and
until #22 there was nowhere to record it. The TR-1000's manifest carried **nine Owner's Manual
page references for those facts in code comments**, where `npm run audit` could not see them and
neither could a device page. Two of the nine were wrong, and nothing was in a position to notice:
the clock comment cited p.33 for "sync settings" and p.33 is the backup procedure — p.30 is the
synchronization chapter and p.31 carries the `Tempo Sync` setting.

A device therefore declares an optional map, keyed by field path:

```ts
type UndocumentedFact   = { kind: 'unknown';       reason: string }
type UnreadFact         = { kind: 'unread';        reason: string }
type CitedAgainstFact   = { kind: 'cited-against'; reason: string; cite: Cite }
type CapabilityEvidence = Verified | UndocumentedFact | UnreadFact | CitedAgainstFact

// on the Device
capabilityEvidence?: Record<string, CapabilityEvidence>
```

```ts
capabilityEvidence: {
  'clock.canSendClock':    owner(30),   // "Synchronizing with a MIDI device"
  'clock.transport':       owner(12),   // the rear-panel connector tables
  'io.individualOuts':     owner(12),
  voices:                  owner(14),   // "each have 10 tracks (BD, SD, LT, HT, ...)"
  'features.perStep':      owner('17-18'),
  'features.lfo':          { kind: 'unknown', reason: 'p.71 gives DEST 1-3 as assignment slots…' },
  'jacks[MIDI IN]':        owner(12),
  'clock.sourceSetup[usb]': cite(54),
}

// The other two states, from the boxes that needed them (#120):
'features.sidechain.internal': { kind: 'unread', reason: 'the ZOIA module index is not in manuals/…' },
'clock.preferredSource':       { kind: 'cited-against', cite: cite(7),
                                 reason: 'p.7 calls it a stand-alone instrument…' },
```

**The paths are a closed vocabulary.** The scalar facts are enumerated in `CAPABILITY_FACTS`; the
two keyed families — `jacks[<id>]` and `clock.sourceSetup[<transport>]` — are checked against the
collections they index. An unrecognised path fails the build (§9). A citation on `jacks[MIDI 1N]`
reads exactly like diligence and cites nothing at all, and a free-text key set makes that silent —
the same class of mistake as a patch entry naming a jack the device does not declare, which §3.3
has refused since it existed. Keyed by id and transport, never by index: an array position is an
authoring accident, and a citation that silently re-points at the neighbouring socket is precisely
what this exists to prevent.

**Silence is the default and is not a debt.** Invariant 4 is scoped to parameter values and #22
deliberately did not widen it: capability facts are ten or fifteen per box rather than eighty-five,
and a wrong `individualOuts` produces one obviously bad routing line where a wrong `DECAY` hides
among eighty-four plausible siblings. So an author cites what they checked, and the audit counts
the claims that were actually made. A denominator of "every fact every device could cite" would be
a debt this project never took on and would make fourteen honest manifests look delinquent.

**Two facts are required, and they are the two that were fields.** Every declared jack (#103) and
every declared clock setup (#104) has an entry, checked in `DeviceSchema` because that is where the
map is in scope. Both are rendered at the machine — a reader patches the one and dials the other —
and neither may go uncited. The check moved from the type to the schema; the discipline did not
change.

**One fact takes two kinds of reading and no third: `factoryPatches`**
([#592](https://github.com/miclip/patchscore/issues/592),
[#617](https://github.com/miclip/patchscore/issues/617)). `Device.factoryPatches` is the list of
presets a box is known to ship, each `{ name, bank?, slot? }` as the box prints it, where `bank`
is never a slot number, and its evidence is one entry at `factoryPatches` for the whole list. `DeviceSchema`
requires that entry behind a list, refuses one with no list behind it, refuses `false` as `middleC`
does, and accepts `manual` or `observed` there, because each proves something the other does not:
a page proves the maker ships the name, and a unit proves this unit has it, with the firmware in
the source string. Neither ranks above the other. `maker` is refused until a maker page in this
library names a patch. The two readings differ in how wide a list they support. The Korg minilogue
xd's Owner's Manual prints all 200 of its programs on pp.61-64, so a list off that page can be the
whole page. The Muse's manual counts 224 on p.12 and names none, so its list is what somebody read
off the screen: the twelve its riffs are named after and no more. The list is nonempty and its
`(name, bank)` keys are unique, so a declaration is always a claim and a box ships each patch once.
The slot-number ban holds for a printed list too: Korg's `No` column is a slot, and a maker printing
it in a table does not make it stable across firmware or across an owner who has reordered a bank;
`bank` on that box carries the manual's `Category`. **The ban is on identity, and it does not ban
saying where a patch sat** ([#629](https://github.com/miclip/patchscore/issues/629)). `bank` is
half of `shippedPatchKey`, what `patchUses` matches on, and an identity that moves when somebody
reorders a bank is not one. Where a patch *was* when somebody looked is a different claim, one
that can go stale without breaking anything provided nothing keys on it, and `slot` carries it:
optional free text in the box's own words (`9.11`, `Bank 9, Preset 11`), free for `bank`'s reason,
since one box navigates by bank and preset and another by one program number and a structured
field would be a fifth vocabulary (invariant 3). Nothing keys on it: `shippedPatchKey` ignores it,
so two entries differing only by address are one patch declared twice; the slug a figure page is
addressed by (§3.7) is the name's alone; `patchUses` and a riff's `reference` match without it. It
carries no evidence of its own, because it rides the reading the list already cites: it is declared
only where somebody navigated to that address on a unit and found the name there, so it is
`observed` by construction, and a device may carry it on some entries and not others. A printed
slot column is not that reading. The minilogue xd's `No` says the maker shipped the program in
that position, not that it is there now, and nobody has read one off a unit, so that box carries
none. It carries no description, because what a patch
sounds like is a claim a name cannot verify. It exists because two facts were sharing one field:
`Recipe.factoryPatch` (§3) says a recipe's settings *reach* a shipped sound, which is a judgement
#563 rightly declined for seven Muse patches, and the decline threw away the fact that the box
*ships* them. **It reaches a reader on the device page and nowhere else**
([#593](https://github.com/miclip/patchscore/issues/593)): a preset belongs to exactly one box
and a riff is rig-agnostic by design, so a box listing its own patches is a device page
describing itself. What each patch is *for* is the judgement this list refuses, and it has its
own field beside it, `Device.patchUses`, keyed to the same `(name, bank)`, refused by
`DeviceSchema` where it names a patch the box does not declare or names one twice, and free to
cover a subset (#617) — §3.7 has the surface, the join, and what the page does with a patch no use
covers. `Recipe.factoryPatch` and `Riff.patchAffinities` are unchanged by it; the recipe field
stays `observed` only, since every pairing so far came off a unit and it is widened when one comes
off a page.

**One fact is read by a riff, and it is refused uncited for that reason: `features.arpeggiator`**
([#645](https://github.com/miclip/patchscore/issues/645)). A box declares it `true` or not at
all, and cites it at `ARPEGGIATOR_FACT` in the two directions `content`, `noteDuration` and
`patternEntry` already take: a declaration with no citation is refused, and a citation with no
declaration is a reading supporting no claim, which is `cited-against`. What makes it load-bearing
where `features.lfo` is not is `Riff.arpeggiatedHold` (§5A.2, §12.4): a riff holding a chord for
the arpeggiator to sound one note at a time is exempt from the polyphony its hold would otherwise
need, and the exemption rests entirely on the box saying it has one. A declaration on nobody's
reading would let a figure off the check on nobody's reading. The Subsequent 37 cites p.40, where
the arpeggiator is filed under `ARPEGGIATOR (PRESET EDIT 1.1)` — part of the preset, so a preset
can *be* an arp patch — and where the same page has it sounding C-E-G one note at a time. The
panel section (p.15) and the PATTERN knob (p.16) are the reader's pages; the preset-edit page is
where the claim has to hold.

**One fact says how to start what phase 5 had a reader enter: `patternPlayback`.** A correctly
programmed sequence can still be silent. With `SYNC` lit, the Subsequent 37 will not play its
pattern until MIDI clock arrives, unless it is in `TAP TEMPO` mode (p.15's warning makes that one
exception), and no step and no parameter of the part says so.

```ts
patternPlayback?: {
  // how the box's own pattern starts when it syncs to a clock source
  synced?: string | Record<ClockTransport, string>
  // how it starts when the box runs on its own clock
  free?: string
}
```

It is modelled on `partAddressing` (§3.1/#653) and differs in one respect. That field's two routes
print together, because the guide cannot know what plays the parts. Here the clock plan (§7.4)
settles which of the two situations the box is in, so the fields are kept apart for one to be
chosen. At least one is required, and a box that documents only one declares only that one: the
other is a gap, and the line for the wrong situation does not fill it (invariant 5). Each is one
plain sentence in the box's own control names, with no markup and no full stop, under the same
schema rules as a `partAddressing` route.

**`synced` is one sentence, or a map with one per transport.** One sentence is right where starting
is the same act whatever the clock arrives over. Where it is not, as on a box that starts on a MIDI
start message and needs its own PLAY pressed when pulses drive it, the entries are keyed by the
transport names `clock.sourceSetup` uses, never by index. A map has at least one entry, and every
key is a transport the box can receive clock over, the mirror of `sourceSetup` naming one it can
send over. A transport with no entry prints nothing and never borrows another's line.

It is cited at the closed path `patternPlayback`, and one citation covers the whole declaration.
`clock.sourceSetup` cites each transport at its own path because each setup is its own fact; here
`free` and every `synced` entry answer one question, so the source string names all the pages. The
check runs in both directions: a declaration with no citation is refused, and so is a citation with
no declaration. `false` is refused as it is at
`middleC`. So is a declaration beside `patternEntry: external`, since a box that holds no pattern
has none to start. Absence is the ordinary case, and a reading that settled nothing is recorded at
the path as `unknown`, `unread` or `cited-against`.

#### The three states past `Verified`

`Verified` has two and neither is "somebody went and looked". `false` is *authored, nothing checked
against* — nobody opened the book. What follows is what happens once somebody does, and it is three
states rather than one because #120 caught one word doing three jobs: eight of the first nine real
entries were `unknown` and they did not mean the same thing.

- **`unknown` — read, and the document does not say.** Finished work: it does not need doing again,
  and it is the strongest evidence there is that the box's own documentation is silent. Collapsing
  it into `false` loses the distinction in the direction that costs most, because the unchecked pile
  is the one an author works through.
- **`unread` — the document could not be read.** Unfinished, and not the same unfinished work as
  `false`: nobody has to open the book, somebody has to *find* it. Thirteen manuals are absent from
  `manuals/` and three of those have no automatable URL at all (#119), so for a new box this is the
  normal state rather than the exception, and it is the one state on this list nobody can clear by
  reading harder. It arrived with its own incident — during #118 an `unknown` was written whose
  reason was "the manual is not in `manuals/`", by an author citing that manual's p.110 in the same
  file. Written as `unknown`, a missing document renders as finished research, which is the failure
  `unknown` exists to prevent one level up.
- **`cited-against` — read, and it answers no.** The document does not fail to answer the question;
  it answers it in the other direction. That is a positive finding and the only one of the three
  with a page to cite, so it is the only one carrying a `Cite`. Where that citation goes is the
  point: `capabilityEvidence` is keyed by field path and the field it describes is deliberately
  *absent*, so a reasoned non-claim had no provenance slot at all and its pages lived in prose
  comments — the page-numbers-in-comments that §2.6 exists to end.

`reason` is required on all three, so no state can be a shrug — "the manual never says what KNOB
ASSIGN can target" is a finding; a bare state is giving up in a field that reads like diligence.

The TR-1000's `features.lfo` is the case. The MOD block is documented well enough to author a
recipe from, and `LfoSpec`'s `{ count, syncable, destinations[] }` still cannot hold it: `DEST 1-3`
is three assignment slots for one LFO rather than three LFOs, and `TARGET`'s Value column is
literally `-`. `features.*` paths are accepted whether or not the feature is declared, which is the
point rather than a hole in the checking — evidence *about an absence* is what invariant 5 asks
for.

No state borrows another's words, and the place they are still told apart in words is the
**device page** — `capabilitySentence` counts each state and `capabilityGaps` names the field
paths in the unsettled ones. Since #410 it also carries what those facts *say*: the path stays
visible and the `reason`, a `partly` fact's `proven` and `open`, and the page behind a
`cited-against` open behind a `<details>`.
`npm run audit` splits the same total across two lines, `caps` for the three states with a document
behind them and `gaps` for the three without (§9), and `undocumented` stays out of `unchecked`
because reporting finished research as a backlog invites somebody to do it twice.

**The guide names no state.** For three commits it did — every capability fact ended in `manual`,
`unchecked`, `undocumented`, `unread` or `cited-against`, which was §8's mark-the-exception rule
applied one level up: a parameter goes unmarked when provisional because nine values in ten are,
while a rig prints a handful of capability facts and nearly all of them are cited, so the quiet
states looked like the exceptions worth a word. §8 dropped every mark and every citation, and this
went with them.

**What that costs is not symmetric across the states, and where it bites, the prose carries the
finding instead.** Four notices already say their state outright and so lose nothing but a page:
`contentText` and `unsettledText` split four ways and open *Not established — the manual was read
and does not say* (or the `unread` or `cited-against` wording); `controlPositionText` reports the
reading it made rather than a result about the document; `noteDurationText` says when how a box
ends a note is not established here. `middleCText` (§4.1/#571) is the one that prints nothing for
its unsettled state, on purpose: the fact is true of every note on the page rather than of a
line, and thirty-odd blocks each confessing the same gap is not honesty a reader can act on.
`partAddressing` (§3.1/#653) prints nothing for its unsettled state for the same reason, and
nothing for a box carrying one part besides, because there the default is already right. Two lines are not like that — a clock jack note and a
clock-source setup path (§7.4) were bare device assertions whose only qualifier was the mark — and
those now read the same whether a manual was read, was not read, or was read and is silent. That
is a real loss of the honesty invariant 5 asks for, it is recorded here rather than argued away,
and the repair when it comes belongs in the **prose of those two lines**, not in a restored badge.

**Where the `reason` reaches a reader is the device page** (#410), and for two commits it was
nowhere. It is required on all three unsettled states, it is in the manifest, and `npm run audit`
counts the states it hangs off — but the guide printed it, §8 dropped it with every other mark,
and the device page printed paths grouped by state without it (see #121 below). Nor did any
surface print the *page* a `cited-against` fact rests on. Both land on the device page now,
because that is where a reader is sitting down to ask, and both are **progressive**: the path is
the visible summary, the prose is behind it. #35's objection was never to the reason — it was to
four paragraphs stacked under a heading, and an expander answers it without leaving the finding
unsaid. A fact the manifest is silent about — `false`, nobody checked — renders as its bare path
and not as an expander, because one opening onto an empty body tells a reader they missed
something.

#### What was rejected

**One `verified` on `Device`**, meaning "the structural facts were checked against this document"
(#22's own first suggestion, and the cheapest). One field, no migration, and false in practice the
moment it is written: the TR-1000's transports come off p.30, its jack list off p.12, its tracks off
p.14 and its per-step gestures off pp.17-18. A single citation names one of those four and implies
the other three — the recipe-level `verified` mistake of §3.1 with a wider blast radius.

**Per-field `Verified`** on `clock`, `io`, `voices` and `features`. The most precise shape, and it
roughly doubles the device schema surface for facts that almost never change. Worse, it makes every
device answer for every field: `io.usbAudio` on a Eurorack module would need a slot filled in with
`false` on fourteen manifests to say nothing at all. The map buys the same per-fact precision for
one optional field, and lets silence stay silent.

**`physical` and `panel` are deliberately not in the map.** Both already carry a required
`verified` of their own (§10), because both are *drawn* rather than merely stated and neither is
optional for the rack; moving them here would make a required claim optional.
`comfortableVoices` is out for the opposite reason: it is a musical judgement about a box (§12.4),
no page states it, and a slot to cite it in is an invitation to cite p.14 — which says ten, where
the field says eight.

**`clock.preferredSource` is in, and it is a judgement too**, so the rule is not "judgements stay
out" — the question is whether a page can be asked. Nothing prints "this box is comfortable at
eight voices". A manual does say what a box is *for*: Metropolix's opens by calling it a musical
sequencer, and that sentence is the whole basis of one of the library's two `preferredSource: true`
claims (§7.4). The other is the Tracker Mini's, cited to the sentence calling it "a perfect fit for
the centre piece of a setup" — and the two pages that *look* like that evidence and are not are
recorded in the manifest beside it, which is the map earning its keep. The states past `Verified`
are the half that was missing, and they are worth more here than the
citation — the Model 2400 held the claim for two commits on a manual proving the desk can
generate clock and cannot receive it, a capability rather than a job, and when the claim came out
there was nowhere to say the manual had been read and had not answered. That is finished work,
and it read as silence. The path is accepted whether or not the field is declared, exactly as
`features.*` is and for the same reason: omitting `preferredSource` is what most manifests do,
and it is the omission that wants accounting for. **A `canSendClock` page is not evidence here** —
it proves the capability, and this field exists precisely because a capability is not a job.

**The limit #80 found here is what #120 repaired.** `unknown` was defined as "the document was read
and does not state the fact", and the library used it for two findings that are not the same: the
Deluge's guidebook never says what the box is for, while the Cascadia's says plainly what it is for
and it is not this. The stronger result was recorded in the weaker state, because the obvious
alternative was worse — a plain `Cite` on this path reads as evidence *for* a field that is absent,
and would make a non-claim count and render identically to a claim. `cited-against` is that
citation hung off its own state instead, so the page is visible and the count stays apart. The
worry about inventing a state for a single device stands and was answered by waiting: two states
arrived together, both from real data, and the second one — `unread` — is the normal state of every
box whose manual nobody here can open.

**What a reader sees of all this** (#121). Storing evidence and auditing it is not the same as
showing it, and the gap between the two was wide enough to be worth a rule.

- **The device page names the facts, not only the count.** Its `Provenance` section reported
  *how many* facts were unchecked, unstated, unread or cited against, and never *which* — so a
  reader learned that three facts on this box are unstated and could not tell whether one of them
  is the clock topology they are about to rely on. The paths are printed verbatim
  (`clock.preferredSource`), grouped by state, in the manifest's own vocabulary: a friendlier
  rewrite would be the page inventing a second name for a field that already has one. The
  *reasons* were kept off this page — each is a paragraph, and four stacked is #35's failure moved
  to a new surface — because the guide printed them once, where the fact was being acted on. **The
  guide stopped printing them**, so that argument lost its other half and for two commits the
  reason reached no rendered surface at all. #410 landed it here, as progressive disclosure rather
  than as a wall: #35's objection was to four paragraphs stacked, not to the finding, and an
  expander answers it. `cited-against`'s page and a `partly` fact's two halves land the same
  way — `proven` and `open` stay two fields and are labelled separately, because folding either
  into a sentence is the prose workaround #236 replaced.
- **The states are drawn apart, on the device page.** #120 added `unread` and `cited-against` and
  deliberately left them wearing `undocumented`'s ink, because inventing an identity for them
  there would have been a rendering decision made by a type error. They have their own now, and
  they have it in the one place a state is still spoken: the guide's five `.prov-*` badges went
  with §8's marks, and `capabilitySentence` on the device page is what keeps the five apart —
  `cited-against` named as the document answering no, `unread` as the missing *file* nobody here
  can open. It says how many are in each state and, with `capabilityGaps` beneath it, which fields
  — not what any of them says.
- **The counted states are all spoken.** The page's capability sentence counted five states and
  named three, so a box with three `unread` facts reported "0 of 5 cited" and accounted for two of
  the five. A report whose numbers do not add up is worse than no report.

**`content` is the first field whose *absence* is a rendered state** (#111). §3's `sourceAudio`
answers "what audio does this recipe play" in prose, which is right for a box whose content is
genuinely the reader's and wrong for one that ships a named library — and nothing in the model
decided which case a box was in, so a recipe on a box nobody here owns asserted *bring your own*
on no evidence. That is #101's own failure mode one level up, except the hole is in **our
knowledge** rather than in the rig, and it is the default for every device the #57 backlog adds.

```ts
content?:
  | { kind: 'enumerable'; library: string }    // 'the GEN generator list' — a printed list
  | { kind: 'shipped-library'; library: string; location: string; reason: string }
  | { kind: 'user-supplied' }                  // the box ships nothing usable for these parts
```

- **enumerable** is the TR-1000's `GEN` shape one level out: a document **prints the names**, the
  list is the legality claim and carries the page, and the choice within it is taste and stays
  uncited (§3.2). `library` names the list so a guide can point at it once per device rather than
  describe it once per part. A recipe on such a box **may not carry `sourceAudio`** — see the
  guard below.
- **shipped-library** is the box arriving with factory content that **no document enumerates**. A
  page establishes the content and says where it lives; no page anywhere prints the filenames.
  `library` is what a reader recognises, `location` is where they go on the box, and `reason` says
  why a recipe here still describes its audio in prose. All five sampling devices are this.
- **user-supplied** is a positive claim and no device in the library has earned it:
  `DeviceSchema` requires a `manual` or `observed` citation at `content`, and establishing that a
  box ships *nothing* usable means proving an absence. Declaring any of the three on `false`,
  `unknown`, `unread` or `cited-against` fails the build — those four support an *absence* — and so
  does a citation at `content` with no declaration behind it, which is the Cascadia's lesson in the
  other direction.
- **unknown is not a fourth `kind`, because it is a reading rather than a declaration.** It lives
  in `capabilityEvidence` at `content` as one of #120's three reasoned states — which is why #111
  waited on #22 rather than inventing a second provenance mechanism beside it. **The three are
  not interchangeable here and the first passes got each of them wrong in turn**, so the bar for
  each is worth stating:
  - `unknown` — the documents were opened and the reading ran out.
  - `unread` — a **specific named document** needed to answer cannot be opened. "Documented
    somewhere outside this book" names no document and is not this state; it is a reading that
    stopped.
  - `cited-against` — the document answers **no** to the claim the field would make, as the
    Cascadia's does about leading a rig. A manual saying the box ships fifty factory packs answers
    *yes*; that is a `shipped-library` declaration, not this and not `unknown`.

  None of the three is a place to put a box whose library is established. A finished reading that
  found a library belongs in the declaration, and the three states are for what is left over.

**`enumerable` and `shipped-library` promise different things, and `DeviceSchema` keeps them
apart.** A declaration of `enumerable` beside any recipe carrying `sourceAudio` fails the build,
reported at the recipe: prose describing audio is exactly what referencing an entry replaces, so a
box doing both is a shipped library wearing the wrong name. This is not a hypothetical rule. All
five sampling devices were declared `enumerable` for four commits while every recipe on them
described its audio in prose — the declaration promising a reader entries they could look up, the
parts below handing them a description — and nothing caught it, because both halves are
individually well-formed. The pair is checkable and nothing else is. `shipped-library` deliberately
carries no such rule: no document lists its entries, so prose is the only honest thing a recipe
there can say, and `reason` is where the manifest says so to the reader.

**A box a recipe loads audio onto cannot stay silent, and that requirement is the whole of #111.**
Representing unknown as the *absence* of a field left the state sayable but not required, so a
manifest could still reach a reader with a `sourceAudio.need` and nothing behind it — which is the
confident *bring your own* on no evidence that the field was added to end. So `DeviceSchema`
demands an entry at `content` from any device with a `sourceAudio` recipe, and refuses `false`
there: `false` is a real state everywhere else, where the field beside it is a claim somebody made,
but an entry here exists only to say something about a declaration that is absent, and one with no
reason is §2.6's shrug wearing a field name. Every unknown in the library therefore carries a
reason somebody wrote — a requirement on the **manifest**, which is where it is now enforced and
counted; §2.6 records that no rendered surface currently prints it. Silence stays available, and is the ordinary case, for a box whose voices
generate their own sound: it was never asked, so it owes nothing.

The schema asks of the device's **authored** recipes, because a schema cannot see a guide; the
renderer asks the narrower question about the parts a reader was actually given. So an unused
sample recipe obliges the manifest and still prints nothing on a page that did not assign it.

`contentNotice(device, recipes)` decides which state a guide is looking at, once, for both
renderers (#33 — the decision is shared, the sentences are each renderer's own), and §8 phase 6
prints it **once per device, above that device's parts**. The unsettled state prints one sentence
per *finding* rather than one over all of them: "nobody here has checked" is true of an uncited
fixture and a lie about a box somebody read and could not finish reading. Its one silence is a device
no assigned part loads anything onto, and that silence does not depend on the manifest: a box that declares a
whole library still says nothing in a guide that asked nothing of it. The unknown sentence sits on
the box rather than on the part because `Source — <need>` is true — it says what the part needs —
and what was never true is what a reader inferred from it in the silence above.

**What the pass over the library found.** Five devices author `sourceAudio` recipes; all five ship
a library nobody has listed, and all five declare `shipped-library`:

| device | library | where a reader looks | what was read |
|---|---|---|---|
| Digitakt II | a wide array of factory samples | the write-protected FACTORY directory on the +Drive | p.70 §13.6 — the +Drive opens on FACTORY and INCOMING, "a wide array of factory samples are available in the write protected FACTORY directory"; p.84, they cannot be erased |
| Tracker Mini | 50 factory genre-based sample packs | `/Samples/FactoryPacks` on the microSD card | p.34's microSD card structure — "Tracker Mini comes with 50 factory genre-based packs installed onto the microSD card" |
| MC-101 | preset tones and drum kits, and the SD card's audio data | the Sound Browser, and WAVE FILE for a sample on the card | Owner's p.7 — the included card "contains various data (settings, sounds, samples, etc.)"; p.8's overview draws Preset Drum Kit/Tone beside SD Card Audio Data; Reference p.20's Sound Browser |
| TR-8S | preset samples supplied in the box | the SAMPLE screen, preset entries marked `P` | Reference p.38's screen legend — "P Preset: Samples originally in the TR-8S", example `Prog.Trance Bass`; p.39, preset samples cannot be deleted |
| Deluge | a factory library on the supplied SD card | `SAMPLES/ARTISTS` and `SAMPLES/DRUMS` | printed p.12 §2.1 Factory Library — "supplied with a formatted SD card loaded with the factory library"; the File Structure drawing annotates both folders as supplied samples, against `CLIPS`, `RECORD` and `RESAMPLE` marked user files or initially empty |

**A shipped library is neither `unknown` nor `enumerable`, and this pass made both mistakes** —
first `unread`, then `unknown`, then `enumerable`, each of which looked like diligence. The reading
did not run out on any of the five: it answered, and a reader can open and browse what it found.
What no *document* does is print the filenames, which is a limit on the manual rather than on what
is established about the box — and promising a list to compensate is the same error facing the
other way.

**So the guide must never print "Not established" over a box with a library, and must never print
the printed-list sentence over one either.** Both are asserted as the rendered strings in both
renderers rather than only as states — a state test would pass against a renderer printing the
wrong sentence, and the sentence is the whole of what a reader standing at the machine gets.
`test/device-content.test.ts` runs it against the **real manifests**, because a fixture cannot
catch a device folder regressing to the careful-looking answer.

The set of boxes it checks is **derived from the manifests, not hand-listed**: a literal list covers
the devices somebody remembered, and it is the wrong list the moment a sixth box declares a library.
A device can declare one without authoring a single `sourceAudio` recipe, so the source-audio
enumeration would not catch it either. The declarations expected today are asserted separately, so a
new one is loud in review rather than silently absorbed, and the render assertions run over the
subset whose parts actually load audio, since a box whose recipes never reach its library correctly
prints nothing.

A negative like that needs a control, or it would pass just as well against a renderer that had
lost the sentence entirely — and **the control is a fixture, deliberately, not a real device.**
Pointing it at the Deluge, the last box still unknown, made it a test that fails the day somebody
*settles* the Deluge: a control that punishes the work it is watching, which is how a test stops
being read. What is controlled for is a property of the renderer, so it is asserted against a
manifest the test file owns and holds in that state on purpose.

`library` is therefore named as a reader finds it **on the box** — a directory, a folder and a
count, a browser, a screen icon — and `location` is the place they go, which is the half no
`Source` line could ever carry. The `enumerable` branch of both renderers is unreachable for a
valid manifest today: the notice prints only where an assigned part loads audio, and that is
exactly what an enumerable box may not have, so the TR-1000's `GEN` list is named by each recipe's
own cited enum instead. The branch stays because the state is real in the model.

**One device declares `enumerable`: the TR-1000**, whose Preset GEN/INST List prints every
generator name and whose 25 `GEN` option sets cite the page they come off — 24 to GEN list p.1
and `METALLIC_GENS` to Reference p.62. The declaration is not ink: the notice stays silent
because no recipe there loads audio, and that silence is correct for a box whose every voice
generates its own sound. What it buys is the audit fact (the library stops counting this box
among those nobody asked) and the schema guard, which closes a `sourceAudio` recipe there to
every future recipe unless the content kind is deliberately changed.

**The library still has no `user-supplied` device**, which is itself a finding: #111 named the
Tracker Mini as the one genuinely user-supplied box, and it ships fifty packs.

**Four of these five facts live where `pdftotext` cannot reach them**, which is why CLAUDE.md's
rendering rule is load-bearing rather than fussy. #111 concluded the Mini was user-supplied from
that manual, having found every `.wav` in it to be an export filename and "Sample packs located in
sub-folders" to be about organising your own content — and the FactoryPacks annotation sits one
line below that sentence, inside the drawing. The TR-8S is the same trap: its sample chapter reads
as being about the reader's own files end to end, and the sentence that says otherwise is a legend
beside a screen shot. The MC-101's p.8 is a third diagram, and the Deluge's p.12 file structure is
a fourth — the folder names extract, the annotations that give them meaning do not, and this box
stayed `unknown` on a search of a guidebook that answers on that page. Every page named above was
rendered and read.

### 2.7 How a box expresses note duration

A second device fact in the same shape, and it exists because §8's Hook phase had none. `hookLines`
consulted `recipe.realisation` and whether the part was stacked — both properties of the **recipe**
— and asked nothing about the **device**, because the model had nothing to ask. #142 reported that
absence three times over without naming it once:

- `len 128` collided with the Tracker Mini's cited `LENGTH 640 ms` in phase 6, for the same part.
  The one that looked like a parameter was not, and the one that was measured something else.
- `len` described a field the Tracker Mini does not have. Its pattern rows are note, instrument,
  volume and two FX slots; a note runs until the next note on the track. What the guide printed as
  an instruction was a consequence of where the *next* note sat.
- `len 128` is eight bars, printed as arithmetic for somebody standing at a rack with their hands
  busy — while the same line already converted the *position* into bars.

So `Device.noteDuration` says how the box in front of the reader ends a note, cited at
`noteDuration` in `capabilityEvidence` like every other capability fact (§2.6). Five kinds:

| kind | the gesture | in the library |
|---|---|---|
| `per-note-value` | a length carried on each note — `control` names what sets it, `unit` only where a manual states one | Digitakt II `LEN`, MC-101 `LEN`, Mother-32 and Crave `GATE LENGTH`, the minilogue xd `GATE TIME` in percent, the Deluge's start pad + end pad |
| `tied-steps` | one step per note; `control` is the tie that joins it to the next | Grandmother, Matriarch, Subsequent 37 — all `TIE` |
| `until-next` | no length field; the next note ends this one, or `noteOff` does | Tracker Mini, `OFF` |
| `gate` | a gate held from somewhere that is not the pattern | Cascadia |
| `trigger` | a step fires the sound and its own envelope is the length | TR-1000, TR-8S, DFAM |

**The fifth state is the absence of the field**, exactly as `content` does it and for the same
reason: a claim of not-knowing is still a field somebody has to remember to write. The *reason*
lives in `capabilityEvidence` as one of #120's three reasoned states. The minilogue xd was the
worked example of `unread` here, because its manual was not in `manuals/` when this was written;
the manual is there now, pp.27, 31 and 41 answer with a per-step `GATE TIME` in percent, and the
entry is a citation (#618). An `unread` reason names a document, and a document that arrives
turns the reason false — which is the check that caught this one.

**A box a guide can ask to play something has to have been asked.** `DeviceSchema` demands an entry
from any device with a recipe, and refuses `false` there — the `sourceAudio` rule of §2.6 in another
key. *Any* recipe is the trigger rather than a tonal one: a schema cannot see a guide, so it cannot
know which parts get hooks, and #100 found that `texture` and `bass-mid` both carry one while
neither is `tonal`. A box with no recipes carries no part and owes nothing, which is the mixers and
the ZOIA.

`noteDurationNotice(device)` decides the state once for both renderers (#33), and
`printsNoteDuration` answers the one question they both ask of it: **does a duration printed beside
a note tell this reader to do anything?** It does under `per-note-value`, `tied-steps` and `gate` —
and under the unsettled state too, which looks wrong and is not: a duration is a musical fact about
the hook (§4.1), true whatever plays it, and withholding it over a gap in *our* knowledge would drop
authored content. What is withheld there is the claim about the box. It does not under `until-next`
or `trigger`, where a number would be a value to enter into a field that does not exist.

Under that sentence, and only where the recipe has said so, sits the sound's own: `sustainNotice`
(§3/#506) prints that the longest hold in the hook is one this sound's amplitude stage will not carry
out. The box's fact first, then the sound's, then the rows both govern.

`until-next` renders the same fact as the gesture instead: a note whose sustain ends before the next
note starts gets a note-off row at the step it ends on, **interleaved with the notes in the order
they are typed in**, because on a tracker a note-off is entered exactly the way a note is. A note
running to or past the end of the pattern gets none — there is no step to put it on, and the
pattern ending is what stops it. Drone Study on a Tracker Mini therefore reads as three notes at
steps 1, 129 and 193 and nothing between them, which is the instruction, where before it read as a
description of a score.

**`HookNote.len` is sustain**, in sixteenth steps from the note's own step, and §4.1 says so.
It is not distance-to-the-next-note and not a gate percentage; the three would each imply a
different rendering, and the field being undefined is plausibly how all of this accumulated on it.

**The unit decomposes and never divides.** `128 steps (8 bars)`, `24 steps (1 bar 8 steps)`,
`6 steps` — steps first because that is the number a step field takes and the unit the position on
the same line is counted in, bars in brackets because past about a bar a step count stops meaning
anything. Under a bar there is no gloss at all. No length becomes `0.375 bars`.

The word is **`sounds for`**, not `len`. The collision #142 reported is not hypothetical: `LENGTH`,
`HOLD` and `SUSTAIN` are all cited parameter names in the library today, so the hook may borrow
none of them.

---

## 3. Layer 2 — Recipes

Authored parameter sets keyed on `(role, character)`, living inside the owning device.

```ts
{
  id: 'tr1000-kick-hard',
  role: 'kick',
  character: 'hard',
  voice: 'bd',                 // matches poolId ?? voiceId
  title: 'Short, hard, forward kick',
  realisation: 'polyphonic-voice',  // §12.4. Omitted means this. See below.
  consumes: [{ resource: 'synth-slot' }],  // §2.3/#25. What loading this patch spends of a
                                           // device-global budget. Omitted means nothing, which
                                           // is nearly every recipe on nearly every box.
  params: [ /* AuthoredParam[], §3.1 */ ],
  patch: [ /* §3.3, semi-modular only */ ],

  // Step *placement* is template-owned (§4.3). A recipe only says what this device does to the
  // steps it is handed, addressed by slot rather than by absolute index.
  articulation: [
    { slot: 'accent',   set: { velocity: 110 } },
    // Like a param and like a patch entry, an articulation may carry its own citation.
    { slot: 'last-hit', set: { cycle: 2 }, hint: 'apply-cycle', verified: { /* Cite */ } },
  ],
  routing: 'Keep out of the analog FX path so the panel FILTER acts only on LT',

  // §3.7/#496. The half of the routing line that is about the *box* rather than this sound,
  // split out so a surface laying every recipe open can say it once. `recipeRouting` composes
  // the two back into one string for §8, so splitting a folder moves no rendered byte.
  routingPreamble: 'Plays its own 8-step analog sequencer. Clock it at ADV / CLOCK',
  // `routingJoin` is omitted here, so the two compose as `<preamble>. <routing>` — the tail is
  // its own sentence, which is what it reads as. `routingJoin: 'clause'` attaches it with a
  // comma instead, for a tail that finishes the preamble's sentence rather than starting one:
  // the Matriarch's `…or over MIDI IN, VOICE MODE 1 so all four oscillators sound one note`.
  // It is authored because it is prose — a comma in front of `Keep out of the analog FX path`
  // above would be a splice, and nothing can tell that from either half alone.

  // Default citation only. It is *inherited* by any param, patch entry or articulation entry
  // that does not carry its own `verified` (§3.1) — and all three of those really do carry one;
  // the two entry kinds did not until #49, which made this sentence false of two of the three
  // things it names. It is not itself a provenance state: the recipe is not the thing rendered,
  // individual values are. `false` here means everything that does not override it is
  // provisional.
  verified: { kind: 'manual', source: 'TR-1000 manual p.42' },
}
```

**Authoring rules**

- Actual values only. "Short decay" is not acceptable — `DECAY 38` is.
- Every value verifiable against the device manual, or against the hardware. A citation names
  which: `{ kind: 'manual', source: 'TR-1000 Reference Manual p.42' }` for a document,
  `{ kind: 'observed', source: 'TR-1000 unit, firmware 1.11' }` for a reading taken off the
  instrument (§3.1). An observation is a real citation, not a hedge — but it must never be
  written as `manual`.
- If unsure, `verified: false` — on the single param if only that one is a guess, on the recipe
  if none of it is checked — and the UI surfaces those values as provisional. A range you could
  not find in the manual and did not check on the unit gets
  `range: { min, max, verified: false }`, which is a different and quieter debt: it does not make
  the point provisional, it just makes that param deaf to mood (§3.2).
- One recipe per `(role, character, voice, realisation)`, where `voice` is the recipe's target —
  the `poolId ?? voiceId` the lookup keys on (§2.2) — and `realisation` is the effective one, so
  an omitted field counts as `polyphonic-voice`. The key was written `(role, character, device)`
  before any device had two pools, and it did not match the lookup: it rejected authoring
  `tom + dark` for both LT and MT, and rejected a tonal recipe appearing on each pool of a
  two-pool device. `realisation` joined it later, for a different reason: two recipes can
  describe the *same* sound on the same voice and still be two different jobs — a triad played
  on a polyphonic voice and the same triad loaded as one sample — and the three-key form forced
  a device to give one of them a character it did not have in order to exist at all. That is an
  invented value, which is the thing §3.1 exists to refuse. The pair is unambiguous: at a given
  note count and voice polyphony either only one of them is usable, or §7.1's realisation
  ranking decides on a stated principle rather than on which id sorts first. Two recipes
  agreeing on all four keys are the same recipe written twice and are still refused. Roughly
  15–20 recipes covers a device well.
- `realisation` says how this recipe makes the notes the request asked for (§12.4), and it is
  the recipe's business rather than the device's: `polyphonic-voice` (the default — the voice
  sounds every note itself, so it needs at least that much polyphony) or `sampled-chord` (the
  notes are already inside one sample, one wavetable, one preset stab, so one voice is enough
  however many are heard). Mark `sampled-chord` only when the chord really is baked in; it is
  what lets a one-voice sampler carry a triad, and claiming it falsely produces a guide that says
  three notes and sounds one.
- **`sourceAudio` says what *file* the recipe plays, when the voice does not make its own.** A
  generator-based recipe answers that in a parameter — the TR-1000 has an internal generator
  selector, so `GEN 9X Bass Drum` is an enum with an options list and a manual page behind it. A
  sampler's equivalent is a file on an SD card: no controlled vocabulary, no field in the manifest
  schema, no page that says which recording suits a dark kick. So there was nowhere for the
  question to live, every parameter that *did* exist resolved, and `tm-texture-soft` set a play
  mode, a filter, a grain length, a cutoff, a reverb send and an attack without ever naming what
  was being granulated (#101). It carries two claims and keeps them apart:

  ```ts
  sourceAudio: {
    // What to load, in terms a reader can search their own library by. Taste, never cited —
    // no page states it, which is the same reason no *point* on a sample recipe is cited.
    need: 'A sustained tonal source, two seconds or longer — a held synth note, a field ' +
          'recording, a feedback loop. Pitch matters; transients do not',
    // A documented way to obtain or prepare it, when the manual prints one. `verified` is
    // required here, as on a `JackSpec`: a procedure has a page or nobody checked it.
    prep: { text: 'Manual p.104, Rendering Tracks To Audio Chords: ...', verified: cite(104) },
    hint: 'load-sample',   // a key into this device's `hints` table, checked like an articulation's
  }
  ```

  It is the same `range`/`value` and `options`/`value` split (§3.1, §3.2) arriving at a third
  shape, and it dissolves a real tension: the Tracker Mini's chord recipes carried p.104's
  procedure as the `verified` of a `text` param's *point*, because a text param has no legality
  gate and that was the only slot the shape offered — which badged the reader's choice of sample
  with the manual's page. The page now sits on the procedure, where it is true.

  **`need` is prose and stays prose.** A closed vocabulary of source kinds would be a fifth shared
  vocabulary (invariant 3) built out of the one thing we cannot enumerate — other people's sample
  libraries — and it would be the wrong shape anyway: what a reader needs is a phrase they can
  search their own folders with, not a category we invented. It names no device and no genre, and
  travels device → renderer exactly as `routing` and `note` do.

  **Where the reader can make the file, `need` says so** (#521). `vox-chop` is the most-requested
  source role in the library and the one no box can synthesise, and seventeen of its twenty-one
  recipes described a vocal and stopped, sending a reader with no sample library off to find one
  when a phone in a quiet room records exactly what they ask for. The offer is direct help, *You
  can record one on a phone*, and states the three constraints a recording has to meet: one voice,
  close to the mic so it stays dry, nothing playing behind it. It goes in `need` and not in `prep`,
  on the same split as above: it is uncited advice about what to obtain and it belongs beside
  those constraints, where `prep` is the box's own procedure with a page on it. A transfer step nobody read off a page would
  arrive in `prep` wearing the manual's badge, so none was added. The offer is authored in each
  `need` rather than kept in one constant, because the seventeen split by what they ask for: an
  ordinary phrase to slice, several separate one-shots (*one word per take*), transient-heavy
  material (*hard consonants to slice on*), and two phrases that have to be at the project tempo,
  which a phone recording is not by itself: sing against the project playing in headphones, so
  the bar lands at tempo while the phone still hears one dry voice with nothing behind it. Unlike
  #496, one resolved guide carries one `vox-chop` part, so
  wording that recurs across recipes never recurs on a page. The four recipes that already said
  *record* in `need` or `prep` (the Deluge pair, the two EPs) carry no phone sentence.
  `test/vox-chop-record.test.ts` holds the set and the constraints every form states.

  **It means a file and only a file, since #516.** It used to mean *load a file you supply* and
  *select a sound the box already has* at once, which are different actions with different failure
  modes: only a file has a length, only a file can be missing, and only a file makes the box's
  shipped content relevant. Every rule written over the field broke on the second meaning. #506's
  source-length rule — *a hook that holds a note for a bar needs a source that lasts that long* —
  matched three EP-40 recipes that reach the built-in supertone engine, where a duration is a
  sentence that could only be untrue, and #517 shipped with an exclusion list of one to get past
  it. The evidence from inside is better than any of that: `ep40-sweep-bright` had *"Nothing is
  loaded and nothing is stretched here"* written into a `need` whose documented job is saying what
  to load. Selecting a built-in sound is `soundSetup`, below.

  **`minimumSeconds` is the shortest source that can carry the part**, as a number (#518).

  ```ts
  sourceAudio: {
    need: 'A sustained atmospheric recording, thirty-two seconds or longer — field noise, tape hiss',
    minimumSeconds: 32,   // no citation: no page states it
  }
  ```

  It sits beside the prose because four readings of the prose gave four wrong counts (#516, #517,
  #518). Stated durations are written as *"ten seconds or longer"*, *"a second or two"*, *"Several
  seconds"* and *"a sustained two- or four-bar loop"*, and #518's session read nine recipes as
  silent that all state something. `need` keeps saying what to look for; this says how much of it,
  once, in a unit a rule can compare.

  **It is not a capability fact and carries no citation.** No manual states it, because it is not
  about the box: it is the longest hold some direction asks of this recipe's role, at the slowest
  tempo that direction allows — 32.00 s for a `texture` under `drone-study` at 60 bpm, 9.52 for a
  `sub` under `weave`, 8.89 for a `pad` under `ambient-dub`, 2.70 for an `acid` under
  `acid-lineage`. A page beside it would be a page made to say something it does not, which is why
  `comfortableVoices` stays out of `capabilityEvidence` (§2.6). `npm run audit` leaves it alone,
  and the figures are rounded up to something a reader can audition against rather than carried to
  two decimals.

  **It is owed where nothing rescues the file.** A recipe declaring `boundary: 'loops'` or
  `timing: 'stretches'` has a voice that makes the file last, so its length is a question of a
  clean loop point. Where the file stops at its end, the file is the hold.

  **`playback` says what the voice does with the file, on three axes that do not decide each
  other** (#518).

  ```ts
  sourceAudio: {
    need: 'A sustained tonal source, two seconds or longer',
    playback: {
      // What happens when the file runs out.
      boundary: {
        kind: 'loops',                                  // loops | stops-at-end
        control: { kind: 'parameters', params: ['PLAY'] },   // or { kind: 'inherent' }
        evidence: cite(94),           // a manual page or a unit reading. Required, per axis.
      },
      // Whether the file is fitted to a musical length.
      timing: {
        kind: 'stretches',                              // stretches | unaltered
        control: { kind: 'parameters', params: ['SRC MACHINE'] },
        evidence: cite(93),
      },
      // What a note release does. Omitted here: nobody has established it.
    },
  }
  ```

  #506 asked a file-fed recipe on a held role to say how long its source has to be, and #517 wrote
  that sentence into the seventeen that said nothing. A stated duration is still not a sufficient
  one: `mpc-texture-soft` says *two seconds or longer* against a `texture` some direction holds for
  32 seconds, and `rytm-texture-soft` says the same two seconds beside `LOP`, which holds the
  sample for the length of the note. One of those is short by a factor of sixteen. A test over the
  prose passes both, which is `CLAUDE.md`'s standing rule about a cited range arriving on a stated
  length.

  **The classification was read out of prose four times and gave a wrong count four times** —
  #517's detector flagged itself, #516's count of built-in sources was wrong in both directions,
  and #518's session first read nine recipes as silent that all state something, then missed the
  Octatrack's `LOOP MODE ON` and the Rytm's `LOP`. A loop is spelled differently on every box, so a
  pattern over names cannot find it. The recipe says what its own voice does instead.

  **Three axes, because the manuals refuse one choice.** The first two drafts of this shape were a
  discriminated union, three states and then four, and two boxes broke it in opposite directions.
  `dt2-texture-soft` sets `SRC MACHINE` to `STRETCH` **and** `PLAY` to `FORWARD LOOP`; its title is
  *"Looped texture stretched under the track"*, and a union makes an author drop one of two true
  facts. The MPC pushes the other way: p.216 of the v3.7 guide says *"For Pad Loop to work, you
  must (1) set the Sample Play field (in the Global tab) to Note On instead of One Shot and (2) set
  the Slice field (in the first Samples tab) to Pad instead of All or a slice number"*, and `Sample
  Play: Note On` is the release behaviour (p.212, *"The sample will play only as long as the pad is
  held"*). On that box a looping pad is necessarily a gated one, so a union would have made
  alternatives of two things the manual makes a precondition and its consequence.

  ```
  boundary   loops | stops-at-end     what happens when the file runs out
  timing     stretches | unaltered    whether the file is fitted to a musical length
  release    gated | plays-through    what a note release does
  ```

  **Every axis is optional, and silence is not a guess.** A recipe declares what somebody
  established and leaves the rest out; `dt2-texture-soft` has a page for its boundary and its
  timing and nothing anywhere about what its `AMP MODE` envelope does on release. Requiring all
  three is what turns a model into a guessing game, which is the failure #518 records. A `playback`
  declaring no axis at all is refused: it says what an absent `playback` says, in a shape that
  looks like work was done.

  **What this settles, and what it does not.** It settles #518's question, which is about the
  *source's boundary*: is a two-second file enough? `boundary` and `timing` answer it, because a
  file that loops or is stretched is not short and a file that stops at its end has to be as long
  as the hold. It does not settle #506's, which is about the *voice's sustain*: a looping source
  can still be cut short by a trigger length shorter than the note, by an amp envelope whose decay
  runs out under a held pad, by a mute group. `boundary: 'loops'` says the file does not run out.
  It is not a promise the part sounds for the whole hold. An earlier draft carried a
  `needsSourceCoveringHold` boolean that answered both questions with one bit, and it is gone; the
  sustain fact is its own and is not this field's to state.

  **`control` says how the state is reached, in two forms.** `parameters` names one or more
  settings in this recipe's `params`, and `RecipeSchema` refuses **every** name matching nothing
  there, each at its own index, as it refuses a patch entry naming an undeclared jack (§3.3).
  `inherent` is the box doing it with nothing to set; there is nothing to check beyond the citation
  the claim already carries. Requiring a parameter everywhere would leave a box that loops
  unconditionally silent — reading as unexamined — and would push an author toward naming an
  adjacent parameter to satisfy the shape.

  **The list is a list because the MPC's loop is a conjunction of four parameters**: `Sample Play`
  (p.212), `Slice` and `Pad Loop` (p.216), and `Repeats` (p.215), which the same page ties to the
  behaviour — *"a Repeat value of 0 will create infinite repeats, and a value of 1 will play a
  sample one time through"*, a difference *"only evident when a Pad's Sample Play parameter is set
  to Note On"*. One name there would be a quarter of the setup presented as all of it. Where a
  conjunction spans pages, the `evidence` source names the span. There is no `value` beside a name:
  the parameter holds one already.

  `evidence` is a manual page or a reading off the unit, required on **each** axis, because the
  axes are established separately and often on different pages — the MPC's release is p.212 and its
  boundary is p.216. One citation over three claims is the recipe-level `verified` mistake (§3.1)
  in a smaller box. It is not a `Verified`: `false` there would say the classification was made and
  nothing was checked, which is the state this replaces; and `maker` (#191) is a published figure,
  which does not describe what a track does with a note it is holding.

  **The audit counts each declared axis as one capability fact** (§9): a claim about what the voice
  does, sitting where `capabilityEvidence` sits, made per recipe because the same box loops under
  one recipe and does not under another.

  **The first batch is the seventeen TE and Polyend recipes** #518 measured — every one declaring
  `sourceAudio` on a role some shipped hook holds for a bar or more. Nine are rescued: the
  Tracker's and Mini's forward-loop and granular parts by `boundary: 'loops'` (Tracker pp.121,
  125, 135-136; Mini pp.127, 130, 141-142), the EPs' BAR parts by `timing: 'stretches'` (guide
  8.2.4 / 8.2.5). Three carry a number instead, because nothing on those boxes makes the file
  last: the Play+ pair, whose audio track has no play mode to set and whose claim is therefore
  `inherent` off pp.68-69, and the Tracker's 1-Shot acid. Three EP legato parts were left
  **unclassified** by the batch and carried only their minimum: 8.2.1 describes `legato` as
  continuing *"from the same point as it was left off"* when the note changes, which is about a
  second note and says nothing about the end of the file. **They carry `boundary: 'stops-at-end'`
  now, as an inference rather than a reading: no sentence on the page states it, and the
  enumeration the section opens with licenses it.** 8.2.1 lists every play mode the knob selects:
  *"oneshot, key and legato"* on the EP–133, three mutually exclusive modes with no looping mode
  among them, and *"oneshot, key, legato and loop"* on the EP–40, where the mode that loops is
  named and `legato` is not it. The library already treats a written closed list as evidence of
  what it omits — the Tracker's `io.usbAudio` is `cited-against` on p.187, whose numbered list of
  audio sources has no USB on it — and this is the same move: a sample in a mode from that list has
  no mode that loops it, so it runs out. `PLAY MODE` is the control because choosing it selects
  from the list, and the minimum each recipe states becomes a requirement
  `test/source-length.test.ts` checks rather than a figure it accepts. `timing` stays absent on all
  three: none of them sets `TIME STRETCH MODE`, and leaving a control unset does not establish its
  retained or default state, which is on no page these manifests cite. The `key` BAR parts are
  outside this pass and declare no boundary. `ep40-pad-clean` is the one recipe answering two
  axes, and it is the one that made a single `kind` impossible.

  Fifteen claims, fifteen capability facts: `caps` went 1210 to 1225; the three legato
  boundaries, read after the batches, took it 1351 to 1354. The three Polyend documents
  are PDFs in `manuals/` and every cited page was rendered and read. The two teenage engineering
  guides are web pages, and the sections cited were read in the verbatim mirrors under
  `manuals/te-ep-133` and `manuals/te-ep-40` taken on 2026-08-28; **the live pages were not
  fetched for this batch**, which is the evidence every other citation on those two boxes already
  rests on.

  **The second batch is the thirteen Elektron recipes**, off four rendered manuals. Six answer two
  axes, which is where the composable shape earns itself: the Digitakt's `dt-texture-soft` warps a
  loop to the project tempo (`MACHINE WERP`, pp.83-84) while `PLAY FORWARD LOOP` repeats it
  (p.84), and the Digitakt II's texture and pad do the same through `SRC MACHINE STRETCH` and
  `PLAY FORWARD LOOP` (p.96). `dt2-sub-dark` is the one recipe in the library answering
  `stretches` beside `stops-at-end`: Repitch fits the file to `BARS` (pp.96-97) and its `PLAY
  FORWARD` plays it once, and its minimum stands because the recipe sets no bar count. The four
  Octatrack parts loop on `LOOP MODE` and two of them stretch on `TIMESTRETCH`, each citing p.85
  for the attribute **and** p.118 with p.109 for the track switch that has to be `AUTO` before an
  attribute applies at all. The Rytm's texture records its `LOP` loop off pp.78-79.

  **A control names only what the recipe authors, and the Octatrack is why that is a rule.** Its
  `LOOP` and `TSTR` master switches are not authored anywhere in that manifest — `AUTO` and `OFF`
  are the only values any page prints for them, and an option set of two would be a legality claim
  the manual does not support — so the claims name `LOOP MODE` and `TIMESTRETCH`, the attributes a
  reader actually sets, and the citation carries the dependency. Naming a parameter the recipe
  does not hand the reader would be evidence that carries none.

  **The batch is also the clearest statement of what a boundary is not.** Every Elektron loop
  entry ends *"This time is also constrained by the AMP page envelope parameters HLD and DEC"*
  (Digitakt p.82, Digitakt II pp.94, 96), and the Rytm's `LOP` is *"confined by the AMP page
  envelope parameter settings HLD and DEC"* (p.78) on a recipe that fixes `HLD 110` rather than
  leaving it `AUTO`. The file does not run out; the part may still stop. That is #506's sustain
  question and nothing in `playback` answers it.

  Nineteen more claims: `caps` went 1225 to 1244, and four more minima.

  **The third batch finishes the held roles**: the SP-404's four, the two TR textures and the
  TR-8S pad, and `mpc-texture-soft`. The SP-404 is the only box in the library filling all three
  axes on one recipe — `sp-texture-soft` loops (p.32), stretches to the project tempo (p.29,
  *"The playback speed is adjusted so that the sample plays back at the right tempo"*) and plays
  through the step (p.30) — and `sp-acid-hard` is the only recipe where one control answers two
  axes, because p.31's one-shot sentence is a boundary and a release at once: *"the sample plays
  back once to the end … The pad's operations are disabled (ignored) until playback is finished."*
  Both Roland drum machines record their Loop tone off the same legend, *"Loop: Tones that play
  repeatedly"* (TR-8S Reference p.30, TR-6S Owner's p.26).

  **Two prose defects came out with it, and they are the two #518 was filed over.** The TR-8S pad
  read *"about one bar long"*, which is not a duration until somebody supplies a tempo, beside a
  sentence saying the sample's own length is the pad's length; a `pad` is held four bars, so it now
  reads nine seconds and carries the number. And `mpc-texture-soft` stated two seconds against a
  32-second hold with nothing rescuing it — the case #518 asked for a human read on. The read is
  that the MPC loops, but only as a conjunction of four settings across three pages, and the recipe
  authored one of them. It now authors `Slice: Pad`, `Pad Loop: Forward` and `Repeats: 0` beside
  `Sample Play: Note On`, records `boundary: loops` controlled by all four and `release: gated`
  controlled by the one that carries both claims, and keeps its two seconds — which is the outcome
  #518 predicted for a recipe that is genuinely rescued.

  `Slice` and `Repeats` are text settings rather than an enum or a numeric, because neither guide
  prints a scale for them: `Slice` reads *"All … Pad … Slice 1, 2, 3, etc."*, an open tail no
  option set can hold, and `Repeats` prints an example and no bounds. The `akai-mpc-one-g2` borrow
  rebuilds all of it onto v3.9 — pp.194, 197-198 — through a written-out span map rather than
  page-by-page, because `Sample Play` is the one control on v3.7 p.212 that `MOVED` puts on p.194
  instead of p.193, and a span retargeted a page at a time would have named the wrong one. The XL
  keeps the shared v3.7 citations, since it takes the recipe by reference.

  Sixteen more claims in the library total: `caps` went 1244 to 1260, and three more minima.

  **`test/source-length.test.ts` is a comparison now, and reads no prose at all.** It derives each
  held role's worst case from `TEMPLATES` — the longest `HookNote.len` any shipped hook asks of the
  role, at the slowest tempo any direction carrying such a hook allows — and then: `boundary:
  'loops'` passes, `boundary: 'stops-at-end'` requires `minimumSeconds >= required`, an evidenced
  `timing: 'stretches'` with no stop beside it passes, and anything else requires a sufficient
  minimum. Where a recipe declares both a stretch and a stop, the stop wins and the number is
  required; `dt2-sub-dark` is the library's only one. All four requirements and all forty
  occurrences are pinned by name, so lowering 32, 10, 9 or 3 fails rather than passing against some
  other role's figure.

  **What reaches the reader is the number, not the classification.** `minimumSeconds` travels
  through `ResolvedSourceAudio` and prints as a bullet under the `Source —` line, above the
  procedure, in one wording every surface shares (`sourceLengthLine`): *At least 32 s long*. The
  guide, the riff page and both web components use it, so the four prose spellings the field
  replaced are gone from the ink as well as from the model. The classification behind it prints
  nowhere: §8 carries no per-value provenance (invariant 4), and *loops, per p.32* beside a knob is
  the mark #394 removed.

- **`soundSetup` says which of the box's own sounds the recipe plays, and how to get at it**
  (#516).

  ```ts
  soundSetup: {
    // Which one, in the words a reader picks by. Taste, never cited — no page narrows the ten,
    // which is the same reason the box is not `enumerable` (§2.6).
    sound: 'One of the ten supertone sounds — the engine’s own bass tones',
    // How to get at it. Required, and `verified` inside it is required and never inherited:
    // a procedure has a page or nobody checked it, exactly as `sourceAudio.prep` does.
    prep: {
      text: 'Hold [SOUND] and press [.], then choose one of the ten supertone sounds on pads 0-9.',
      verified: cite('guide 8.1.1'),
    },
    hint: 'supertone',     // a key into this device's `hints` table, checked like an articulation's
  }
  ```

  **The same two-claim split `sourceAudio` makes, and it is not decorative.** The first draft of
  this field collapsed the two, on the reasoning that there is nothing to *choose* once the sound
  is in the box. #516 answers that before anybody had to find out: the guide *"gives the count and
  a category — 'including synthesizers and dub sirens' — while naming none of the ten"*. A
  procedure ending *choose one of the ten* leaves the reader holding all ten, and the three EP-40
  recipes want three different ones — a bass tone, a lead tone, a dub siren. That sentence is the
  author's ear against a list no page prints, which is the definition of the uncited half.

  `prep` is required where `sourceAudio`'s is optional, and the asymmetry is the point of the
  field: it exists to record a gesture. A built-in sound with no way in is a recipe, not a setup,
  and a `sound` line alone would be an uncited sentence with nothing behind it.

  **A parameter was the obvious place and does not fit.** Where a device has a generator selector,
  that is still the right answer — `GEN 9X Bass Drum`, or the Deluge's `OSC 1 TYPE Analog Saw`
  after #507. The supertone has none to build: the guide gives the count and a category (*"ten
  supertone sounds including synthesizers and dub sirens"*) and names not one of the ten, so an
  enum here would need an options list nobody printed. `Device.content` (§2.6) has no room either
  — it describes the box's factory *sample* pool, which on the EP-40 is a second and separate
  library of 300+ sounds.

  **It does not trigger the content notice, and #516 argued the other way in passing.** The notice
  exists to tell a reader what the box ships *for the parts being sent to find audio*; the
  sentence it prints ends *"so the Source line below says what the part needs"*, and a supertone
  part has no Source line. So `contentNotice` stays gated on `sourceAudio`. What a reader of such
  a part needs is the gesture, which is on the part, cited.

  **§8 renders it as `Sound —`, in the slot `Source —` occupies and in the same shape** — the
  choice on its own line, the procedure as a bullet beneath it, the jog in §8.1's reserved column —
  ahead of routing and ahead of every parameter, because a play mode set on a track whose sound has
  not been chosen is a setting with no subject. The two prefixes differ because the actions do: a
  source is something you go and find, a sound is already in the box. The riff and sample pages
  print both halves too, with the jog as a visible paragraph rather than in a reserved column,
  which is those pages' rule for every jog on them.

  **The two fields are mutually exclusive, and `RecipeSchema` refuses the pair.** A voice generates
  the sound or it does not; a recipe claiming both has not decided which of two voices it is
  describing. This is a schema rule rather than an authoring convention because the rules written
  over `sourceAudio` read it as a fact about the voice — #506's source-length sweep demands a
  duration of every file-fed recipe on a held role, matched the EP-40's supertone recipes while
  they loaded nothing, and #517 shipped an exclusion list of one to get past it. The list is gone
  and this refusal is what replaced it: `test/source-length.test.ts` asks one question of one
  field, and the schema guarantees the answer means what it says.

  **No surface prints the citation.** §8 prints no per-value mark anywhere (invariant 4), and the
  device page's `Parameter sources` panel covers authored *parameters* — `sourceAudio.prep`'s
  citation does not appear there either. The claim is in the model, and `resolveSoundSetup` is
  what carries it.

  **Whether a recipe needs one is an authoring rule, not a schema rule.** Nothing in the manifest
  says whether a voice plays a file or generates its own sound, and a pool id is not the answer —
  three of the Tracker Mini's synth recipes sit on `track-sample`, because tracks 1-8 host synths
  as readily as tracks 9-16. So each device folder states the rule in its own terms (the Tracker
  Mini keys on `PLAY MODE`, a sample-instrument parameter; the Digitakt II has no synth engine at
  all and so declares one on every recipe) and its own test enforces it. The Tracker Mini's
  three synth slots used to be enforced the same way and are not any more: they are a declared
  resource (§2.3/#25), which is what a rule becomes once the model can hold it.
- **`factoryPatch` says the box ships a preset that already reaches the sound the recipe builds**
  (#553). The opposite of `soundSetup`, and `RecipeSchema` refuses a recipe carrying both: one
  says the voice is *chosen* and the recipe sets almost nothing, the other says the recipe *is*
  the sound and the box happens to ship one like it. Delete a `factoryPatch` and the recipe still
  works.

  ```ts
  factoryPatch: {
    name: 'Muse Runner',        // as it reads on the box's own screen; never a slot number
    evidence: { kind: 'observed', source: 'Moog Muse unit, firmware 1.4.0 factory bank' },
  }
  ```

  By name and an optional bank, never by slot, since slots move across firmware and across any
  owner who has reordered a bank. That is a rule about what identifies the patch; where it sat
  when somebody looked is `ShippedPatch.slot` on the device-level list (§2.6/#629), an address
  nothing keys on, and a recipe pairing does not repeat it. `observed` only on this field, and the schema enforces it:
  every pairing so far came off a unit, with the firmware in the source string, and the field is
  widened when a recipe first pairs with a name off a page. A maker can print the names — the
  minilogue xd's manual does, and the device-level list at §2.6's `factoryPatches` accepts that
  page (#617). The *match* is the library's judgement and is uncited, which is the split
  `verified` already draws: what exists is evidence, which to reach for is taste.

  **A guide prints it beside the block it belongs to, and a riff page prints it only where the
  riff says the sound is its own** (#585). On a guide the reader asked for a bright lead, and a
  patch that reaches one is the shortcut they wanted. A riff reaches the same recipe by the same
  `(role, character)`, and that pair is the resolver's vocabulary for *which voice plays this*,
  not for *this is the same sound*: the Thriller lead and the Blade Runner Blues lead are both
  `lead / bright`, and one is a CS-80 line and one is not. So `RiffVoicing.factoryPatch` is the
  recipe's patch where the riff authors an affinity with it (`Riff.patchAffinities`, §5A.5) and
  `undefined` otherwise, and both riff renderers print nothing for `undefined`. Guides are
  untouched.
- **`sustain` says whether the recipe's amplitude stage holds a note for as long as it is held**
  (#506).

  ```ts
  sustain: {
    kind: 'sustains',                                          // sustains | decays
    control: { kind: 'parameters', params: ['Sustain', 'Amp Mod'] },   // or { kind: 'inherent' }
    evidence: cite(56),                                        // a manual page or a unit reading
  }
  ```

  A Deluge running `lydian-house` printed *held for 64 steps (4 bars)* against a pad the reader at
  the machine could not hold, and nothing in the model could have disagreed. A template authors
  `HookNote.len`, the resolver hands the hook to whichever voice serves the role, and there was no
  fact anywhere about whether that voice could hold the note — so nothing could prevent the
  pairing and nothing could report it. Invariant 5 says a gap is shown honestly; this one was not
  expressible, which is worse than unshown.

  **One claim, about the amplitude stage and nothing else.** The amplitude stage is whatever
  decides the voice's level while a note is held, and the manuals refuse to make that one thing:
  on most boxes it is an envelope routed to the VCA with a sustain level (the MicroFreak's ADS, the
  Digitone's ADSR, the Minitaur's amplifier EG); on the Mother-32 with `VCA MODE ON` it is a VCA
  held open with no envelope in the path; on the Subharmonicon under a gate it is an AD envelope
  that holds its peak until the gate ends. The claim is about the *level while the note is held*,
  not the shape that produces it, and a vocabulary that said "ADSR" would be wrong about two of
  those three. `sustains` is a level that settles above silence and stays there for the length of
  the gate — a sustain above zero on an envelope routed to the VCA, a VCA switched always-open, an
  envelope holding its peak under a gate. `decays` is a level that falls to silence on its own
  whatever the hold — a sustain at zero, an AD or percussion envelope on the VCA, a decay that runs
  out under a held pad.

  **A file running out is not a `decays`.** A one-shot sample and a wavetable with no loop both
  stop under a held note, and both are the *source's* boundary: `playback.boundary:
  'stops-at-end'` (#518) already owns that fact and cites it per recipe, and recording it here as
  well would be one fact with two spellings. The two claims are independent and a recipe may
  carry both. #518 wrote down the other half of the same sentence — that `boundary: 'loops'` is
  not a promise the part sounds for the whole hold, because every Elektron loop entry ends *"also
  constrained by the AMP page envelope parameters HLD and DEC"*. This is the amplitude's half, and
  the eventual rule over a hook's `len` reads both: a part sounds for the whole hold only where
  the amplitude stage sustains *and* the file does not run out. The Deluge that opened the issue
  is the second half, not this one.

  **On the recipe, because the fact is.** A TubeSynth pad with `Amp Sustain 78` holds and a stab
  with `Amp Sustain 0` decays, on the same voice of the same box; a Mother-32 holds with `VCA MODE
  ON` and decays with `SUSTAIN OFF` under `EG`. A device-level flag would be wrong about whichever
  half it did not mean, which is the reason `playback` is on the recipe too. It sits **beside**
  `sourceAudio` and `soundSetup` rather than inside either, because a voice has an amplitude stage
  whether it loads a file or makes its own sound — the MicroFreak's is p.56 and the box loads
  nothing.

  **Two other things it is not, and each already has an owner.** It is not the trigger's length:
  `Device.noteDuration` (§2.7/#142) says how the *pattern editor* ends a note, and a `trigger`
  box there fires a step and lets the sound's own decay be its length — a fact about how the box
  takes a note, not about whether the amplitude stage could have held it. And it is not a mute group,
  which is a property of the kit rather than of either recipe and is not modelled.

  **Control and evidence, part for part as a playback axis carries them, in types of its own.**
  `control` names the settings in this recipe that put the amplitude stage where the claim says —
  `Sustain` and `Amp Mod` on the MicroFreak, since p.56 makes the second what routes the envelope
  to the loudness at all; `Amp Sustain` on the MPC; `VCA MODE` on the Mother-32 — and
  `RecipeSchema` refuses every name no entry in `params` carries, each at its own index, under a
  rule and a message that say `sustain`. `inherent` is a voice that does this with nothing to set.
  `evidence` is required
  and is a page or a unit, not a `Verified`: `false` there would say the claim was made and
  nothing was checked, which is the state the field replaces. It is not inherited from the
  recipe's `verified`, which is a default for parameter points and nothing else. The types are
  deliberately not shared with `PlaybackClaim`'s: the two claims are about different things, and
  a rule written over one must not be able to reach the other by accident.

  **Absence says nothing was established.** Every shipped recipe predates the field, and a
  required one would be a claim hundreds of manifests never made. The audit counts each declared
  claim as one capability fact (§9), beside the playback axes; a shared recipe contributes once to
  the library total (#193) and the One G2 borrow moves the page onto v3.9 through `pageInV39`.

  **The first batch is thirty claims on ten manifests**, every one a recipe on a role some
  shipped hook holds for a bar or more (`acid`, `pad`, `sub`, `texture`), and every page rendered
  and read. Twenty-four say `sustains`, all on an ADSR whose level the recipe already sets above
  zero: the MicroFreak's seven off p.56 — *"It will remain in the Sustain stage for as long as your
  finger touches the keyboard"* — naming `Sustain` and `Amp Mod`, since the same page makes the
  button what puts the envelope on the loudness at all; the Model D's five off p.10, *"the volume
  level that the signal is sustained after the attack time and initial decay time have been
  reached"*, on `LOUDNESS SUSTAIN`; the Neutron's seven on `ENV 1 S`, off p.12 — *"ENVELOPE 1 is
  routed to the VCA CV by default … closes the VCA when no note is being played"* — with p.25's
  *"Sustain: 0 V to 9 V"*; the Digitone's four on `SUS`, pp.52-53's amp envelope with no hold
  stage; and the MPC's TubeSynth pad on `Amp Sustain`, v3.7 p.517, which the One G2 borrow moves
  to v3.9 p.436.

  **Five say `decays`, and they are the ones the sentence is for.** The Digitakt's sub, acid and
  pad name `HOLD` and `AMP DEC` together off p.46 — *"Fixed Hold time values (0–126) specify the
  length of the hold phase, and the envelope ignores Note Off events such as Trig Length"* — and
  the claim needs both, because `HOLD` at `NOTE` follows the note and `DEC` at `INF` never ends.
  `dt-texture-soft` authors `HOLD 96` and no `AMP DEC`, so it is **left unestablished on
  purpose**: the page cannot say which way that note ends. The RD-8 and RD-9 subs name `DECAY`
  (p.9, p.10: *"DECAY controls how long the drum will ring"*), on boxes whose rows print no
  duration at all; the sentence still prints there, and it is the one place it says something the
  rows do not. Today no shipped direction hands either drum machine a held sub, so what moves in
  the library is the Digitakt: `lydian-house`'s pad, `weave`'s sub, `ambient-dub`'s pad and six
  more directions on that box now print the sentence — the exact guide #506 was filed over.

  **The MPC's other three held-role recipes are recorded as unread**, not as settled: the pad's
  page is TubeSynth's envelope tab, and the Bassline plugin and the drum-pad sample have pages of
  their own nobody has opened for this. `test/voice-sustain.test.ts` carries the read record —
  which manifests were read, and per manifest what was established and what was named as left —
  and it is exhaustive on a read manifest, so a recipe added to a held role there has to be read
  or listed. Each device's own test pins the page and the parameters. 133 held-role recipes on 29
  unread boxes say nothing, and that is the honest state.

  **The second batch is the Moogs, and it is where the wording earned its breadth.** Twenty-seven
  claims on five manifests read, twenty-one `sustains` and six `decays`, and one manifest read and
  left. The Minitaur's amplifier EG level alone decides (printed p.15: *"A note must be held longer
  than both the Attack and Decay time to reach the Sustain level"*): three subs at 95-100 hold and
  the hard sub with all three acids at 0 decay, and `DECAY/RELEASE MODE` is on every recipe and
  deliberately not named, since the addendum has it decide which *time* the one knob edits and
  never the level. The Mother-32 is three shapes on one page (p.16): `SUSTAIN ON` under `VCA MODE
  EG` holds on the subs and the pad, `SUSTAIN OFF` under `EG` decays on both acids, and the
  texture holds under `VCA MODE ON` — *"simply held at its maximum level"* — with no envelope in
  the path, so its claim names one control where the others name two. The Muse's seven hold on
  `VCA ENV · SUSTAIN` (pp.38-39, *"the level the envelope sustains at while a key is held down"*)
  and the Subsequent 37's seven on `AMP EG · SUSTAIN` (pp.30, 32, *"held until the envelope
  receives a Note Off command or the gate ends"*).

  **The Subharmonicon is read and all six held-role recipes are left, and the reason is the
  clearest statement of what the claim is about.** p.25: *"When a trigger is received, the VCA EG
  will complete the Attack stage, and then proceed to the Decay stage. When a gate is received, the
  VCA will complete the Attack stage and hold at the maximum level until the gate ends"*. The
  amplitude stage holds under a gate and decays under a trigger, and which one a note arrives as
  is not a setting on any recipe — the rhythm generators the routing aims the pattern at fire
  triggers, a held key is a gate, and the EG button's *Held* position (p.28) pins the envelopes at
  maximum, a control nothing here authors. A `sustains` would be true of a keyboard and false of
  the box's own sequencer; a `decays` the reverse. Either is a claim about how the part is played
  wearing a claim about the voice, so neither is made.

  **The third batch is five boxes and twenty-six claims, and two more boxes read and left, which
  is where "a page or a reading, and nothing else" was tested.** The Cascadia's amplitude stage
  is Envelope A by the box's own normals — p.53, *"If nothing is patched into the LEVEL MOD IN
  jack, then the output of ENV A is used as the modulation source"*; p.32, the gate holds the
  sustain stage *"until the gate goes low"* and comes from EXT IN when nothing is patched — and
  the test checks that no held recipe patches into either jack. Four hold on `ENVELOPE A ·
  SUSTAIN`. The two acids sit at 0 V, but a sustain of zero closes the VCA only if the VCA's own
  bias is at zero (p.52, *"the initial base level (or 'bias') of the amplifier before any external
  modulation"*), and neither acid authors it; with the bias up the box drones. A draft authored
  the bias onto the acids to make the `decays` provable and was backed out: a claim is not a
  reason to change a recipe, and the missing bias is the acids' own gap, recorded beside them.
  Both are read and left. The Circuit Tracks is the other: the Programmer's Reference p.4 prints
  `env 1 sustain CC 70 0 – 127` and the User Guide p.63 labels Macro 3 *Amp Envelope*, and that
  env 1 is the amplitude envelope is the folder's standing inference from `env 2 to frequency`.
  No page says the level is held while a note is on, and an inference is neither a page nor a
  reading, so all four are read and left.

  The rest state the claim outright. The minilogue xd's ten on `AMP EG · SUSTAIN` (p.24, *"the
  level that will be maintained after the decay time while the key is held down"*). The DFAM's
  two `decays` on `VCA DECAY`: pp.20-21 give the VCA EG an attack switch and a decay knob and
  nothing else, on a box with trigger inputs and no gate, and the `VCA EG` switch is on both
  recipes and not named because it sets the attack. The Grandmother's five and the Matriarch's
  five are the Mother-32's two shapes again — four on the slider under `VCA MODE ENV` / `AMP ENV`
  (pp.19, 21; pp.26, 29), the texture under `DRONE` naming the switch alone, with the acids held
  at 6 and 10 on the slider: low, and not silence.

  **The fourth batch is the two Polyend trackers, eight claims, and a negative claim names its
  decay.** The Tracker's amplitude stage is the Volume row's envelope where a recipe puts one
  there — p.115 makes `VOLUME AUTOMATION TYPE: Envelope` what applies it, and p.120, Sustain
  Level: *"This will be the level continuously played while holding a note"* — so the sub and the
  pad name both, and the acid at 0 names `VOLUME ENVELOPE · DECAY` as well, because a zero sustain
  with no decay stage would be a different envelope. The Granular texture puts no envelope on the
  Volume row and is left. The Mini has one stage per engine: a sample instrument's Envelope page
  (p.126, the same sentence) holds the chord pad, the texture and the whole-sample sub on
  `ENVELOPE · SUSTAIN`, and a synth's Amplifier section (p.154) decays both acid twins on
  `AMPLIFIER SUSTAIN 0` with a finite `AMPLIFIER DECAY`, declared once on the base and carried
  onto both pools by `onBothPools` as the parameters are. The two VAP pads author an amp attack
  and release and neither a sustain nor a decay, and are left.

  **Of the 174 recipes on held roles, 92 now carry a claim and 25 were read and named as left**
  — the three MPCs' Bassline and drum-pad parts, the Digitakt and Tracker textures, the
  Subharmonicon's six, the Cascadia's two acids, the Circuit Tracks' four, the Mini's two VAP
  pads — which is 117 read against 57 that nobody has opened a page for.
  `test/voice-sustain.test.ts` pins all three figures, and its read record is exhaustive on a
  read manifest.

  `caps` went 1260 to 1290 on the first batch, 1317 on the second, 1343 on the third and 1351 on the fourth. `RESOLVER_VERSION` went 14 to 15, because a rendered byte moves under
  an old link: the field is read in step 9 and never by the search, `Score` is untouched and no
  allocation moves, but a Digitakt guide that printed a four-bar hold and nothing now prints the
  sentence beside it; so do a Minitaur, a Mother-32, a Tracker and a Tracker Mini under
  `acid-lineage`, off an acid whose sustain is at zero or switched off, and a DFAM under
  `drone-study` over an eight-bar texture its AD envelope will not hold.

  **What reaches the reader is one sentence, above the row it is about.** The resolver carries
  the *state* — `ResolvedRecipeRef.sustain` is the kind and not the claim, since `control` and
  `evidence` are the author's and the audit's and §8 prints no provenance (invariant 4) — and
  `sustainNotice(recipe, hook)` decides once for both renderers (#33): a recipe that says
  `decays` under a hook holding any note for a bar or more. The Markdown prints, directly under
  the note-duration sentence, *The longest note here is held for 64 steps (4 bars), and this sound
  cannot hold it: its amplitude stage decays instead of holding a level*; the web restates it word for
  word and `test/sustain-notice.test.ts` asserts both. The row below still prints the hold, because
  the hold is the part (#142); what was missing was the sentence saying the box will not do it.

  **A sentence on a line, not a shortfall (§7.3), and the search never hears of it.** The
  allocation stands: the voice carries the part, the parameters resolve, and nothing in the
  objective reads the claim. Whether the resolver should *prefer* a voice that holds is #506's open
  question, and the cost of answering it is a `RESOLVER_VERSION` bump and a different optimum at
  equal score (#228); the sentence costs neither. The bar is where `held for` begins — under it a
  note is a hit, and a decay is what a hit does. A file that runs out under the hold is the other
  half and `playback.boundary`'s; the sentence for that is not this one.
- **A routing fact that is about the box goes in `routingPreamble`, not in every recipe's
  `routing`** (§3.7/#496). Six folders open every recipe with one shared constant — *Plays its
  own 8-step analog sequencer…*, *played from MIDI IN or EXT IN PITCH/GATE…* — because it is the
  first thing a reader of any one of those recipes needs. On the kit page (§3.7) that put the same
  paragraph at the top of every sound: the Cascadia printed 194 identical characters eight times,
  two thirds of that page's routing prose, ahead of the half that says what makes each sound
  different.

  **A guide repeats it too, per routed part, and #496 deliberately left that alone.** The claim is
  not that repetition is right there, or that a guide prints the sentence once per box — it does
  not. It is that the measured case is mild and the fix is not free. Swept over every shipped
  direction, seeds 0-23 and four rig shapes, no guide put any of these six preambles on a page more
  than **twice**, against eight and fifteen on the kit pages the issue measured. Hoisting it in §8
  would move guide bytes, and the guide goldens are this repo's byte contract — the thing that
  proves a rendering change changed no rendering. Paying that to remove a second occurrence is a
  bad trade, and it stays available: the split is authored and §8 can hoist it the day a direction
  makes it worth doing.

  So `recipeRouting` composes the halves back into the string that was there before — `routingJoin`
  says whether the sound's half starts a new sentence or continues the box's as a clause — and §8
  receives what it always received. No golden moved, which is the evidence rather than the claim.

  `RecipeSchema` refuses a preamble with no `routing` under it, a join with no preamble, and a
  preamble ending in punctuation, since the join and the header's full stop are both supplied.

  **The split is authored, never computed.** A longest common prefix over the rendered strings was
  the obvious alternative and it is a different claim: a prefix that happens to match is not a fact
  somebody marked as being about the box. It would hoist a coincidence the day two recipes opened
  alike, and stop hoisting the day one of them gained a comma.
- A recipe never authors hits, step counts or bar structure. If you catch yourself writing
  `hits: [1, 5, 9, 13]` inside a device folder, that pattern belongs to a template (§4.3) —
  four-on-the-floor is a property of the genre, not of the TR-1000.
- Articulation addresses `PatternSlot`s, never absolute step numbers. `{ step: 13 }` is only
  correct for a 16-step pattern that happens to have a hit at 13; `{ slot: 'last-hit' }` survives
  every variant the density bands can select.
- **An articulation slot no selectable variant emits is dead authoring, and it is checked** (#108).
  Addressing by slot survives every variant; it does not guarantee that any variant *contains* the
  slot. `tm-texture-soft` authored `{ slot: 'first-hit', set: { 'low-pass': 55 } }` and the only
  direction requesting `texture` emits `downbeat`, `offbeat` and `accent` — so the entry was dead
  from the day it was written, and nothing failed, because §7 step 8 correctly drops a slot with no
  hits rather than inventing one for it. That silence is why the mistake is invisible, and the
  systemic cause was narrow: `first-hit` and `last-hit` are emitted by exactly one direction, for
  exactly one role each, and nine of the first fourteen findings were a device reaching for one of
  those two on some other role.

  The check lives in `lib/core/reachability.ts`, because reachability belongs to **neither layer**:
  a device cannot see it without naming a template (invariant 3) and a template cannot see it at
  all, so it can only be asked from outside both, by something handed both. It walks the resolver's
  own `selectPatterns` at each of §12.2's three density detents rather than restating band
  fallback, so it moves automatically if that policy does. "Reachable" therefore means *selected* —
  `selectPattern` takes `candidates[0]`, so a variant that is never first at its band contributes
  nothing, which is the whole difference between this and grepping a template for slot names.

  It separates three facts and only one of them is a device-folder bug:

  | finding | what it means | whose fix |
  |---|---|---|
  | dead slot | the role is patterned and the authored slot is not among what it emits | the device folder |
  | unpatterned role | the role is requested and no direction authors a variant for it | nobody's yet |
  | unrequested recipe | no direction asks for the role at all | a template (#81) |

  The middle one is why an empty reachable set is never a finding: there is no variant for a slot
  to be missing from, and Ambient Dub's `texture` says why a direction may honestly decline to
  author one. It produces an asymmetry worth stating rather than smoothing over — the Tracker
  Mini's chord `pad` keeps a `first-hit` entry while its chord `stab` lost one, because `stab` is
  patterned and `pad` is not. Deleting the `pad`'s would destroy authoring on the strength of a
  template nobody has written.

  Two fixes are legitimate and a third is not. Removing the gesture is always honest. Moving it to
  a reachable slot is honest when the musical claim survives the move — a flam on the hit the
  variant leans on is the same gesture as a flam on the entry, where a flam on every backbeat is a
  different part — and the TR-8S's `flam` and the Tracker Mini's `reverse-sample` moved for that
  reason, each being the library's only user of a declared per-step lane. **Adding the slot to a
  template to make the recipe right is not a fix**: a device folder does not get to author rhythm,
  which is what §4.3 already says.
- Every key in an `articulation.set` must appear in this device's `features.perStep`. Zod checks
  it inside the codegen (§9), so an articulation the box physically cannot do fails the build
  rather than a request.
- **And must not appear in `features.perStepUnreachable`** (#514), which is the other half of the
  same boundary: lanes the box really has and a `set` cannot express. `set` is one name and one
  scalar, so three kinds of lane cannot travel in it — one whose value is *another parameter*
  (the Octatrack's `parameter-lock`, the SP-404's `knob-motion`, the MPC's and the Deluge's
  `automation`), one that is stateful (`condition`, `fill`, whose value depends on what the
  previous step evaluated to), and one whose value is a name nobody can know (`sample-lock`,
  `sound-lock`, invariant 5).

  Eight device folders were already drawing that line, each in an `ARTICULABLE_PER_STEP` constant
  beside its manifest with a test to pin it, and the line existed nowhere the schema could read.
  So a ninth box drew it nowhere at all: the Deluge shipped `{ automation: 1 }` on two recipes —
  a lane named, with no destination and no value, which #452 had already removed once from a
  third. The exclusions moved into the manifest, `articulablePerStep(device)` derives what is
  left, and the constant those folders export is now that call rather than a second list to keep
  in step.

  A name in `perStepUnreachable` and not in `perStep` fails too. It excludes nothing while
  reading as if it did, and it would have the manifest saying the box does something and does not
  do it in one breath.

### 3.1 Params are a discriminated union, and authored params are not rendered params

Strings cannot be offset, and mood control needs to move numbers within known bounds. Two further
things the union has to carry, or §3.2's three-state provenance cannot be implemented on top of
it:

- **A verification claim on the authored point, separate from the verification claim on the range
  it sits in.** §3.2 requires these independently. A single `verified` flag — at recipe level or
  at param level — cannot express "the manual gives the legal range but this point value is my
  ear, not the manual", which is the common case for anything a recipe tunes by taste.
- **A claim about *how* it was checked.** A manual page and a reading taken off a unit are both
  citations, but they are not the same claim: the first is re-checkable by anyone holding the
  document, the second only by whoever has that instrument. Left as free text they are
  indistinguishable to the type system, the audit and the UI.
- **A distinction between the authored form and the resolved form.** Provenance is a property of a
  *rendered* value, not of a manifest entry: `derived` does not exist until §7 step 9 has run, and
  a manifest cannot author it. Collapsing both into one `Param` forces the field to be optional
  everywhere, which means nothing downstream can rely on it being present — and "every rendered
  value carries provenance" is precisely the invariant-4 repair.
- **What one setting of it covers, when the answer is not "this part"** (`scope`, #107). A recipe
  is authored per voice, so every parameter in it reads as per-voice, and most are. The Tracker
  Mini's `SWING` and the TR-1000's Pattern Shuffle are authored pattern-wide; the Deluge's `SWING`
  is authored `song-wide, not per clip`. Absent means per-part and stays unannotated; present lets
  §8 phase 6 state it once per device. `pattern` and `song` are kept apart because they are
  different claims, each taken from the scope its own device already committed to in that
  parameter's `note` — the vocabulary carries those claims and adds no reading to them. The
  MC-101's `SHUFFLE` has neither value: its note claims a scope against *steps* rather than
  against parts, and that manifest gives the box three separate tone tracks, so two parts on it
  can genuinely carry two settings. It is not a fifth shared vocabulary (invariant 3): nothing in
  a template names it and nothing joins on it, so it travels device → renderer exactly as `unit`
  and `note` do.

```ts
type Cite =
  | { kind: 'manual';   source: string }   // 'TR-1000 Reference Manual p.42'
  | { kind: 'observed'; source: string }   // 'TR-1000 unit, firmware 1.11'

type Verified = Cite | false               // false = authored, nothing checked against

// Bounds are their own claim. A range can be verified while the point inside it is not, and
// a point can be read off the manual for a parameter whose limits the manual never states.
type NumericRange = { min: number; max: number; verified?: Verified }
```

**Neither `Cite` kind is second-class, and `observed` is not a softer `provisional`.** An
observed value is often the *better* evidence — it is the actual instrument, not a document
describing one. `provisional` means nobody checked; `observed` means somebody did, on hardware.
The kinds are separated for a different reason: they are re-checkable by different people. The
audit (§9) counts them apart so "how much of this device rests on one person's ear" is
answerable, §8 renders them differently, and community recipe sharing (§13) needs the
distinction most of all — a shared recipe citing a manual is verifiable by the recipient, one
citing someone's unit is not.

Two shapes rather than one `kind` field on one shape, so the kinds can diverge later — an
observation eventually wants firmware and unit identity; a manual page wants an edition — without
a second migration across every recipe in the library.

This is not hypothetical. Manuals are incomplete in ways that only show up once you are authoring
against one: a parameter the tables omit, a range stated for one mode and left implicit for
another, behaviour that changed with a firmware revision the document predates. Those values are
worth having and are properly checked — on the instrument. What they must not be is
indistinguishable from the ones read off a page.

**Authored** — what a device folder contains, and the only shape an author ever writes:

```ts
type ParamScope = 'pattern' | 'song'   // omitted → per-part, the ordinary case (#107)

type AuthoredParam =
  | { kind: 'numeric'; name: string; value: number; range: NumericRange
      step?: number; unit?: string
      mood?: { axis: MoodAxis; amount: number }[]
      verified?: Verified            // the *point value*; omitted → inherit the recipe's
      hint?: string; note?: string; scope?: ParamScope }
  | { kind: 'enum'; name: string; value: string; options: EnumOptions
      verified?: Verified            // the *selected option*; omitted → inherit the recipe's
      hint?: string; note?: string; scope?: ParamScope }
  | { kind: 'text'; name: string; value: string
      verified?: Verified; hint?: string; note?: string; scope?: ParamScope }
```

**`text` is for a setting whose scale the manual declines to print**, and that is the whole of it
(#102). The Tracker Mini's granular `Position` has a Range column reading *"Variable"* — the scale
is the loaded sample's own length — and the LFO's `Amount` is printed with no range at all. Neither
can be a numeric without inventing bounds (invariant 5), and neither is an enum, because there is
no option set to be legal against. So they are `text`, and the absence of a legality gate is not a
loophole for citing the point: nobody checked the value, so `verified` is `false` and the guide
renders it provisional. A page belongs on a text point only where the manual really does print the
procedure the value states — and after `sourceAudio` took the one such case (§3, above), no device
does that today.

**Resolved** — what §7 step 9 emits and §8 renders. Nothing downstream of the resolver sees an
`AuthoredParam`, and nothing in a device folder can construct a `ResolvedParam`:

```ts
type Provenance =
  | { state: 'authored';    cite: Cite }
  | { state: 'derived';     cite: Cite; rangeCite: Cite
      from: number; axes: MoodAxis[] }          // 52 → 45, and which knobs did it
  | { state: 'provisional'; from?: number; axes?: MoodAxis[] }

type ResolvedParam = {
  name: string
  value: number | string
  unit?: string
  provenance: Provenance        // required, not optional — this is the invariant-4 repair
  hint?: string; note?: string
  scope?: ParamScope            // carried, never computed — the box's claim, not the resolver's
}
```

`ResolvedParam.provenance` being non-optional is the whole point of the split. It is a type error
to render a value whose provenance nobody decided, so invariant 4 is enforced by the compiler
rather than by remembering. A cited state carries the whole `Cite` and not a bare source string,
for the same reason: the resolver cannot stamp a source without also saying how it was checked,
and §8 cannot render a manual page differently from an observation if the kind was dropped on the
way through. A `derived` value carries two citations that may be of different kinds — a documented
range with a point checked on the unit, or the reverse — because the point and the range are two
independent claims (§3.2) and nothing requires them to have been checked the same way.

**Inheritance.** `verified` omitted on a param means "inherit the recipe's `verified`"; the same
for `range.verified`. A citation written on the param overrides an inherited one, and an explicit
`false` on the param overrides an inherited citation too — more specific always wins, in both
directions. Resolution happens once, in the resolver, before any provenance is stamped; the
inherited value is never re-read downstream.

Only `numeric` params respond to mood, and only those that declare a `mood` entry.
`amount` is authored in device units: "at full darkness this moves 12".

**A device declines a mood axis by simply having no param that declares it.** No capability
check, no special-casing. A device with no drive stage ignores Grit for free.

`NumericRange` and `EnumOptions` are the same shape in different clothes: each carries the set of
values the point may legally take, plus its own `verified`. An enum's option set is a claim about
the *box* — "`909 Bass Drum` appears in the GEN list under BD_E" — and is checkable by anyone
holding the document; the selected option is a claim about *this recipe*, and is taste. They are
separate fields because they are separate claims.

```ts
type NumericRange = { min: number; max: number; verified?: Verified }
type EnumOptions  = { values: string[];         verified?: Verified }
```

Zod checks in the codegen (§9): `range.min < range.max`, `range.min <= value <= range.max` for
numerics, and `options.values.includes(value)` for enums. A param whose authored point sits
outside its own declared range fails the build — that is an authoring typo, not a provenance
question.

**A fact about the panel is not a fact about the parameter, and `note` is the wrong home for it**
(#324). The Muse's CC helper appended one sentence to every value it built — *"the knob carries no
scale and no page maps its position to a CC value, so there is no printed setting for it by hand"* —
and on the rig #324 reported — TR-1000 + Deluge + Muse + Subsequent 37, industrial-techno seed 3 —
**76 resolved parameters carried that tail**, 25 words each, on a page §8 says is read at the
machine and §8/#21 says is usually a phone.

**It was not one claim about one panel. It was two problems in one sentence, and they are worth
keeping apart.**

*It was false on eight of the 41 controls it addressed* (#325). The FILTER and VCA ENVELOPE faders
are drawn on p.38 with five lines across four faders, and p.19 reads a position off them in the
manual's own words. Those eight have a printed setting, and telling a reader there is none is the
invented-hole failure invariant 5 forbids, wearing the clothes of honesty.

*And it was over-worded about the other 33.* The claim itself holds for them — no page maps a mark
on any of them to a value — but they are **not "the rotary controls"**, which is how the report
described them and how the fix was nearly written. p.33 draws the MIXER as six vertical faders and
p.28 calls WAVE MIX *"2 knobs and a slider"*, so seven of the 33 are sliders. A notice worded around
knobs would have silently dropped them out of the claim, which is the same hole in the other
direction.

So what is left after both corrections is one fact about one manual, true of a named 33 controls at
once, and it is declared once on the device:

```ts
type ControlPositions = {
  kind: 'unmapped'
  controls: string      // 'The knobs, and the MIXER and WAVE MIX faders'
  markings: string      // 'unnumbered ticks and lines' — what the panel does print
  exact: string         // 'MIDI CC' — the addressing that is exact
  mapped?: { controls: string; cite: Cite }   // the controls this does not cover, and the page
}
```

**Only the negative case is declarable**, as at `patternEntry` (§8/#65): a panel that prints real
scales needs no field, because the figure beside the control is already the instruction.
`controlPositionNotice(device)` decides the state once for both renderers (#33) and §8 phase 6
prints it **once per device, above that device's settings**, in the same shared block `contentNotice`
and #107's hoisted params sit in — so it survives the sequencer layout without repeating per track.

**The evidence at `controlPositions` is an `unknown` finding and never a citation, which is the
opposite of every other capability fact.** What the declaration asserts is an absence — the manual
was read and it pairs no mark with a value — and a citation names a document that *asserts*
something. No document asserts that nothing asserts it. §2.6/#120's three reasoned non-claims exist
for this, and this is the middle one: `unread` is a named document nobody can open, `cited-against`
is a document answering no, and `unknown` is the documents opened and the reading running out. So
`DeviceSchema` requires `unknown` here and **refuses a page**, for the reason `CLAUDE.md` gives as
*a cited range can still be the wrong range*: a page beside a claim it does not make reads as
evidence and is not. The pages the author read are not lost — they are what the reading *covered*,
so they belong in the finding's `reason`, which both renderers print under the word *undocumented*.
**And the notice's own sentence reports the reading rather than its result.** It says *the manual
was read and no page mapping a mark to a MIDI CC value was found*, which is what the finding holds;
*the manual maps no mark to a value* would be a positive claim about a whole document that nobody
has established. An earlier draft made that claim while opening with *Not established*, which is a
contradiction inside one sentence — the second half asserting what the first half disclaims. The
state belongs in the prose rather than only in the `undocumented` mark, because a mark at the end of
a line is a thing a reader on a phone will miss.

**`mapped` is the one positive claim in the declaration, so it carries a `Cite` rather than prose.**
*A page maps these positions* is checkable by anyone holding the document, which is the definition
of a cited claim in §3.2, and left as free text the page number would be a string inside a sentence
that no audit can see and the next rewording can drop. It renders under the reading, with its own
word, because two claims of different kinds under one word would merge them.

**The decision reads the declaration and never a note's text.** Hoisting by string equality is the
obvious fix and the wrong one: each of those 76 notes began with its own CC number and value, so
only the tail matched, and a fix keyed on whole strings would have left every word of it in place. A rule keyed on
the *device id* is worse — it is not a fact about the Muse, it is a fact about panels that print no
scale, and the next box like it would have to be added to a list nobody would think to look at.

**And it is what stops the notice becoming the claim it replaced.** A panel is rarely uniform, and
the two corrections above are both corrections to the *scope* of one sentence rather than to the
sentence. `mapped` carries the first of them — the eight faders p.19 maps — and `controls` carries
the second, which is why it reads *"The knobs, and the MIXER and WAVE MIX faders"* and not *"the
rotary controls"*. A device-level notice that swept the faders in, or that quietly dropped the
sliders out, would be the same false claim moved up a level.

**The measurement, and the observable it is stated in: on the rig #324 reported, 76 resolved
parameters carried the tail before and zero carry it after, with one notice in its place.** Counted
on `ResolvedParam`s, because a parameter's note is what the sentence was appended to and therefore
what the fix is about; and keyed on `midiCc` rather than on the shape of the sentence, for the same
reason the notice is — a reworded instruction must not quietly stop being counted.

### A modulation is an assignment, not a control (#511)

**Reported from a guide.** `ENV 2 → PITCH DEPTH 13 (-50…50)` sat in the same column, in the same
shape, as `EQ BASS AMOUNT 33` — and the reader had to work out from an arrow in a name which of
the two they were meant to *turn* and which to *route*. That is #500 one layer in: a cable and a
setting were drawn alike until #501 marked the cable, and this is the same reader on the same page
asking the same question about a different pair.

It came with a second complaint. On `deluge-kick-dark`, four consecutive lines are about one pitch
envelope, and the neutral point moves between two of them:

```
ENV 2 SUSTAIN         25   (0…50)    "25 is the note itself, and below 25 goes flat"
ENV 2 → PITCH DEPTH   13   (-50…50)  —
```

Both are bare numbers against bare ranges. Only one says where its nothing is, and a reader who has
just learned that 25 means "no change" is handed 13 on the next line meaning something else.

**A fourth authored kind, because the first three could not say it.**

```ts
type ModulationEnd =
  | { kind: 'stated';  name: string; verified?: Verified }
  | { kind: 'control'; control: string; value: string; options: EnumOptions; verified?: Verified }

type AuthoredModulationParam = {
  kind: 'modulation'
  name: string
  source: ModulationEnd
  destination: ModulationEnd
  polarity?: ModulationControl   // a sign switch, where the box has one instead of a signed depth
  value: number                  // the depth: a point in cited bounds, exactly as a knob's is
  range: NumericRange
  neutral: number                // required. Where the route does nothing, inside `range`
  amountControl?: string         // the depth control's own name, where the panel gives it one
  …                              // unit, step, mood, midiCc, note, hint, module, scope as ever
}

type ResolvedParam = { …; modulation?: ResolvedModulation }   // presence is the discriminator
```

**The test an author applies is whether the reader chooses an end**, and the reason it is that and
not the punctuation is that the punctuation is wrong in both directions on shipped devices:

- The Circuit Tracks' `ENV 2 → FREQUENCY` carries an arrow and is a **knob**. Env 2 *is* the filter
  envelope, p.3 lists the path to frequency as one CC parameter, and there is nothing to pick at
  either end. So do the DFAM's `1→2 FM AMOUNT` and its three `EG AMOUNT` knobs: normalled paths
  with an attenuator on them.
- The Mother-32's modulation carries **no arrow anywhere** and is the realest routing in the
  library, spelled across `VCO MOD SOURCE`, `VCO MOD DEST` and `VCO MOD AMOUNT`.

The issue sized itself at four arrow-named parameters over 28 occurrences and said in as many words
that the figure "is an undercount and should not be used for sizing". Reading the folders bore that
out: 43 routings on three devices, of which 35 are on the box that uses no arrow at all.

**Why the amount is inline rather than nested.** A depth is a point inside cited bounds in exactly
the way a knob's position is — mood may move it, the audit counts its range, the resolver's numeric
path resolves it. Nesting it would have made every one of those consumers ask a second question to
find a number they already knew how to read. What is genuinely new is `neutral` and the two ends.

**Why `neutral` is required.** It was prose in a `note`, on the rows whose author thought to write
one. A field cannot be forgotten on the forty-fourth routing, the three boxes disagree about what
it is — `0` where the depth is signed around zero, `0` where the attenuator only opens upward, `64`
where the box centres a 0-127 control — and a renderer can state it in its own words instead of
each device spelling it again.

**An untyped depth has no neutral, and the inert check may not assume one.** Most of the library
still spells a routing as separate parameters, where `0` is rest on a −5..+5 depth and may be full
negative on a 0..127 one. So §8's `neutral-depth` candidate reads a typed depth at its declared
`neutral`, reads a plain numeric `0` as rest only where its range straddles zero
(`min < 0 < max`), and says nothing otherwise. A depth that declares `mood` is also silence, since
the value printed may not be the value authored.

**Why `stated` is not a claim of hardwiring.** It says only that no separate control on this
recipe's list sets that end. The Mother-32's VCF modulation lands on the cutoff because the panel
gives no say in it; the Deluge's destination is the menu you are standing in and its source is a
press of `(SELECT)` inside that menu. Both are `stated`, and the difference between them is in the
citation and the hint, which are both carried.

**Every end is its own claim.** *This box routes an envelope to the cutoff* and *this box offers
these two sources* are separate from *this depth is 38*, checkable in different places and usually
printed on different pages — so `resolvedClaims` and `authoredClaims` return one entry per
claim-bearing thing rather than one per parameter, `audit` counts each, and a device page renders
each as its own row under the name (§3.2). Counting a routing as one claim would have taken 78
provisional points off the library's totals for no better reason than that they moved inside a
typed shape.

**In ink, six surfaces and one word.** §8's guide opens the line `Modulation — ` — the label form
`Source — ` and `Routing — ` already use — with the two ends and the depth on it, and the neutral
on a subordinate line of its own that the hints toggle never hides. The kit page (§3.7) and the
riff page (§5A) draw the same shape in their own markup, both siblings each, because a reader who
met a routing in a guide must not have to learn a second convention for it somewhere else.

**A `control` end names its control, and that is the operating instruction.** The first cut
rendered the selection alone — `EG / VCO MOD → FREQUENCY` — reasoning that the switch's name was
on the device page where a reader asks which control a citation is about. That was wrong about who
is reading: §8 is at the machine, three switches sit on that panel, and the line said what to
choose while withholding where. So an end renders as `**VCO MOD SOURCE** \`EG / VCO MOD\``, and the
polarity switch takes a segment of its own beside the depth rather than a parenthesis. A `stated`
end has no control by definition, so it stays a bare name — which is how the Deluge says
`Pitch / Transpose: Overall` exactly once. `modulationEndParts` is the shared decision about which
half is which; the words and the markup around it stay each renderer's own (#33). The web guide draws
`ModulationMark`, `CableMark`'s sibling: a wave running into a ring, where the cable is a
symmetrical lead between two plugs, because *plug this into that* and *this moves that* must not
read alike. The mark is `aria-hidden` where the cable's carries a label, and that divergence is
deliberate: the cable's Markdown line has no word for a screen reader to be given instead, and this
one does.

### `midiCc`, and why the resolver writes no sentence at all

**A CC number is a number, and the model carries it as one** (#324, #349, #414). A device declares
it, on a knob or on a switch:

```ts
type AuthoredNumericParam    = { …; midiCc?: number }     // 0-127, optional
type AuthoredEnumParam       = { …; midiCc?: number }     // a switch is as addressable as a knob
type AuthoredModulationParam = { …; midiCc?: number }     // the depth is a control like any other
type AuthoredTextParam       = { …  }                     // no CC: an instruction is not a control
type ResolvedParam           = { …; midiCc?: number }     // carried through, unchanged
```

and `resolveParam` carries it through untouched, beside a `note` that is authored prose and only
authored prose. **Nothing composes a sentence anywhere.** Where the number reaches a reader is a
rendering decision, made where the guide is drawn — §8's phase 6 has it, and §8.1 has why it earns
no subordinate line of its own.

The field arrived because the sentence could not be authored, and it outlived three versions of
that sentence. The Muse first wrote `Send MIDI CC 87 = 54` in the device folder, at authoring time;
mood then moved the value to `36`, so the guide printed `54 → 36` on the line and *"send 54"*
underneath — the number struck through above it. **#324** moved the composition into the resolver,
after mood and after the clamp, which is the only place the number in a sentence can be the number
on the line. **#349** removed the value from the sentence: the Muse is authored on the scales its
screen shows, percent and Hz, and no page maps either onto a CC value, so `Send MIDI CC 67 = 74`
beside `74 %` named a number that lands somewhere nobody has measured. **#414** removed the
sentence. What #349 left was `MIDI CC 87`, and on a control with no authored prose that string was
the *whole* of `note` — a NOTE row whose entire content was a controller number, on 372 parameters
of one box. The lesson the three share is that a value interpolated into prose goes stale and prose
composed around a bare fact was never prose; a typed number does neither.

**A CC and a note are two kinds of claim.** A CC identifies an *automation address* — which
controller reaches this control — which is true of the box, useful to anything driving it, and
silent about the sound. A note adds *control-specific meaning the instruction cannot*: `Bipolar, no
modulation at noon` says what the number beside it means on this control's own scale. §8 keeps them
on different lines for that reason.

`midiCc` reaches an enum as well as a numeric, and deliberately not a text param: a switch is a
control on the panel and as reachable over MIDI as a knob, where a text param is a written
instruction with no control for a controller number to address. `AuthoredTextParamSchema` is a
`strictObject`, so that last one is enforced rather than merely intended.

`ResolvedParam.provenance` is untouched by any of this and stays required (invariant 4). `midiCc`
is not a fifth shared vocabulary (invariant 3) — no template names a CC and nothing joins on one;
it travels device → resolver → renderer exactly as `unit` and `note` do.

### `valueFrom`, the one value a device folder may decline to give

**A stacked chord did not sound** (#433). A Tracker Mini pad spread across three tracks plays one
synth slot, that slot carries its own voice count — printed `Polyphony`, shipping at `1` — and
three tracks sharing one voice sound the last note only. The width was in the guide's own prose,
*"3 notes, one on each of 3 voices"*, and never reached a control.

**No device folder can hold that number.** `AuthoredParam` is device data, and the right value is a
property of the *allocation*: the same recipe is asked for three voices by `industrial-techno` and
four by `ambient-dub`. A recipe authored `3` is silently wrong for the four-note pad in exactly the
way the missing setting was wrong for the three.

```ts
type ParamValueSource     = 'stack-width' | 'device-part-share'   // a closed list, meant to stay small
type AuthoredNumericParam = { …; valueFrom?: ParamValueSource }
type AuthoredEnumParam    = { …  }                        // a width is a number, and so is a share
type AuthoredTextParam    = { …  }                        // an instruction is not a control
type ResolvedParam        = { …  }                        // unchanged: the value is just the value
```

Omitted is the ordinary case. Set, the resolver replaces the point with the named allocation fact,
and the authored `value` is what the control reads when that fact is at rest — a stack width of
one, which is an unstacked part. So the authored number stays real and stays subject to §3.1's
refinement that a point sit inside its own range; it is the floor of the control, not a
placeholder.

**Neither a missing allocation nor an over-wide one is approximated.** A sourced value is a
*requirement* — this many voices, or the part does not sound the notes the guide has already told
the reader to write — so the two soft answers are both refused. A default of `{ stackWidth: 1 }`
would make a caller that forgot the allocation indistinguishable from a part that really is on one
voice, and print `POLYPHONY 1` on a triad: #433 again, reached from inside the engine rather than
from a missing recipe line. Clamping a width into the control's range would print a number the
reader can enter and a chord that plays short. Both throw. `range` is therefore a requirement here
and not a display bound: it must cover every width the pool this recipe sits on can produce, 1 to
the pool's own size, which `test/stack-polyphony.test.ts` holds every device in the library to.
Nothing in the catalogue can reach either throw today; what they guard is the next device, where an
author narrows a range below its pool and nothing else would say so.

**Mood is refused beside it**, at the schema. The count the resolver chose is the count that sounds
the part, and a darkness knob nudging a three-voice slot to two silences a note of the chord —
#433 reintroduced from the other end. Two authorities over one number, and only one of them can be
right.

**A sourced value has not `derived`.** `Provenance.derived` means *mood took it from here*, and it
carries the axes that did it; a `stack-width` parameter declares no mood and can never legally be
in that state. Rendering `1 → 3` would put an arrow where there is no arithmetic and name no axis
behind it. The authority gate is unchanged and still the point's own `verified` — which on the one
parameter that uses this today is `false`, and honestly so: no page says a VAP pad wants three
voices, because no page could. The *range* is the manual's claim and is cited, exactly as §3.2
splits every other value on that box.

**Not a general expression language, and not a fifth shared vocabulary** (invariant 3). No template
names a source and nothing joins on one. Each member is a specific number the resolver already
knows and a device may ask for by name; the second was taken on its own evidence, exactly as this
paragraph said it would have to be. **`device-part-share` is the box's pool capacity divided by the
parts the search put on it** (#424): a Muse left carrying one part still printed `TIMBRE A VOICE
COUNT 4`, so half the instrument was locked away on behalf of nobody, and the same recipe is right
at `8` alone and at `4` sharing. It is one number for the whole device however many parts read it,
which is what lets a `song`-scoped control carrying it hoist above the parts and print once; a
stack width is *this part's* footprint and differs part by part, and the two are not merged.

**Numeric only, and the enum case that asked was answered elsewhere** (#653). An enum whose option
depended on the allocation would need a mapping from a count onto an authored option set, and the
first caller to want one — the Muse's `MULTI MODE`, whose right option depends on how many parts
the box carries *and on what plays them* — turned out not to be a control whose value a recipe
states at all. It is a setup step, and it is `partAddressing`, below.

### `partAddressing`, the setup step a box carrying two parts needs said once (#653)

**The guide allocated voices for two parts on one keyboard and never said how the two are
reached.** The Muse expands to two assignables (§2.1) and the resolver puts two parts on it in 76
of 104 resolves across the shipped directions — `ambient-dub` on every seed. #424 derived the voice
count for that and printed `TIMBRE A VOICE COUNT 4`; nothing printed how a reader addresses the
second timbre. On this box there are two ways, and they are mutually exclusive: `SPLIT` divides the
keyboard at a key (p.104, p.106, *"TIMBRE A will always be to the left of the split point and
TIMBRE B to the right"*), and `MULTI MODE` puts the timbres on two MIDI channels (p.110), under
which *"the STACK and SPLIT buttons in VOICE CONTROL are ignored"*. `MULTI MODE` defaults `ON`, so
a reader who touched nothing was already in the mode where the split does nothing — and every
recipe set it `ON` again, unconditionally, which made the hand-played route unreachable from the
guide.

**Three shapes were on the table, and the second was taken.** Widening `valueFrom` to enums was
the general answer, and its cost is the one the paragraph above already names: a mapping table
from a count onto an option set, on every recipe, for a fact about the whole box. Authoring both
options on every recipe and letting the reader choose is what the guide was doing by saying
nothing. What was built is a **device-level instruction**, because that is what the routing is: a
thing done once for the box before any part on it is set, not a control whose value a recipe
states. `AuthoredParam`'s own note that *a text param is a written instruction rather than a
control* cuts the same way from the other side.

```ts
partAddressing?: {
  played?:    string   // how one player reaches every part from the box's own keyboard
  sequenced?: string   // how a sequencer reaches each part over MIDI
}
```

- **Two routes, each with its condition, because the guide cannot know which.** It knows the parts
  and not what plays them: a player at the keyboard needs the split, a sequencer needs the
  channels, and the same allocation is right under both. So the box authors both in its own
  control names and the reader takes the line that is theirs. Either may be omitted where the box
  has no such route; at least one is required, since a declaration with neither says nothing.
- **Rendered once per device block, and only where the box carries more than one part.** Both
  renderers print a heading counting the parts and one bullet per route — `Played by hand: …` and
  `Played from a sequencer: …` — beside `content`, `controlPositions` and `middleC`, and above the
  hoisted settings, because that is the order it is done at the machine. A box carrying one part
  prints nothing: its default is already right, and an instruction there is noise §8's reader has
  no hands free for. The count is the renderer's to supply, since the device alone cannot answer
  it.
- **Plain text, no full stop.** The routes reach the web guide as React text, where a backtick is
  a backtick, and the renderer adds the label and the stop; the schema refuses both.
- **A cited capability fact at the closed path `partAddressing`**, checked in both directions as
  `middleC` is: a declaration with no page behind it and a page with no declaration behind it both
  fail, `false` is refused, and a box that expands to one assignable is refused because the
  instruction on it could never print. Absence is the third state and the expected one for most
  multi-voice boxes — a drum machine's eight voices or a tracker's eight tracks are addressed by
  the track the reader is standing on, and there is nothing to say.

**What moved on the Muse.** `MULTI MODE` is no longer a parameter on any recipe. The two MIDI
channels stay as `song`-scoped settings: under `MULTI MODE ON` they are the routing, and under
`OFF` p.110 has the box treat incoming MIDI as the local keyboard, so a B channel set to `2` is
inert rather than wrong. Twenty recipes lost one enum line each; the two-part `muse` golden gained
the block and the four one-part riff goldens gained nothing, which is the silence the field
promises.

**The guide's own heading moved to make room.** §8's realisation sentence was headed `Polyphony`,
which is what the Tracker Mini prints on the control this fixes — one word for *how many notes the
part spreads over how many voices* and for *how many voices this instrument may sound at once*,
standing a few lines apart in one guide. A reader who had read the section had every reason to
believe the box's control was covered. The panel's word belongs to the panel, so the heading is now
`Chord voicing` in both renderers (§8).

### `fundamentalPitch`, the one value the song's key may move

**A drum has a definite fundamental, and until #339 nothing could reach it.** `resolveParams` saw
mood and the allocation and never the key, so a kick was tuned identically in C minor and in F#
minor. Whether it *should* move is §4.1's question and a genre's answer; this is the field that
makes the answer expressible.

`fundamentalPitch: true` on an authored numeric says **this control is where the voice's
fundamental pitch is set, in semitones**. Where a request carries `followsKey` (§4.1) and a recipe
carries this, the resolver adds the tonic's displacement from C to the authored point and then
does what it always does — sum it with mood, round to the step, clamp to the range.

- **Absence is the device declining, and there is no capability field.** Exactly mood's shape
  (§6.1): a box opts out of an axis by authoring no parameter that declares it, and out of
  key-following by authoring no fundamental pitch. A `canFollowKey` flag would be a second answer
  to a question the parameters already answer, and the two would drift.
- **A semitone unit is required**, and the schema refuses the flag without one. The marker is a
  claim about arithmetic: `TUNE -45%` is a percentage of a range no manual prints — #338's whole
  complaint — and adding 5 to it produces a number in no unit at all.
- **It goes on the fundamental, not on an interval and not on a played note.** A Matriarch's
  `OSCILLATOR 2 FREQUENCY` is osc 2 against osc 1, so moving it detunes rather than transposes; an
  oscillator whose pitch arrives with the note on the step is #334's trigger note and would be
  transposed twice. A voice whose fundamental genuinely takes two controls marks both, and they
  move together, so the interval between them survives.
- **The same legality gate mood answers to.** An unverified range makes a parameter deaf to the key
  exactly as it makes it deaf to the knobs: moving a value inside bounds nobody checked is
  generating inside a range that may not exist on the instrument.
- **Not a fifth shared vocabulary** (invariant 3). No template names a parameter and nothing joins
  on one. A direction says the part is tuned to the key; which control that is, or that there is
  none, is entirely the device's answer.

### 3.2 Provenance is three-state, because a legal value is not a verified value

Invariant 4 originally read "no parameter value that isn't manual-verified or explicitly flagged
provisional", and §6 then generates values by offsetting authored ones. Verifying the *bounds*
does not repair that. A verified range proves `45` is a **legal** value for the parameter; it does
not prove anyone checked that `45` is the right value for this sound. Legality and verification
are different claims, and collapsing them would let engine arithmetic be recorded with the same
authority as a manual page — and be counted, audited and shown on a device page as though it were
one.

So provenance is three-state, and every resolved value carries one:

| provenance | means | what a guide shows |
|---|---|---|
| `authored` | the point value was read off the manual or the hardware, and `cite.kind` says which | `TUNE 52` |
| `derived` | mood, or the song's key, moved a verified point inside its verified range | `TUNE 52 → 45` |
| `provisional` | the point is unverified (`verified: false`, inherited or explicit) | `TUNE 52`, or `TUNE 52 → 45` where something moved it |

**Two things can move a value, and `derived` carries which** (§4.1/#339). `axes` names the mood
knobs that contributed; `keySemitones` records the displacement the song's key asked for, on a drum
whose direction tunes it. A derived value must name at least one of the two — an empty `axes` with
no `keySemitones` beside it is a value claiming it moved and unable to say why — and neither is
recorded where it did nothing: an axis at exactly 50 is not listed, and a key displacement of zero,
which is every song in C, leaves the value `authored` and says nothing.

`keySemitones` is the displacement **asked for**, not the distance travelled. Where the control
runs out of range the value clamps and the two differ; `from` and the rendered number are always
the truth about the dial, and this is the truth about the request.

**The third column is the same in all three rows, and that is deliberate.** A guide renders the
value, its unit and its range, and says nothing about who checked it. The arrow is not a mark and
does not survive as one: `52 → 45` says what the number *was*, which is a fact about the dial in
front of the reader rather than a claim about its authority — which is also why it appears on a
moved `provisional` point, where there is no authority to claim.

**Three schemes preceded this and each was a smaller version of the same correction.** The first
marked the common case: a warning glyph on nine values in ten, under a legend that opened by
telling the reader nobody had checked any of it. A mark that appears on almost everything carries
no information, and leading with an apology tells a reader the tool does not know what it is
talking about before they have seen a single value. The second inverted it and marked the positive
claim — `· manual` on the cited minority, with the page on a `↳ cite:` line beneath. That was
better and still wrong for the surface it was on: §8 is read standing at a machine with both hands
busy, where a page number is a line you step over on the way to the number and a `title` attribute
has no hover on a phone and no existence at all on paper. So the mark carried a cost on every
line and paid a reader back only at a desk. The third removed all of it and printed nothing, and
overshot: it answered *which value did somebody check* by refusing to answer *which book is this
box's page in*, which is a different question, asked once per box rather than once per value.

**So one hoisted sentence per device block, and nothing else.** It opens a box's section in both
renderers and both layouts, it names the documents the values under it actually rest on, and it
collapses their pages into a single span:

> *This block draws on the TR-6S Parameter Guide eng02, pp.7-10 and the TR-6S Owner's Manual
> eng02, p.17; its values are starting points.*

Five properties carry the whole design, and each one is a thing an earlier draft got wrong:

- **It is derived from what is rendered**, not from the folder and not from the assignments. A
  guide naming a document is telling somebody which book to open, and the honest answer is drawn
  from the settings on the page in front of them rather than from the twenty recipes they were not
  given. `Device.manual` is not the source either — it is a separate assertion nothing keeps in
  agreement with the citations, and it has drifted: a TR-1000 declares its Owner's Manual and every
  range cites the Reference Manual, a different book and the only one that prints a range at all.

  *Rendered* means after #107 hoists. A control one setting of which serves every part sits in
  every part's params and is printed once, above them; counting it per part inflated the Muse from
  141 rendered lines to 155, and the fourteen it double-counted were the MIDI and delay block
  rather than a spread of the panel. `renderedParams` is the reduction, and both renderers call it
  so neither can count its own way.
- **Both legality gates count, not just the numeric one.** The table above pairs `range` with
  `options`, and `ResolvedParam` carried only the range until this sentence needed the other half
  and found it dropped at resolve time. It was not a rounding error: on the Muse the enums alone
  reach pp.53, 57 and 105-111, and they are the only citation of the Minitaur's *Firmware v2.1
  Addendum* and of the TR-1000's *Preset GEN/INST List* — two documents a reader needs and nothing
  named. `ResolvedParam.optionsVerified` carries it, on the same inheritance rules as a range.
- **The verb comes from the counts**, because the obvious wording is usually false. Nearly every
  box here cites its legality gates and leaves its points to taste, so *values come from the
  manual* would claim the manual picked the numbers. It gave the bounds. Four wordings, and the
  counts pick between them: every point cited says *Values … come from*; a strict majority says
  *Most values …*, strict because at exactly half the word is wrong rather than approximate and a
  half-authored folder is a real state; a cited gate says *This block draws on …*; and a cited
  minority of points with no cited gate narrows to *Checked values … draw on …*.

  **The gate is not named, and it used to be.** The draft before this read *Ranges and option
  lists on this box come from …; the settings inside them are starting points* — accurate, and our
  bookkeeping read aloud. `range` and `options` are the words a *type* uses to hold two claims
  apart, and a reader standing at a rack has to parse that distinction before the sentence resolves
  into anything they can act on. *Draws on* claims exactly what the citations support without
  asking for any of it. What the reader actually needs from §3.1's split is the second clause, and
  it says it in five words. `citedShare` still counts the two gates apart, because deciding which
  branch to take needs the distinction even where saying it out loud does not.
- **Pages collapse to a span and never to a list.** `pp.27-111` covers pages nothing cited, and
  that overstatement is the point: the sentence exists so a reader knows which book to have open
  and roughly where. The accurate answer for that box is eighteen page numbers, which nobody reads
  at a rack. A wide span is a fact about the box — the Muse's block really does run from an
  oscillator range on p.27 to the MIDI chapter on p.111 — rather than a defect in the summary.
- **A box citing nothing gets no sentence**, rather than a sentence saying so. The absence is not
  a claim, and the count that would reveal a rot lives where a project can act on it.
- **The machinery reads claims, not parameters** (#478). `citedSources`, `citedShare`,
  `dominantRangeCite` and `citationSentence` take `CitationClaims` — a point, a range and an
  option set, each a `Verified` — and two projections produce them: `resolvedClaims` from a
  guide's rendered params, `authoredClaims` from a device folder's authored ones with the
  recipe's citation inherited on §3.1's rules. Before this the input was `ResolvedParam`, so a
  surface holding authored params and no song had to run them through the resolver, carrying a
  centred mood it did not have, purely to render a sentence. The claims are what both stages
  hold. `test/citation-sentence.test.ts` asserts the two projections agree on every recipe in
  the library, so the kit session's sentence cannot become a second answer to the guide's
  question.

**A locator is not a title, and the library writes five shapes of one.** #173 was five files under
one tagged corpus reading as five documents; the same defect returned through the OP-XY's
`§18 pp.77-83, one sampler per section`, which no anchored page pattern matches, so a guide printed
a section sign and a clause of prose where a book's name goes. The rule is that the document is the
first comma-separated segment and everything after it locates something inside it, which is what
the five shapes are all instances of rather than a sixth rule beside them. Pages are read from the
whole string, so a section reference carrying pages still contributes them, and an observation is
exempt because its firmware sits past its comma. `test/citation-sentence.test.ts` asserts the
property over the whole catalogue rather than over fixtures, because the next shape will be
authored in a device folder and no fixture would see it.

**Be exact about where the rest of the evidence went.** `ResolvedParam.provenance` is still
non-optional and `npm run audit` still counts every state — invariant 4 in full — and a device
page reports, for one box, how many of its points and ranges are cited and to which *documents*
(`rangeDocuments`, names without page numbers), which capability facts are unsettled and in what
state, and four citations of its own with pages: panel span, warm-up, quick tune, calibration.
Since #410 it also reports the page behind each individual value, which is the half that used to
land nowhere.

**No *guide* carries a per-value citation, and none will.** *Where did `DECAY 38` come from* was
answerable on the guide's `↳ cite:` line, and the block sentence does not answer it: it says which
documents that box's numbers rest on and across which pages, not which of them backs one line.
That was the real cost of #394's decision, and it was accepted because §8's reader is standing at
a machine and is not asking the per-value question — a page number beside a value is a line you
step over on the way to the number, a `title` attribute has no hover on the phone §21 designs for,
and neither exists on paper. Restoring a mark to a guide's lines re-buys that cost and is not the
repair.

**The repair is the device page, and it landed at #410.** Its `Parameter sources` panel answers
*where did this number's bounds come from* for every authored parameter on the box, which is the
question a reader at a desk asks and §8's reader does not. Four decisions carry it:

- **The name is ink; the evidence is behind it.** Every parameter name renders in monospace at
  every width, because a reader arrives holding `DECAY` and the panel is useless if `DECAY` cannot
  be found on it. Each name is a `<details>` summary, because a box in this library authors up to
  1,328 parameters across its recipes and a flat list of them all is a page nobody scrolls.
- **Grouped by the panel module the manifest names, and by the recipe's role where it names
  none** — never an `Other` bucket. Two thirds of the library declares no module, so a
  module-only grouping would leave most boxes as one heap; `Other` names nothing and would report
  an author's honest silence as a hole, which is invariant 5 read backwards. The fallback is per
  *parameter*, not per device, so the minilogue xd's seven modules and its one unmoduled `SWING`
  both group correctly.
- **One row per recipe, and identical names are not merged.** The TR-1000 reads `DECAY` off five
  pages of one manual because five instrument types print their own tables; de-duplicating by name
  would keep one of the five and discard the rest silently, which is the failure this issue exists
  to end. Each row names the recipe's title, role and character, because a page reference a reader
  cannot match to the line in their hand is not an answer.
- **The three claims stay three claims.** The point's citation, a numeric range's and an enum
  `options`' are separate columns, resolved through the same `effectiveVerified` the resolver and
  the audit use, and the two words for an absence stay apart: a point nobody checked is
  **provisional**, bounds or an option set nobody checked are **unverified**.

Nothing had to be re-authored for any of it: `ResolvedParam.provenance`, `range.verified` and
`optionsVerified` already carried every citation, and the audit already counted them. It was a
rendering gap. The two facts §2.6 records as the same gap — a capability fact's `reason`, and the
page behind a `cited-against` — landed on the same surface and in the same shape.

Skimming a single line a reader still cannot tell *unmarked because it is a starting point* from
*unmarked because nobody got to it yet*; that was already true under the second scheme for the
provisional majority, and it is now true uniformly. The block sentence is what makes that a
convention rather than a silence: it is stated once per box, in the reader's path, and it is
wholly true of every line beneath it.

**The one thing this must never do is let the absence of a mark become a claim.** A fact that was
honest only because it wore `· unchecked` has to say its state in its own prose or not be printed
— see §2.6, where every unsettled content and control-position state opens by saying it is not
established, and §8's `noteDurationText`, which says outright when how a box ends a note is not
established here.

`cite.kind` is orthogonal to the three states. It does not add a fourth: an observed point is
`authored`, exactly like a manual one, and carries the same authority in the resolver. What it
changes is what a **device page** and the audit can count — the two split manual from observed on
points and on ranges precisely so that "how much of this box rests on one person's unit" stays
answerable.

`verified` therefore attaches to two things independently, which is why §3.1 gives the range its
own `verified` rather than one flag per param:

- **The range is the legality gate.** A `derived` value needs a verified *range* to be legal at
  all. If the range is unverified, mood must not move that parameter — the engine leaves it alone
  rather than generating inside bounds nobody checked. This holds even when the point itself is
  impeccably cited.
- **The point is the authority gate.** It decides `authored` vs `provisional`, and nothing else.

**The same split governs enums, and `options` is where their legality claim lives.** An option set
read off the manual says what the box offers; it says nothing about which option suits this sound,
so a cited `options` leaves the selected value provisional unless someone checked *that*. The
parallel is exact:

| | legality gate (cited independently) | authority gate (provisional when it is taste) |
|---|---|---|
| numeric | `range` | `value` |
| enum | `options` | `value` |

This was got wrong once. `options` was a bare `string[]` with nowhere to hang a citation, so
citations for option sets landed on the param — asserting that the *choice* was manual-verified
while intending only that the option exists. That is the identical defect the step 1 review found
in numerics, where `range` was a bare tuple and the legality gate had no representation at all.
Repairing it for numerics and not for enums is what let it recur.

The two gates are orthogonal, so all four combinations occur and the state function is total:

| point | range | mood declared | state |
|---|---|---|---|
| verified | verified | yes, and moved | `derived` |
| verified | verified | no, or mood at 50 | `authored` |
| verified | unverified | — (mood inhibited) | `authored` |
| unverified | verified | yes, and moved | `provisional`, still shown as `52 → 45` |
| unverified | either | no | `provisional` |

**`provisional` dominates `derived`.** Moving an unverified point inside a verified range is
legal — the result is in-bounds — but it inherits no authority the starting point never had, so
the state stays `provisional` while `Provenance.from` still records the move. The alternative, refusing to apply
mood to provisional params, would make a device with an unverified recipe silently ignore the
knobs, which reads as a bug and hides the debt instead of showing it.

`patch` entries (§3.3) and `articulation` values (§3) carry the recipe's citation on the same
inheritance rules and are `authored` or `provisional` only — mood never touches them, so `derived`
cannot arise there.

The audit script (§9) counts three things separately, because they are different debts:
provisional points, unverified ranges, and **mood-inert params** — those that declare a `mood`
entry but sit in an unverified range, so the axis they advertise does nothing.

It then splits the *cited* remainder by `cite.kind`, reporting manual and observed counts on
their own columns for points and for ranges. Those are not debts and are never findings; they
answer a different question, which is how much of a device is documented versus how much rests
on one person's unit. Each half is total — every param is exactly one of manual / observed /
provisional on its point, and every numeric exactly one of manual / observed / unverified on its
range — so a case that stops adding up is a case that was added without a home.

### 3.3 Semi-modular recipes

A patchable device's recipe is a patch list plus knob positions, not knob positions alone.

**A cable carries three claims, and they are not the same kind of claim:**

```
the `from` jack exists          documented — one page
the `to` jack exists            documented — one page
connecting them is right        taste
```

That is exactly the shape of a numeric param — `range` cited, point authored by ear (§3.1) — and
exactly the shape of the enum repair — `options` cited, selection taste (§3.2). Three unrelated
device kinds have now pushed on the same assumption, so the assumption is what was wrong.

**A jack existing is a fact about the device, not about the cable.** So the device declares its
patch points, cited once each, and a recipe references them by name:

```ts
// on the Device
jacks?: {
  id: string                   // section-qualified: 'VCO A · FM 1'
  direction: 'in' | 'out'
  signal: JackSignalKind[]     // what a cable in this socket carries. Required.
  clock?: ClockTransport[]     // §10: this is the socket clock uses, over these transports
  note?: string                // the page describing this jack lives at `jacks[<id>]` — §2.6
}[]

// on the Recipe
patch?: {
  from: string                 // a declared jack id, direction 'out'
  to: string                   // a declared jack id, direction 'in'
  note?: string                // which normal this replaces, or that there was none to replace
  verified?: Verified          // whether *this connection* is the right choice. §3.1 inheritance.
}[]
```

The alternative — three `verified` fields on the entry — was rejected: it copies one jack's
citation onto every cable that touches it (twenty-seven cables restating a handful of pages) and
makes each cable responsible for facts that belong to the box.

**Zod refuses a patch entry naming a jack the device does not declare**, and refuses a cable that
leaves an input or arrives at an output. This is the same check, at the same level and for the
same reason, as an articulation's `set` keys against `features.perStep`: the capability belongs to
the device, the recipe only references it, and a mistake fails the build rather than a request
(§9). Before it existed, a typo in a jack name rendered happily and sent a reader hunting for a
socket that is not on the box. Jack ids are unique within a device, as voice ids are.

**Ids are section-qualified because panels reuse names.** `IN` is silkscreened in five sections of
one panel in the seed set; `PITCH`, `SYNC`, `LEVEL`, `TRIG` and `FM 1` all repeat. A bare `IN`
is unresolvable standing at the machine.

**What a patch entry's own `verified` claims is now exactly one thing: that this connection is the
right choice.** Not that the jacks exist — their declarations say that. So a cable somebody
patched because it sounded good is `false` and renders provisional, which is the honest answer;
a cable the manual itself instructs — "Patch the ENV B output jack to the S&H section's TRIG
input jack" — carries the page that instructs it. Inheritance is §3.1's, unchanged: omitted
inherits the recipe's, a citation overrides it, an explicit `false` overrides an inherited one.

**`clock` is what stopped §10 inventing silkscreen** (#103). The rack drew `CLK OUT` and `CLK IN`
on every panel, derived from `canSendClock` and `canReceiveClock`. Those two booleans say a box
can sync; nothing in them says what is written beside the hole, and on the two boxes whose manuals
are in `manuals/` the derived answer was wrong both times — a Tracker Mini's bottom edge reads
`Line In / Line Out / MIDI In / MIDI Out` and has no clock jack at all, and a TR-1000 has a
`CLK OUT` but no clock input jack of any name (its minijack clock input is `TRG IN`, and only once
the project parameter `Trig In` is set to `Sync`). A renderer answering a question the data cannot
answer is invariant 5's fault in a new place.

So a jack says it carries clock, and the rack labels the socket from the jack's own id and its own
citation. **Keyed by transport, because the socket moves with it**: the TR-1000 takes clock at
`MIDI IN` over `midi-din` and at `TRG IN` over `analog-clock`, so a single socket per box would be
wrong for every rig that resolved the other. It is a *list* per jack for the mirror case — one
hole speaking two protocols, as `TRG IN` does — while two jacks claiming one transport in one
direction is refused, because that would leave the renderer choosing which socket a reader should
patch. A device that declares none gets a socket with no label, which is the honest rendering of
"this box syncs, and nobody has read its rear panel yet" — true of twelve of the fourteen.

**`signal` is the semantic cable vocabulary; `clock` stays the clock transport selector.** They
sit next to each other and answer different questions, and the split is the point:

```
signal   what is in the cable          audio, cv, pitch-cv, gate, trigger, clock, midi
clock    which wire protocol carries   'midi-din', 'din-sync', 'analog-clock', 'usb', …
```

`signal: ['clock']` says a reader plugging in here is carrying tempo. `clock: ['midi-din']` says
*over MIDI DIN*, which is what selects a socket once a rig has resolved a transport — the whole
point of #103, since the TR-1000 takes clock at `MIDI IN` over `midi-din` and at `TRG IN` over
`analog-clock`. Folding the two together would either lose the transport, putting the cable in the
wrong hole on every box that syncs two ways, or push transports into the semantic vocabulary and
reopen it. So both stay, and the schema checks the one implication that must hold: **a jack with
`clock` carries `clock` in `signal`**, because a manifest telling the rack a socket takes tempo
while telling a signal-aware consumer it does not is worse than either answer alone. The converse
is deliberately unchecked — a socket can be read as a clock output while the transport question is
still open, which is the Cascadia's `MIDI / CV · MIDI CLK` today.

**`JackSignalKind` is closed where `ClockTransport` is open, and that is not an inconsistency.** A
transport is engineering a manufacturer can invent, so a closed union guessed here would reject a
legal manifest. What a cable *means* is not like that: `audio`, `cv`, `gate`, `trigger`, `clock`,
`pitch-cv` and `midi` are the vocabulary the manuals themselves use, and a socket outside them is
a signal nobody could describe to a reader standing at the machine. If one turns up, adding a member is the
honest change, and the compiler names every place that has to think about it — which an open
`string` would have hidden.

The members are meant to be **disjoint**, so a list means "this hole really does carry two
different things" and never "the author could not choose". `gate`, `trigger` and `clock` are one
waveform electrically and three different things to the reader, and which of the three is beside
the hole is the entire question when somebody is deciding what to patch. The real plural cases
earn it: a DC-coupled input the manual itself offers for audio-rate modulation is `['cv', 'audio']`
(the Cascadia's ring modulator inputs, in its own words on p.68), a socket whose meaning a setting
chooses is `['clock', 'trigger']` (the TR-1000's `TRG IN`, where p.32's `Trig In` decides), and a
passive multiple whose manual says "any signal entered here" carries all five analog kinds and not
`midi` (the Crave's `MULTIPLE`).

**`pitch-cv` is separate from `cv`, and a pitch jack does not also carry `cv`.** Electrically they
are one thing, and this vocabulary is not electrical. What decides it is a consumer matching an
output's kinds against an input's: with a single `cv` member, an LFO output and a 1V/oct pitch
input share it, so the LFO reads as a legal thing to plug into the note socket — invariant 5's
failure in its usual shape, a plausible answer to a question the data could not answer, and worse
than the authoring cost of the split because the reader is *told* to make the patch.

The rule for authoring the split is **what the voltage means, not how it is scaled**: `pitch-cv` is
the socket a note's pitch enters or leaves by. `VCF · FM 2` on the Cascadia is the jack that tests
it — p.49 says it "accepts 1 V/oct signals" and is "ideal for tracking keyboards", and it stays
`cv`, because what arrives there is a filter cutoff however it is scaled. 1V/oct is evidence for
`pitch-cv`, not the definition of it.

**A consumer matching these must not use raw set overlap.** Disjointness fixes the false positive
above and creates the mirror false negative: a keyboard CV output is `['pitch-cv']`, a filter FM
input is `['cv']`, and patching the first into the second is a real and useful cable that no longer
shares a member. Pitch is usable wherever plain control voltage is wanted; the reverse is what must
be refused. So routing wants a **compatibility relation** — `pitch-cv` accepted by `cv`, one way —
and not an intersection. Building it on intersection would trade this section's false positives for
false negatives and look correct while doing it. The type system cannot enforce that; this
paragraph is the place it is written down.

**Required, for the reason `direction` is required.** It is a property of the hole that the page
describing the hole already states, so it costs one word beside a citation the manifest was
writing anyway — and every consumer that does not have it has to guess. §10 is the standing
lesson: the rack derived `CLK OUT` and `CLK IN` from two booleans and was wrong on both boxes
whose manuals could check it. "Is this an audio hole or a CV hole" is that same question one field
earlier. It is not separately cited, again like `direction`: the jack's one entry at `jacks[<id>]`
(§2.6) is the page that says this socket exists and what it does, and those are not two pages. So
a jack whose signal an author cannot settle from that page must not be declared with a guess here
— a wrong `audio` reads exactly like a read manual.

**This is not a fifth shared vocabulary** (invariant 3). That invariant is about the join between
templates and devices: templates never name a device, devices never name a genre, and the closed
unions that cross that line are `Role`, `Character`, `MoodAxis` and `PatternSlot`. `signal` never
crosses it. No template mentions a jack, a socket or a signal kind; it is device data, read by the
device layer and by §10's rack, on the same side of the contract as `direction` and `polyphony`.

**What reads `signal` today: the voice-control pass** (`routeVoiceControl`, §7). **A rig gets one
voice-control source**, chosen once and allocated outward — not a best source per target. Four
steps: build every box's section-paired output bundles and rank them all together; the winner's
*device* is the rig's source; targets are the *assigned* boxes with a section-paired input bundle,
minus the source; then the source's bundles are allocated to targets in `deviceId` order, one each
and none reused.

**Choosing per target was wrong, and the way it was wrong is instructive.** Two boxes that each
take pitch and gate — a Cascadia and a CRAVE — were proposed as each other's source in the same
result. Every cable was individually true and the pair was a rig nobody builds. Excluding the
chosen source from its own target list is what removes it, and it also states the obvious thing the
per-target shape never did: a box does not patch into itself.

**A bundle is a section's pitch-and-gate pair**, paired on the section its ids are qualified with,
because a note and the gate that sounds it leave a box together or not at all. Pairing on kind
alone gives the cross product: the Metropolix's four track outputs become four pairings, two of
them splicing one track's pitch to the other track's gate. It is also what puts the cable in the
right hole at the other end — `ENVELOPE A · GATE` is a single-purpose gate input on the Cascadia
and sorts *ahead* of `EXT IN · GATE`, so on kind alone a reader would be told to patch the note into
one section and its gate into another. `ENVELOPE A` has no note input, so it forms no bundle. An id
with no separator declares no section and pairs with nothing, which is the honest reading of "ids
are section-qualified" and makes an unqualified fixture form no bundles rather than accidental ones.

**Single-purpose** — exactly one declared kind — is what makes "primary" a definition rather than a
hope, and it is what keeps this pass out of §7.4's way with no special case: a socket carrying clock
as well as gate carries more than one kind, so the one clock cable §7.4 decides is never restated
here. It also matters on real hardware: the Cascadia declares five gate outputs, three of them
`['gate', 'trigger']` end-of-stage pulses, and membership alone would have told somebody to play a
synth from an end-of-attack trigger.

**Ranking** is the resolved clock source, then `clock.preferredSource`, then `deviceId` and the jack
ids by code unit (§7.2) — the first key because the box already driving the rig is the box the
reader is standing at, the second because "my job is to drive a rig" is the same claim whether the
cable carries tempo or notes, and the rest to be deterministic rather than right. The jack keys also
order one box's own sections, so `TRK 1` is allocated before `TRK 2`. Pure: no seed, no mood, no
occupancy, so a reroll re-cables nothing unless it moves a part onto a different box.

Outcomes are explicit rather than inferable from an empty list, because the empty cases mean
different things (§7.3). On the patch: `routed`, `no-compatible-pair` (something takes pitch and
gate and nothing here can drive it — a gap a reader can act on), `no-target` (a rig of grooveboxes,
missing nothing). On a target: `routed`, `no-compatible-source`, and `source-exhausted` — a
Metropolix has two tracks, so a third synth is one track short, and telling somebody nothing can
drive it would send them shopping for the thing they already own. Audio is not in scope: §8 already
says where the outputs go, and `io` rather than `jacks` is what says it.

**A position would hang on a jack declaration**, and that is a second reason to have the list.
§10's rack draws inter-device cables and cannot draw a cable between two jacks on one panel,
because `PanelFeature` has no jack and there are no coordinates to draw between. Nothing here
carries a position and adding one is its own piece of work — but it would extend this list rather
than having to invent it first.

### 3.4 Character is a vector

The six characters are three opposed pairs. Representing them as a vector gives a distance
function for free, which is what recipe fallback and mood-driven character selection both need.

```ts
type Character = 'hard' | 'soft' | 'bright' | 'dark' | 'clean' | 'dirty'

const CHAR = {
  hard:   { force:  1, tone:  0, grit:  0 },
  soft:   { force: -1, tone:  0, grit:  0 },
  bright: { force:  0, tone:  1, grit:  0 },
  dark:   { force:  0, tone: -1, grit:  0 },
  clean:  { force:  0, tone:  0, grit: -1 },
  dirty:  { force:  0, tone:  0, grit:  1 },
}
```

`hard → dark` is sqrt(2) (orthogonal, acceptable substitution).
`hard → soft` is 2 (direct opposite, refuse).

**`Character` is a shared vocabulary, not a device-private detail.** Templates author it per role
request (§4), devices key recipes on it (§3), `CHAR` defines the geometry both sides rely on, and
mood resolves it (§6.2). It crosses the template/device boundary exactly as `Role` does — which is
why invariant 3's original "roles are the only shared vocabulary" was false from the moment §3 was
written. `Character` is now governed on the same terms as `Role`: closed, small, and never
extended for one device's convenience.

### 3.5 Recipe selection has three outcomes

23 roles x 6 characters = 138 slots per device; you author 15–20. Exact match fails
constantly, and "no recipe → gap" is wrong: the device *can* do it, you just have not
authored that flavour yet.

```ts
const scored = recipesForRole
  .map(r => ({ r, d: dist(CHAR[r.character], CHAR[want]) }))
  .filter(x => x.d < 2)                                        // never substitute an opposite
  // tie-break by UTF-16 code unit, never localeCompare — see §7.2
  .sort((a, b) => a.d - b.d || (a.r.id < b.r.id ? -1 : a.r.id > b.r.id ? 1 : 0))
```

| outcome | meaning | guide renders |
|---|---|---|
| `exact` | authored for this `(role, character)` | normally |
| `substituted` | nearest neighbour within distance < 2 | "using the dirty variant; nothing dark authored here" |
| `unvoiced` | assignable exists, no usable recipe | a gap — but the fix is authoring, not buying |

`unvoiced` and "your rig cannot do this" are different failures and the UI must distinguish
them, because they imply different actions from the user.

**`unvoiced` is a gap reason, not an assignment.** It does not fill the request and does not
occupy the assignable — it surfaces as the `no-recipe` gap of §7.3, which names the voice that
could have carried the part. The distinction this section draws is a *reporting* distinction and
is recovered there, never in the objective.

### 3.6 The kit section: a box's drum sounds, with no song around them

**Twenty-seven boxes in this library author a drum sound that needs nothing loaded, and
twenty-four of them author four or more** — the second figure is the one that renders a panel,
because of the threshold below. Until #478 no surface said either. The product's every other
output is a guide, and a guide needs a direction, a rig, a mood and a seed. Somebody who owns a
mono synth and a recorder therefore got told, by each guide they generated, that they had no kick
— while the CRAVE's five kit recipes sat in the manifest with cited values on them.

So the device page carries a **Build a kit** panel: that box's drum-role recipes, rendered as
patches to build and record, ordered the way somebody sampling a kit works.

**It is a selection, and the whole point is that it is only a selection.** Nothing resolves, no
template is imported, and no recipe was written for it. `kitRecipes` (`lib/studio/device-page.ts`)
filters and orders; the panel renders what the guide already renders. That is what lets the
section exist on a page reached with no rig and no direction — and it is equally the limit: there
is no mood here, no arrangement and no step pattern, because all three are properties of a song
this reader has not asked for.

Four rules decide the content:

- **Twelve roles, ordered for the hand rather than the register.** `kick`, `snare`, `clap`,
  `rim`, `tom`, then `closed-hat`, `open-hat`, `ride`, `metallic`, then `ghost-perc`, `noise`,
  `impact`. §1 files `ROLES` by register because that is how a *direction* reaches for a part;
  somebody at a box with a recorder lays the skins down first, puts the metal over them, and
  reaches for the fills last. So `tom` moves up beside the other struck heads and `ghost-perc`
  drops past the metal. The tonal roles, `sub`, `bass-mid` and `texture` are what a kit plays
  *under*; `riser` and `sweep` last bars rather than one shot. `impact` is the §4.2 transitional
  role that stays, because a one-shot is what it already is.
- **A recipe declaring `sourceAudio` is excluded** (§3/#101). That field is the line between
  making a sound and finding one: a recipe carrying it tells the reader to go and load audio the
  box does not generate, which is the opposite of the question the panel answers. It is what
  separates these boxes from the samplers, which author plenty of drum-role recipes and not one
  kit sound. Per recipe rather than per device, because the MPCs do both.

  The line got sharper at #516 and did not move: a recipe declaring `soundSetup` **makes** its
  sound — the box generates it and the reader selects it — so it is on the same side as an
  oscillator patch. No such recipe serves a kit role today, so nothing here changed; what changed
  is that a supertone recipe is no longer excluded for a reason that was never true of it.
- **Four or the panel does not appear.** The claim is *this box can make you a drum kit*, and
  over one sound it would be false. The three boxes below the line author two `noise` recipes,
  two `kick` recipes and one `metallic` — one voice at a couple of characters. Below four the
  recipes are still on the page in every other section; what is withheld is the claim.
- **Manifest order inside a role, so duplicates stay distinct.** The Cascadia authors two kicks,
  two `metallic` and two `noise`, and they are different patches. De-duplicating by role would
  pick one of each and drop a third of the kit — the same collapse `Parameter sources` refuses by
  name, for the same reason.

**Placement is between the orientation blocks and the citations**, after `Provenance` and before
`Parameter sources`. A reader who has just been told what the box is and what it rests on is in
a position to be told it can build them a kit; the same panel under `Parameter sources` would be
a build instruction filed behind a bibliography.

**Where to record it is deliberately absent.** That is a fact about the *other* box in the rig —
measured at #478, 47% of two-box rigs contain a part whose recipe sends the reader looking for a
sound the other box has an authored recipe for — and it belongs with the rig-derived prose, not
on a page that knows one device. The panel names no destination — §3.7 settles what the *session*
may say instead, and it is not a box in the rig.

**The markup is this surface's own, sharing the guide's two settled decisions.** §10's monospace
value treatment and #385's module boxes are how a parameter reads everywhere in the product, and
a reader arriving from a guide must not have to learn a second convention; `paramLabel` and
`groupedParams` are shared for that reason, since which lines belong together is structure. The
rest is written here. §8.1's `Instruction` reserves a hint column that a toggle controls, and
there is no toggle on a device page — a hint rendered into that column would be invisible.

**Every entry is a closed native `<details>`, and both halves matter.** The long case is
twenty-two sounds with up to forty-three parameters on one of them, so an expanded list is a page
nobody skims — #410's finding about the panel below, reached again. Native, because the device
page is a server component with no client boundary: every value is in the prerendered HTML, so a
crawler and a reader with no JavaScript receive the whole kit whether or not anything can open it.

**Two things the guide does not print appear here, and each is a correction rather than an
addition.** A hint is visible, because §8.1's argument for hiding one is about a reader at the
machine with a page they have outgrown, and this reader is deciding whether to build the patch at
all. And a `pattern`- or `song`-scoped value is marked as one — roughly one parameter in ten here
declares a scope, and unmarked, a reader working down a kit would set it again for every sound.
**No provenance mark and no per-value citation**, exactly as invariant 4 requires of ink: the
per-value answer is `Parameter sources`, one section below, under the name printed here.

**What this issue was for.** Judge it not by whether the page renders but by whether somebody
with two boxes stops seeing a drum gap. If it gets used, that is the evidence for the standalone
kit guide #478 defers; if it does not, this saved that work.

### 3.7 The kit session: a destination the reader owns, in three renderings

§3.6 selects the sounds. This is the model the surfaces are built against, and it adds exactly
two things to that selection: **what each sound is going to be called**, and **which core kit
sounds this box is not going to give the reader**. `kitSession` (`lib/studio/kit-session.ts`) is
pure, returns `undefined` where §3.6 declines the claim, and draws nothing.

Three things render it: §3.6's panel on the device page, the Markdown below, and the standalone
page at `/devices/<id>/kit`. None of the three parses another's output.

**The destination is `reader-supplied`, and that is the only answer this surface can honestly
give.** It means *the reader's own recorder, sampler or DAW — whatever they have*. §3.6 refused
to print a destination and was right to: what it refused was an **in-rig** one, "record it into
the Digitakt", which is a claim about a second box a page reached with no rig has never been told
about. Naming the reader's own recorder makes no claim about any device at all. It says who owns
the far end of the cable, which is true on every rig, and it is what lets the guide say *record
each hit* without a capability behind it.

**No device gained a recording capability, and none was consulted.** Whether a box can sample is
a fact about that box, `capabilityEvidence` is where such a fact would have to live, and no
manifest states it. Deriving one — "it has an audio input, so it records" — is invariant 5's
failure in a new place, and it is not needed: the destination is not a device.

`kind` is a single-member union on purpose. An in-rig destination is a real possibility once a
surface exists that knows the rig, and the discriminant is what lets that land without every
reader of the type having to guess whether a missing field meant *the reader's own* or *nobody
has looked*.

**Slot names are derived, never authored, and always numbered.** `KICK 1`, `CLOSED HAT 2` — the
role spelled for a label, with its position within that role in this kit. Numbered even where the
role appears once, because the alternative renames an existing slot the day a folder authors a
second kick, and a slot name is what a reader has written on a pad, a file or a strip of tape. A
name a device folder could set would be a device naming something outside its own capabilities,
and two boxes would spell `CLOSED HAT` differently by Tuesday. Derived, it is a pure function of
the manifest and byte-identical anywhere (invariant 6) — ASCII upper case, never `toLocaleUpperCase`.

**Absences are reported against the nine core kit roles, not all twelve** — `KIT_ROLES` without
`ghost-perc`, `noise` and `impact`, which are §3.6's own third group, the fills. A gap is only
honest if it is a gap in something. Against twelve, the Cascadia — which makes a genuinely usable
kick, tom, metallic, noise and impact — would be reported as missing `ghost-perc`, which nobody
was looking for and which is not a hole in a kit. Against nine it reports no snare, clap, rim,
closed hat, open hat or ride, and every one of those is a sound a reader will notice they cannot
play. Invariant 5, aimed at something.

**A routing fact true of the box is said once, above the sounds it is true of** (#496). Six of the
nine boxes with a kit open every recipe with the same sentence, because it is the first thing a
reader of any one of those recipes needs — and laid open, that put 194 identical characters at the
top of all eight Cascadia sounds, two thirds of the page's routing prose, ahead of the half that
says what makes each sound different. `sharedRoutingPreamble` answers with the `routingPreamble`
(§3) every slot carries, if they all carry the same one, and `kitSession` puts it on the session;
`kitRouting` turns it into the sentence all three surfaces print. Each slot then prints its own
half alone.

Two things hold that honest. **The preamble is authored, not a prefix somebody's renderer noticed**
— §3 says why. And **the hoist is all-or-nothing**: one slot out of eight without the fact and
`sharedRoutingPreamble` answers `undefined`, every slot prints its whole composed line exactly as
before, and no header sentence is drawn. A header claim over a page is true of every sound under
it or it is not made. The three boxes that write each routing line whole are the unhoisted case,
and they are what the code path is tested against.

**The boundary, restated because it is the whole shape of this step.** No recipe is written, no
mood applies, no arrangement or step pattern exists, and every `Recipe` in a slot is the same
object the device page and the guide already render, held by reference so a value cannot come to
live in two places. A kit is a set of sounds; a song is what §4 is for.

#### The Markdown a session renders

`renderKitSession` (`lib/studio/kit-markdown.ts`) is the first surface built on the model, and it
is Markdown rather than a page: §8's output is what this product hands somebody standing at a
machine, and a kit session is read in exactly that position. There is no route and no component
for it yet.

It prints the model and nothing else, in this order: the box, one sentence saying what the list
is, **the destination sentence, once**, **the shared routing sentence where there is one, once**,
the block citation, then a section per slot — the slot's name and the recipe's title, its role
and character, its own half of the routing line, its cables, its authored settings — and last,
the core roles the box does not make.

Four things about it are decisions rather than layout:

- **Every slot ends with the hit to record and the name to record it under** — *Record one hit
  with your recorder as `KICK 1`.* The name is the model's, so the label on the pad and the
  heading above it cannot come apart. *One hit* rather than *record this sound*: the difference
  is between something a sampler can trigger and something the reader has to edit afterwards.
- **The reader copy is instructions, not statements about the product.** The destination is
  *Record each hit with the sampler, recorder, or DAW you use*, and the gap section is *Bring
  snare, clap, rim, closed hat, open hat and ride from another box or a sample library*. Neither
  says what this page declines to do, neither claims anything about the rig it cannot see, and
  neither says what the box cannot make — *nothing here makes a snare* is a claim nobody
  checked, and what has or has not been authored is never the reader's business. A recipe with
  no settings prints no `Settings` heading, for the same reason.
- **Routing, then cables, then settings** — the order it happens at the machine, and the web
  panel's order too. §8 prints its patch last because a reader there has the box wired already
  and is working down a list of parts; a reader here is building one patch from nothing, and the
  cables come before the knobs whose meaning they change.
- **The routing fact the whole page shares sits with the destination, not under every sound**
  (#496). Both are facts about the reader's whole session rather than about one patch, and both
  are printed once, in the header, above the sounds they are true of. The header and every slot
  carry the same `Routing — ` label, because it is the same kind of fact at two scopes.
- **One citation sentence for the whole document, over the settings this session renders and no
  others, with no mark or page on any value.** Invariant 4's ink rule exactly as §8 states it,
  and the *same sentence*: `citationSentence` is imported rather than restated, so the two
  surfaces cannot drift apart. Nothing is resolved to build it — `authoredClaims` projects the
  three claims §3.2 counts straight off the authored params, with the recipe's citation
  inherited. There is no #107 hoisting, because a control appearing in two slots is set twice by
  a reader who builds both.
- **Hints always print, and there is no `Show hints`.** §8.1 hides a jog for a reader who has
  outgrown the page; this reader is deciding whether to build the patch at all — the same call
  §3.6 made for the web panel.

The guide's conventions are imported wherever the export exists — §10's monospace values, #385's
module boxes and `groupedParams`' cut, `SUBORDINATE`'s `↳ note:` and `↳ hint:`, `paramLabel`'s
trimmed names, the `` `from` → `to` `` cable. A reader arriving from a guide must not have to
learn a second convention for the same fact.

#### The page at `/devices/<id>/kit`

The panel on a device page folds every sound away, because a device page is read by somebody
deciding what a box *is* and twenty-two expanded sounds is a page nobody skims. This page is for
the reader who has decided: every slot open, in model order, on one address they can send to a
phone, print, or save as Markdown.

- **It exists exactly where a kit does.** `generateStaticParams` enumerates the boxes
  `kitSession` answers for — 24 of the 46 today — and `dynamicParams` is off, so a device with
  three kit sounds 404s rather than rendering a page whose title makes a claim its body cannot
  keep. A folder that authors a fourth gets the page, the sitemap entry and the link with no UI
  edit (invariant 2).
- **It renders from the model, never from the Markdown.** Parsing one renderer's output to
  produce another's is how two surfaces come to disagree about something neither decided. What
  they share instead is `lib/studio/kit-text.ts`, which holds every sentence they both say — the
  title, the lead, the destination, the record action, the citation and the gap — so parity is
  structural and the tests confirm it rather than carrying it.
- **One React reading of a recipe, not two.** `components/catalogue/kit-parts.tsx` holds what is
  *inside* a sound — routing, cables, values, notes, hints, module boxes — and both the panel and
  this page render it. A second interpretation would let a reader who moved between the two find
  the same control described two ways, and neither would be wrong enough to notice. `KitBody`
  takes one thing from its container, `hoisted`, because whether the shared routing sentence has
  already been said is a property of laying every sound out at once — the container's call, not
  the component's. Both containers hoist, and both take the sentence from `kitRouting`.
- **A server component but for two buttons.** Download Markdown hands over exactly
  `renderKitSession` of the session on screen, and Print opens the browser's own dialog
  (§8.2/#12 — no PDF library, then or now). `KitActions` is the only client boundary; everything
  else is in the prerendered HTML, which is what a crawler, a reader with no JavaScript and a
  sheet of paper all receive.
- **Phone first, paper second, both by §21's rules.** One column at every width, wrap rather than
  shrink, nothing that scrolls the body sideways. On paper the buttons and the two navigation
  links go, `.kit-panel` joins `.guide-panel` in surviving the panel-hiding rule, and a slot is
  `break-inside: avoid` — half a patch at the foot of a sheet is a reader turning the page
  mid-build.
- **No song and no controls for one.** No mood, no seed, no direction, no arrangement, no clock.
  §3.7's boundary, unchanged, and asserted as markup.

**`test/golden/cascadia.kit.golden.md` pins the bytes** (`npm run gen:kits` regenerates it), and
`test/kit-golden.test.ts` re-renders it under `LANG=tr_TR.UTF-8` in a subprocess, the same
hostile-locale check the guide goldens carry. The Cascadia is the fixture because it is the box
the section was argued from: eight sounds, two duplicated roles, a patch list on every one, six
of the nine core roles absent — and a front-panel button that plays all of it with nothing else
in the room.

**`test/routing-preamble.test.ts` holds the hoist itself**, on each of the six boxes that authored
the split and on each of the three renderers: the session carries the authored preamble, the
renderer prints it **exactly once**, and every slot prints **exactly its authored tail**. The
unhoisted path is pinned beside it — no shared preamble reported, every slot's whole composed line
still printed, no header sentence drawn.

Structural, and not a similarity measure. The bug was never a wrong byte: every test asserted the
shared sentence was *present*, and a sentence printed eight times passes that. A bound on how alike
two tails may be would replace one blind spot with another — it would fail a box whose sounds
honestly open the same way (the Matriarch's seven kit sounds all really are `VOICE MODE 1`) and
pass a box that had put the paragraph back in different words. What two authors open a sentence
with is prose, and a character count over it is an authoring policy nobody decided.

**There is no HTML golden**, and that is a deliberate asymmetry rather than an omission. The
Markdown is a document whose bytes a reader keeps, so byte equality is the claim worth pinning;
the page is markup whose class names and element choices are ink that will move. What
`test/kit-page.test.ts` pins instead is the two things that must not move — that every
substantive line the Markdown prints appears in the page's text, and that the slots, names,
order, citation and gap match the model — so a restyle costs nothing and a lost cable fails.

#### The preset session: the same two surfaces, for the patches a box ships

[#593](https://github.com/miclip/patchscore/issues/593). A preset belongs to exactly one box and a
riff is rig-agnostic by design, and six issues (#566, #585 twice, #586, #592) came out of pushing
the first through the second. On a device page it is no exception to anything: invariant 3
forbids a device naming a genre and a template naming a box, and a Muse page listing Muse patches
is a box describing itself. The kit above solved the same problem — device-specific content that
is not a song — and its answer is followed rather than a third pattern invented.

**The model is two declarations in the device folder and one join.** §2.6's `factoryPatches`
(#592) is the fact: a name and an optional bank, off a manual page or off the unit (#617), no
description, because what a patch sounds like is a claim a name cannot verify. `Device.patchUses`
is the judgement beside it, keyed to the same `(name, bank)`: *what it is for*, in the words of
whoever knows the box — *Greek modal writing in the Vangelis manner* — and it reads as description
with no hedge, for §5A.5's reason. `DeviceSchema` refuses a use for a patch the box does not
declare and a use declared twice. **It does not refuse a declared patch with no use** (#617). The
check used to, on the argument that a row with a name and nothing under it is not an entry, and
that argument was written when the fact and the judgement came off the same reading of the same
unit, where a patch somebody could name but not describe was an odd gap. A printed list splits the
two: the fact is complete at every name on the page, and the judgement is not and should not
pretend to be, since fifty of the minilogue xd's 200 are `TPL`-style templates about which nothing
musical is owed. So the judgement may cover a subset, and the ink rule moves to where the ink is.
**A patch no use covers is absent from the page, not present and blank.** `presetSession`
(`lib/studio/preset-session.ts`) carries one entry per use and none for the rest, and beside the
entries it carries `named`, the count the box declares, and `reading`, whether that count came
off a page or a unit. The lead sentence (`presetLead`, shared by the panel and the page) depends
on the reading. Off a manual page the total is the maker's own figure, so the lead states it and
says how many are here: *The manual names 200 factory patches, and 40 of them are here*. A reader
who does not find their preset has learned something true about the page. Off a unit the count
is how many somebody read, so the lead says no count at all (operator decision, #593): the Muse's
twelve are twelve and not twelve of anything, and a denominator there would be the library's
authoring state wearing the clothes of a fact about the box. The session answers `undefined` for a
box without both declarations, and for a box with both adds the join the folder does not carry:
**the riff whose `reference` is of kind `patch` and names it** (§5A.5, twelve of twelve), resolved
on this box (#598, below). It is a name join rather than a device join: a second box shipping a
patch called *Vox Humana* would reach the same figure, which is right, because the figure is
named for the patch.

**Nothing about a recipe, on any preset surface** (operator decision, #598). `Recipe.factoryPatch`
(§3/#553) names five of the Muse's twelve, and the session used to join those recipes so the
surfaces could print a line about them. Two wordings shipped and both failed the same way:
*Factory patch — the box ships X, which arrives here already*, under a heading that is X, on a
page titled factory patches; then *Built by hand — <recipe title>, lead · bright*, which reads as
an instruction to assemble the thing the entry has just said to load, with the recipe's title in
the place a description of the patch belongs. A sentence about the recipe/patch relationship is
meaningful on a **guide**, where the reader asked for a `lead / bright` and the patch is the
shortcut, and meaningless where the patch is the subject — a preset is a thing you load. So a
preset entry is **the name, what it is for, and the figure**; the session carries no recipe
field, since a field nothing reads is a field that comes back; `test/preset-section.test.ts`,
`test/preset-page.test.ts` and `test/preset-figure-page.test.ts` assert that no recipe line, under
any wording it had, and no recipe title appears on the panel, the index or any of the twelve
pages. `Recipe.factoryPatch` itself is untouched and renders on a guide, the surface it was
written for.

**The join points from the device page to the riff and never back.** That direction is the whole
architectural fix. A riff carries nothing about a box and gained no field; a box knows its own
presets and finds the figure by the patch its reference names.

**A preset figure is a page under the box, and the box is where it surfaces**
([#598](https://github.com/miclip/patchscore/issues/598)). #593 linked each entry out to
`/riffs/<id>`, which put a figure written for one box on a surface that asks what boxes the
reader owns. The operator's intent was for the figures themselves to move: *those riffs only
appear in device explore and not riffs, which also means we dont need the rig selection on the
preset explore*. So each of the twelve is `/devices/<id>/presets/<patch>`, where `<patch>` is
`referenceSlug` of the name the box prints (`presetSlug`) — the same slugging the riff's own id
opens with, so the address of a patch and the figure written for it agree by construction. The
page carries the technique, the rules, the chords, the notes, the grid and **the settings on
that box**, drawn by the riff page's own components (`RiffFigure`, `VoiceBuild`), and the index
at `/devices/<id>/presets` stays a skimmable list linking to them. `/riffs/<a patch-named id>`
is a 404 and `/riffs` lists the five record-named entries: `RECORD_RIFFS` in `lib/riffs` is the
one filter, shared by the route, the catalogue search and the sitemap. The twelve stay in
`lib/riffs/` under one schema and one set of tests; the split is a filter on where a figure
surfaces, not a second content type, and `reference.kind` already separates them.

**No rig picker anywhere in the preset flow, and none of what the picker brought.** A riff
page's rig machinery — §5A.6's borrowed rig, the picker, §7.3's `no-capable-voice` and
`no-recipe` gaps, the substitution sentence, the empty-rig offer — exists because a riff does not
know what box it will land on. A preset figure does: the box is the address. `presetSession`
resolves every figure with `resolveRiff(riff, [device])`, reused rather than forked, and the
outcome narrows: **a figure the box cannot play is an authoring error and throws**, so the build
fails where a riff page would render a gap at somebody standing at the box who cannot act on
it. `PresetFigure.resolution` is `played` by construction. A §3.5 substitution is not a gap and
does not throw; the page prints no sentence about it, by operator decision, so six of the twelve
render the Muse's nearest recipe for the part with no notice. **The settings block names the
voice and prints the settings, and says nothing else**: no recipe title, no line about whether
that recipe reaches the patch (the rule above). The settings are there because a reader may want
to see or tweak what the preset does, which is not a claim about a recipe and needs no sentence
arguing for it.

**The order is the folder's, and it is editorial.** A maker's printed order is a slot order, the
sequence a bank was filled in, so even where one exists there is nothing to follow (#617): Korg
prints 1 to 200 and the sequence says nothing about which two programs a reader would weigh against
each other. Alphabetical puts *Bellbounce* between *Aegean Organ* and *Detroit Funk*, three sounds
nobody compares; the Muse's `PATCH_USES` walks the roles instead — the bass, the leads, the struck
keyboard sounds, the stabs, the string ensembles — with the nearest pair adjacent, so a reader
choosing between *Moog 55 Strings* and *Soft Orchestra* finds them on adjacent rows. The session
and both renderers walk the list as written and sort nothing.

**Three surfaces, the kit's shape.** `PresetSection`, headed *Explore your device* on the device
page, folds every patch with a figure into a native `<details>`, closed, with the name and the
use on the summary line and the figure link inside. A patch with a use and no figure
([#643](https://github.com/miclip/patchscore/issues/643), the Subsequent 37's *DRONE*) is the
same row with nothing to open: a plain block, the marker's cell kept blank so the names stay in
one column, and no `<details>`, for §2.6's reason — an expander opening onto an empty body
tells a reader they missed something. The page at `/devices/<id>/presets` lays every entry open, and the page at
`/devices/<id>/presets/<patch>` is the figure itself (#598). `generateStaticParams` enumerates
the boxes `presetSession` answers for — three today — and, for the figure route, the entries with a
figure; `dynamicParams` is off on both, so every other box and every patch nobody wrote a figure
for 404s rather than rendering a page with a claim in its title and nothing under it. A folder
that declares both halves gets the panel, the index, the figure pages and the sitemap entries
with no UI edit (invariant 2). `lib/studio/preset-text.ts` holds every sentence the surfaces
share, on `kit-text.ts`'s pattern, and `PresetBody` is the one React reading of an entry.

**The name is the ink, and where the patch sat is a hint beside it**
([#629](https://github.com/miclip/patchscore/issues/629)). `PatchName` is the one reading of a
patch's name on all three surfaces: the name at full ink in the prose face, since it is a title
and the thing a reader scrolls a bank for (§3.2's rule); the bank after it where one was read, in
the value face and dim; and after that the address where one was observed, in the value face,
dim, a step smaller and never broken across a line, because `9.11` split in two is two numbers.
All three sit in one shrinkable cell (`.preset-title`, #621's shape), so on a phone the name wraps
and the address stays whole beside its last word rather than falling into the marker gutter. The
address is a sibling of the name and part of nothing else: not the name's element, not the link
to the figure, not the row's key, which is `shippedPatchKey` and ignores it, and **not inside any
heading**. The presets page heads each card with the name, and a heading is what a screen reader
announces and an outline lists, so the `<h3>` there is the name alone and the bank and the address
stand beside it in the title row as siblings, the row being a `<div>` on that surface because a
heading may not sit inside a `<span>`; on the panel and the figure page the row is a `<span>` of
spans inside a `<summary>` cell and a `<p>`. One component draws all three, with the heading as
its one switch. A box that carries none renders no element and no sentence about its absence, for
invariant 5's reason. A reader on a Subsequent 37 reads `TRIPLET 5THS 9.11`, presses BANK 9 and
PRESET 11, and is there.

**No export, and the difference from the kit page is the reason.** The kit page carries Download
Markdown and Print behind one client boundary because a kit is a build document somebody takes to
the machine: cables, values, a record action per sound. A preset page is a linked catalogue — a
name, a line, a link — and the figure it links to is the document. Markdown of a list of links
is a worse copy of the page, so the route has no client boundary at all and
`test/preset-page.test.ts` holds that.

**It lists the twelve and says nothing about the rest.** The Muse ships 224 (p.12) and the count
is recorded in the manifest's evidence, where a reader who wants it can find it. As a denominator
on this surface it would turn a fact about the box into a completeness score of this library's
authoring — 212 rows nobody has read — which is the standing rule about rendered surfaces
broken in a new place. Operator decision, #593: no *twelve of 224* anywhere, and the tests hold
it on both surfaces.

**What the section is for, and what a figure written for a preset has to do.** Explore exists on a
box that ships presets, and its reader **owns that box**. They are not choosing gear and they are
not building a sound: they have the instrument in front of them, they can load any of these in a
second, and what they do not have is a reason to. The section's whole job is to give them one.

That decides the shape of everything on it. The preset is the subject; the settings fold away
because a reader who can load the sound does not need it rebuilt (#612); the rig picker is absent
because the box is known (#598); and the figure is the point, because a figure is the one thing a
preset cannot supply for itself.

**A figure earns its place by saying why the preset is here**, and how tightly depends on the
preset:

- **A preset that names something specific is a debt to pay.** *Muse Runner* is a CS-80 lead and
  Blade Runner Blues is a CS-80 piece; a figure under that name that did not go there would be
  answering a question nobody asked. Lean into it. The reference is the reason the preset was
  worth highlighting, and the figure is where it gets honoured.
- **A preset that names a broad thing still names something.** *Vox Humana* is a Polymoog voice
  and a piece of late-70s synth pop; a preset named for a place or an era is an homage to a maker,
  an instrument or a moment — a Roland, a DX7, whatever the name is reaching for. There is far
  more creative runway, and the test is unchanged: the figure should be recognisably *of* the thing
  the preset is nodding at, not merely playable on it.

So the bar is not *this figure sounds good on this patch*. It is **this figure is why this patch is
worth opening**. A pleasant line that would suit any bright lead teaches nothing about the preset it
sits under, and a reader who owns the box will hear that immediately.

**Two things this is not.** It is not transcription — §5A.5's rule holds, the figure is this
library's own and a named reference is how a reader finds it rather than a claim about the notes.
And it is not licence to invent a reference: where a preset's name says nothing anybody can place,
the honest figure is one that suits the sound, and reaching for a story it does not have is the
authoring equivalent of a weak patch pairing (#553).

### 3.8 Samples: the sound you asked for, on the box you already own

§3.6 starts from a device and asks what it makes. This starts from **a sound** and asks which of
the reader's boxes makes it. That inversion is the whole of the step, and it is why this is not
the kit page widened: the kit page is per-device by design (#478) because its rig *is* the one
device in the URL, and a reader asking *how do I make a kick* is asking about theirs.

The alternative was #519 — ship twenty-three WAVs — which costs a licence, somewhere to host
them, a format that suits every box, and a standing risk that a reference file quietly becomes
the authored answer. This costs none of that, and a sample somebody makes on their own synth is
**theirs**, which is most of the point.

#### A `SampleTarget` is a `Role`, a `Character` and prose

The fourth authored kind (`lib/core/sample.ts`, catalogue in `lib/samples/`), and the smallest.
It has no notes, no grid, no key and no tempo, because a one-shot has none of those — built as a
`Riff` every one of them would be a fiction: a riff has a hook and a key by definition, and a
one-shot has neither. (`RiffSchema` used to refuse `pad` outright as well; since
[#608](https://github.com/miclip/patchscore/issues/608) a riff on a held role is a hook with no
grid, §5A.2, which is still a hook a sample target does not have.)

Nothing new crosses the template/device boundary. **A "wobble" is `bass-mid`, `dirty`, and four
paragraphs about a filter** — the vocabulary says what part of the spectrum the sound occupies and
the prose says what to do to it. A `wobble` role would be a genre naming itself in the shared
vocabulary, which is what invariant 3 exists to forbid. That is also why targets are **not** one
per role: every role has at least one, and a role may have more where the technique is what
separates them.

**Chord progressions are out and are not coming.** They were on #520's list and they are not a
sound; a progression is a musical structure, §12.7 has just recorded what configurable harmony
costs, and a folder of one-shots is not where somebody goes looking for one.

#### The prose says what to record, and the recipe says how to make it

The page has two halves and they answer different questions. **Which box makes the sound, and how**,
is `resolveSample`'s answer and then the resolved recipe's — cited values off a manual, for the box
the reader actually owns. **What the take has to contain** is the target's, and no recipe can answer
it, because it is not about the box: how long to record, what to keep of the tail, where to trim,
what note or tempo to write down, which second take is worth the minute.

So a target may not say *sweep the cutoff* or *detune the partials*. That is a second, uncited
instruction standing beside the first, on a patch that may have neither control — and where the two
disagree the reader has no way to tell which one to follow, though only one of them carries a page
reference. The heading says **What to record** for that reason: the first cut said *How to make it*,
which promised the half of the page that belongs to the recipe underneath.

**Nor may it say what the signal is done to, or what level to record it at**, and that half of the
rule was found by resolving one: `kick` against the whole catalogue lands on `mpc-kick-hard`, which
sets a distortion drive and mix, three compressor controls and a gain, every one of them cited. The
target's prose read *nothing added on the way out — no reverb, no compression, no limiting*. Two
instructions on one page, disagreeing, and only one of them with a manual behind it. Every
processing and level rule came out of the catalogue with it: dry, mono, *record it quieter than the
snare*, *record it at the level it will sit at*.

**And a second take is conditional, always.** Whether a box tunes, answers to how it is struck, or
lets a length or a speed vary is the patch's business, so every target that asks for an alternate
take says *where the box tunes*, *where the patch lets the length vary*, *where the amount is yours
to set*. The noise target's held take went for the same reason: nothing establishes that every
winning `noise` recipe sustains, so asking for one was a claim about boxes nobody had checked.

`test/sample-golden.test.ts` holds all three as policies over every target rather than as checks on
one string — a one-off would pass the day somebody wrote *keep it dry* on the pad instead. It also
pins the `kick` winner's `Distortion` and `Compressor` modules, because without that the word list
is a rule nobody can tell is doing work.

A defining gesture may still be stated where it survives any panel. `wobble-bass` says to record
*movement of whatever tone control the patch gives you*, which is what makes it a wobble rather than
a bass note and which names no control at all; the pair with `bass-note` is one take that holds
still and one that does not.

The prose is **help, not commentary**: short lines, saying nothing about what a reader will notice,
will regret, or cannot hear. Recording a voice on a phone is #521's, not this list's; what
`vocal-chop` says here is that no synthesiser makes one, so bring a recording or make one.

#### All twenty-three roles, and the grouping is the presentation problem

Every role a recipe ever asks a reader to supply audio for is offered, which is all of `ROLES`. A
curated list means somebody authors the omissions and then defends them, and the omissions are
exactly the sounds nobody thought of — the class this section exists for. That a flat list of
twenty-three reads as a technical list is a presentation problem, solved in how they group.

`SAMPLE_GROUPS` is four headings. The first **is** `KIT_ROLES` (§3.6), so a reader who has just
built a kit at `/devices/<id>/kit` does not meet the same twelve sounds in a different order; the
remaining eleven are the low end a kit plays under, the tonal sounds played at a pitch, and the
beds and transitions measured in bars. `ROLES` itself is filed by register (§1) because that is
how a *direction* reaches for a part, and neither existing order is how somebody filling a folder
reads a list — but a third whole-catalogue ordering would be a third thing to keep in step, so
only the eleven that had no order get one.

The kit twelve are **copied into `lib/samples/index.ts` rather than imported**, and a test pins
the two lists equal. `KIT_ROLES` lives in `lib/studio/device-page.ts`, which reaches the whole
device registry and every template; a folder of authored content importing a view module is a
dependency running the wrong way, and the test is what keeps the copy from drifting.

#### Resolution is one sound, one rig, and no search

`resolveSample` has `resolveRiff`'s shape and for the same reason (§5A.3): §7.1's search exists to
allocate *several* parts to a rig without two of them taking the same voice, and there is one
sound here. **`measure:search` is untouched by both files and must stay untouched** — neither a
riff nor a sample target enters the tree it bounds.

**The ranking is shared, in `lib/core/voicing.ts`.** `VoiceCandidate` and `bestVoiceCandidate` are
§7.1's key order for a one-part assignment — `crowdOverflow`, then `compareCost`, then the voice's
key and the recipe's id by code unit — and they were `riff.ts`'s private copy until a second
surface asked the identical question. A comparator whose key order is an argument settled in §7.1
must not be settled twice; `resolveRiff`'s behaviour is unchanged, and its own fixtures are what
say so.

Three things are simpler than a riff, and each is a fact about a one-shot rather than a corner
cut: **one note**, so both chord keys of `Cost` are zero and no stack can be built; **no hook and
no grid**, so nothing resolves against a key and nothing binds articulation; and **no mood**, so
`NEUTRAL_MOOD` applies and the character the target asked for is the character the recipe is
scored against.

#### `sourceAudio` decides candidacy, and it is asked before character

§3/#101's field is the line between making a sound and finding one, and §3.6 already draws it for
the kit panel. **#516 is what makes the reading honest**: the field used to catch three EP-40
recipes that reach a built-in synth engine, so a box that plainly *makes* three sounds counted as
one that makes none. Those recipes carry `soundSetup` now, the EP-40 stops answering `loads-audio`
for `acid`, `lead` and `sweep`, and the reader is offered the supertone rather than told their box
cannot do it — which is the answer the model always should have given. Here it decides which recipes may win: a sampler playing back a file somebody else
made is not a box making a sound, and a surface that let one through would answer *load this* to a
reader who asked *how do I make this*. The filter is applied to `scoreRecipes`' **result** rather
than inside it — `stackRecipes`' own argument, that removing entries from a total order cannot
reorder the ones that remain.

**Whether a voice only ever loads audio is asked of every recipe it authors for the role, not of
the ones near the wanted character.** A substitution can move a reader from `bright` to `clean`;
it cannot turn a sampler into a synthesiser. Asked after the character filter, a Digitakt whose
only `bass-mid` recipes are the opposite character reports `no-recipe` — *your box can do this,
dial it by ear* — to somebody holding a box with no oscillator to dial.

#### Four gaps, decided over the whole rig, and every sound stays on the page

`SampleGap` is neither `search.ts`'s nor `riff.ts`'s: `Gap` carries a request id, a priority and an
`optional` flag, all of them about a part competing with other parts, and `RiffGap` carries a note
count whose `polyphony` arm cannot arise for one note. What is left is four states a reader acts on
differently — `no-rig` (tick a box), `no-capable-voice` (buy one), `loads-audio` (bring a
recording, or make one), `no-recipe` (somebody should author one; dial it by ear meanwhile).

**The last two are decided over the rig, not one voice at a time**, and the first cut got that
wrong. `loads-audio` is the claim that *nothing you own makes this*, so one voice that could —
even one with nothing authored near the wanted character — makes it false. A rig holding a sampler
and a synth whose only recipes for the role are the opposite character has a box the reader can
dial by ear, and `no-recipe` names that box rather than the sampler beside it. `capable` on that
arm is therefore the **synthesising** voices, not every voice claiming the role: sending somebody
to a sampler to set a patch up by ear is sending them to a box with nothing to dial.

**Every target is listed on every rig, including the ones the rig cannot make.** A sound dropped
from the page is a gap made invisible, which is invariant 5 backwards: a reader whose rig has no
ride learns nothing from a page that quietly has eleven kit sounds on it.

**A gap ends the page and ends the document**, and that is a correction to the first cut. It
printed *Recording it*, the destination and *Record it and name it `VOCAL CHOP`* under every
answer, on the reasoning that a reader who has to bring a file still ends up with one and it wants
the same name. That reads the order of events backwards: the name is useful once there is something
to record, and under *Add a box that makes kick sounds* or *Pick the boxes you own* it is an
instruction for a file that does not exist. `loads-audio` is the case that settles it — the gap's
own sentence already says to bring a recording or make one, and **how** to make one is #521's, so
continuing past it would be this surface answering a question it has just handed on. The destination
and the record action render on `made` and nowhere else.

**Download and Print go with them.** A gap document says *pick*, *add*, *bring* or *set it by ear*;
it is an answer about the rig rather than a patch anybody builds from, and offering it as a file to
keep would dress a shortfall up as a build recipe. The gapped golden still pins those bytes —
`renderSample` produces the document either way, and what is withheld is the action rather than the
rendering.

`vox-chop` is the sharp case and the rule is general. One device in the library can synthesise a
voice, so on almost every rig it answers `loads-audio` — and it stays in the list saying so. The
phone in somebody's pocket records a vowel (#521), which is what its technique says; #519 is
narrowed to the handful of downloads this cannot reach, and the two ship together.

#### The destination is the reader's, and knowing the rig does not change that

`RecordingDestination` moved out of `kit-session.ts` to `lib/studio/destination.ts` when this
needed the identical single-member union, so §3.7's argument is stated once rather than copied.

The point worth writing down is that **this is the surface §3.7 anticipated and the answer is
still `reader-supplied`**. That type's note names an in-rig destination as a real possibility
"once a surface exists that knows the rig" — and here it is. Knowing which boxes somebody owns is
not knowing which of them records: whether a box can sample is a fact about that box,
`capabilityEvidence` is where it would have to live, and no manifest states it. Deriving one from
an audio input is invariant 5's failure in a new place. So the discriminant stays and the arm does
not, on the evidence rather than on the shape of the page.

#### The two surfaces

**`/samples`** is the grouped index, and a server component with no client boundary at all. It is
deliberately not the `Browse` shell the other three catalogues use: those are long lists a reader
*searches*, and this is twenty-four sounds a reader *scans*. There is no picker on it, because
which box makes a sound is a question with one answer per sound.

**`/samples/<id>`** is one sound. Prerendered per target, canonical to itself, `dynamicParams`
off — a device page's three rules, for its reasons. The technique is a property of the target and
is in the prerendered HTML, where a crawler, a reader with no JavaScript and a sheet of paper all
receive it; `SampleRig` is the one client boundary and it is drawn around the only part that
depends on what somebody owns.

**The rig is borrowed and never written back** (§5A.6/#448). `borrowed-rig.ts` holds the four
functions and the rule, shared with the riff page because it is the same borrowing: read the
studio document once on mount, answer *no boxes* for every failure, reconcile against the
catalogue this build ships. A link session must not rewrite the studio of somebody who ticked a
box to see whether their sampler could make a kick, and `test/sample-storage.test.ts` walks this
route's own files to prove no path reaches a writer.

**The Markdown is built in the browser, and that is the one place this differs from a kit page.**
`/devices/<id>/kit` renders its document on the server and hands `ExportActions` two strings, so
the engine stays out of the bundle entirely. That is not available here: the document says which of
*the reader's* boxes makes the sound, and the rig is client state. The island already holds
`resolveSample` and the registry for the picker, so the renderer is the only addition.

`ExportActions` (was `KitActions`), `RigPicker` (was `RiffPicker`) and
`components/recipe/resolved-body.tsx` are all one implementation used by two surfaces. The last is
the one worth naming: a riff page and a sound page both draw a **resolved** recipe — cables,
module boxes, parameter lines, routings, notes, jogs — and a second React reading of a parameter
would let a reader moving between them find the same control described two ways. Ink stays each
surface's own; the class prefix is a prop (#33). It is not `kit-parts.tsx`, which renders what a
device folder *authored*: a point with its range or its option set and a scope word, none of which
a resolved value carries.

#### What this step is not

No mood, no arrangement, no step pattern, no tempo, no key, no harmony, no grid, and no recording
capability on any device. Every `Recipe` reached is the same object the device page and the guide
already render, by reference.

`sampleSession` differs from `kitSession` in one place: it never answers `undefined`. §3.6
withholds a *claim* below `KIT_MINIMUM` — *this box can make you a drum kit* — and this surface
makes no claim about the rig at all. A rig that makes none of the sounds is a session whose every
entry is a gap, and that page is worth rendering, because it is the one that tells somebody with
nothing ticked to tick something.

**`test/golden/*.sample.golden.md` pins the bytes** (`npm run gen:samples` regenerates them), and
`test/sample-golden.test.ts` re-renders each under `LANG=tr_TR.UTF-8` in a subprocess, the same
hostile-locale check the guide, kit and riff goldens carry. Three fixtures, each a rendering branch
the other two do not reach: the Neutron's `texture` is the whole of a made page with a substitution
disclosed in it, the Mother-32's `wobble` is #511's modulation drawn as an assignment, and the
Digitakt's `vocal-chop` is the gap, with §2.6's content sentence under it and nothing after it.
There is **no HTML golden**, the same deliberate asymmetry §3.7 states: `test/sample-page.test.ts`
pins that the page and the document say the same things and that all six states are drawn, so a
restyle costs nothing and a lost cable fails.

---

### 3.9 Reference samples: fourteen files, generated here, for a rig that makes no sound

§3.8 answers *how do I make this sound on the box I own*, and for most rigs it is the better
answer. It has nothing to say to one rig.

**Six of the library's devices can make no sound from scratch** — `elektron-digitakt`,
`elektron-digitakt-ii`, `elektron-octatrack-mkii`, `polyend-tracker`, `roland-sp-404mk2` and
`te-ep-133`, all samplers, carrying **155 recipes between them and every one of those recipes
asking for a file**. Somebody holding only those boxes opens `/samples` and is told how to
synthesise a kick on a machine with no oscillator. That reader is who this is for, and it is the
case #519 was filed for: *"someone buys a synth even with one osc and a sampler like the roland
sp-404 and no drum machine."*

**Fourteen one-shots cover 100 of those 155 recipes, 65%.**

**Six rather than seven since #516, and the EP-40 is the one that left.** The predicate is *every
recipe this box authors declares `sourceAudio`*, and three of that box's recipes reach its built-in
supertone engine — a ten-preset synth, not a file. They carried `sourceAudio` because it was the
only field that held the navigation, they carry `soundSetup` now (§3), and the box therefore makes
three sounds of its own and is no longer one that makes none. #519's library-wide count of recipes
asking a reader to supply audio moves the same way, from 287 to 284.

The argument for shipping the fourteen is untouched by it, and saying why is the point of recording
the change here. The EP-40 makes no *drum* sound on its own — all three from-scratch recipes are
tonal (`acid`, `lead`, `sweep`) — so a reader holding one still has nowhere to get a kick, which is
exactly what these files are for. What moved is a predicate about *every* recipe, and stretching it
to keep the box would be choosing the number over the reading.

**All three figures are derived, never trusted to this paragraph.** `test/reference-samples.test.ts`
computes them off `DEVICES` and pins them, so a device that gains its first from-scratch recipe
drops out of the list and the build fails — which is how the EP-40's departure was noticed rather
than shipped. `lib/audio/catalogue.ts` carries the same three numbers in prose beside the files, and
the same test is what keeps the two copies honest.

#### A reference sample is the target, not the answer

Invariant 5, and it decides the copy on every surface that ever offers one. The recipe still says
what to bring and §3.8 still says how to make one; this is a sound to compare against, so somebody
who has never heard the difference between a rim and a closed hat has something to aim at. If a
page's wording lets a reader take the download to *be* the sound the guide wants, every recipe
pointing at it collapses to one timbre, and the library stops describing sounds and starts shipping
one.

#### What is in, and what is deliberately out

The line is what can be made from noise, sines and envelopes without claiming something untrue.

**In**: `kick`, `snare`, `clap`, `rim`, `tom`, `closed-hat`, `open-hat`, `ride`, `metallic`,
`ghost-perc`, `noise`, `impact`, `riser`, `sweep`.

**Out**:

- **`vox-chop`.** A generator cannot make a voice, and a synthesised approximation offered as a
  reference vocal would be a lie told to the reader least able to catch it. It is also the
  most-asked-for role in the library at 21 recipes. #521 is the answer: a phone records one.
- **The tonal roles** — `pad`, `sub`, `lead`, `stab`, `arp`, `acid`, `bass-mid`, `texture`. Anybody
  with any synth is better served by §3.8, and a generated reference saw teaches nothing about what
  a lead should be. `test/reference-samples.test.ts` asserts all nine are absent, so a later pass
  that adds one has to come through that list deliberately.

#### Generated, and that is the licence

Every byte comes out of `lib/audio/reference.ts`. There is no sample pack behind it, nothing
scraped, and no vendor audio near it — `manuals/` is gitignored precisely so nothing of that kind is
redistributed, and these files have no such problem to manage. *Generated here* is checkable rather
than asserted: `test/reference-samples.test.ts` hashes all fourteen on every commit.

**Nothing is committed.** This repo has no binary story and #519's body says so. A generator removes
the need for one, because the bytes are a pure function of one file. `npm run samples:wav` writes
them to a gitignored directory for anybody who wants to listen.

#### No dependency, and no platform maths library either

#519 settled that this must not add an audio dependency, and it does not: a 44-byte RIFF header and
16-bit PCM is `lib/audio/wav.ts`, written with `DataView` and an explicit `littleEndian` on every
field. `Buffer` is deliberately not used: the byte order is then stated in the code rather than
inherited from the CPU, which is the discipline §7.2 applies to locale, and nothing in the module
needs Node.

`lib/audio/dsp.ts` goes one step further and implements `sin` and `2^x` as polynomials in `+`, `-`,
`*` and `/`. **Invariant 6 is byte-identical output on any platform**, and ECMAScript pins the four
arithmetic operators to IEEE-754 with no extended precision and no contraction while leaving
`Math.sin`, `Math.exp` and `Math.pow` implementation-approximated. Measured against `Math`, the
series agree to `6.6e-10` and `2.4e-10`, against a 16-bit LSB of `3.05e-5`.

**How much of that is doing work is worth stating plainly, because the first draft overstated it.**
It was written expecting the browser to generate the download. It does not — the route below runs in
Node, so every shipped byte is rendered by V8, which carries its own fdlibm port and is consistent
across operating systems. A version of `dsp.ts` built on `Math.sin` would in all likelihood produce
the same hashes on a laptop and on CI. The polynomial is insurance rather than a fix for an observed
break, and it is kept because it costs sixty lines and no measurable time while covering the two
cases the specification leaves open: a V8 that changes its approximation between versions, and a
second host rendering these bytes later.

Noise comes from a seeded xorshift32 — three shifts and three xors, all exact 32-bit integer
operations — with a distinct fixed seed per role, for the reason invariant 7 bans `Math.random` in
the resolver.

#### Nobody working on this can hear them, so the descriptions are measured

A hash proves a file has not changed and says nothing about whether a kick sounds like a kick. So
every sentence in `reference.ts` that describes a sound is an assertion in
`test/reference-samples.test.ts`: the kick, tom and impact put over 90% of their energy under
300 Hz; both hats put over 95% above 3 kHz and are cut from one seeded burst of noise, so *differ
only in decay* is proved by dividing one by the other rather than inferred from two spectra; the
ghost note's centroid stays
under 3 kHz; the metallic sounds are checked for partials off the harmonic grid; the riser's second
half is more than twice as bright as its first and the sweep's is less than half. The container is
parsed in the test by hand rather than through `wav.ts`'s own reader, because a writer verified by
its inverse agrees with itself about a format it has got wrong. `ffprobe` was run over all fourteen
independently, and `ffmpeg -af volumedetect` reads every one back at `max_volume: -1.0 dB`.

Every file is peak-normalised to the same -1 dBFS and faded to exactly zero, so a reader
auditioning the set is comparing timbre rather than gain staging and nothing clicks when a pad
retriggers it. `ghost-perc` is normalised too: quietness is placement, and it is the reader's fader
rather than the file's.

#### Lengths, and the two device constraints they were checked against

The shortest is the rim at 120 ms and the longest the riser at two seconds. #507 records that the
Deluge's wavetable engine wants a wavetable over 20 ms; #517 records that the SP-404 caps a pad at
ten seconds. Neither binds here, and the test asserts both rather than assuming it. **Neither is a
floor on how short a file may be**: the ten seconds is the only length #517 settles, and five of
these one-shots are under half a second by design. `ffmpeg`
and `afconvert` exist if some box turns out to need AIFF or another rate, and **neither becomes a
build dependency**.

#### Where they are offered: a route, not a button that builds one

**`/samples/<target-id>/reference.wav`**, a Node route handler. One segment past the page a reader
is already on.

Three shapes were available and the other two are worse. A committed binary is ruled out by #519's
body: the repo has no binary story and fourteen files at broadcast quality is not the thing to start
one for. A client-side generator behind a download button looks cheaper and is not — the synthesis
is a filter bank, six oscillators, a noise source and a polynomial `sin`, and every reader who never
clicked would have downloaded all of it instead of the file. A generated `Blob` also cannot be
linked to, cached, `curl`'d, or opened on the tablet propped against the rack, and §8/#21 has that
tablet as a primary context rather than a fallback.

**The bytes are made at build, not at request**, and saying otherwise is the easy mistake this
paragraph exists to stop. `generateStaticParams` with `dynamicParams = false` and a handler reading
no dynamic API means Next runs the route fourteen times during `next build` and stores fourteen
static response bodies under `.next/server/app/samples/<id>/reference.wav.body`, headers beside
them; a request is served from those and the handler does not run again. What holds either way is
the part #519 cares about — **the synthesis runs in Node and never in a browser, and no audio is
committed**. `.next/` is ignored, so a checkout has no WAV in it.

**The cache policy is `public, max-age=0, must-revalidate`, and it started out wrong.** It was
`max-age=31536000, immutable`, which cannot work here: `immutable` tells a browser not to
revalidate, so the `ETag` beside it is never consulted and never invalidates anything. The URL is
stable and **not** content-addressed — `/samples/kick/reference.wav` is where the kick lives,
whatever the kick sounds like this build — so an edit to `reference.ts` serves different bytes at
the same address, and every reader who had already fetched it would have held the old file for a
year. Revalidating makes that work as intended: a browser asks every time rather than serving a frozen
copy, so **a changed build serves changed bytes at the same URL**.

What the `ETag` *saves* is a separate question, and the answer measured against `next start` is
nothing: a conditional request carrying a matching `If-None-Match` is answered `200` with the whole
body, because Next does not implement conditional GET for a prerendered route handler. The tag is a
correct content tag that a caching layer in front can use; on this server every revalidation costs
the full 176 KB. That is worth stating rather than assuming, because the 304 is the thing everybody
expects an `ETag` to buy.

**`lib/audio/catalogue.ts` exists because of the bundle.** `sample-text.ts` has to answer *does this
sound have a reference file*, and it is pulled into the browser by the sound page's client island;
importing the generator to answer a yes-or-no question would have carried the whole synthesis into
a page that never synthesises anything. Nothing about that would have failed — the page renders, the
tests pass, the bundle is bigger. So the catalogue is fourteen objects, one lookup and one type
import, and `test/reference-download.test.ts` walks the island's import graph to hold the line.

#### What the two surfaces say, and it is one sentence

> Need a sound to start from? Download this generated example. Compare it with the recipe's
> description; it is a reference, not the answer.

`REFERENCE_OFFER` in `sample-text.ts`, one string for both renderers (#495/#33) — this is the
sentence where half an edit does the damage. It names what the file is twice and tells the reader
what to do with it, which is compare.

**Then a `Download WAV` link, the file name, and a stop.** A first cut also printed the length and a
description of the synthesis — *sine falling 145 Hz to 48 Hz, with a noise tick* — and both had to
come out. A reader here is deciding whether to click, and a generated example annotated with its own
build reads as an authored answer carrying its own settings, directly above the box that actually
has settings. Both facts are still in `catalogue.ts` and still printed by `npm run samples:wav`,
which is where somebody deciding what to change wants them; the absence on the two surfaces is
asserted rather than left to a golden, because it is the kind of detail that gets helpfully added
back.

It sits **above the rig section** in both. A reader who has just been told what the take must contain
is the one an example helps; a reader who has scrolled past the settings for their own box already
has the better answer. The order is the argument, and both renderers are asserted on it.

It is printed **under a gap as well as under a made page**, and the gap is where it earns its place:
a rig of nothing but samplers reaches `loads-audio` — *bring a recording, or record one* — and for
eleven of these roles that sentence is the whole document. `test/golden/kick-on-a-sampler.sample.golden.md`
pins exactly that page, and its whole diff against `vocal-chop-on-a-sampler` is the reference block.

The Markdown link is absolute and the page's is relative: a `.md` is read after it has left the
site (#487). **The ten targets with no reference print nothing** — no heading, no sentence, no link,
and the route answers 404 rather than an empty file, because a zero-byte `vocal-chop.wav` is a worse
answer than none.

#### What this step is not

No change to any device, recipe, template or role request, so `npm run audit` and
`npm run measure:search` are untouched by it — confirmed rather than assumed. No new capability, no
recording arm on any device, and no second address space: the file lives under the sound it
illustrates.

---

## 4. Layer 3 — Templates

Genre definitions. Device-agnostic — they emit role requests, structure and harmony,
and nothing else.

```ts
{
  id: 'industrial-techno',
  name: 'Industrial Techno',
  bpm: { min: 130, max: 142, default: 134 },
  keys: ['F minor', 'A minor', 'C minor'],

  structure: [
    { name: 'Intro', bars: 16, energy: 0.2 },
    { name: 'Build', bars: 16, energy: 0.5 },
    { name: 'Drop',  bars: 32, energy: 0.9 },
  ],

  harmony: {
    cycleBars: 8,
    progression: [
      { degree: 'i',   bars: 4 },
      { degree: 'VI',  bars: 2 },
      { degree: 'VII', bars: 2 },
    ],
  },

  hooks: [
    { id: 'it-hook-1', forRole: 'lead', bars: 2,
      notes: [{ step: 1, degree: 5, octave: 0, len: 2 }] },
  ],

  // priority 1 = most important, ascending. See §4.4.
  roles: [
    { id: 'r-kick',  role: 'kick',       priority: 1, character: 'hard',  sustain: 'continuous' },
    { id: 'r-sub',   role: 'sub',        priority: 1, character: 'dark',  sustain: 'continuous' },
    { id: 'r-ch',    role: 'closed-hat', priority: 2, character: 'dirty', sustain: 'continuous' },
    { id: 'r-metal', role: 'metallic',   priority: 3, character: 'dark',  sustain: 'continuous' },
    { id: 'r-pad',   role: 'pad',        priority: 3, character: 'dark',  sustain: 'continuous',
      polyphony: 3 },                    // minimum simultaneous notes, §12.4
    { id: 'r-tex',   role: 'texture',    priority: 4, character: 'dark',  sustain: 'continuous',
      optional: true },
    { id: 'r-riser', role: 'riser',      priority: 4, character: 'bright',
      sustain: 'transient', sections: ['Build'] },
  ],

  patterns: [ /* §4.3 */ ],
}
```

A template may also carry **`mood?: Partial<MoodState>`** — the mood it opens at (§6.4). The
example above states none, which is the ordinary case and means every knob centred. `hip-hop`
states `{ swing: 65 }`, because a direction that swings and one that does not are different
music, and the reader used to have to know that and turn the knob.

Every request carries a stable `id`. Occupancy (§4.2) and the rendered guide both key on it,
because a template may legitimately request the same role twice — two toms, two stabs — so `role`
is not an identity.

`polyphony` on a request is a **minimum note count**. It is a number, not a device name, so it
does not breach invariant 3. It is *not* matched against the assignable's `polyphony` directly:
the note count is the musical requirement, and how many voices that costs is the recipe's answer
(§3, §12.4). A `polyphonic-voice` recipe needs the assignable's own polyphony to be **at least**
the note count, because the voice sounds every note itself; a `sampled-chord` recipe needs
polyphony 1 however many notes are heard. Both are floors, not equalities — a request for three
notes is served perfectly well by an eight-voice track, and nothing is gained by refusing it.

Either way the request is served by **one** assignable: the requirement is simultaneous-note
capacity inside a single voice, never a number of voices to gather up. If no assignable in the
rig can reach the count by either route, the request becomes a gap (§7.3) rather than a silently
monophonic pad.

### 4.1 Harmony and hooks are authored, not generated

Scale degrees resolved against the chosen key produce concrete notes. Deterministic,
no generation. The seed picks among multiple authored hooks.

**If no hook is authored for the assigned role, the guide omits the hook section rather than
inventing one.** This is invariant 5 applied to melody.

#### A degree is spelt, and the vocabulary is closed (#570)

A progression prints the notes of every chord beside the numeral, because a roman numeral is
the notation you reach for once you already understand the thing it stands for, and a page
telling a beginner to *supply these chords separately* never said what they were.

**Pitch classes, never a voicing.** `Bb · D · F`. A progression has no octave until something
plays it, and printing `Bb3 D4 F4` would invent a voicing no author wrote. Octaves on notes that
already carry one are a different question, and §4.1's note convention is where that lives.

`spellChord` reads a degree against a key and calls `spell` once per chord tone, so the letter
is decided in one place and a raised third of F# minor stays `A#`. The grammar is closed:

    b?  (I|II|III|IV|V|VI|VII | i|ii|iii|iv|v|vi|vii)  (7|sus2)?

- **Case gives the third**, never diatonic stacking. Blade Runner's `I` and `IV` in F# minor are
  borrowed, and stacking thirds inside the mode would spell both minor.
- **`b` lowers the major-scale degree**, so `bII` is Db in C major and Eb in D phrygian, which is
  the classical reading and the one Drone Study's authored `bII` means.
- **A suffix the grammar does not name fails validation.** Rendering `V7` as the triad `V` would
  put the wrong chord on the page while looking right, which is worse than refusing the string.

`DegreeSchema` used to be an open string, on the reasoning that a closed union guessed here would
reject legal authoring. That reasoning held while nothing read the degree. Something reads it now,
and a speller that cannot parse what an author wrote has to say so at build time rather than
render a chord nobody meant.

#### The key a table is read in is view state (#570)

A direction authors several keys and a guide's seed picks one; a riff authors one. So a direction
page cannot spell a chord without choosing, and the same control answers both: `transposableKeys`
offers twelve roots, one per pitch class, each in the spelling that mode wants — derived by
spelling the seven degrees through `spell` and counting the marks, so `Ab major` beats `G# major`
and a spelling needing a double accidental is excluded by the count rather than by a rule naming
it. Ties break by code unit (§7.2). The authored key always wins its own pitch class, because a
control that cannot show the key its table is already in is broken.

**It is read, never written** — the rule §5A.6 makes about the rig, applied to the key. It starts
at the authored key, changes when the reader picks another, and reaches no storage, no studio and
no URL. A key chosen to read one table in is not a fact about anything, and a test walks the
page's import graph to keep a writer out of it.

**A guide has no such control**, and that is the distinction rather than an omission. Its key is
chosen by the seed and is an input to the whole song; a reader who wants another rerolls. Offering
a second way to change it would make two answers to what key the guide is in.

**A hook is authored as notes; how those notes are *delivered* is the recipe's business
(§12.4), and the two can disagree.** A hook is degrees and steps — it says nothing about
polyphony and must not, because the same hook is legal on any box that can carry the part. But a
part assigned to a `sampled-chord` recipe is not played note by note: it triggers a recording,
and a recording is a fixed set of intervals that moves as a block.

What that costs is narrower than it first looks, and stating it too broadly is its own error.
Transposition **preserves the interval structure**, so one recording covers its chord shape at
every root — a major triad moved up a tone is still a major triad. What transposition cannot do
is change the shape, and shape is where quality and inversion live. The industrial-techno pad
hook is `i - VI - VII`: `0-3-7` then `0-4-7` twice, so it needs **two** recordings, not three
and not one. The minor triad is its own sample; the two major ones are one sample and a `+2 st`
trigger.

That reconciliation belongs to the renderer, not to this layer: §8 phase 4 groups a sampled
part's hook by shape, lists one sample per shape, and prints the transposition on every trigger.
Nothing here changes, and nothing about a hook is authored twice — which is the point. A
template that had to know how each device makes a chord would be naming devices, and that is
invariant 3.

#### A drum follows the key or it does not, and which drum decides (#339)

The guide tunes drums — `TUNE -45%`, `COARSE -2 St` — and until #339 it tuned them against
nothing. The same kick was authored identically in C minor and in F# minor, which is not the
library declining to have an opinion: it is the library holding the **fixed-drum** position
without saying so, in every direction at once.

Both positions are real practice. Plenty of producers tune the kick to the root; plenty of techno
deliberately does not, and treats the kick as the fixed anchor the harmony moves around. So the
answer is not global. It depends on the drum, and for one drum on the genre:

| role | follows the key |
|---|---|
| `tom` | **yes** — the most pitched thing in a kit, and a fill in the wrong key is audibly off |
| `kick` | **the direction decides** — Lydian House, Hip-Hop and Major-Key Electro follow; Industrial Techno, Hard Techno, Acid Lineage, Breakbeat, Ambient Dub and Weave do not, and each is a position |
| `snare`, `clap` | **no** — broadband by construction: moving one thins it or does nothing |
| `closed-hat`, `open-hat`, `ride` | **no** — metal, inharmonic, no fundamental to move |
| `rim` | **no** — a click, whose pitch is body resonance under a transient rather than a note |
| `ghost-perc` | **no** — the texture between the hits, doing its job by not being heard as a pitch |
| `noise`, `metallic` | **no** — the two `body` roles beside `tom`, both named for having no stable pitch |

**The boundary is enforced, not reviewed.** `KEY_FOLLOWING_ROLES` in `lib/core/vocabulary.ts` is
the closed list — `kick` and `tom` — and `RoleRequestSchema` refuses `followsKey` on anything else.
It sits beside `NON_PATTERN_BEARING_ROLES` because it is the same kind of claim about the same
list: a closed statement about `ROLES`, adding no name a template or a device could not already
utter, so invariant 3 is untouched. Every tonal role is excluded for a second reason as well — a
`sub` or a `lead` takes its notes from a hook or a `pitch`, and a displacement on top would
transpose them twice.

**Two halves, meeting in the middle, and neither names the other.** A `RoleRequest` carries
`followsKey: true` — a musical statement about a part, naming no device (invariant 3). A recipe's
pitch parameter carries `fundamentalPitch: true` (§3.1) — a fact about a control, naming no genre.
Where both hold, the value moves; where either is absent, nothing happens and nothing is reported,
because a fixed drum is a legitimate sound rather than a hole.

**How far it moves.** `tonicDisplacement(key)` is the tonic's shortest signed displacement from C,
-6 to +5. C is where a number authored against no key lands, so the displacement from C is what
turns an authored value into the same drum in the song's key — and adding it preserves whatever
the author did on top, so a tom at `-5` is five semitones below its own fundamental in every key.
The mode is not read: a tonic is a pitch class, and a drum has no third to tell `F lydian` from
`F minor`. An unreadable key produces no displacement rather than a guessed one (invariant 5).

**Shortest, because the shorter move changes the drum least.** `G` is five semitones down rather
than seven up. The tritone is the one distance with no shorter side and resolves downward: down
lengthens a sample, up shortens it, so a coin-flip that has to land somewhere lands on the side
that keeps the drum. No direction that follows offers an F#, so the rule has no caller today — it
is written down because a reader may type one (§7's key override).

**What this trades, said plainly.** Transposing a sample changes its length and its character as
well as its pitch, and a sampler has no independent pitch-and-time to separate them. A kick moved
five semitones up is a shorter, tighter kick whether or not that was wanted. The trade is *in the
key, and the drum you chose moved a little* over *the drum you chose, against the bass line*. It
is taken per direction and per drum precisely because it is a trade rather than an improvement.

**It bumps `RESOLVER_VERSION`** (to 13), and it is the most visible drift any bump here has
carried: the same permalink now renders a different number, and the number moves with the key.
Nothing about the search changes — the flag is read in step 8, after every allocation is settled.

#### Middle C is C4

Scientific pitch notation, stated rather than implied: **middle C is C4**, C4 is MIDI 60, and the
octave number changes at C rather than at the tonic. So in F minor the fifth above F4 is C5, and a
resolver that numbered octaves from the tonic would print C4 and be wrong on the page.

Every hook carries a required `baseOctave` in that notation, and `HookNote.octave` is an offset
from it — `degree: 5, octave: 0` on a hook with `baseOctave: 2` is a fifth in octave 2, and
`octave: 1` is the same degree an octave up.

**The origin is per hook, not one global constant.** A bass hook and a lead hook in the same genre
sit two or three octaves apart, so a single constant would be wrong for one of them, and the
person authoring the hook is the one who knows which it is. It is a purely musical fact and names
no device, so it does not touch invariant 3.

**Resolution emits concrete notes, not pitch classes plus offsets.** The guide is read standing at
the machine. `degree 5, octave offset 0` is something to work out; `G2` is something to play, and
§8 exists to be actionable at the box.

**`HookNote.len` is how long the note sounds**, in sixteenth steps counted from its own `step`.
Written down because it was not: `step`, `degree` and `octave` each had a sentence and `len` had a
lower bound, and #142 found three separate defects that had accumulated on the field the guide
prints most prominently. It is **sustain**, and the two things it is not would each imply a
different rendering — not distance-to-the-next-note (a note may stop well before the next one
starts; that is a rest, authored by making `len` short), and not a gate percentage or any device's
own length value. It is musical time, true of the hook whatever plays it, and it names no device:
**how a box takes it is `Device.noteDuration`'s job** (§2.7). A template states the music; the
device states the gesture. Overlap is legal — two notes at one step are a chord, and a `len`
running past the next note's `step` is a line that overlaps itself — and whether the carrying voice
can *play* that is §7.1's question, exactly as range and polyphony are kept out of this layer.

#### The convention is not universal on hardware, and a box says where it stands (#571)

Scientific pitch notation is a convention, not a fact about instruments. Roland and most makers put
middle C at C4; Yamaha puts it at C3; some boxes display note *numbers* and no names at all. A guide
that says `G2` can therefore read an octave off on some hardware.

For a long time this section ended there: fixing it needed per-device note-naming data, bolting
that on carelessly is device knowledge leaking toward the template (invariant 3), so the risk was
recorded and `Device` gained no note-naming field. **#571 sized the risk and it was not
hypothetical.** Eight documents in `manuals/` state MIDI 60's note name outright and they disagree
three ways — the Deluge and the Cascadia call it `C3`, the Digitakt, Digitakt II, Digitone II and
Hapax call it `C5`, the MC-707 agrees with C4 — and both Polyend trackers make it a *setting*,
`C-3` to `C-6`, chosen by the reader. So a reader on a Deluge holding our `A#4` looks at a screen
saying `A#3`, and the note convention's caveat was the only thing between them.

**What a device declares is a fact, not a transformation, and that is the line this section drew
and still draws.** `Device.middleC` is one of two cited kinds:

```ts
middleC?:
  | { kind: 'fixed';   octave: number }                                   // MIDI 60 is C<octave>
  | { kind: 'setting'; control: string; options: { label: string; octave: number }[] }
```

- **`fixed`** — the box calls MIDI 60 `C<octave>`. A `fixed` at 4 is a finished reading that
  agrees, counts in the audit, and prints nothing.
- **`setting`** — the reader chooses. A fixed octave on a Polyend tracker would be a false claim
  of exactly the kind `CLAUDE.md` describes as a cited range read off the wrong printed scale, so
  the manifest names the setting as the box names it and each option as the menu prints it
  (`C-4`) beside the octave it means. **No default**: the Mini's Config table marks Clock In
  *"(default)"* and marks nothing beside Middle C, and p.298's `C-5` is a suggested setup for
  driving the box from a Play. A default no page states is invented.
- **Absence is the third state**, as at `content` and `noteDuration`: the reason lives in
  `capabilityEvidence` at `middleC` as one of #120's three reasoned non-claims, `npm run audit`
  counts it, and the device page carries it. Most of the 46 manuals are expected to be silent, and
  `unknown` with the pages read is the honest result there.

No template reads the field and none can; no resolved note is respelled by it; §4.1's notes stay
C4 everywhere. It reaches a reader in **one sentence per device block, and only where there is
something to translate**: a box fixed away from C4 gets *C4 here is its C3* and the reminder that
a MIDI number is the same on both; a setting box gets the menu and which option makes the page
and the screen agree. A box at C4 and a box nobody has settled both print nothing, on purpose — a
sentence saying *we do not know where this box puts middle C* on thirty-six of forty-six blocks is
the caveat multiplied, not answered, and the reason is on the device page where a reader at a
desk can ask.

**§2.1's `triggerNote` is not that field, and the difference is still the whole of why it is
allowed** — it was allowed before `middleC` existed and it is bound to `middleC` now. Note
*naming* would be a scheme for spelling any note the template produces on any box, a
transformation applied to musical output, which this section refuses. A trigger note is one cited
fact about one voice, saying which note plays its sound as it is: `C5` plays a Tracker Mini sample
as recorded. It transforms nothing, no template can reach it, and it is never compared against a
hook's pitch. What it *is* compared against is the box's own mapping: `note` and `midi` are two
spellings of one fact, `middleC` is a third citation about the same mapping, and three individually
cited claims can disagree with every one of them well-formed. So `DeviceSchema` derives the octave
the pair implies — `C5` beside `60` implies 5, `B4` beside `59` implies 5 too, `Cb4` beside `59`
implies 4 — and refuses a `fixed` declaration it contradicts. On a `setting` box the note names
the option it is true under (`withMiddleC`, §2.1) and the schema checks that option's octave
against the implied one, so the trigger-note line can print its condition and the block's *choose
C-4* above it cannot make `C5 · MIDI 60` read as unconditional. Before #571 a `C5 · 60` beside a manifest that said C3 was two pages read and one of
them wrong, silently. Where no `middleC` is declared there is nothing to compare against and the
pair stands on its own citation, which is what the citation rule below has always required — a
`midi` written beside a note name read off a manual page cites the box's own mapping, not
scientific pitch notation.

#### A box says what its keyboard reaches, and reach is not keys (#659)

No device said how many keys it had, so a figure was authored spanning thirty-five semitones on a
thirty-seven-key box and nothing in the model noticed. A figure states pitches; a device states
voices, roles and polyphony; every check between them was about how many notes at once and none
about which notes. `Device.keyboardReach` is the fact that was missing, and it is two claims:

```ts
keyboardReach?: {
  keys: number          // on the board
  lowestMidi: number    // what the lowest key sends with nothing lit and no transpose in force
  shift: {
    octaves:   { down: number; up: number }   // the octave buttons
    semitones: { down: number; up: number }   // a transpose, 0 where the box has none
  }
}
```

- **The board is a window and the controls move it without widening it.** The Subsequent 37's
  p.14 says the KB OCTAVE buttons *"extend the keyboard from its normal three-octave range to a
  full seven octaves"*, two presses each way, and that holding both and playing a key sets
  KB TRNSPOSE *"from -12 half-steps to +12 half-steps"*, stored with the preset. So a figure fits
  by **span first and placement second**: a span wider than the board fits nowhere, and a span
  inside it fits wherever some placement holds both ends. #659 was filed on the first control
  alone, a window that always opens on a C, and concluded MIDI 41 to 76 could not fit; with the
  transpose it does, at 40-76 or 41-77. `keyboardPlacement` answers that question in code, and
  prefers the octave buttons to a transpose wherever the buttons alone will do.
- **Cited at two paths, because the halves come off different things.** The board is at
  `keyboardReach` and the shift at `keyboardReach.shift`, each required when the field is declared
  and refused when it is not, and `false` refused at both as at `middleC`. One entry could not
  carry both: `kind` is one discriminator, and an `observed` beside a p.14 quotation is
  the mixed citation that reads like diligence and proves neither.
- **Absence is the third state**, as at `middleC`, and a key count is not a reach. The Muse's
  pp.8 and 116 give a 61-key keybed and no page says which note its lowest key plays, so it is
  `unknown` with the pages read and nothing is inferred from 61.
- **Not the oscillator's range.** The Subsequent 37's p.61 guarantees tracking from note 18 to 116;
  that is what the voice does when a note arrives over MIDI or CV, and the keyboard is what a
  player reaches by hand. Reading the one as the other is a cited range off the wrong scale.

**Where it is checked: a preset figure, and nowhere else.** A keyboard binds hands and not MIDI.
A preset figure is played by hand at the box that ships the patch, so `presetSession` throws for
one whose span is wider than the board or whose notes sit where no setting of the two controls
reaches, exactly as it throws for a figure with no voice (§3.7/#598): the library wrote it for
that box, so it is the library's error and fails the build, and a `RiffGap` on the page would be
a sentence at somebody who cannot act on it. A riff page resolves onto whatever rig the reader
ticked and is not checked, because the page cannot know whether the part will be fingered or
sequenced and the same box's oscillators take notes 18 to 116 over MIDI; a guide's recipes state
values rather than pitches and are not checked either. A box that declares no reach is checked
against nothing.

#### A note is not always a pitch, and the third kind is not this guide's to say (#369)

`RoleRequest.pitch` and `VoiceSpec.triggerNote` between them cover a part that wants a musical note
and a voice that wants one particular note. There is a third: **a voice on which a note is neither**
— a *slice address*. Under the Tracker Mini's Beat Slice mode `C2` triggers the first slice of the
loaded sample and each semitone above it the next slice, so a note there names a piece of audio and
carries no pitch at all.

**#369 closes this rather than scheduling it: a slice ordinal is outside what a guide can say.**
Not for want of a citation. Every manual that has the mapping prints it in full — the Tracker
Mini's `C2` (pp.90/106/132), the Digitakt's and the Digitakt II's `C1` (pp.24/86, and p.26), the
Octatrack's `C0 (12)`–`D#5 (75)` across slices 1-64 (pp.69/139) — and on all of them successive
notes take successive slices from a printed base. What no page holds is the only thing that would make an ordinal worth printing:
**which slice is the syllable**, which lives in the audio the reader recorded and loaded. A guide
naming a slice number would be choosing content it has never heard (invariant 5), and one naming
the base note alone would be reprinting a manual line beside a part it does not decide.

So the shape #334 asked for is not going to be designed. What a device may state instead is a fact
about its own addressing that carries **no ordinal** and a **citation**:

```ts
type NoteAddressing = { kind: 'slice-ordinal'; verified: Cite }

noteAddressing?: NoteAddressing   // on a TrackMode, or on a Recipe where the voice has no modes
```

It says *notes on this part select slices* and carries no base note, no ordinal and no count —
because a value is exactly what this section has just ruled out.

**`verified` is a `Cite`, not a `Verified`, and for §2.1's reason rather than invariant 4's.** An
uncited addressing cannot be authored at all. Most values are a starting point a reader adjusts and
`false` is the honest word for an unchecked one; this is not that kind of value, because it
*subtracts* — a hook's notes, and the note line above a grid. A guessed one removes the only
instruction a part had, and removes it invisibly, since a page that prints nothing looks the same
however the claim was reached. §8 renders no citation beside it (invariant 4) and there is no note
left on the page to hang one on: the citation is an authoring gate, and what it buys is visible in
the five sliced recipes below that could not produce one.

`noteAddressingFor` resolves it the way `triggerNoteFor` resolves its sibling — from the mode where
the voice has a table, from the recipe where it does not — and it lands on the part as
`ResolvedAssignment.noteAddressing`, **citation intact**. Four consequences follow, and all four
are built:

- **`TriggerNote` stays original-pitch-only** (§2.1). A slice base is never written into it, on any
  box. Not pending a field and not pending a mode: it means *which note plays this voice's sound as
  it is*, an ordinal is not that, and a value of the second kind under the first kind's name is the
  failure the field exists to prevent. The two are now mutually exclusive in the schema — a mode
  declaring both fails to build, as does a slice-addressed recipe on a voice carrying a note.
- **The device's own slice parameters are the authority, and they already are one.** Cutting and
  selecting are ordinary cited params a folder authors and a guide prints — the Tracker's `NUMBER
  OF SLICES` beside its `PLAY MODE`, the Digitakt's `GRID`, `SLICE` and `SLICE LEN`, the
  Octatrack's `SLIC ON` and the `LEN` option set that travels with it. Where a box addresses slices
  from its own per-step FX the articulation carries it, which the full-size Tracker does with the
  `S` step FX on p.164. Nothing here is touched by this ruling: this is where a reader's slice
  instruction belongs, and it is device knowledge on the same side of invariant 3 as any other.
- **A pitched hook does not apply to a slice-addressed part, and no longer takes it.** A hook
  states musical intent for a voice that plays pitches; a Beat Slice track plays ordinals, so there
  is nothing on it for the intent to mean and no translation into one — translating would need the
  slice contents, which is exactly the fact nobody has. `hookAuthority` is therefore withheld
  (`RESOLVER_VERSION` 14), **phase 4 prints the reason and none of the hook's notes**, and phase 5
  prints the variant grid it used to replace with a pointer — the rhythm being the half of the part
  a reader can actually enter. No slice numbers are offered in the hook's place (invariant 5), and
  a device folder may not answer with notes of its own (invariant 3): printing a second set beside
  the hook's would hand one step two instructions, which is what #100 exists to prevent.
- **Nothing is written above such a grid either.** `noteInstruction` answers `none` before it
  reaches the pitch arm, so a direction that authored a degree for a role a sliced recipe fills
  does not get it printed over a track where a note names a piece of audio.

**The case this was opened about is closed.** `major-key-electro` hooks `vox-chop`, a
Tracker-Mini-only rig fills it with `tm-vox-chop-dirty`, and that recipe is `PLAY MODE Beat Slice`.
The guide used to print eight degrees spelled in the song's key and replace the part's grid with a
pointer to them, so the one instruction a reader could act on was a `G4` that selects whichever
slice sits twenty-odd semitones up their own file — every value right, the instruction wrong. It
now says the hook cannot apply because a note picks which slice plays, and prints the grid.

**The library ships six sliced recipes and the mark is claimed on one.** The restraint is the
point, and it is what the citation gate is for: marking a part *removes* a hook and a note line, so
a mark where a note really is a pitch costs the reader their only instruction. All six, by name:

| Recipe | Sliced by | Marked? |
| --- | --- | --- |
| `tm-vox-chop-dirty` | `PLAY MODE Beat Slice` | **Yes.** pp.90/100/106/132 state slice 1 = `C2` and every one of the four scopes itself to *beat slice* by name |
| `tr-vox-chop-bright` | `PLAY MODE Slice` | No — pp.126-127 say the selected slice plays *melodically in the current pitch scale*. A note there **is** a pitch, so the hook applies |
| `tr-vox-chop-dirty` | `PLAY MODE Beat Slice` | No — this manual states no base note in 308 pages, and its own p.164 example holds a constant `F5` beside a varying slice number |
| `dt-vox-chop-bright` | `SLICE` machine, `SLICE 1` | No — p.86 scopes the override to *"when SLICE is set to NOTE"*, and this recipe fixes a number |
| `dt2-vox-chop-bright` | `SRC MACHINE SLICE` | No — same conditional (pp.26/98), and no `SLICE` is authored at all |
| `ot-vox-chop-bright` | `SLIC ON` | No, and here the premise fails rather than the citation: **`STRT` selects the slice** (pp.81/118), and p.139's note map is scoped by p.138 to the SLICES trig mode plus a project MIDI setting |

The Mini's `Slice` and `Beat Slice` are the opposite fact on one page, so they are two modes rather
than one entry — otherwise a future `Slice` recipe would inherit a suppression its own page
contradicts. Each folder records its own reason, so the next sweep does not re-derive them.

**Resolution never clamps or transposes to fit what a voice can reach.** `Assignable` carries no
note range, and inventing one at the template layer would be the same leak. A hook states musical
intent; a voice that cannot reach it is a limitation to surface later, never something to silently
move the notes for.

### 4.2 Section scoping, and who owns occupancy

`riser`, `impact` and `sweep` are transitional events that exist for four bars, not parts
that own a voice for a whole track. Burning a voice on one is a bad use of a small rig.

Continuous requests occupy every section; transient requests occupy only their listed ones.
Conflict = same section, same assignable.

A transient request **must** list its sections, and a continuous request **must not**. The second
half is not symmetry for its own sake: a continuous request occupies everything by definition, so
a `sections` list on one is silently discarded, and an author who writes it has written something
that does nothing. Schema-level rejection, not tolerance.

**Occupancy is resolver output and lives there.** The original design hung a
`Map<sectionName, roleId>` on each `Assignable`. That is wrong twice over. `Assignable` is derived
purely from device data (§2.2) and is identical for every guide ever resolved, so per-guide state
on it makes `expand()` impure and unshareable — two guides open in two tabs would fight over the
same objects, and the expand-once-and-cache step in §7 stops being sound. And `roleId` is not an
identity, since a template may request the same role twice. What must be stored is a *request* id:

```ts
type AssignableKey = string     // `${deviceId}/${voiceId}`, pool ordinal already folded in
type Occupancy = Map<AssignableKey, Map<SectionName, RequestId>>
```

`Assignable` stays a pure function of the device. `Occupancy` is built by the search (§7.1), read
by the crowding key of the objective, and consumed by the renderer.

**The mapping is many assignables to one request (#40).** Each `(assignable, section)` still holds
exactly one request, which is the half that makes conflict decidable and which has not moved. What
changed is the inverse: one request id may appear under *several* assignable keys, because a chord
can be stacked across several monophonic voices of one pool, one note each (§12.4). The type above
already expressed that — only the invariant read off it was narrower than the shape — so nothing
here is new syntax. What did have to change is every consumer that treated the inverse as a
function:

- **An `Assignment` names `assignables`, plural**, never one voice plus an optional rest. A
  renderer that reads `assignables[0]` and stops has written a visible bug, where one ignoring a
  `stackedWith` field beside a singular `assignable` would have printed one track of three and
  looked finished.
- **`comfortableVoices` counts three of them for a stacked triad**, which is §12.4's rule applied
  rather than excepted.
- **Gap classification, `distinct` (§12.6) and pool symmetry breaking (§7.1)** were each re-read
  against the plural shape. `distinct` compares `deviceId` and a stack is one device, so it needed
  nothing; the other two did.

Order within `assignables` is meaning, not incidental: lowest note to the lowest voice, which is
what §8 phase 4 prints and what keeps a voicing from crossing over as a progression moves.

Beyond solving the riser problem, this lets the step-programming section render
"LT enters at Build, out through Breakdown" from data rather than hand-written prose per template.

Assignment remains **static** in v1 — one request per assignable per section, decided once. An
assignable occupied in *any* section counts as one occupied assignable for `comfortableVoices`
(§12.4): the physical voice is committed for the whole build even if its part only plays in Build.

**One role is held rather than struck, and that is a property of the role.** `pad` is a note
held rather than a rhythm struck, on any box and in any genre, so an empty step grid is not
something a direction has failed to author for it (invariant 5). `NON_PATTERN_BEARING_ROLES` in
`lib/core/vocabulary.ts` is the closed list — `pad` alone, beside `TRANSITIONAL_ROLES` because it
is the same kind of claim about the same list, adding no name a template or a device could not
already utter (invariant 3). It is not per-template metadata, because seven templates could
disagree about it and the first to forget would print `pad` under a heading saying its pattern is
missing; and not per-device, because that would be a box naming what a genre wants. A guide reads
it to drop the grid and the note line together; a riff reads it to decide its own shape
([#608](https://github.com/miclip/patchscore/issues/608), §5A.2) — a riff on a held role carries
no grid at all, and a riff on a struck one must.

### 4.3 Step patterns are template-owned, and density selects among them

Step placement was originally authored inside device recipes (`steps.hits`). That was the wrong
owner. A four-on-the-floor kick is a property of the genre, not of the TR-1000, and authoring it
per device means re-authoring the same musical idea once per box — the identical duplication that
§2.2's `poolId ?? voiceId` key exists to eliminate one layer down. It is also the wrong shape for
pools, where one recipe serves eight tracks all playing different parts.

Patterns live in the template, addressed by role, with **authored variants per density band**:

```ts
type PatternSlot = 'downbeat' | 'backbeat' | 'offbeat' | 'accent'
                 | 'first-hit' | 'last-hit' | 'fill' | 'ghost'

type Pattern = {
  id: string
  forRole: Role                  // matched against the request's role
  band: 0 | 1 | 2 | 3            // density band this variant is authored for
  sections?: SectionName[]       // omitted = eligible in every section
  length: 16 | 32 | 64
  hits: { step: number; slot: PatternSlot; velocity?: number }[]
}
```

**Nothing mutates `hits`.** Selection picks which authored variant is in play (§6.3). A knob that
adds and removes steps emits patterns nobody authored and nobody can defend musically — that is
generative behaviour, the thing this design exists to avoid, smuggled in through a slider. It
would also create rhythm with no provenance at all, which is invariant 4's problem in a second
medium.

**The band comes from the section's `energy`, not from the density knob** (§6.3). Energy is
already authored per section, and it is the thing that says a Drop is busier than an Intro. When
density alone chose the band, every section of a guide got the same variant — the Intro as busy as
the Drop — and the four authored bands per role bought nothing but a knob. Authoring four bands is
only worth the effort if the arrangement moves through them, and the arrangement is what `energy`
describes.

Density is then a **lean over that**: one band sparser, as authored, or one band busier (§6.3). It
can shift the whole arrangement but never flatten it, so the shape the template authored across
its sections survives every setting of the knob.

The consequence, stated plainly: **both controls are quantised.** Four bands, not a continuum, and
three density zones rather than four. The UI should show three detents on density — *sparser · as
authored · busier* — rather than pretending to a 0–100 sweep, so nobody hunts for an effect between
26 and 49 that does not exist.

Devices contribute `articulation` (§3), addressed by `PatternSlot` — which is why `PatternSlot` is
named in invariant 3's shared vocabulary. Slots are how a device says "accent the accents at
velocity 110, put cycle-2 on the last hit" without knowing which variant it was handed.

**A direction says whether its variants are a rhythm or a re-articulation map**, on the request:
`reArticulatesHook?: true`. It matters only where the role also has a hook, and it decides what
§8's phase 5 prints for that part.

A hook states steps, lengths and pitches; a variant states steps of its own. #100 read that as one
contradiction and gave the part to its hook everywhere — correctly where the hook carries its own
rhythm, and wrongly where the hook is a *held note* and the variant is the map of where it is
lifted and struck again. On those parts there is one note sounding at any moment, the variant
competes with nothing, and silencing it removed the only rhythmic decision the direction contains.
It also took the density knob with it: the guide then differed between the two ends of the knob
only in the band label §8's arrangement phase prints, with nothing behind it.

**Authored, never derived.** The obvious derivation — compare the hook's note lengths against the
variant's strike gaps — was implemented, measured across the whole library, and rejected: it flips
*within one role of one direction* between two hooks the seed picks freely (Ambient Dub's
`bass-mid`), so which semantics the guide used would depend on a reroll; and it calls Major-Key
Electro's `arp` a held note being re-struck, where that template says its arp hook is "one note per
step, so it lines up with the arp's own variants hit for hit". Whether a part is a held note being
re-articulated is a musical fact about the direction, so the direction states it and the engine
derives nothing.

On the **request** rather than on each `Pattern`: all four bands of a role answer the question the
same way — a role whose band 0 was a map and whose band 3 was a grid would be incoherent — and it
belongs beside `character` and `sustain`, where a part's musical intent already lives. It is
meaningless without both a hook and variants for the role, so `TemplateSchema` requires both; a
flag that changes nothing printed is an author writing a no-op, the same discipline
`sustain`/`sections` and `optional`/`inessential` are held to.

Two requests in the library carry it — Drone Study's `texture` and Weave's `sub`, both of which
argued for it in prose before the field existed — out of the thirteen that have a hook and variants
both. `test/templates.test.ts` records the reading of all thirteen and pins the set exactly, in
both directions: a fourteenth is a musical claim nobody reviewed, and a vanished one takes the
density knob off a part silently.

### 4.4 Priority is ascending, and three claims a request makes separately

`priority: 1` on kick and `priority: 4` on texture means 1 outranks 4, and §7.1's original
"requests ordered by priority descending" plus `MISS[priority]` said the opposite. The template
data is what people author against, so it wins. Everywhere: **requests are ordered by ascending
priority number, most important first**, and one miss at priority 1 is worse than any number of
misses at priority 2 (§7.1). `optional: true` removes a request from the miss objective entirely —
filled if it fits, dropped without complaint if not.

**Three separate claims, each stated by the template itself.** They read alike and they answer
different questions, so deriving any one from another is what #81 was filed about:

| field | the claim | who reads it |
|---|---|---|
| `priority` | how much it costs to miss this, relative to the rest | the objective (§7.1) |
| `optional` | the search need not spend a voice on this | the objective (§7.1) |
| `inessential: { reason }` | the direction is still itself without this part | the guide (§7.3) |

`priority` is the one a reader kept being asked to interpret, and it cannot answer. A low number
is not a claim that the song needs the part and a high one is not a claim that it does not: p4 on
a riser and p4 on a second tom are the same cost and opposite musical statements, so a threshold
drawn over priority reports one of them wrongly whichever way it is drawn. `optional` is closer
and still not it — it is an instruction to the *search*, and a direction may reasonably try hard
for a part it is finished without ("take it if there is room") or insist on one it would survive
losing.

So the third claim is declared explicitly, and it is **reporting only**: `inessential` has no
`Score` key, filters no candidate, and moves no assignment. It changes what §7.3 *says* about an
absence and nothing else. The reason is mandatory rather than a bare flag — the same discipline
§2.6 applies to a capability fact — because "the song does not need this" is a musical judgement,
and an author who will not say why in a producer's words has not made it. The guide prints that
sentence, so a shrug would be visible to somebody standing at a machine.

One implication holds, in one direction: **`optional: true` requires `inessential`**, and the
schema rejects the pair without it. "Dropped without complaint if it does not fit" already
concedes the song survives without the part, so an optional request that will not say so asserts
both halves of a contradiction — and the guide would report its absence as a hole in the reader's
rig, on the authority of a template that knows it is not one. The converse is free: a request may
be inessential and still worth every bit of the search's effort.

---

## 5. Layer 4 — Inspirations

Modifiers, not separate genres. An inspiration patches a template, and this is what makes
"industrial techno with a reggae influence" coherent rather than two genres stapled together.

Settled at build step 7 ([#9](https://github.com/miclip/patchscore/issues/9)), against three real
templates. The example this section used to carry predated the design review and is gone: it gave
an added role request with no `id` and no `sustain`, and a `roles.modify.kick.pattern` that
assumed the obsolete pattern ownership §4.3 moved to templates.

```ts
{
  id: 'reggae',
  name: 'Reggae',
  patch: {
    bpm: { shift: -40 },
    replacePatterns: [ /* Pattern[], keyed by (forRole, band) */ ],
    addRoles:        [ /* RoleRequest[], continuous only */ ],
    addPatterns:     [ /* Pattern[], for a role the template authors none for */ ],
    notes: ['The first beat of the bar stays empty. The kick answers on the third.'],
  },
}
```

### 5.1 An inspiration never names a template

This is invariant 3 one layer up. A template must not name a device; an inspiration must not name
a template. The shared vocabulary is `Role`, `Character`, `MoodAxis` and `PatternSlot`, and an
inspiration speaks that and nothing else — no template id, no section name, no request or pattern
id belonging to anything but itself.

Two rules fall straight out of it, and the schema enforces both:

- **Every id an inspiration authors begins with its own id.** `reggae-kick-b2`, never `it-kick-b2`.
  It cannot collide with a template's ids without claiming to be that template, and a reader can
  see where each part of a guide came from.
- **No `sections`, anywhere.** Section names are authored per template (§4.2), so a pattern scoped
  to sections and a `transient` added request are both untypable here. Added requests are
  `continuous`.

### 5.2 Replacement is keyed on `(role, band)`

**"For the kick role at band 2, play this instead."** Template-agnostic, deterministic, and it
reads as musical intent. It lands on any template with a kick at band 2 and reports itself on one
without.

Keyed on a `Pattern.id` it would read "replace `it-kick-b2`" — which works on exactly one template
and makes every inspiration a per-template patch wearing a general name. That is the same mistake
invariant 3 exists to prevent, one layer up.

Replacement rather than addition, for the kick and the bass, because purely additive is a lottery.
A reggae kick that merely *joins* the pool at `(kick, 2)` is heard or not heard depending on which
id sorts first, and a reroll can change whether the track sounds like reggae at all. §5's claim is
that the combination is coherent, and coherent means reliably audible. So an inspiration that
claims `(kick, 2)` takes it: the template's variants there are removed and its own installed.

Addition stays for what addition is for — a role the template does not request, and patterns for a
role it authors none for.

### 5.3 Conflicts are refused, never resolved

Two inspirations that both claim `(kick, 2)` genuinely collide. Picking a winner by id order would
make the outcome depend on an invisible alphabetical accident, which is the class of thing §7.2's
seeding discipline exists to keep out of this design. The combination is refused, by name:

> Dancehall and Reggae both claim kick at band 0, kick at band 1, kick at band 2, kick at band 3;
> they cannot be combined. Choose one of the two, or a different pair.

Honest, actionable, and it leaves the user a different pair to pick. Same posture as a gap
(invariant 5): say what cannot be done rather than quietly doing something arbitrary. A claim is a
`(role, band)` from either `replacePatterns` or `addPatterns`, or a whole role from `addRoles` —
two inspirations adding variants for the same silent role is the same lottery by another route.

Non-conflicting inspirations compose in canonical id order, which is safe precisely because
nothing about the outcome depends on it. **Cap at two.**

### 5.4 Nothing is silent

A claim the template cannot honour is *reported*, never dropped:

| diagnostic | means |
| --- | --- |
| `no-such-target` | the template authors no such `(role, band)`; the replacement did not apply |
| `role-already-patterned` | the template programs that role itself, so added variants did not apply |
| `role-already-requested` | the template already asks for that part, so it was not added twice |
| `bpm-clamped` | the shift would have gone below `MIN_EFFECTIVE_BPM`, so it was held there |
| `bpm-outside-range` | the user's tempo sits outside the effective range; it is used anyway (§5.6) |
| `key-not-offered` | the user's key is not one the direction lists; it is used anyway (§5.6) |
| `key-unreadable` | the user's key does not parse, so the direction's own key stands (§5.6) |

A toggle that visibly does nothing is the failure §6.3 warns about, and an inspiration that
silently does nothing is the same bug wearing a different hat.

The last three come from the **resolver**, not from an inspiration, and share this type
deliberately: they are the same fact addressed to the same reader — *this input did not do what
its face value says* — and one display shows them together. A parallel type would buy a truer
name and cost every consumer a second list to merge and order.

### 5.5 Composition

```ts
applyInspirations(template: Template, inspirations: Inspiration[]): InspirationApplication
```

Pure, and every decision is taken against the **base** template rather than the partially-composed
one — inspirations patch the template, they do not patch each other. That is what makes "compose
in canonical id order" a statement about bookkeeping rather than about outcomes.

It returns an application, not a bare `Template`, because a refusal and a diagnostic are both
things it has to be able to say:

```ts
| { outcome: 'applied';  template: Template; applied: InspirationId[]
    notes: InspirationNote[]; diagnostics: InspirationDiagnostic[] }
| { outcome: 'refused';  reason: 'too-many' | 'duplicate' | 'conflict' | 'invalid-result'
    conflicts: InspirationConflict[]; detail: string }
```

The effective template is validated against `TemplateSchema` before it is returned. §7 resolves
against a `Template`, so composition owes it a legal one — reporting `invalid-result` here keeps
the failure at the layer that caused it.

`notes` are carried out rather than into the template: `Template` is a strict object with nowhere
to put prose, and prose belongs beside the guide, not inside the genre.

**Sequencing note:** inspirations multiply the test surface across every template. Land one
template end-to-end first, then add inspirations against it.

### 5.6 The song a user asks for, on top of the one the direction offers

[#161](https://github.com/miclip/patchscore/issues/161). Tempo and key are inputs, not decisions
taken for the user. They compose with this section's patching in one fixed order:

```
base direction
  + inspirations (§5)   -> effective template: bpm range shifted, keys copied untouched
  + the user's tempo    -> absolute, sticky, reported when outside the effective range
  + the user's key      -> used if it parses, reported when the direction does not offer it
```

The order matters in one direction only. Inspirations move `min`, `max` and `default` together
and never touch `keys`, so what a user's tempo is *compared against* is the shifted range —
`resolve` therefore reads `template.bpm` after composition, not the base direction's. Neither
override feeds back: they are read after composition and change nothing an inspiration decided.

**Unset is a state, not a missing value.** It means *follow the direction*: the authored default,
moved by inspirations exactly as before this existed. Every permalink written before #161 is in
that state, which is why widening the input set here did not move `RESOLVER_VERSION` (§8.2).

**Once set, sticky.** Changing direction or adding an inspiration never moves a number the user
typed. If it now sits outside what the direction offers, they are told.

**The range is advisory, never a boundary.** Nothing downstream reads `bpm` — hooks resolve in
steps and bars, bands come from section energy, swing is a mood axis — so `min`/`max` is the
direction author's taste, and industrial techno at 70 is a thing a person may mean. Going outside
is *reported*, exactly as §6.3's band fallback and `bpm-clamped` are, and never blocked
(invariant 5). The report says the rest of it too: patterns do not adapt to tempo, so a
four-on-the-floor kick at 70 is techno played slowly rather than a different genre.

`MIN_EFFECTIVE_BPM` is untouched by all of this. It guards a *template spec* against composed
inspiration shifts; the user's own number has its own guard — a whole number 1–999 — and that one
is a typo bound rather than taste. Neither bounds the other.

**Key is the same shape, with `keys` as a curated list rather than a gate** (§4). `parseKey`
accepts any `<A-G><#|b> <mode>` whose mode the engine knows, and the hooks resolve against it, so
a direction can be taken into a mode it does not offer — said out loud, not refused. A key that
does not parse is the one case the seed's pick stands, and that is reported too.

**The parse gate sits on the controls, not on the boundaries.** `withKey` — and any picker built
on it — refuses a key it cannot read, because there is nothing honest to store. A permalink and a
stored studio *carry* one: both are hand-editable and arrive from anywhere, and refusing there
costs the reader the entire guide over one field the resolver can report and work around. So the
boundaries bound the key's length and nothing else, and `key-unreadable` is what the reader sees.
Blocking a whole guide is the one response invariant 5 rules out.

**Both kinds of finding share one display.** §5.4's diagnostics and these are the same fact for
the same reader, so the findings list built for §5.4 shows them together, under a heading that is
true of both: an unhonoured claim was *not applied*, where a tempo outside the range was.

**The guide says which of the two decided each value.** `ResolvedSong` carries a source per
value — `'template'` for the direction's default and for the seed's pick from its keys, `'user'`
for a value somebody set — and both §8 phase-1 renderers read it. It is not derivable: a reader
may choose the very key the seed would have picked, and a renderer comparing against `keys`
cannot tell the two apart. What it buys is one sentence not being printed — *a reroll may pick F
minor* is false of a chosen key, and it is exactly the claim someone would act on, rerolling
after a key they already have. Each finding is printed under the value it qualifies, in both
guides; which value that is comes from `songFindings` in `lib/core`, so the two cannot disagree.

**Stored absolute, not as an offset from the effective default.** An offset's whole purpose is to
stay valid when the range moves under it, and once out-of-range is legal there is nothing left to
keep valid. Absolute is also the number the musician is thinking in.

---

## 5A. Layer 4b — Riffs

**The third thing this product renders, and the third kind of thing it holds.** A guide answers
*what do I build with the rig I own?* A kit session (§3.7) answers *what sounds does this box
make?* A riff answers a question neither of them does: **how do I play this figure, on my rig?**

A riff is one part — its notes, the rhythm they are struck on where the part is struck, and the
words for what makes it that part — resolved against whatever boxes the reader has. Where the
technique is two parts played together, the second is the riff's `companion` (§5A.9), and the riff
is still one figure: one key, one harmony, one tempo, one length. Settled at
[#503](https://github.com/miclip/patchscore/issues/503).

```ts
{
  id: 'blue-monday-bass',            // opens with the slug of `reference.name` (§5A.5)
  name: 'The Blue Monday bass',      // contains `reference.name` verbatim (§5A.5)
  reference: { kind: 'record', name: 'Blue Monday' },  // what it is found by. The notes below are ours
  technique: [ /* prose. What makes it this part, in the words somebody teaching it would use */ ],
  bpm: { min: 118, max: 134, default: 128 },
  key: 'F minor',
  request: { /* one RiffRequest: continuous, priority 1, reArticulatesHook true with a grid, false without (§5A.2) */ },
  hook:    { /* Hook — the notes. Ours, always */ },
  pattern: { /* Pattern — where they are struck. Band 0, no sections. Absent on a held role and on a through-composed one (§5A.2) */ },
  companion: { /* optional. A second part: its own request, technique, hook, pattern or arpeggiatedHold, and nothing else (§5A.9) */ },
}
```

Everything in it is an existing primitive. `Hook`, `Pattern` and `BpmSpec` are §4's, `RiffRequest`
is §4's `RoleRequest` with `reArticulatesHook` widened to take `false` (§5A.2), the key string is
the one §4.1 already parses, and the vocabulary is `Role`, `Character`, `MoodAxis` and
`PatternSlot` as it is everywhere else — **invariant 3 is untouched, and no fifth shared
vocabulary is added**. A riff names no device, for the reason a template does not: which box
plays it is the rig's answer, not the author's.

**Where a riff surfaces follows its reference** (#598). A record-named riff is at `/riffs/<id>`,
resolved against whatever the reader owns, and everything below about the rig is about it. A
patch-named riff is a page under the box that ships the patch, at `/devices/<id>/presets/<patch>`
(§3.7), resolved on that box alone with no picker, and `/riffs/<its id>` is a 404. The riff
itself is the same shape either way and still names no device: the box found the figure by the
patch its reference names, not the other way round.

### 5A.1 Why it is neither a `Template` nor an `Inspiration`

The question is worth answering in writing because both alternatives look cheaper than they are,
and both were tried on paper before this shape was.

**Not a `Template`, because a template is a *song*.** Sections with bars and an energy, a harmonic
cycle, several requests competing for a rig under §7.1's objective, four density bands per part,
and a mood it opens at. A riff has one part and nothing around it. Built as a template, every one
of those fields would have to be authored as a fiction — one invented section name, a progression
nobody plays, an `energy` number selecting among bands there is only one of, and a search with
nothing to allocate. And each fiction would be *rendered*: §8's guide prints an arrangement, a
clock topology and a seven-phase order, all true of a song and none of them true of a figure.
`test/riff-golden.test.ts` asserts that none of them reach the page, which is the check that keeps
this from collapsing back into a template with one request.

**Not an `Inspiration`, because an inspiration is meaningless alone.** It says *for the kick at
band 2, play this instead*, keyed on `(role, band)`, and replacement, refusal and composition
(§5.2–§5.5) all exist because there is a direction underneath it to patch. A riff has nothing
underneath it. The sharper difference is the hook: `InspirationPatch` carries no hooks and must
not, because a hook's degrees resolve against a *key* and §5.1 forbids an inspiration from knowing
anything a template owns. **A riff carries its own key** — exactly the fact an inspiration is not
allowed to hold — so the two are not one shape wearing two names.

The general rule the three obey: a template owns a *piece*, an inspiration owns a *modification*,
and a riff owns a *figure*. Nothing composes with a riff and nothing patches one.

### 5A.2 The hook and the grid do not contradict each other

A riff carries both, which is the thing [#100](https://github.com/miclip/patchscore/issues/100)
forbids: a resolved hook *is* the part's pattern, so a part carrying both is two authorities over
one rhythm. §4.3 already settled the single case where that is not true —
`RoleRequest.reArticulatesHook`, where the hook holds a note and the variant says where it is
struck again — and **that is what a riff is**.

So `RiffSchema` *requires* the flag beside the grid rather than offering it. A figure whose hook
competed with its own grid is not something anybody could play, and the schema can refuse it here
where `TemplateSchema` can only check that both halves exist — a riff holds its request and its
hook in one object. The same locality settles two more of §4.1's rules the template layer has to
leave to a test: `pitch` and `followsKey` are both refused, because the hook already names every
note.

The rendered page says it once, in a sentence above the grid, rather than leaving a reader to work
out why a page shows both notes and steps.

**A riff on a held role carries no grid, and the role decides which shape an entry has**
([#608](https://github.com/miclip/patchscore/issues/608)). `pad` is held rather than struck
(§4.2, `NON_PATTERN_BEARING_ROLES`), and a guide already prints no step grid for it. The first
shape of `RiffSchema` refused the role outright, on the reasoning that a riff *is* a hook and a
grid; so two figures an operator wrote as `part: pad` — a top line over suspended chords, a common
tone held while the harmony moves under it — landed as `lead / soft`, and the second could not be
expressed at all: eight bars over a four-bar grid, where the only strike the second pass shares
with the first re-articulates the tied note the figure exists to teach. The grid was fighting the
music because the role was wrong, and the role was wrong because riffs could not be pads.

So `Riff.pattern` is optional, and the schema holds each kind of role to its own shape. **A struck
role carries a `pattern` and `reArticulatesHook: true`, and is refused without either** (or,
since #623, answers `false` and carries no grid; below). **A held
role carries neither, and is refused with either**: a grid on a pad would be a pattern that says
nothing, and the flag without a grid has nothing to join to the hook. Every combination is a test
in `test/riff.test.ts`. What a held riff is, then, is its hook alone — the notes, each in force
for as long as it says, played as written — and the words for the technique.

Both entries went back to `pad`, on the operator's ruling that the deviation was the workaround
and not a judgement: the definitions wrote `part: pad`, the id of one says *suspension writing*
of a string pad, and leaving one a `lead` because its figure happened to fit a repeating grid
would have had the library saying two things about one kind of figure. The suspension writing
kept every pitch and length #604 restored and lost only its grid. The slow changes became the
whole cycle from bar 1, and the tie is now data: one D of 88 steps across the `i`, the `VI` and
into the `iv`, where three notes sharing a pitch would have been three attacks. On the box that
ships both patches the figures now land on its soft pad, which is the recipe that names the
strings patch, where as leads they had substituted to a bright mono lead.

**A struck role whose figure is through-composed carries no grid either, and says so with
`reArticulatesHook: false`** ([#623](https://github.com/miclip/patchscore/issues/623)). The
rule below for a repeating grid, that it marks only what recurs on the same step of every pass,
has a case where nothing does. The Muse Runner line grown to four loops has a silent chord in
its last loop, so no step is an onset on every pass; its honest grid is empty, and an empty grid
is refused because it would be a held note, not a riff. The role is still `lead`. It is struck,
every other lead in the library carries a grid, and adding it to `NON_PATTERN_BEARING_ROLES`
would have said something false about leads to fix one entry. So the third shape is the hook as
the whole rhythm: a struck role, `false`, and no `pattern`. **`false` is legal here and nowhere
else**, and the reason it is legal here is the reason it is refused in a template. §4.3 takes
`true` only because a template's absent flag is the default and `false` would be a second
spelling of it. On a struck riff the absent flag is *refused*: the field is a question every
struck entry has to answer, and it has two answers, `true` beside a grid and `false` without one.
A held role is never asked, and is refused either spelling. `RiffRequestSchema` is
`RoleRequestSchema` with the one field widened and every refinement kept, and `test/riff.test.ts`
holds all three shapes and every wrong combination. The refusal for an unanswered struck entry
names the choice rather than demanding a grid, since the author may be about to decline one.

Downstream, the absence is an absence and not an empty section, and a through-composed riff
takes the same path a held one does, since the renderers ask whether there is a grid and never
which role declined it. `resolveRiff` binds no
articulation, since articulation addresses a grid's slots and there is no grid; both renderers
omit the grid section entirely — no heading, no lead sentence, no rows and no slots — and the
header describes the figure's length in bars alone, because a step count is a fact about a grid.
The two alternatives were both worse: widening `PATTERN_LENGTHS` to 128 would have changed a
shared vocabulary every template and device articulation reasons about to work around a modelling
mistake, and cutting the figure to fit a four-bar repeat is the truncation
[#604](https://github.com/miclip/patchscore/issues/604) exists to undo.

**An arpeggiated hold is the fourth shape, and it is held on every role**
([#645](https://github.com/miclip/patchscore/issues/645)). `Riff.arpeggiatedHold: true` says the
hook's chords are held for the box's arpeggiator, which sounds them one note at a time. The
arpeggiator is the rhythm, so there is no grid and no `reArticulatesHook` in either spelling,
whatever the role: a struck role's question is not asked, because the hand holds and the box
strikes. The request asks for one voice, so `polyphony` is absent or 1 and a wider one is refused
— the width of the hold is the hook's and is stated nowhere twice — and the hook holds more than
one note at some step, since a hold of one has nothing for an arpeggiator to run through.
`test/arpeggiated-hold.test.ts` holds the shape and every wrong combination. It is not the `arp`
role: that is a struck part a sequencer plays, carrying a grid like any struck part, and the
Subsequent 37's `TRIPLET 5THS` is one. An arpeggiated hold can sit on `arp`, on `pad`, or on
whatever role the recipe answers to, and what it costs and where it may land is §12.4's.

**The grid is capped and the hook is not, and a longer hook is played with the grid repeating
beneath it** ([#603](https://github.com/miclip/patchscore/issues/603)). `PATTERN_LENGTHS` tops
out at 64 steps; `Hook.bars` has no ceiling, and a direction already holds a texture for sixteen
bars over four-bar variants. Two entries were cut to four bars of an eight- and a twelve-bar cycle
on the belief that the grid's cap was the hook's, and #569 wrote `figureStartsAtBar` partly to
serve that belief. The field is right where a figure genuinely sits inside a longer cycle; it is
not a way round a limit that does not exist.

So a riff whose figure is longer than 64 steps carries the whole figure in its hook and a grid
that repeats under it, and the rule for what such a grid may mark follows from the repetition:
**only what recurs on the same step of every pass.** The hook is a whole number of passes long.
Under `reArticulatesHook` every strike is a note the hook already holds, so a strike that lands
on an onset in one pass and inside a hold in the next would re-articulate a note the line slurs
through. On the six-chord cycle both F# minor entries carry, two bars a chord, a four-bar grid
covers two chords a pass, and what recurs is the arrival: the grid strikes the entry into each
chord, and every move within a chord lives in the hook alone, unstruck. That is also what keeps
the two entries apart. The Blade Runner line is six arrivals, and its grid strikes 5 and 41, a
beat into the first chord of each pair and two into the second. The Muse Runner line's first
loop is the same six with seven slurred moves between them, and while the entry was that loop
alone its grid struck 9 and 41, two beats into every chord. Grown to four loops (#623, above)
the line has no grid at all, since its last loop's silent first chord and very late second entry
leave nothing that recurs on every pass; the two entries are now apart by length and by shape,
and Blade Runner's grid is the one a reader plays round.

The page says the repetition in words. Where a figure is longer than its grid both renderers
print, under the grid's lead sentence, how many times to play it round (`gridRepeatSentence`),
and nothing where the two are the same length.

The same reading serves the eight-bar cycles. An entry with a four-bar figure over an eight-bar
cycle is finished if the figure says what it needs to over its four bars and `figureStartsAtBar`
places it; it is unfinished only where the figure was cut mid-thought, and lengthening it means a
hook of eight bars over a grid of four that marks what both halves share. `RiffSchema` refuses a
hook that is not a whole number of grid passes, and `test/riff.test.ts` checks each strike at
every step it lands on across the hook.

**The cycle is not capped either, in the other direction: a figure longer than its harmony is
played with the cycle repeating under it** ([#623](https://github.com/miclip/patchscore/issues/623)).
`figureStartsAtBar` (#552) places a figure *shorter* than its cycle, and its checks arrived with
that case in mind: the figure had to start where a chord does and had to fit inside the cycle.
The first is a fact about the music and stays. The second was the grid's cap mistaken for the
hook's a second time, and it went when the Muse Runner line grew to four times round its
twelve-bar cycle. What replaced it is arithmetic rather than a rule: `chordOccurrenceAt` takes
the figure's bar modulo `cycleBars`, so a 48-bar hook from bar 1 of a 12-bar cycle is four
passes over the same six chords, and one from bar 7 is four passes beginning on the `I`. The
chord table marks every chord as under the figure once the figure is as long as the cycle.

**Every check built on that arithmetic now sees every pass, and before this none did.**
`chordAtStep` read the bar off the first cycle and answered `undefined` past its end, and every
check downstream treated `undefined` as "no chord here" and moved on: the forbidden-degree scan
skipped every note after bar twelve, and the onset check, keyed by chord *symbol*, saw one entry
per chord across the whole hook and never looked at the second cycle. Both passed silently on a
hook they had not read. So `chordOccurrenceAt` answers with the occurrence, the degree and the
step that occurrence began on, and the onset check keys on the start step: a `VI` in bar 3 and
the `VI` the cycle returns to in bar 15 are one symbol and two entries, and the fourth time
round is entered as late or as early as it is whatever the first did. The entry of an
occurrence is its earliest onset, in step order rather than authored order. `test/riff.test.ts`
plays the shipped Muse Runner line twice and plants each failure in the *second* pass, where the
old arithmetic could not see it.

### 5A.3 Resolution is one figure, one rig, and no search

§7.1's search exists to allocate *several* parts across a song without two of them taking the same
voice. A riff without a companion has one part, so there is nothing to allocate and nothing to
back-track over: `resolveRiff` walks
the rig's assignables, keeps the ones that claim the role and can carry the notes, and takes the
best recipe among them. It reuses §7's own machinery throughout — `expand`, `canCarryNotes`,
`canStackNotes`, `stackRecipes`, `resolveRecipe`, `resolveParams`, `resolvePatch`,
`bindArticulation`, `resolveHook` — and adds no second opinion about any of them.

**Including how candidates are ranked**, and this is the part that is easy to get subtly wrong. A
riff ranking its candidates differently from the guide would hand a reader a worse voice for the
same figure with nothing on the page saying so, so the order is `Score`'s:

1. **`crowdOverflow`**, computed in `riff.ts` with `buildCtx`'s own rule,
   `comfortableVoices ?? expand(device).length`. It is not part of `Cost` and could not be: in the
   search it is a sum over every device of an assignment in progress. With one part and no other
   occupancy that sum collapses to the box the candidate lands on, which is what makes it askable
   here, and `Score` puts it **above** both chord keys.
2. **`compareCost`**, `search.ts`' own, exported for this: sampled chord, then stacked, then
   character distance, then role fit. These are the keys that are properties of the *candidate*
   rather than of where the rest of an assignment landed, which is what makes them shareable.

The keys left out cannot separate two candidates for one request. The miss counts and
`optionalMisses` are zero for anything that fills it, and `idleDevices` is the rig minus the one
box the winner lands on, whichever candidate wins.

**The first cut used `compareCost` alone**, on the reasoning that `Cost` was by construction
everything a one-part surface could ask. That was wrong in exactly one shape, and `Score`'s own
notes say why: `stackedChords` is ranked below `crowdOverflow` *because* crowding is where a
stack's voice cost is charged, so a ranking without crowding charges a stack nothing at all. On a
rig holding a three-mono-track pool comfortable with one voice beside a box with a chord sample,
`resolveRiff` took the stack and `assign` took the sample. `test/riff-session.test.ts` pins that
case, checks the agreeing case beside it, and compares every library entry against a one-request
`assign` on a four-box rig.

**A chord is spread across a pool here too** (§12.4/#40). A pool of monophonic members with a
`polyphonic-voice` recipe plays a three-note figure one note per voice, and that route has to be
*materialised* rather than merely allowed: the first cut of this section accepted such a voice on
`canStackNotes` and then asked `resolveRecipe` for the whole chord on it, which a mono track
cannot answer — so a rig that plays the figure was told `no-recipe`, *your box could carry it, set
it up by ear*, about a recipe that already existed. `RiffVoicing.assignables` is therefore a list
and `stackWidth` is what `resolveParams` is handed. Where the search picks members with
`chooseStackMembers` against live occupancy, this takes the lowest `n` in `comparePoolMembers`
order with any voice the host holds removed. The only occupancy is a host's, and pool members are
interchangeable, so "already-busy last, then lowest ordinal" collapses to the second half. That is the one place this does less than the search, and it does less because
there is less to do.

**A riff with a companion is a two-part allocation, and still not the search** (§5A.9). The
objective is lexicographic with four keys: the host plays; then the companion plays; then the
host's candidate in the order above; then the companion's in the same order, priced beside that
host. `resolveRiff` walks the host's candidates in order and takes the first that leaves the
companion a feasible candidate, which is that objective exactly. Placing the host first and the
companion after it would be wrong on one shape. If the host's one-part answer is the only voice
that can play the companion, greedy placement reports a companion gap on a rig that plays both.
`test/riff-companion.test.ts` pins that case, and pins that the host keeps its one-part answer
wherever the companion has room beside it.

A pair is feasible on the search's own two rules for a part joining another on a box. The two parts
never share a voice (§4.2), and on one box both recipes have to load together
(`recipesFitTogether`, which is `fitsResources`' accounting asked of a set, §2.3). `distinct`
(§12.6) is refused on a riff's parts, so it is not a third rule here. A companion's candidates
exclude the host's voices, a stack takes the lowest free pool members, and its `crowd` is what it
adds to a box the host is already on. Two parts on one box divide `device-part-share` the way the
guide divides it (#424). Every consumer written before §5A.9 still reads the host at the top
level of `RiffResolution`, and the companion's notes and outcome sit beside it in `companion`. That
key is absent from a riff without one, so those riffs resolve to the bytes they always did.

**It never enters the tree §7.1 bounds, so `measure:search` is untouched by it and must stay so.**
A riff that reached for `assign` would put a synthetic one-request template into the search purely
to get one recipe back, and the cap that section is about would start moving for a surface that
allocates nothing.

**No seed, and nothing for one to do** (§7.2). A seed permutes only among *exactly equal* costs,
and the ordering here is total: character distance, then role fit, then the assignable's key, then
the recipe's id, all by code unit, and a pair is ordered by its host and then its companion. Same riff, same rig, same bytes, on any platform (invariant 6).

**No mood, so no character resolution and no offsets.** §6.2's character move and §6.1's arithmetic
are both mood operations, and a riff page has no knobs; `NEUTRAL_MOOD` is the state where the
offset is zero, which is what *the reader has not turned anything* means.

### 5A.4 The gap is §7.3's, in the two shapes that are reachable

A rig that cannot play the figure is told so, never shown a guess (invariant 5). `RiffGap` keeps
§7.3's names and its distinction, because the reader acts differently on each: `no-capable-voice`
is fixed by buying a box, `no-recipe` by setting the patch up by ear.

It is deliberately **not** `search.ts`' `Gap`. That type carries a `requestId`, a `priority`, an
`optional` flag and a `no-room` arm, and every one of them is about a part competing with other
parts across a song. The host never competes. It is placed first, so nothing can take its voice and
`no-room` is unreachable for it by construction. A companion can be crowded out by its host, and
that arm is `CompanionGap`'s (§5A.9), so every consumer of the host's `RiffGap` keeps the two arms
it always had.

The notes are printed on both outcomes. A rig that cannot play the figure has not stopped the
figure from having notes, and a reader deciding what to buy is better served seeing them.

`no-capable-voice` has a third cause since #645, and it is a box rather than a setting:
`no-arpeggiator` says the rig plays the part but the figure holds its chord under an arpeggiator
(§5A.2, §12.4) and no box here declares one. It is reported only where something plays the role
at all — nothing to hold the chord on comes first — and `roleVoices` names the voices that could
have, so the page can say which box would play it and what it lacks. The sentence on the page
(`riffGap`) says the arpeggiator is what to add.

### 5A.5 Every riff names its reference, and none of them carries its notes

**Every entry names what it is found by, in the title and in the slug.** A technique is looked
for by the thing it is heard on before a reader has a name for what the part is doing. For most
that is a record: *the Blue Monday bass*, *the Thriller synth riff*. For some it is a factory
patch a box ships, named on its own panel: *the Muse Runner floating-arrival lead*. The technique
is what somebody does with that preset, and the preset is how they find it. `Riff.reference` is
the field that says which, as `{ kind, name }`, and `RiffSchema` checks both surfaces against
`reference.name`: the title has to contain it verbatim and the id has to open with its slug, so an
entry named for one reference and filed under another cannot parse. The checks do not read
`kind`; a patch is findable in the same two places a record is.

**Two kinds and not three** ([#566](https://github.com/miclip/patchscore/issues/566)). `record` is
a release somebody has heard; `patch` is a preset with a name printed by the manufacturer. A third
kind for the idiom would be the rule dissolving, because every riff has an idiom and a field any
string satisfies constrains nothing. It stays a reference: it says what a reader looks the
technique up by, and nothing about the notes.

A `patch` reference is not a device (invariant 3). It names the preset, never the box that ships
it, and the resolver reads neither. A manufacturer may put the box's own name inside a preset's,
and *Muse Runner* does, so `test/riff.test.ts`'s device scan exempts `reference.name` where it
sits in the title and scans everything else: the rest of the title and every paragraph of
technique. A box named in prose is still refused.

**A reference may carry a box's name and may not be one.** The exemption is the one string on the
page nothing scans, so a bare *Muse* as a reference would put the box in a title with the scan
looking the other way. Containment is what the exemption is for and equality is what it is not, so
a second check asks that no `reference.name` equals a device's id or name outright. Nothing in this section puts a device id or a
device name in a field on a riff. It is also a different fact from `Recipe.factoryPatch` (#553):
that says a *recipe's* parameters reach a sound a box also ships, and this says what a *riff* is
found by. One is a claim about settings and the other is a name to search, and a riff named for a
patch resolves to whatever recipe its role and character reach, with or without a recipe carrying
the same patch name.

**A riff may name the factory patches its sound aligns with, and that is a narrow, deliberate
exception to device agnosticism** ([#585](https://github.com/miclip/patchscore/issues/585)).
`Riff.patchAffinities` is a list of `{ name, bank?, reason }`, matched against the selected
recipe's `factoryPatch` by exact `(name, bank)` equality, with an absent bank meaning absent and
never any bank. Where an entry matches, the page prints the patch; where none does, or none is
authored, `RiffVoicing.factoryPatch` is `undefined` and the page prints nothing about it, whatever
the recipe it landed on carries. It used to inherit the patch by role and character alone, and
every `lead / bright` figure on the Muse was told to load *Muse Runner*, the Thriller riff
included. Role and character say which voice plays the part; they do not say it is the same
sound, and the alignment is a fact somebody knows that nothing in the model could state. So it is
authored, and inferred nowhere.

The exception is named for what it is. An affinity carries no device id and no device name, and
the resolver never reads it to choose a voice, so nothing about which box plays the figure has
moved. But a patch belongs to exactly one box, and an entry naming a patch implies that box
without naming it. `test/riff.test.ts` holds the line at that width: every `reason` is scanned
for device names with no exemption at all, and an affinity's `name` may not equal a device's id
or name outright, the same rule a reference is under. **It is a list, so that a field holding
one cannot quietly pick a favourite**: a figure may align with patches on several boxes, and each
entry is matched on its own. **`reason` records the sonic judgement**, the why that role and
character cannot carry, and it is not rendered; **the recipe's observed evidence is what proves
the patch exists**, since the riff claims only that the two sounds align, and a test requires
every authored key to identify exactly one factory patch in the library, so an affinity can
neither rest on nothing nor reach two boxes at once.

On a rig with no patched recipe nothing changes: the page said nothing before and says nothing
now. Guides are untouched, because a guide's reader asked for a character and a patch reaching it
is the shortcut they wanted (§3). Exactly two entries author one, and `test/riff.test.ts` pins
the set: Blade Runner Blues authors *Muse Runner*, since the record is a CS-80 piece and the patch
is a CS-80 lead, and the riff named after that patch authors it too. **A patch-named reference is
not an affinity.** The reference is how a reader finds the technique; it says nothing about
whether the figure is that sound, and the other patch-named entries carry none, two of which
were printing their own patch by inheritance before #585. Suppressing everything but a riff named
after its own patch would have deleted the Blade Runner pairing, which is the case the patch list
was collected for.

Since #598 an affinity is read by one rendered surface: a riff page, which the five record-named
entries have and the twelve patch-named ones do not. Blade Runner Blues on a Muse rig is the one
page that prints a patch through it. The Muse Runner entry's own affinity reaches nothing a
reader sees — its figure page says nothing about a recipe or a patch at all (§3.7) — and survives
only in the Markdown renderer's bytes (`test/golden/muse-runner-on-a-muse.riff.golden.md`).
Whether the field and the riff page's sentence stay is a separate decision and is not made here.

A field rather than a convention, because a convention is something two authors disagree about by
Tuesday, and because it is *both* surfaces: a title that carries the reference and an address bar
that does not is a page nobody can link to by name.

**The notes under every one of them are this library's own.** What a riff teaches is a *way of
playing a part*: where the accents sit, what the figure is answering, what to listen for when it
is right. The figure carrying that here is ours, whether the reference is a record or a patch.

**The page says none of that, and the silence is the decision.** A subtitle reading *The technique
from Blue Monday. The figure below is ours, not a transcription* stood under every title and is
gone. Half of it repeated the title; the other half was a disclaimer, a sentence defending the page
against a charge nobody had made, in the first place a reader's eye lands. Copy that hedges what a
page is teaches a reader to doubt it, and a reader who came to play a bassline is not the audience
for a legal position. The reference lives in the title and in the slug. Nothing else about the
reference is rendered anywhere, and the card's *From …* line reads the same over a record and a
patch.

The same rule governs the rest of the rendered copy, and `test/riff-page.test.ts` holds it: no
endorsement (*official*, *approved*, *as heard on*), no hedge (*roughly*, *something like*, *our
best guess*), no defence (*not a transcription*, *copyright*), and no backlog (*not yet*, *nobody
has*, *unauthored*). What is left is the technique and the settings.

**Metadata offers something to do, never a table of contents.** *A written figure, a step grid, and
settings for whichever box in your rig carries it* described the document to somebody who had not
opened it and gave them no reason to. Both descriptions now open with a verb and name the reader's
own gear: *Build the Blue Monday bass-mid sound on the boxes you own, then practise the technique
against a figure written here.* The reference names the **sound to build**; the figure is one
**written here** to practise against, so nothing in either sentence suggests the record's own notes
ship. The sentence is unchanged by the kind of reference, because a patch name in that slot reads
the same way: a sound to build, then a figure of ours to play.

**Prose is written straight.** No em dashes, no *not X but Y*, and every paragraph of technique
says what to do rather than what the part is not: *Keep each note short so a gap opens between
them* rather than *a pulse where each note runs into the next is a drone*. The three inherited
labels — `Routing`, `Source` and `Trigger note` — keep §8's dash, because they are the guide's own
form and a reader arriving from one must not meet a second punctuation for the same line.

**An empty rig gets an offer, not a report.** `Pick the boxes you own.` The longer versions were
each worse in their own way: *No boxes are picked yet* tells a reader what they have failed to do,
and *tick the ones you own and this will say where the part goes* promises what the page will do
next, which they find out by doing it. §7.3's gaps follow the same rule once there is a rig: *Add
a box that plays `stab`* rather than *Nothing in this rig plays `stab`*.

`test/riff.test.ts` cannot prove a figure is original and does not claim to. What it pins are the
two things that would let a transcription slip in unnoticed — a figure long enough to be one, and
prose presenting itself as one — so a future edit that turned an entry into a copy has to argue
with a test rather than pass quietly.

### 5A.6 The rig is borrowed, and never written back

`/riffs/[id]` reads the reader's studio so that the first thing they see is their own boxes rather
than an empty list. It reads it in the strictest sense of the word: `loadStudio` is the only
storage call in the page's whole import graph, and there is no `saveStudio`, no `syncStudio` and
no `createStudioSync` anywhere behind it. Ticking a box on a riff page changes that page and
nothing else.

That is a rule rather than a property of today's code, and `test/riff-storage.test.ts` holds it
two ways — behaviourally, against a `setItem` that throws, and structurally, by scanning every
file behind the route for the three writers. A riff page is somewhere a reader arrives from a
search result to look at one figure; silently rewriting the rig they built in the studio because
they ticked a box to see whether their sampler could play it would be the worst kind of surprise —
invisible, and only discovered later.

**Every way of not having a rig opens the same way: with none.** `loadStudio` has four outcomes
and three of them — nothing stored, a document this build cannot read, no storage at all — mean
the page has not been told what the reader owns. A page that guessed would show somebody else's
boxes; a page that reported the failure would hand a reader a diagnostic about a document they
have never seen. So all three open with an empty picker and §7.3's honest gap, which says the one
thing they can act on. What is stored *is* reconciled rather than trusted: filtered through the
shipped registry and returned in its order (§7.2), so two readers whose rigs hold the same boxes
see the same page.

**The picker is the only control, and it is the riff page's own.** No direction, no mood, no seed,
no tempo, no key, no inspirations, no placements, no permalink: every one of those belongs to a
song, and reaching for any would need a `Template`.

**The picker is a control, so it is not on the printed sheet.** The print block hides
`.panel:not(.guide-panel):not(.kit-panel):not(.riff-panel):not(.rack-section)`, which makes
`riff-panel` an *exemption* rather than a label: it says a block is content on paper. The figure
and the voice carry it; the picker must not, or a printout is forty-six dead tick boxes. The first
version of this surface got that wrong in the one way a test can miss — the picker carried the
class, and the test asserted the `:not()` existed, which proves the exemption exists and nothing
about who claims it. `test/riff-page.test.ts` now reads the selector out of the stylesheet and
evaluates it against the class lists the page actually renders.

The studio's `DevicePicker` was reused at first and leaked four concepts this surface does not
have. A fieldset headed **Inspiration filters** on a page with no inspirations; **Fills a gap**,
which needs the unfilled roles of a resolve against a direction and is therefore permanently inert
here, greyed with a tooltip about a direction being covered; **Several parts**, which asks whether
a box carries several parts of one song; and the **patchbay**, with a clock source, an
audio-or-clock run per box, and an `out` row leaving for a guide that does not exist. The last was
not only ink: `.pick` reserves a 46px left gutter for #138's cable lane and paints its checkbox as
a socket, so every row was indented for cables nothing would draw.

`RiffPicker` shares what is neutral rather than copying it. `rigView` runs the same `queryTerms`,
`matches`, `deviceFields` and registry order the studio's list does, minus the two predicates that
need a song; `RigFilter` is the narrow shape, so the other two cannot be passed by accident.
`kindsPresent`, `deviceLabel`, `deviceHref`, `expand` and `MAX_RIG_DEVICES` are shared outright,
and the control row keeps the studio's own classes because a search box and a kind select are the
same thing on both pages. What is kept from its behaviour is what is right on any picker: search
and kind filtering, a link per device, real checkboxes with 44px targets, the ten-device cap,
picked boxes grouped above the rest, and `retained` marking one a filter would hide.

### 5A.7 Where it lives

`lib/core/riff.ts` holds the type, the schema and `resolveRiff` — the shape `inspiration.ts`
already has, which is a kind plus the operation that kind exists for. `lib/riffs/` holds the
authored entries and a hand-written registry, beside `lib/templates/` and `lib/inspirations/` and
static for the same reason both of those are: invariant 2's drop-in promise is about *devices*.

Above them, three surfaces and one shared voice:

```
lib/studio/riff-text.ts       every sentence, and the rows both renderings walk
lib/studio/riff-markdown.ts   the export            -> test/golden/*.riff.golden.md
components/riff/*             the page              -> /riffs/[id]          (record-named, RECORD_RIFFS)
components/catalogue/riff-index.tsx                 -> /riffs               (record-named, RECORD_RIFFS)
components/catalogue/preset-figure.tsx              -> /devices/[id]/presets/[patch]  (patch-named, §3.7)
```

The preset figure page (#598) is the riff page's components with the box settled: `RiffFigure`
and `VoiceBuild` are shared outright, and what it does not import is the rig — `RiffRig`,
`RigPicker`, `loadStudio` — because there is no rig to ask about. The Markdown renderer is its
sibling too: `test/preset-figure-page.test.ts` holds each of the twelve pages fact for fact
against `renderRiff(resolveRiff(riff, [muse]))`, minus the three lines that surface deliberately
does not print, so the three Muse riff goldens (`muse-runner-on-a-muse`, `brass-stab-cycle-on-a-muse`,
`aegean-organ-on-a-muse`) pin the bytes a preset figure page renders from.

**The page renders from the model, never from parsed Markdown** (#495). The two are siblings in
§8's sense, not stages: parsing one renderer's output to produce another's is how two surfaces come
to disagree about something neither of them decided. What they share is `riff-text.ts`, and
`test/riff-page.test.ts` asserts the facts of one against the other — including the grid, compared
character for character, because there the alignment *is* the content.

`/riffs` is a peer of `/devices` and `/directions` in `NAV_LINKS`, not a page under either: a
device is a box, a direction is a song, and a riff is one figure. Each record-named entry is
prerendered at its own address with its own canonical, listed in the sitemap on this repository's
standing test — there is a page at it whose canonical is itself. Each patch-named entry is
prerendered under its box on the same test, and nothing lists or links the address it left:
`test/preset-figure-page.test.ts` walks every internal href on every surface the move touched
against the sitemap.

Both renderings read like a guide on purpose. §10's monospace values, #385's module boxes,
`SUBORDINATE`'s tags, `paramLabel`'s trimmed names, `recipeRouting`, `CableMark`'s patch line and
`citationSentence` are all §8's, imported wherever the export exists — a reader arriving from a
guide must not have to learn a second convention for the same fact. **Invariant 4's ink rule holds
unchanged**: one citation sentence for the block, and no provenance mark and no page beside any
value.

### 5A.8 The rules a figure keeps are data, and a pitch the key does not have is forbidden everywhere

A riff's `technique` says what makes the part that part, and nothing reads it. That is right for
*"the gaps belong to the drums"* and wrong for *"never play the natural third over this chord"*:
the second is checkable, and a rule nobody checks is a rule the next edit breaks. So
`Riff.constraints` carries the checkable ones as data
([#554](https://github.com/miclip/patchscore/issues/554)), `riffConstraintViolations` is the
check, and `RiffSchema` fails the build on it. A `ForbiddenDegree` is written in the vocabulary
the hook already uses, a degree and an optional `alter`, so that it holds in any key the figure is
played in; an `onsetOffset` says how far into a chord its first note may enter. Each carries a
`reason`, because the page prints the rule and a rule with no reason cannot be weighed.

**A rule is checked against the chords as well as the line**
([#605](https://github.com/miclip/patchscore/issues/605)). The check began as a scan of the hook's
notes over the chord each rule named, and that let an entry contradict itself in print: the
Phrygian figure forbade E natural over two of its chords and carried a C major, `C · E · G`, as
its fourth. The line never played an E, so every check passed, and #573's chord table printed the
chord a few inches from the rule forbidding its third. Now each rule's pitch is resolved in the
riff's key (`spellDegree`), every chord the rule reaches is spelt (`spellChord`), and a chord
carrying the pitch is a violation naming the chord, its notes and the note. The comparison is by
pitch class and not by spelling, because `E` in a chord and `Fb` in a rule are one pitch.

**How far a rule reaches is decided by `alter`.** A forbidden degree with an `alter` names a pitch
the key does not have: E in D phrygian, A natural in C minor. That is a fact about the key, so the
rule reaches the whole piece, every chord of the cycle and every note over any of them, and
`chord` names the chord the rule is about for the reason a reader sees without narrowing what is
checked. An unaltered degree is the key's own note, and the rule is an avoid-note over the one
chord it names. The distinction is what keeps the library's diatonic harmony legal: Blade Runner
forbids the natural third over its borrowed `I` while its `i` is built on that third, and that is
the whole point of the entry. A whole-piece check of an unaltered rule would fail it and every
entry like it, and a rule that flags entries which are fine is a rule to fix.

The page says the reach the check has (`ruleLines`). An unaltered rule reads *Over I, never the
3rd*, opening on the one chord it reaches. An altered one reads *Never the raised 2nd, on any
chord — over i, …*, the ban first and the chord where the reason is explained after it, so a
reader is not handed a whole-piece rule worded as if it stopped at one chord.

The correction the check forced on the Phrygian figure was the minimum that makes the entry
consistent: the C major became C minor, `vii`, the E over it became the Eb the chord is built on,
and the two technique paragraphs that named C major as the exception went with it. The rest of
that figure is #604's.

### 5A.9 A companion is a second part, and owns only what makes it a part

Some techniques are two parts, and the point is how they sit together. `Riff.companion` holds the
second one. It is optional and absent on every riff that is one part.

**What it owns** is what makes it a part: a `request`, a `technique` saying what it adds, a `hook`,
and how that hook is struck, which is an optional `pattern` or an optional `arpeggiatedHold`.
**What it inherits** is what makes the pair one riff: the key its degrees resolve against, the
`harmony` and `figureStartsAtBar`, the tempo, the reference and the bar count. The `constraints`
stay the host's and are checked against the host's hook.

**The field list is the contract.** `RiffCompanionSchema` is a strict object, so a companion that
carries its own `key`, `harmony`, `bpm`, `reference`, `constraints`, a device, or any other field
is refused as an unrecognised key. Allowing a companion to override the key or the tempo would make
the pair two riffs in one file with nothing to say how they meet. A device field would break
invariant 3 the same way it would on the host.

**One set of rules, run on both parts.** Every rule a part is held to is in `refinePart`: the
request's refinements (continuous, priority 1, never `optional`, `inessential`, `distinct`, `pitch`
or `followsKey`), the hook's role matching the request's, a non-empty hook, and §5A.2's three shapes
with the arpeggiated hold as the fourth. Each part's shape is decided by that part's own role and
its own flag, so a held pad can sit under a struck bass. `RiffSchema` calls `refinePart` once for
the host and once for the companion with `companion` prefixed to every issue path. A rule added to
one part is added to both, and `test/riff.test.ts` breaks each rule the same way on each side and
requires the same refusals back.

**Three rules belong to the pair.** The companion's hook has the host's `bars`: the two are played
bar for bar, and a part that stops early is not something a page can line up. Its request `id` and
hook `id` differ from the host's, because a voicing, a gap or a stored value keyed by id must never
be able to mistake one part for the other.

**Resolution places the pair together** (§5A.3). The host plays if the rig can play it. The
companion plays if any placement of the host leaves it a voice. Each then takes its best candidate,
the host first. The companion's outcome is `RiffPartResolution`: its notes in the riff's key, and
`played` or a `CompanionGap`. That is `RiffGap`'s two arms plus `no-room`, reported only when the
rig alone would play the companion and no placement of the host leaves it room. The riff's
`patchAffinities` speak for the host alone, so a companion's voicing never names a factory patch.

**On a preset page the box plays the host, and only the host** (§3.7). `presetSession` resolves
`withoutCompanion(riff)` on the page's box, so its voice check and its keyboard-reach check
(§4.1/#659) are the host's. The companion is resolved by `presetCompanion` against the reader's
rig with that box taken out: it is the physical box playing the host, so it is not a voice the
companion could take. There is no keyboard check on the companion, for the reason a riff page has
none. It plays on another box, fingered or sequenced, which the page cannot know. There is no throw
either: that rig is the reader's, so a gap there is a fact about the rig and not about the library.

**Both surfaces print each part as its own.** A riff with a companion renders four direct children
of `.riff-body`: the host's technique and material, then the companion's technique and notes, so
the 1180px grid pairs each technique with its notes. One key control respells both hooks, and the
chord table is printed once. Where each part plays is its own block, headed by role (`Where the
sub plays`, `Where the pad plays`), and a riff with one part keeps `Where it plays` and every byte
it had. Substitution and gap sentences take the part, so a companion's copy names its own role and
character. `no-room` says the rig could play the part and cannot carry it beside the host. On a
preset page the pad's picker is borrowed and never written, like the riff page's, and leaves out
the page's own box with one line saying it is already playing the host.

---

## 6. Mood controls

Values on a 0–100 scale. They apply offsets and character preferences; they never introduce
parameter values of their own. **They do not all land at one point in the pipeline**: parameter
offsets apply *after* recipe resolution (§7 step 8), while character resolution (step 3) and
density's band selection (step 4) both happen before assignment.

**Four axes are continuous; `density` is a three-position control, and it is the only one that
reaches structure.** `darkness`, `grit`, `swing` and `space` take any value in range and drive
parameter offsets, and two of them do one thing more: `darkness` and `grit` also move character
resolution (§6.2), which is a choice among authored characters rather than an offset. `density`
sits on the same 0–100 scale, but the UI exposes `DENSITY_DETENTS` and nothing between them, and
`TemplateSchema` pins a *direction's opening* density to one of the three (§6.3, #317). Neither is
a claim that no other value can exist: `densityShift` reads any value in range as one of three
zones, so a density arriving from anywhere else still resolves, and the effect is quantised
whatever the number is. Its second effect is not an offset either — it leans the section's pattern
band by one, which *selects* among variants somebody authored for that role and band and mutates
no hits (§4.3). Said here because the paragraph above read as "continuous, and offsets" of all
five, and #476 took that as the rule a difficulty axis would be extending (§12.7).

**All five axes carry parameter offsets, `swing` included.** #62 argued that swing could not be
one — that it is a timing transform, and mood moves parameter values — and the hole in that
argument is that a SHUFFLE knob *is* a parameter whose value means timing. The boxes had already
made the abstraction: the TR-1000's pattern `SHUFFLE` (`-100–+100`, Reference p.26), the Tracker
Mini's `SWING` step FX (`25–75%`, p.185), the Deluge's song swing (`1–99`, guidebook p.39). Each
is an ordinary cited numeric declaring the axis, exactly as `TUNE` declares `darkness`, and the
engine needed nothing added. A device with no shuffle control declares no `swing` offset and the
knob does nothing on it — precisely as a device with no drive stage ignores `grit`. That is §6.1
working, not a gap; the Cascadia's manifest says so in as many words, so the silence is a
recorded finding rather than an omission.

| Axis | Effect |
|---|---|
| `darkness` | Biases character toward `dark`; offsets filter cutoff and tuning down |
| `density`  | Leans the section's energy band by at most one (§4.3, §6.3), and offsets probability params. Never edits hits |
| `grit`     | Drive, saturation, bitcrush, sample rate reduction |
| `swing`    | Shuffle, groove and swing amount — a box's own shuffle control, over its printed range |
| `space`    | Reverb and delay depth, send levels |

### 6.1 Numeric application

Applies only to a `numeric` `AuthoredParam` that declares a `mood` entry **and** whose
`range.verified` resolves to a citation (§3.2's legality gate). Anything else is copied through
untouched.

```ts
applied = round(
  clamp(base + sum(((mood[axis] - 50) / 50) * amount), range.min, range.max),
  step ?? 1
)
```

The resolver stamps provenance at the same moment it writes the value, per §3.2's table — there is
no later pass that could forget to.

### 6.2 Character resolution

Precedence between the template's character and the mood knobs falls out of §3.4's
geometry — no threshold constant to tune.

```ts
function resolveCharacter(base: Character, mood: MoodState): Character {
  const v = { ...CHAR[base] }
  v.tone += ((mood.darkness - 50) / 50) * -1
  v.grit += ((mood.grit     - 50) / 50)
  return nearestCharacter(v)      // tie-break alphabetical
}
```

Mood can push `hard` → `dirty` at high grit, but cannot flip the axis the template pinned
unless the push exceeds it. Unit-test as a table of `(base, mood) → character`.

`nearestCharacter`'s tie-break is by UTF-16 code unit, not `localeCompare` — see §7.2.

### 6.3 Band selection: energy chooses, density leans

The band is a property of **the section**, not of the knob. Selection therefore happens once per
request *per section* (§7 step 4), and two sections of one guide routinely play different bands.

```ts
const energyBand = Math.min(3, Math.floor(section.energy * 4))   // energy is 0–1
const shift      = density < 25 ? -1 : density < 75 ? 0 : 1      // density is 0–100
const band       = clamp(energyBand + shift, 0, 3)
```

`Math.min(3, …)` catches `energy === 1`, which would otherwise floor to a fourth band that does
not exist. The outer clamp catches the same thing after the lean: energy 1 leaned up is 4, energy 0
leaned down is −1, and neither is a band anyone can author. Both are load-bearing rather than
belt-and-braces — without them the resolver asks for a band outside the union, and §6.3's fallback
then reports, in the guide, that nothing was authored at a band that could never have existed.

Density is **one band of lean, not four bands of authority**. Three zones, so the middle zone is
"play it as authored" and the two ends are "sparser" and "busier". A knob that could pick any band
outright would erase the arrangement — every section identical — which is exactly the failure this
shape exists to prevent.

**The clamp makes the knob locally inert at the edges, and that is not a bug.** A section already
at band 3 cannot get busier, and one at band 0 cannot get sparser. Industrial techno's six
sections, at the three detents:

| detent | Intro `0.15` | Build `0.45` | Drop `0.9` | Breakdown `0.3` | Peak `1` | Outro `0.2` |
|---|---|---|---|---|---|---|
| sparser | 0 | 0 | 2 | 0 | 2 | 0 |
| as authored | 0 | 1 | 3 | 1 | 3 | 0 |
| busier | 1 | 2 | 3 | 2 | 3 | 1 |

Read across the Drop: turning the knob from centre to busier does nothing to it. Read across the
whole row and the three vectors are all different — the arrangement changed, the Drop just was not
the part that changed. **The effect is on the arrangement, never promised per section**, and the
guide must not say "turn this up and the Drop gets busier" — the one section a listener is most
likely to be watching is the one most likely to be pinned. This is pinned as an acceptance test
rather than left as a property, because the vectors are the specification: three detents, three
distinct guides.

Eligible variants are those matching `(request.role, band)` and eligible in the section. If a band
has no authored variant, fall back to the nearest lower band, then the nearest higher. If a role
has no pattern at all, the guide omits the pattern for that part and says so — invariant 5 applied
to rhythm, exactly as §4.1 applies it to melody.

Band fallback is **reported**, not silent: "no band-3 kick authored for this template; using band
2". A knob that visibly does nothing is a bug report waiting to happen.

Both sets of edges are fixed constants, inclusive-below and exclusive-above. They are not tunable:
a moving edge would make invariant 6 depend on a config file. A section name outside `structure`
has no energy to quantise and is an error, not a default band.

---

### 6.4 Where a mood starts (#310)

A direction states the mood it opens at; the reader's own mood, once they have one, replaces it
whole. The effective state is `inputs.mood ?? moodState(template.mood)`, applied on the composed
template, and every axis the direction does not name is centred.

**The reader's mood is a total override, never a per-axis merge.** The alternative — their
touched axes over the direction's, the rest still following — cannot survive a direction change
or a reroll without a record of *who set which knob*, which is a provenance flag per axis beside
a control whose position is already on screen. Instead the studio pays once: the first knob edit
writes the whole effective state, so a mood in the inputs is always one somebody was looking at.

Consequences, all of them deliberate:

- **Unset follows the direction.** Switching direction moves the knobs with it, until the reader
  moves one themselves. After that the mood is theirs and it is sticky, exactly as §5.6's tempo
  is.
- **A mood on a permalink wins**, for §7.4's reason about the clock source: a link carries the
  guide its sender saw, so a direction's opening mood must not reach past one.
- **`RESOLVER_VERSION` does not move for it.** A direction that states no mood resolves byte for
  byte as it did, and no link written before the field existed could omit a mood.

A device still declines an axis by having no param that declares it, so a direction opening with
swing up changes nothing on a box with no shuffle control. That is §6.1 working, and the guide
reports the silence rather than approximating it.

---

## 7. The resolver

Pure functions, fully unit-testable, no React.

```
input:  { devices: Device[], template: Template, mood?: MoodState, seed: number,
          overrides?: { bpm?: number, key?: string } }        // §5.6
output: { assignments: Assignment[], shortfalls: Shortfall[], guide: GuideDocument }
```

**The resolver takes effective objects, never ids and never patch instructions.** A `Device`
reaching it is the shared definition already composed with the user's rig overlay (#16); a
`Template` reaching it is the base template already composed with its inspiration patches. The
caller does both compositions, so anything that exists only at runtime — a user-authored device, a
row from a database — resolves without a redeploy.

Applying inspirations is therefore a **pre-step performed by the caller**, not a pipeline stage:

```ts
applyInspirations(template: Template, inspirations: Inspiration[]): InspirationApplication  // §5
```

A separate pure function, specified in §5 and built at build step 7. It returns an application
rather than a bare `Template` because a conflicting pair is refused by name and an unhonourable
claim is reported (§5.3, §5.4); a signature that could only return a template would have to
resolve conflicts silently, which is the one thing §5 says it must not do.

§11 put inspirations after a template was proven end to end because they multiply the test surface
across every template, and designing a patch language against zero real templates is the mistake
the review caught in step 1, where shapes settled in the abstract turned out wrong once there was
something concrete to check them against.

Pipeline:

 1. Emit role requests, sorted by **ascending** priority (§4.4)
 2. Expand all selected devices to `Assignable[]` — pure and cacheable (§2.2, §4.2)
 3. Resolve character per request (§6.2)
 4. Select a pattern variant per request and section from that section's energy band, leaned by
    density (§6.3) — **before** assignment, because a variant's length and slot mix are part of
    what a recipe has to articulate, and **per section**, because the band moves with the
    arrangement
 5. Search assignments against the lexicographic objective (§7.1), producing `Occupancy`
 6. Resolve recipes, with fallback (§3.5)
 7. Bind each recipe's `articulation` to the selected pattern's slots (§4.3). A slot the variant
    does not contain is dropped silently — not a gap, the device simply had nothing to say about a
    slot with no hits in it
 8. Resolve inherited `verified` citations, apply mood offsets (§6.1) and — on a request that
    follows the key, at a parameter that declares a fundamental pitch — the tonic's displacement
    (§4.1), and emit `ResolvedParam`s with provenance stamped (§3.1, §3.2). This is the only place
    an `AuthoredParam` becomes a `ResolvedParam`
 9. Resolve harmony and hooks against the key (§4.1)
10. Render the guide

Steps 4 and 7 are the pipeline consequence of moving patterns out of recipes. Note that step 4
depends only on template + mood, so **pattern selection is independent of the rig**: two users
with different boxes and the same inputs get the same rhythms. That is the correct behaviour and
a cheap test to write. Section energy is template data, so reading it in step 4 does not weaken
that: the input widened from `(mood, role)` to `(mood, role, section)`, and both halves are still
on the template side of the rig boundary.

### 7.1 Assignment is a bounded search over a lexicographic objective

Greedy highest-priority-first piles everything onto whichever device scores well per-role in
isolation — the TR-1000 wins kick, snare, hat *and* sub while the Deluge sits idle. Adding an
over-subscription penalty to a greedy pass makes it order-dependent and fragile.

The problem is tiny (<= ~20 role requests, <= ~8 devices), so search it.

**No scalar weights.** The original cost summed `MISS[priority]`, `W_RECIPE`, `W_CROWD` and
`W_IDLE` into one number, which requires an exchange rate between "the kick is missing" and "the
Deluge is idle". No such rate exists — those are not the same kind of badness — so any constants
chosen are unfalsifiable numbers tuned by feel. §12.3 already conceded that without noticing that
a fixture set cannot rescue a scalar: a fixture can say which assignment is right, it cannot say
what `W_CROWD` should be. Replace the sum with a **comparison vector, compared
lexicographically**:

```ts
type Score = [
  ...missesByPriority: number[],  // keys 0..k: unfilled *required* requests at priority 1..k
  crowdOverflow:  number,         // sum over devices of max(0, occupiedAssignables - comfortable)
  optionalMisses: number,         // unfilled requests marked optional
  sampledChords:  number,         // multi-note requests filled from a chord sample (§12.4)
  stackedChords:  number,         // multi-note requests spread across a pool, one note each (#40)
  recipeDistance: number,         // sum of §3.4 distances, x1000 and rounded to an integer
  roleFitPenalty: number,         // sum of the role's index within voice.roles
  idleDevices:    number,         // devices with zero occupied assignables
]
// smaller is better; compare element by element, first difference decides
```

Read it as an order of concerns, because that is what it is: never miss a required part; then do
not over-subscribe a box; then fill the optional parts; then voice a chord for real rather than
from a sample; then prefer exact recipes over substituted ones; then prefer voices whose author
listed the role first; then avoid leaving a box switched on and unused.

Four lower-order claims are load-bearing, and are exactly what the fixtures have to confirm:

- **Crowding outranks optional requests.** A rig that fills an optional `texture` by putting a
  seventh part on a four-voice box is a worse guide than one that leaves `texture` unfilled. Under
  the original scalar cost, with `MISS[4]` above `W_CROWD`, it would have chosen the crowded rig.
- **Recipe quality outranks role fit.** A substituted recipe is visible to the user and degrades
  the actual sound; role-list order is only an authoring hint.
- **Realisation outranks recipe quality, and is outranked by everything above it.** A chord
  sample is a fill, not a gap — it is the right notes — so it must never cost a part, and it
  never does: the key sits below every miss key, below crowding and below optional fills. But
  above `recipeDistance`, because the two are not the same kind of shortfall. A substituted
  character *approximates how the part sounds*; a chord sample *limits what the part can do* —
  it transposes, so it follows the progression, but it cannot be inverted, re-voiced, or given a
  quality it was not recorded with (§4.1), so it is closer to a correctness limit than to a
  timbral one. Given both routes, take the real voice
  and accept the substitution. Requests of one note never touch this key at all — there is no
  chord to invert, so the preference would be paying a worse-sounding recipe for flexibility
  nothing will use — which is also why adding the key changed no existing guide.
- **Idle devices rank last and are nearly cosmetic.** Spreading parts across boxes is a preference,
  never a correctness property, and it must never cause a miss.

Every component is an integer, so comparison is exact — no float summation, and therefore no
cross-platform drift (invariant 6). `recipeDistance` is the only non-integer input and is quantised
to `round(d * 1000)` before it enters the vector.

**Feasibility is not cost, and a device-global resource is feasibility** (§2.3/#25). A guide
needing four synth patches on a box that loads three is not an expensive allocation to be ranked
below the others — it is not an allocation. So `resources` enters no key of the vector and
reorders none: a candidate whose recipe has nowhere left to load is filtered out of the candidate
list rather than scored badly. Charges are counted per **`(device, resource,
sharing key)`**, so a patch two requests both take is loaded once and released only when the last
of them goes — and two recipe records that declare themselves one patch (§2.3's `sharedAs`) hold
one charge between them.

Pruning on it is sound *and* complete, and both halves rest on one fact: charges only grow as the
search descends. A prefix already over a limit is contained in no feasible completion, so
refusing it throws away nothing; and every feasible assignment has every prefix feasible, so
nothing feasible becomes unreachable. Which order the requests are decided in cannot matter
either — feasibility is a property of the *set* of loaded things, and a set has no order.

The suffix bound stays **optimistic about resources** and says nothing about them at all: the
suffix it prices may use more distinct patches than the box can hold at once. That is the same
relaxation it already makes for occupancy, crowding and `distinct`, and it errs the same way —
dropping a constraint can only widen a request's option set, so the per-request minimum can only
fall and the floor stays below anything the search can reach.

**Fixtures, not feel.** §12.3's tuning problem changes shape rather than disappearing: instead of
four magic numbers there is one ordering of six keys, and an ordering is testable. The fixture set
is a table of `(rig, template, mood) → expected assignment`, hand-authored from real rigs —
TR-1000 alone; TR-1000 + Tracker Mini; Deluge alone; Deluge + Cascadia; everything. Each fixture
asserts a *relative* claim ("the sub goes to the Deluge, not the LT") rather than a cost number,
so the tests survive a re-ordering of the lower keys and fail loudly on a wrong one.

Requests ordered by **ascending** priority (§4.4), DFS with branch-and-bound, node cap 150,000
(`DEFAULT_NODE_CAP`, and the constant carries its own history — it was ~50k for the first three
devices). If the cap is hit, fall back to the greedy result **and log it** — no silent truncation.

**Bounding is per key, and one key is not monotone.** Branch-and-bound needs a lower bound on the
final score of a partial assignment. Misses, crowding, recipe distance and role fit only grow as
the assignment extends, so the partial value bounds them. `idleDevices` *shrinks*, so the current
idle count is not a lower bound and using it prunes the optimum. Worth a dedicated test with a rig
whose best answer looks bad halfway down the tree.

**`idleDevices` has an admissible floor**, built from two facts, and **the second one is what
makes it bite**:

- A device that no remaining unassigned request could legally reach is idle now and can never
  stop being idle.
- **A request activates at most one device.** Each remaining request takes one candidate or takes
  the miss branch, so at most `min(reachableIdle, remainingRequests)` of the currently-idle
  devices can still be woken.

So the floor is `currentIdle - min(reachableIdle, remainingRequests)`, equivalently
`unreachableIdle + max(0, reachableIdle - remainingRequests)` — the form the code uses, because it
stays in non-negative integers and invariant 6 does not tolerate float summation. Reachability
alone is the special case where the second term is ignored, and on a rig of interchangeable boxes
it degenerates to zero: every box is reachable, so nothing is ever cut on idleness. The
per-request term is the half that prunes there.

The floor ignores occupancy and `distinct`, and is admissible anyway: both can only *stop* a
request from waking a device, never let one request wake two. Ignoring them can leave the bound
loose; it cannot make it exceed the true final idle count. At a leaf `remainingRequests` is zero
and the floor equals the exact idle count, so the bound stays tight where it decides the
incumbent.

**The partial value alone is a weak bound, because it charges nothing for the requests still to
come.** At depth one it has costed one request and is silent about the other eleven, so it only
ever cuts a branch that is *already* worse than the incumbent — which on a rig of nine devices is
almost never. The fix is a **relaxed suffix bound**, precomputed once per search: for each request,
drop occupancy, crowding and `distinct`, and take the cheapest thing it could possibly do. That is
the lexicographic minimum over its static candidate list of `(sampledChords, recipeDistance,
roleFitPenalty)` — or, when the list is empty, a certain miss, charged to `misses` (or
`optionalMisses`). Suffix-sum those per-request minima and add them to the partial value.

Two things make this admissible:

- Dropping occupancy, crowding and `distinct` can only *widen* a request's option set, so the
  per-request minimum can only fall. A request never prefers the miss branch here, because missing
  costs a whole point on a key that outranks everything a candidate can charge.
- Summing lexicographic minima bounds the lexicographic sum, because lexicographic order on
  non-negative integer vectors is compatible with addition: if `a ≤lex b` and `c ≤lex d` then
  `a + c ≤lex b + d`. Independent per-key minima would also be admissible — componentwise `≤`
  implies lexicographic `≤` — but weaker, because they let several candidates each donate their
  best key to a hybrid that no candidate offers.

`crowdOverflow` is left at its partial value: it is the one additive key whose per-request cost
depends on where the *other* requests land, so there is no per-request minimum to sum. It sits
between the miss keys and the rest of the vector, and mixing it in is still safe — a lower bound
only needs `B ≤lex S` for every completion `S`, the additive keys satisfy that in their own order
by the argument above, and `crowdOverflow` and `idleDevices` are each independently below their
final value, so wherever the comparison stops it stops in the bound's favour or moves on.

**What it was worth.** Measured on the nine-device registry, every knob centred:

| rig / template | before | after |
| --- | --- | --- |
| full rig, `industrial-techno`, seed 18 | 50,000 — **capped, greedy** | 33,142 — exhaustive |
| `industrial-techno`, worst of eight seeds | 382,837 (lifted cap) | 41,259 — exhaustive |
| `ambient-dub`, worst of eight seeds | 71,332 (lifted cap) | 137 — exhaustive |
| `major-key-electro`, worst of eight seeds | 15,580 | 2,298 — exhaustive |
| synthetic 12 roles, whole registry | beyond 380,000 | ~2,000 — exhaustive |

#### The floor is recomputed against live occupancy (#78)

**Precomputing it once stopped being good enough at sixteen devices, and the key it stopped
bounding was `roleFitPenalty`.** That key is the role's index within `voice.roles`; with a library
that size, almost every role sits at index 0 on *some* box, so a floor that drops occupancy lets
every remaining request take a zero at once. `industrial-techno`'s optimum is 17. A floor of 0
against an optimum of 17 prunes nothing, and the search went to 195,951 nodes against a 150,000
cap and fell back to greedy on all twenty-four of its seeds — losing `recipeDistance` 0 against
1,414, which is the difference between every part getting its exact character and one not.

So the floor is now built **per node, against the occupancy the search has actually made**, taking
each remaining request's cheapest candidate that is still free. Admissible for one reason:
occupancy only ever grows within a descent, so a candidate taken now is taken in every completion
below, and every completion must fill each remaining request from something free *now*.
Restricting a minimisation's domain can only raise the minimum, so this is `≥lex` the static floor
term by term and therefore summed — strictly better, never wrong. A request whose candidates have
all been taken is charged an outright miss, which the static floor could only do for a request
with no candidates at all.

Two deliberate optimisms remain, both the safe direction: `distinct` is not consulted, and stack
plans are costed as though their members were free, because which members a plan gets is decided
per node.

**Measured, over seven templates by twenty-four seeds at sixteen devices**: worst case 195,951 →
**66,155** nodes, capped in 24 of 168 rigs → **none**. The `full-rig` guide fixture went from
capped-and-greedy to exhaustive in 58,869. Raising the cap was measured and rejected instead: the
growth is about 1.4× per added one-voice device, so any raise that survived the five-device issue
in flight would have been ~3.3×, and trimming the device that exposed it was rejected too — with a
single role it still needed 148,372 nodes, so the smallest voice-bearing device the schema allows
had already consumed the headroom.

**Re-measured at eighteen devices for #78, and the headroom is 11.6%**: the same sweep tops out at
**132,615** nodes on `industrial-techno` seed 9 with nothing capped. One direction is the whole of
that worst case — the second-worst is `ambient-dub` at 17,877 — and
`test/search-symmetry.test.ts` now asserts the 132,615 inside a five-percent band, so a move in it
fails loudly while there is still room rather than silently at the cap.

The one thing measured about what closes the remaining 17,385 nodes is **polyphony**. The probe in
`scripts/bench-search.ts` adds a nineteenth device — one fixed voice, eleven tonal roles, no wider
than the Moog semi-modulars already shipped — and varies nothing else: at `polyphony` 1 and 2 it
caps every seed of `industrial-techno`, and at 3 and above the same device leaves a worst case of
**42,421**, a 68% cut below the baseline. `polyphony: 3+` therefore *correlates with* a large drop
rather than a rise, reproducibly — `npm run bench:search` prints the table.

**Why it behaves that way is an unproven hypothesis, recorded as one.** The plausible reading is
that a voice able to host several requests completes a strong solution early, giving `liveFloor` a
tighter incumbent to prune against, while a monophonic voice adds a branch at every level and
improves no incumbent — but that is inferred from node counts, no bound was traced to confirm it,
and invariant 5 applies to claims about the engine as much as to a rendered guide. Whoever picks up
the bound work should treat it as the first thing to confirm or refute, not as a premise. Nor does
the table license the wider readings: that a device is expensive for being wide, or that cost
tracks voice count, was not measured. Size the next device by running the probe against its actual
shape.

`test/search.test.ts` checks it against `bruteForceBest` on rigs shaped to make it bite — several
one-voice boxes contending for the same few assignables, including one where the locally-best
first choice is globally wrong and the optimum is only reachable by backtracking.

**The suffix bound replaces pool-ordinal symmetry breaking as the thing that keeps a realistic rig
out of the greedy fallback**, and the claim below has to be read in that light. The fixture that motivated
symmetry breaking — eight parts over an eight-track pool — used to hit the cap with the ordinals
left in; it now finishes in 45 nodes with them left in, because the suffix bound alone is enough.
Scaling does not bring the cap back: 24 tracks and 24 parts is 325 nodes.

What symmetry breaking still does is narrow the branching factor, and that is now its whole job: it
takes those 45 nodes to 17, and shrinks 65 of the 67 cells in
`test/search-symmetry.test.ts`'s rig × template matrix. So it stays, as a constant-factor win on
top of the bound rather than as the thing preventing a fallback. The two cells that no longer
shrink are named in that file: with a strong bound the *quality of the first incumbent* matters
more than the branching factor, and restricting a pool to its lowest free ordinal changes which
leaf the first descent reaches. Both are ordering effects and neither loses a candidate — the
optimality matrix runs those exact cells against brute force on every seed and agrees.

**Pool ordinals are searched once, not `count` times.** A pool (§2.2) expands into `count`
assignables that differ in nothing the objective or the constraints can see: recipes key on
`poolId`, `roles` and `polyphony` come from the one authored voice, `crowdOverflow` and
`idleDevices` count assignables and devices rather than names, and `distinct` (§12.6) compares
`deviceId`. Putting the kick on Track 1 and putting it on Track 5 are therefore the same
assignment written two ways — and the search was exploring both, and re-exploring the whole
subtree under each. With the Deluge's 24 tracks and the Tracker Mini's 8 + 8, the factorial
blow-up meant **realistic rigs containing full-size pool devices hit the node cap and fell back
to greedy** — reported in `SearchReport`, per the no-silent-truncation rule above, but visible
and wrong is still wrong. The greedy answer is precisely the "pile everything onto the TR-1000"
failure this section exists to avoid.

**That was true when this was written and is no longer the reason to keep it.** The relaxed suffix
bound above now carries the fallback on its own, on this fixture and on every shipped template; the
factorial blow-up is real but the bound cuts it before the cap does. What follows is retained
because it still narrows the branching factor by roughly two thirds on a full-size pool — a
constant factor on top of the bound, which is a smaller claim than the one this paragraph makes.

Not *every* pooled rig: a two-track pool with eight parts finished in 116 nodes, and a TR-1000
plus a Tracker Mini still resolved exhaustively at eight. That is what made it hard to see. The
failure scaled with the thing that was growing — pool size and part count — so it was absent from
every small fixture and total on every real rig.

So the search breaks the symmetry: at each node, among the *never-occupied* members of one
`(deviceId, poolId)`, only the lowest survives as a candidate — lowest by ordinal numerically,
then `voiceId` by code unit (§7.2), because code units alone rank `track-10` below `track-2`.
Every member that already carries a part stays a candidate, because which part it carries is
exactly what makes it different from its idle siblings — and dropping it would take
section-disjoint sharing (§4.2) off the table.

This cannot change the optimum. Any solution giving a request a never-occupied member `m` has a
counterpart that gives it the lowest such member `m*`, obtained by swapping the two names
throughout the rest of the assignment: legal, because both are idle at this node and neither swap
can collide with anything already placed, and identically scored, because nothing in the vector
distinguishes them. What it does change is *which* member the winner names — always the lowest
free ordinal, so a pool fills from 1 upwards. **This argument is a premise about device data, not
a theorem.** A device shape that gave pool members their own roles, their own recipes or their own
polyphony would invalidate it, and the tests state the premise directly for that reason.

Measured by `scripts/bench-search.ts` — the real TR-1000 plus one synthetic pool device whose
member count is the only variable, against a template whose part count is the only other.

Both columns come from the same harness and the same shipping search. **There is no flag to turn
the pruning off**, and there must not be: a switch on `AssignInput` whose only purpose is to
re-enable a known-wrong search is an invitation for a caller to find it. The "before" column
instead rewrites each pool into `count` individually-named *fixed* voices carrying the same roles
and polyphony, with the pool's recipes duplicated per member. A fixed voice has no `poolId`, so
there is no symmetry to break and every ordinal is explored as its own candidate — which is
exactly what the search did before this section existed. The rewrite lives in `test/rigs.ts` and
is round-tripped against the pooled device before it is trusted to judge anything.

```
                 4 roles   6 roles   8 roles          4 roles   6 roles   8 roles
                 --- pools as fixed voices ---        --------- §7.1 ----------
TR only                9        11        14                9        11        14
+ pool(1)             22        26        30               22        26        30
+ pool(2)             45       102       116               26        55        65
+ pool(4)            209     1,017     1,464               21        69       103
+ pool(8)          3,357    CAPPED    CAPPED               21        33        41
+ pool(16)        CAPPED    CAPPED    CAPPED               21        33        41
```

Three things to read out of it. The fixed-voice TR-1000 column never moves, because it never had
the symmetry. `pool(8)` and `pool(16)` become *identical* — once the pruning is in, members beyond
the number of parts contribute nothing to search, which is the symmetry being fully collapsed
rather than merely reduced. And the pruned column is not monotone in pool size: `pool(4)` at eight
roles costs more than `pool(8)`, because four members and eight parts forces real crowding
trade-offs (§4.4) that eight members do not. That is the objective doing its job, not a residue of
the pruning.

The same script measures the rig somebody actually owns, at the part counts §11's templates
reach — before and after, on the real manifests:

```
                         6 roles         8 roles        10 roles        12 roles
TR-1000                  11 | 11         14 | 14         18 | 18         20 | 20
+ Tracker Mini        2,475 | 32      9,588 | 43     CAPPED | 71    CAPPED | 123
+ Deluge             CAPPED | 48     CAPPED | 63     CAPPED | 76     CAPPED | 94
all three           CAPPED | 167    CAPPED | 306    CAPPED | 845  CAPPED | 1,880
```

The TR-1000 row is unchanged, as it must be — it has no pool. Everything else was capped or
heading there and now finishes in the low hundreds. The node cap is a backstop against pathology
again rather than the normal outcome.

### 7.2 Seeding discipline, and no locale anywhere

Candidates sort by `(score, deviceId, voiceId)`, with `score` compared lexicographically (§7.1) —
fully deterministic. The seed only permutes among *exactly equal* scores, via a seeded shuffle.

**Two members of one pool are no longer two candidates.** §7.1's symmetry breaking canonicalises
pool ordinals before the shuffle ever sees them, so no seed moves a part from Track 2 to Track 5.
That is deliberate and is not a loss of variety: the seed exists to choose between options that
differ, and those two differ in a label. A tie the seed may still break is a tie between different
voices — two boxes that both fit, or two voices on one box.

**All string ordering is by UTF-16 code unit, never `localeCompare`.** §3.5's
`a.r.id.localeCompare(b.r.id)` and §6.2's "tie-break alphabetical" were both locale-dependent:
`localeCompare` reads ICU collation data that varies by Node build, by platform and by ambient
locale, so two tied recipes can order differently on a developer's Mac and on Vercel — identical
inputs, identical seed, different bytes, no error anywhere. That is invariant 6 failing silently in
the one place nobody thinks to test. Use `a < b ? -1 : a > b ? 1 : 0` throughout, and no
`toLocaleString` or `Intl.NumberFormat` in any rendered value.

Determinism has three axes and the tests must cover all three:
- same seed, same resolver version, same machine → byte-identical guide
- different seed → differs only where ties existed
- **different platform, same inputs → byte-identical.** Run the golden-file test on Linux and
  macOS in CI, with `LANG` deliberately set to something other than `C` in one job.

"Reroll" changes the seed. `Math.random()` appears nowhere in the resolver.

**The default seed is derived from the inputs, not a constant and not a draw** (#127).
`lib/studio/session.ts` used to hand the resolver `seed: 1` whenever nobody had chosen one, which
meant the entire library shared a single arbitrary starting point: every visitor to every rig saw
the first guide seed 1 happens to produce, and the variety this whole section exists to serve was
invisible on first contact. `derivedSeed` hashes the selected device ids and the template id —
FNV-1a over UTF-16 code units, the same `hash32` the resolver salts its own streams with — and
folds the result into `[SEED_MIN, SEED_MAX]`, the domain `lib/core/permalink.ts` and
`components/seed-field.tsx` share. Only the *default* is derived; an explicit seed from a link,
from storage, or from Reroll wins untouched.

Three properties make that safe, and each of them fails silently rather than loudly:

- **It is still deterministic** (invariant 6). The device list is copied and sorted by code unit
  before it is serialized, so ticking two boxes in either order is one rig with one seed rather
  than two identities with two permalinks; the serialization carries labels and per-id length
  prefixes, so `['ab','c']` and `['a','bc']` cannot hash alike. Nothing reads the clock, the URL,
  or storage.
- **The server and the client still render the same first frame** (§9, #99). The seed is a pure
  function of two fields of the inputs both sides hold before either renders.
- **`/` stays cacheable and its preview card stays stable.** Randomising server-side per request
  was considered and turned down: it would make a bare link render a different guide — and a
  different OG card — on every fetch, with crawlers indexing one arbitrary result, for variety the
  Reroll control already provides on demand. The accepted cost is that a given rig and direction
  still look the same to everyone, which is exactly what Reroll is for.

The mood and the inspirations are deliberately outside the hash: folding them in would reroll the
guide under the hand dragging a knob.

### 7.3 Gaps and shortfalls

Unfilled roles surface honestly, with a suggestion of what would fill them. **Two axes, and they
are not the same question.** A `Gap`'s `reason` answers *why did this part not get made*, which is
a fact about the winning allocation. A `Shortfall`'s `kind` answers *is my track missing
something, and whose job is the fix*, which is what a reader actually asked. The resolver computes
the reason, then reads it against the direction's own declaration to get the kind — so the output
field is `shortfalls`, and there is deliberately no `gaps` beside it: a list of unfilled requests
under that name is what let three meanings render as one (#81).

Every gap carries a **reason**, computed after the search, because the three are different
failures and collapsing them tells the user to do the wrong thing:

| reason | meaning | the action |
|---|---|---|
| `no-capable-voice` | no assignable can carry this part, by role or by note count | change the rig or change the ask. Say which |
| `no-recipe` | a capable assignable exists, nothing authored within character distance 2 | nothing to buy; we owe you authoring. Name the voice that could carry it |
| `no-room` | capable and voiceable, but the objective ranked some other allocation higher | your rig cannot carry this arrangement as configured. Say what gave way |

**A fourth meaning was proposed and rejected** (#101, #81). A sampler voice with no declared
source could have been reported as a gap, and it would have needed no new field: the renderer
above already has the voice for it — *could carry it — pick it by ear*. It is refused because
`gap` was at that point carrying three unrelated situations under one word and one rendering; the
kinds below are #81 pulling those apart, and a fourth tenant would have made that job harder. It
would also say something false. A resolved recipe, with resolved parameters, on a voice that can carry the part,
is not an absence: nothing is missing from the rig and nothing is missing from the library. What
is missing is a *sentence in the recipe*, which is authoring metadata and belongs on the recipe —
`sourceAudio` (§3). The test of whether something is a gap is whether a part failed to be made,
not whether the guide has less to say about one than it should.

**Three, because a reason answers "why did this part not get made" and there are three answers:**
nothing could carry it, nothing is authored for what could, or something else won the voice. The
*action* mostly follows from that and originally followed from it exactly — three reasons, three
things to do — but §12.4 broke the one-to-one, and the honest record of that is worth more than
the symmetry:

- `no-room`'s sub-causes **share an action**: change the arrangement, or the rig's
  configuration. They are a field rather than siblings purely so the top level stays three-wide
  and readable, which is the original argument and still holds — and it has now been paid for
  once: `resource` (§2.3/#25) joined them as a fourth without touching the reason vocabulary or
  anything that reads it.
- `no-capable-voice`'s two sub-causes **do not share an action** — one is buying, the other is
  authoring or asking for less. They are still a field, because a top-level reason names a
  *state* of the search ("nothing could carry this") and both of these are that state. Promoting
  `polyphony` would put a remedy in the reason vocabulary, where every other name describes what
  happened. The cost is that a reader must read the sub-cause to know what to do, which is why
  `because` is mandatory on the variant and both sentences below say the action outright.

```ts
// no-capable-voice
because: 'no-such-role' | 'polyphony'            // plus the note count that was asked for
// no-room
because: 'contended' | 'crowding' | 'distinct' | 'resource'   // plus a sentence naming the
                                                              // specific thing
```

`no-capable-voice` gained its sub-cause with §12.4. Once a recipe can reach a note count its
voice cannot, "nothing in the rig declares this role" stopped being true of half the cases, and
the two halves have opposite fixes:

| because | the sentence says | the fix |
|---|---|---|
| `no-such-role` | "nothing in your rig plays this part" | buy something |
| `polyphony` | "needs 3 notes at once and every voice here is monophonic — stack it by hand across 3 of the 4 voices that play it, one note each" | play it across the voices by hand, author a `sampled-chord` recipe, or ask for fewer notes |

A rig full of monophonic tracks *does* play pads. Told the first sentence, its owner goes
shopping for a pad machine when what they need is one chord sample. The `polyphony` case carries
the assignables that declare the role, so the shortfall is measured off the rig rather than
assumed: where those voices are not all monophonic the sentence names the real ceiling — "the
most any voice here can sound is 4 notes" — because the monophonic wording would simply be false.

**And it names what to do, which #40 required and #128 is the discipline for.** Since stacking
landed the resolver spreads a chord across a *pool* on its own, so a surviving `polyphony` gap is
one of two situations with different advice, told apart by counting the voices that declare the
role: enough of them, but separately authored rather than interchangeable, so the reader can play
the chord across them by hand and the sentence says so; or fewer of them than the chord has notes,
so there is nothing to spread it across and the sentence says *that* instead. Neither is "buy a
pad machine", and neither is silence.

Those role-declaring voices are carried **separately from `capable`**, which means one thing at
every reason: the assignables that could have carried the part. In a `polyphony` gap they could
not, so `capable` is empty there exactly as it is for `no-such-role`, and `no-recipe`'s promise
to name a voice that can do the job stays true.

| because | the sentence says |
|---|---|
| `contended` | "the LT is carrying sub" |
| `crowding` | "your Tracker Mini is already at 8 of 8 comfortable voices" |
| `distinct` | "the second tom needs a different device and you only have one that can" |
| `resource` | "your Tracker Mini has 3 synth slots and 3 are already loaded" |

`no-room` is the name rather than `rig-too-small` deliberately: crowding is often fixed by raising
`comfortableVoices` rather than by buying anything, and the name must not prejudge which.

`resource` (§2.3/#25) is the one cause here that is **not** the objective ranking something else
higher: the box has a free voice and cannot load another patch into it. It sits under `no-room`
all the same, because the reader's question is the same one and so are their three actions — the
room that ran out is behind the voices rather than among them. It is checked *after* `crowding`
and *before* `distinct`, in the order the three become binding: if any candidate is free,
distinct-legal and loadable, crowding is what argued against it; if one is free and distinct-legal
and only the budget refused it, then saying "crowding" would be a false sentence about a box
sitting well inside its comfortable voices.

A `no-recipe` gap **must name the assignable that could have carried it** — "nothing authored for
a soft kick; your TR-1000 BD can do it, dial it by ear". That hands the user the voice assignment
without pretending a recipe exists.

Reasons are computed **from the winning allocation**, not from what was reachable before the
search: the question a gap answers is "why did this part not get made", which is a fact about the
assignment that won. The sub-cause order falls out of the objective rather than taste — a
candidate free and `distinct`-legal in the finished allocation could have been taken without
displacing anyone, so the only key that can have argued against it is `crowdOverflow`; failing
that, a free but `distinct`-blocked candidate means §12.6 is binding; failing that, everything is
carrying something else.

**The three are exhaustive.** There is no fourth case where the objective declines a capable,
voiceable, uncrowded request for no reason: filling a free, `distinct`-legal candidate that adds
no crowding strictly improves the vector — `missesByPriority` for a required request,
`optionalMisses` for an optional one — with every higher key unchanged, so the search always takes
it. Note the corollary: because required misses outrank `crowdOverflow`, **`crowding` can never
explain a required miss.** A rig that falsifies either claim is a finding about §7.1's key order,
not a fourth gap reason.

**An `unvoiced` request neither fills nor occupies.** It counts as a miss in `missesByPriority`
(or in `optionalMisses` if the request is `optional`), it reserves nothing in `Occupancy`, and it
is never scored inside `recipeDistance`. Occupancy exists to stop two parts colliding on one
voice, and an unvoiced request produces no part at all — so letting it hold a voice is strictly
harmful. Consider an LT serving `sub`, `bass-mid` and `tom` where `sub` is unvoiced and
`bass-mid` is authored: if unvoiced filled, `sub` would take the LT and `bass-mid` would become
the miss, which is plainly the worse guide. Scoring it as a large finite `recipeDistance` fails
for a second reason — that key ranks below crowding and `optionalMisses`, so the search would
prefer a voice it cannot describe over one it can.

No new `Score` key for any of this. Inserting into a lexicographic tuple silently reorders every
key beneath it, which is exactly why §12.6 chose a flag on the request over a `Score` insertion.

#### Shortfall kinds: what the absence means

A reason is a fact about the search, and not yet an answer for somebody holding the page. The
distance between the two is what #81 was filed about: an MC-101 handed eight parts of a finished
techno track was told it had four holes — one a recipe we have not written, three of them garnish
the direction never wanted. So every unfilled request carries a `kind` as well as a reason:

| kind | what it means | whose fix |
|---|---|---|
| `rig-limit` | the rig cannot make this part — by role, by note count, or because something else won the voice | the reader's, by changing the rig or the arrangement |
| `unauthored` | a voice here could carry it and nobody has written the recipe | **ours** (§3.5, #31), and it must never read as a limit of the reader's box |
| `not-needed` | the direction declared it is still itself without this part (§4.4) | nobody's — the track is finished |

```ts
Shortfall =
  | (Gap & { kind: 'rig-limit' })
  | (Gap & { kind: 'unauthored' })
  | (Gap & { kind: 'not-needed'; rationale: string })
```

`kind` is a pure function of `(gap, request)`. Nothing about the rig enters it that reads the
other way round, so invariant 3 still holds: a template learns nothing about what a device can do.

`rationale` is on the one variant whose account is **authored** rather than computed — §4.4's
reason, carried through. The other two already carry mandatory `because`/`detail`/`roleVoices`,
and "the song does not need this" is a claim only a person can make. It sits on the variant rather
than being optional everywhere, the same discipline as `ResolvedParam.provenance` (invariant 4):
a template cannot dismiss a part with a shrug.

The rest of the mapping is minimal — `no-recipe` becomes `unauthored`, every other reason
`rig-limit` — because those two kinds are the two halves of "whose fix", and `no-room` and
`no-capable-voice` share that answer even though they do not share a sentence.

**`not-needed` wins where more than one applies**, and that precedence is the answer rather than a
shortcut. Where a direction says the song is complete without a pad, the reader's question is
settled — nothing is missing — whatever the search then found about voices. It costs nothing,
because the `Gap` fields survive underneath: a `not-needed` shortfall still records `no-recipe`
for anyone counting the authoring backlog, and `no-capable-voice` for anyone counting what the rig
cannot do. The visible consequence is that an inessential part a rig genuinely cannot make reads
as *not needed* rather than as a limit, which is the honest reading of two true statements — the
box cannot, and it does not have to.

**§8 renders the three under three headings**, never one list: `Gaps` ("This rig cannot make these
parts"), `Waiting on us`, and `Not needed for this direction`. `Gaps` prints "None." when empty,
because that is the one worth reassuring somebody about; the other two are simply absent, since an
absent heading says the same thing in less space. The per-line sentence no longer names the state
— the heading above has said it once for every line underneath — and neither does the `optional`
tag, because §4.4 makes every optional request inessential, so it could only appear under a
heading that has already said it.

### 7.4 Clock source

#### Clock is directional

`ClockSpec` carried **one** transport list for both directions, and read as "this is how clock
moves in and out of this box". That is true of almost every box and false of one: the Mother-32
receives clock over MIDI DIN and over an analog clock at `IN · TEMPO`, and sends it only as pulses
out of `OUT · ASSIGN`. It has no MIDI output of any kind. The two sets do not merely differ, they
do not intersect.

The ranking below reads a transport off the source, so with one list it read the wrong one: a rig
choosing that box printed **"Clock source — Mother-32 over `midi-din`. Sync everything else to
it."** over a socket the instrument does not have. That is invariant 5's failure in the one place
a reader cannot check it against the panel — there is no socket there to check — and it took the
box's `sourceSetup` down with it, since #104's entry is per transport and the only one authored
was for `analog-clock`. The guide named a clock source and printed no way to turn it on.

So `clock.sendTransport` and `clock.receiveTransport` (§2.3), both optional subsets of
`transport`, which keeps its meaning as **every wire the box carries clock on in either
direction**. Three rules hold them honest, all in `DeviceSchema`: a direction list requires the
capability it describes, it may only narrow `transport`, and with both declared their union must
be all of `transport` — a wire in neither carries no clock. `sourceSetup` now has to name a
**send** transport, which is a check the undirected list could not make.

**Optional, because the asymmetry is rare and stating it should be.** Every manifest that was
symmetric omits both fields and means exactly what it meant before. Read them through
`sendTransports` / `receiveTransports` and never off the fields: the defaults are rules, not data,
and a consumer that reimplements them is how the distinction gets lost again.

**It was never only about the Mother-32.** The shipped registry already had a box with no MIDI DIN
at all — the Metropolix, whose every MIDI socket is an accessory you buy — and the full rig was
telling a reader to sync it over MIDI DIN. §10's `isolationReason` had asked the narrow question
since it was written, so the rack drew that box as unreachable while the sentence above it said to
sync it. One of the two had been wrong for as long as both existed.

#### Ranking

`canSendClock`, then **one semantic key and two tie-breaks**:

1. `clock.preferredSource` (§2.3) — the manifest's own topology judgement, "this box's job in a
   rig is to drive it". A dedicated sequencer or a groovebox documented as the centre of a setup
   says so; everything else omits the field. **Not derivable from `kind`**, and the library's two
   `mixer-recorder`s show why: the Model 2400 was considered for it and declines in a reasoned
   comment of its own, while the LiveTrak L-8 cannot send clock at all. Same kind, and one of them
   is not even eligible. Nor does §2.3's `sequencer` kind make it derivable — a sequencer following
   a DAW is still a follower — and `groovebox` least of all: the library has four, and #80 found
   that one of them qualifies.
2. Transport preference (`midi-din` > `usb`), over the transports the box can **send** on.
3. `deviceId` ascending by UTF-16 code unit (§7.2).

Where a box sends only on a transport the preference list does not rank — `analog-clock` today —
the answer is that box's own first send transport. Never `transport[0]`: that is the undirected
list, and it is the line the whole defect above would come back through.

Keys 2 and 3 exist to make the answer **deterministic**, not to make it right. Only key 1 carries
a judgement, and it is a person's.

**`kind` is not a key, and briefly was.** One revision ranked `kind: 'sequencer'` above other
preferred boxes, to settle the case where two manifests each honestly claim the field. It was the
same mistake as the `!canReceiveClock` paragraph below, one tier down: an inference standing in
for a claim, and the first time a `DeviceKind` had been given meaning by the engine rather than by
the picker. Where two boxes have each said "my job is to drive a rig", §7.4 has no basis to rank
them and says so — the repair is for one of them not to make the claim, not for the engine to
guess which claim it believes.

**No seed** — this should be stable across rerolls, since rerolling a pattern should not re-cable
the rig.

#### Why this box (#121)

The phase named a box and a transport and never said what the answer rested on, so **two
different claims reached a reader in identical words**: "the Tracker Mini's manual calls it the
centre piece of a setup" and "nothing here claims that job, so `polyend-` sorted before
`roland-`". The first is a person's judgement. The second is a tie-break that exists to make the
answer deterministic and, by the paragraph above, explicitly not to make it right. Printing the
second in the voice of the first is invariant 5's failure with the sign flipped — not an invented
value, but an invented confidence.

So `ClockSource` carries `claims`: how many *eligible* boxes claimed the field. `clockSourceBasis`
turns that into the three words the guide speaks, and the renderer speaks them and derives
nothing (§8):

- **`claimed`** (one) — *its manual says leading a rig is its job.*
- **`contested`** (more than one) — *N boxes here claim that job, so transport, then name,
  settled it.* §7.4 has no basis to rank two honest claims and this is where it says so out loud;
  the repair is for one manifest to stop claiming it, and a reader cannot ask for that repair from
  a line that reads like advice.
- **`tie-break`** (none) — *nothing here claims that job, so transport, then name, settled it* —
  **except where the box was the only candidate**, which is #144 below. `ClockSource.eligible`
  carries how many boxes were eligible at all, and where that is one the line reads *it is the
  only box here that can send clock*: nothing was ranked, so nothing was settled. `claimed` and
  `contested` are untouched by that rule and the difference is the rule itself — a claim asserts
  no comparison, and `contested` cannot arise below two candidates.

Three rules on the ink, all of them #35's lesson:

- **One line per rig, never one per candidate.** The eight boxes that were asked and declined are
  not this phase's subject. Hoisted the way #107 hoisted pattern-global params — the repetition
  goes, the outlier never does.
- **The basis is the whole of it.** The guide prints which of the four rules picked this box and
  stops. What the chosen box's manifest recorded about itself at `clock.preferredSource` is
  capability evidence and stays in the manifest, where §2.6's states and the audit account for it;
  §8 renders none of that.

  **`clockBasisEvidence` is gone with it.** It sat in `pipeline.ts` deciding *which* of a chosen
  box's readings to print beneath the basis, and its whole content was #200's rule — a box the
  reader picked is not argued with. With nothing rendering evidence there was nothing left for it
  to gate, and a helper kept alive by one test is a claim that a decision is still being made.
  #200 survives where it always did the work: `clockSourceBasis`'s `chosen` branch, which is what
  suppresses the basis sentence itself. Where the reading *should* reach a reader is the device
  page, which today lists `clock.preferredSource` among its unsettled paths and does not say what
  the manual was found to state.
- **The reason used to be printed here and nowhere else, and now it is printed nowhere.** This
  was the one place a capability fact's reason reached a reader in the guide, and the argument for
  the space it took was that it is the finding — "no page states that leading a rig is its job" is
  information, and rendering nothing in its place implies a confidence the guide does not have.
  That argument was not wrong; it lost to the surface. §8 is read standing at a rack, where the
  reader cannot act on a page number, and a rule that keeps one line of evidence while dropping
  every other is a rule with one exception and no principle. §2.6 records where the reason lands
  instead, which is the device page: since #410 it carries the reason behind the path, so *"no page
  states that leading a rig is its job"* reaches a reader again — at a desk, where a page number is
  something they can act on, rather than at a rack, where it is not.

Both renderers say all of this, in their own words (§8's standing rule about ink): the page is
what somebody is holding at the rack (#21), so a fact that reaches only the Markdown reaches
nobody.

**Occupied-assignable count is not a ranking key, and used to be the first one.** The reasoning
was that the busiest box is the one you are standing at, which is a guess about the *session*
presented as a fact about the *rig*. Two things were wrong with it. It re-cables a studio because
a template asked for one more hat — the physical MIDI topology of a room should not move when the
genre does. And it made the clock source a function of the assignment search, so a change to
§7.1's objective, or an extra device changing where parts land, silently moved the cables; the
"no seed" rule above was being upheld in the letter while the assignment reached the same
decision by another route.

`ClockSource.occupiedAssignables` survives as **rendered information**: "carrying 5 parts" is
worth printing beside the source, and that is now all it does.

**Choosing the source is half the job; the other half is turning it on** (#104). `canSendClock`
says a box *can* drive a rig, and on plenty of boxes that is a capability behind a switch. The rig
phase said "Tracker Mini over `midi-din`. Sync everything else to it", and a reader who did
exactly that got silence: clock output on that box is routed in a menu — `Config > MIDI > Clock
Out`, taking Off / USB / MIDI Out jack / USB + MIDI Out jack — and nothing in the guide mentioned
the menu. Every later phase assumes the transport is running, so one unstated setting stalls the
whole guide.

So a manifest may declare `clock.sourceSetup`: per transport, the menu `path` and the `value` to
select there, **in the box's own words** (`Config > MIDI > Clock Out`, not "the clock output
setting" — §8 is read at the machine and that string is on a screen), with an optional `note` and
a **required entry in `capabilityEvidence` at `clock.sourceSetup[<transport>]`** (§2.6; it was a
`verified` field until #22, and the requirement moved with it). Per transport because the setting is: the same menu takes `USB` for a USB
rig, and printing the wrong option is worse than printing neither. Both renderers share the
*lookup* — which entry matches has one right answer — and neither shares the sentence, which is
§8's standing rule about ink.

Nothing is derived. A box needing no setting declares none; a box whose manual prints none
declares none either; both render exactly as they did, because an invented menu path is invariant
5's fault wearing a different hat.

**`!canReceiveClock` is deliberately not a key**, and was one for exactly one revision. The
argument for it was that a source-only box has nowhere else to sit in the topology. It does not
follow: such a box simply runs free, which the guide already states by name for the LiveTrak L-8,
and the rig's clock does not reach it either way. The deeper objection is that it would infer
intent from a *capability*, doing by inference the one job `preferredSource` exists to make a
person do explicitly — a recorder that should drive a studio ought to say so in its manifest, and
under the inferred rule it never would.

### What this costs

Three things, all of them chosen rather than overlooked:

- **Topology is now an authored judgement or it is nothing.** No rig gets a *considered* clock
  source unless some manifest claims one, and **two devices in the library do**: Metropolix, whose
  manual's first line calls it a musical sequencer and which has no voice to be played by anything
  else, and the Tracker Mini, whose MIDI chapter calls it "a perfect fit for the centre piece of a
  setup" (p.283) and opens its typical configurations with the one where it leads (p.287). Every
  rig without either falls straight to the tie-breaks. The Model 2400 claimed the field for two
  commits too, on the strength of a manual that proves the desk can generate clock and cannot
  receive it — but neither fact says it should lead every rig it is put in, which is what the field
  means. That was capability promoted into preference: the same error as the two ranking keys this
  section has already removed, moved out of the engine and into a manifest, where it is harder to
  see. Which of the two a manifest is doing is now recordable rather than only arguable, at
  `clock.preferredSource` in `capabilityEvidence` (§2.6).

  **#80 asked the question of the whole library and the answer was mostly no**, which is the
  result worth recording rather than the two claims. Nine devices had no decision either way. One
  qualified. Five are reasoned non-claims on manuals that turned out to document capability and
  never purpose — the MC-101's one-page "Interoperation with Other Devices" draws it following a
  DAW and leading a TR-8S, one diagram each; the TR-8S's external-gear chapter opens
  receive-first; the TR-1000 is positioned as "the most complete rhythm machine ever made" and its
  only topology note puts it *in the middle* of somebody else's chain; the Digitakt II is "a
  compact drum machine and sampler" whose MIDI tracks cost you audio tracks; and the Cascadia,
  whose four clock pages are two jack lists and two settings tables while every page that
  establishes what it is for has a controller or a sequencer playing it. Two are closed by the
  hardware, the ZOIA and the LiveTrak having no clock to transmit. The Deluge is the near miss
  worth naming:
  it has a clip type per external device and a "Typical MIDI Set Up" drawing with a synth module
  hanging off it, and its guidebook still never states what the box is *for*, hedging to "can be a
  controller". A field this narrow is supposed to come back empty most of the time.
- **Several preferred sources in one rig fall through to transport and id**, exactly as several
  unpreferred ones do. The field says "this box can lead", not "this box leads over that one";
  ranking two authored preferences against each other would need an ordering nobody has a basis
  to author.
- **A rig with no preference at all is decided alphabetically.** With load gone and every
  bidirectional instrument in the library on `midi-din`, `deviceId` is what remains — so an
  instrument-only rig is clocked by whichever box sorts first, regardless of what it carries.
  That is honest determinism rather than a judgement, and the repair is to author the judgement,
  not to reinstate a proxy for it. #80 performed that repair once and it is worth seeing what it
  bought: a Deluge + Tracker Mini + TR-1000 rig resolves to the same box it always did, because
  `polyend-` already sorted first. What changed is that the answer is now a claim the Tracker
  Mini's manual supports rather than an accident of spelling, and moving the claim to the Deluge
  moves the source to the box that sorts *last*. The outcome staying put is not evidence the field
  did nothing; authoring it to move the outcome would be the same error from the other side.

### 7.5 Placements

**The reader can move a part onto another box in the rig**, overriding §7.1's ranking for that one
request. The resolver decides which box plays which part; sometimes the reader disagrees and has a
reason the model cannot see, because one box is across the room, another is already patched, and a
third just sounds better to them tonight. Before #340 the only recourse was a reroll, which hands
back a different guide entirely.

```ts
SongOverrides.placements?: readonly { requestId: RequestId; deviceId: DeviceId }[]
```

**Keyed by request, not by role.** A direction may request one role twice, which is why
`Occupancy` is keyed by request (§4.2); a placement keyed by role could not say which of the two
pads it meant. **It names a device, not a voice.** Which ordinal of a pool a part lands on is a
device-model detail a reader has no reason to reason about, and the objective already places
within a box sensibly.

It sits on `SongOverrides` for §7.4/#200's reason. A placement changes the guide rather than the
view, and invariant 6 says the same inputs reproduce the same bytes, so it is an *input* a link
carries and not an edit of a resolved guide. §8.2 already refused to encode output into a
permalink; #16's saved score is the separate object that freezes output, and this is not that.

#### A placement is a feasibility constraint, and it is honoured

It excludes allocations. It does not rank them, so **nothing about it enters `Score`** — the same
ruling §2.3/#25 made for device resources, and the same machinery. Every candidate on another box
is removed as the search context is built, before the ladder, the suffix floor and the bound are
derived from the candidate lists, so an accepted placement prunes the tree rather than
complicating it.

**A placed request also loses its miss branch**, and that half is what makes it a placement rather
than a preference. Removing the candidates elsewhere says the part may not go to another box; it
does not stop the search leaving the part out instead, and an allocation that drops a placed part
has not honoured the placement, it has decided the reader was wrong. So an accepted placement is
filled, on the box it names, in every allocation the search will consider — including the greedy
fallback, which settles the placements first because it cannot back out of a voice.

Deciding a placed request ahead of the requests above it cost one assumption elsewhere. §12.6's
`distinct` rule was asked backwards in the search — a later request could not have a device yet —
and once the fallback places one early, it can. The rule now reads every request already decided
rather than only the ones below, which is what classification always did and what §12.6 always
meant. It moves no result that has no placement in it: inside the search proper nothing above the
current request is ever chosen.

Measured on a ten-device rig running `industrial-techno` at seed 9, one placement takes the
search from 18,096 nodes to 3,352, and three take it to 111. #25 found the same direction when
device resources became a constraint, and it is the reason to keep placements out of `Score`: an
excluded allocation is cut, where a merely expensive one still has to be explored.

What survives the filter is `voiceable` and `stacks`. `roleOnly` and `capable` are left whole,
because §7.3 reads them to say what *could* have carried the part; narrowing them would report a
placed part as `no-recipe` — "nobody has written it" — for a recipe that exists on the box beside
it.

**The rest of the allocation pays for it.** A part the reader did not place may land somewhere
worse, or go unfilled, even where §4.4 ranks it above the placed one — placing the sub may push
the pad somewhere worse, and placing a low-priority part on the only voice that plays the kick
costs the kick. §4.4's `optional` does not change this either: it says the *direction* is content
to lose that part, and a placement is the reader speaking.

None of that is silent in the resolver. The displaced part becomes an ordinary §7.3 shortfall
naming what is carrying the voice it wanted, which both renderers already print; the placements
themselves are reported in `ResolveResult.placements`. What the resolver must never do is take the
trade back on the reader's behalf.

**Phase 1 stops at that report.** Neither renderer reads `placements` yet, nothing writes one but
a hand-edited link, and `StudioDocV1` has no field for one. So every sentence below about what a
refusal *says* is a sentence about the result the resolver hands over, not about anything on the
page today — the control that shows it, on the part in the guide and in both renderers (#33, #21),
is phase 2. Saying it the other way round would be describing a feature by its plan.

#### An impossible placement is refused and reported

The clock source is the precedent, and the whole rule transfers: a device that cannot send clock is
refused rather than obeyed, and the ranking stands (§7.4/#200). Four refusals, each leaving the
part to §7.1:

- `unknown-request` — the direction has no such request. A stale link.
- `device-not-in-rig` — the box is not among the effective devices. The other stale case.
- `cannot-serve` — the box is here and cannot make this part: no voice for the role, no way to
  sound the notes (§12.4), no recipe near enough the character (§3.5), or nowhere to load the
  patch even standing empty (§2.3/#25). The refusal carries a sentence saying which, because "why
  is my box not on the list" is a useful thing to be able to tell a reader about their own rig
  (#329/#334) — which phase 2 will, from this report.
- `conflicted` — it could not hold at the same time as a placement that outranks it.

**Refusals are their own result and not `Shortfall`s.** A shortfall says a part was not made; a
refused placement usually means the opposite, that the part is there and simply not where it was
asked for. Folding one into the other would tell a reader their track has a hole in it because
they picked the wrong box for a part they can hear.

#### The order is the direction's, never the link's

Two links carrying the same set of placements have to produce the same guide, so a permalink's
field order must not settle a musical outcome. Placements are sorted before anything is decided:
by the request's priority (§4.4, ascending, most important first), then by request id in UTF-16
code unit order (§7.2), then by device id. Nothing downstream reads the caller's array again.

That order is also the conflict rule. Each placement in turn is accepted if it can be honoured
alongside the ones already accepted, so the more important part keeps the box and a part that
cannot fit beside it is refused and falls back to the ranking. A refusal does not end the walk:
the placements after it are still considered, and one that fits is still accepted, so the accepted
set is the precedence-ordered greedy subset rather than a prefix of the order.

It is not the *largest* set that could have been honoured, and that is the intended trade.
Refusing one important placement can sometimes make room for two unimportant ones, and taking that
deal would move a part the reader cares about because two they care less about outvoted it.
Precedence decides, and the count follows from it.

The check that decides "can be honoured alongside" runs over the placed requests alone and uses
the search's own candidate path, so occupancy (§4.2), `distinct` (§12.6) and the resource budget
(§2.3/#25) decide it rather than a second copy of those rules written beside them. Crowding is not
among them: it is a `Score` key, and a reader may crowd a box on purpose. **It is exhaustive**: it
tries every legal candidate at every placement and answers "no way to honour this" only once it
has run out, because a refusal is a claim about the reader's rig and a search that stopped early
cannot support one. Its depth is the number of placements, which the direction
bounds, and its branching is one device's legal candidates for one request with free pool members
already collapsed to a representative — if a pathological set on one many-voiced box ever made
that slow, the repair is to memoise the states proved infeasible, which keeps the answer exact.

The same request named twice is one statement. An exact repeat collapses; a second device for a
request already placed conflicts with the first and is refused, rather than silently overriding
it.

#### What does not move

**`RESOLVER_VERSION` stays at 6.** §7's rule is that the stamp tracks the engine, and a bump says
a link's own inputs now resolve to different bytes. This widens the input set instead, exactly as
#161's tempo and key did: a link carrying no placement resolves as it always did, which
`test/placements.test.ts` asserts against a rendered guide rather than assuming. A link carrying
one could not have been written by a build with no field to write it in. `FORMAT_VERSION` is the
stamp that moves, and it moved to **4** when the encoding landed — §8.2 has the wire form.

Pinning a part to a specific voice within a device is out of scope, for the reason a placement
names a device in the first place.

---

## 8. Guide output

Phased, in this order. The sequence reflects how a real session unfolds at the machine.
Do not reorder.

1. **Song** — BPM, key, hook, harmonic cycle, bar-count energy map
2. **Voice assignment** — which role lives on which device and voice*s*, and why. For a part of
   more than one note, *how* those notes are made (§12.4) is one of the facts: "3 notes at once on
   one polyphonic voice", "3 notes from one sampled chord" and "3 notes stacked one per voice" are
   three different things to do, and the reader has to be told which one they got. A stacked part
   names every voice it takes — "Tracker Mini · Track 4, Track 5 and Track 6" — because the reader
   is going to walk to the box and touch all three, and a count is not a thing you can touch. A
   one-note part says nothing about realisation, because there is nothing to say
3. **Rig integration** — clock source, MIDI routing, audio outs, mixer channels.

   **And, where the rig holds both halves of it, one callout saying the rig can already make a
   part the guide is sending its reader to find** (#487). A recipe that declares `sourceAudio`
   (§3) tells the reader to go and load audio the voice does not generate — and since #516 that is
   all it tells them, so a recipe selecting a built-in sound is neither a reader sent shopping nor
   a false answer to one who was. That is right on its
   own terms and can be wrong about the room it is read in: across every two-box rig in the
   library, 47% of them have the *other* box authoring a recipe for the same role that needs
   nothing loaded — a reader with a sampler and a mono synth told to find a kick sample, while
   the synth beside it has an authored kick patch with cited values on it. Both halves already
   existed and neither knew about the other; `lib/core/in-rig-source.ts` is the join, over `Role`
   and nothing else (invariant 3).

   **It belongs here because it is preparation.** A part you are going to build on one box and
   sample into another does not exist yet, so it has to be settled before the hook and the grid
   ask for it — which rules out Finishing, what you do to a track that already exists, and Sound
   design, where the destination's own settings are. Within the phase it sits after the cables
   and before the per-box blocks: sync, then patching, then what to have ready, then the boxes.

   **One sentence for the rig, and one pair in it.** Per part it would repeat under every
   sampled role in a rig that has several; all of them at once is a list nobody standing at a
   rack reads. So the callout is rig-wide and names exactly one actionable pair. `kick` wins the
   choice — it is the foundational part in every direction the library authors, and it is where
   the substitution is most audible, which is the case the defect was reported from. Where no
   kick is paired the direction's own `priority` governs (§4.4), and the keys below it decide
   nothing musical: role, destination box, maker box, maker recipe, all by code unit so the
   answer is byte-identical everywhere (§7.2, invariant 6).

   **What it says, and what it must not.** It names the maker box, the destination box and the
   role, and it names the maker recipe as a link to that box's `/devices/<id>` page — #478 put
   those patches on a page a reader can open, which is what makes *build it there* an
   instruction rather than a suggestion. **The page links relative and the Markdown links
   absolute**, because the Markdown downloads and is read away from the site (§8.2), where a
   site-relative href resolves against nothing and the callout would promise a patch page while
   handing over a dead link. Both forms are built from one origin and one path shape in
   `lib/core/guide.ts` — which is where the canonical origin now lives, since `lib/core` imports
   from `lib/studio` nowhere and a second copy of a host is a second canonical. It says only to build it there and sample it into the
   destination. **No sampling procedure**: how to record into the destination is that box's own
   manual, and neither renderer knows a menu on any box.

   **Silent where the rig has no such pair**, which is 53% of two-box rigs and every one-box rig
   (invariant 5, and #144's rule one block over — a one-box rig has no *other* box to name). The
   maker's own recipe must need nothing loaded, and the maker must not be the box the part is
   already on. Nothing is derived off a manual here, so nothing carries a citation: like the
   clock source, the sidechain reading and #264's tuning block, it is computed from the rig the
   reader assembled and labelled by being where derived rig facts live. The pair is decided once
   in `lib/core` and the sentence is written twice, like every other §8 claim (#33), and it
   prints once under both layouts (§8/#230) because it is rig-wide rather than per box
4. **Hook** — written before sound design.

   **A part whose notes select slices (§4.1/#369) gets one sentence instead of the notes**: that
   the hook cannot apply, that a note on this recipe picks which slice plays rather than sounding
   a pitch, and where to go for the two halves it *can* act on — the rhythm in phase 5, the cut and
   the slice in phase 6. It is said rather than silently skipped, because a hook section missing a
   role reads as a bug and sends the reader looking for notes that are not coming; and it offers no
   slice numbers in their place, because which slice holds the syllable is in audio nobody here has
   heard (invariant 5). It prints above the bars-and-key line, which describes a hook this part is
   not going to play.

   A part carried by a `sampled-chord` recipe (§12.4) is
   rendered as **two lists rather than one**: the chord shapes, as content to obtain or render
   before starting, and the steps, as trigger events. The ordinary note-per-chord rendering
   would tell its reader to enter three notes on a voice that sounds one. Grouping is by
   **normalised interval shape** — semitones above the lowest note — because that is exactly
   what one recording covers: a sample transposes as a block, keeping its shape, so a separate
   sample is required **only where the shape changes**, which means a different quality or a
   different inversion. Each trigger prints its transposition (`as recorded`, `+2 st`) and the
   chord that results, so the reader can check the move rather than infer it. Samples are
   labelled `sample A`, `sample B` — a label to point at, never a filename, which we could not
   know (invariant 5).

   A part **stacked** across several voices (#40) is rendered **by voice rather than by chord**:
   one block per voice, listing the notes that voice plays. The same data as a per-chord table and
   far more usable, because on a tracker you fill one track top to bottom and then move to the
   next — a reader following a per-chord list would enter one note, jump two columns, enter one
   note and jump back. The assignment rule is stated once and then relied on: lowest note to the
   lowest voice. That is musical rather than tidy — hold it and the voicing keeps its shape as the
   progression moves; cross the voices and the chord changes character between bars with nothing
   on the page saying so. A chord with more notes than the part has voices is reported, not
   truncated (invariant 5). A polyphonic part's hook is unchanged

   **All three renderings ask the carrying device how it ends a note** (§2.7) — the sampled one,
   the stacked one and the plain list — because it is the same question in all three, and
   answering it three times is how the first two came to disagree about a box. The device fact
   decides whether a duration prints at all, what sentence sits above the notes, and where the
   note-offs go. It is stated once per part, above the rows it governs. **The sentence carries the
   finding and not the page** — `unknown` opens by saying how this box sets a length is not
   established here, so dropping the citation beneath it (§3.2) costs a reader the page and never
   the state. A part nothing carries gets no such sentence: every one of them says *this box*, and
   there is no box.
5. **Step programming** — the selected template pattern per part (§4.3), rendered per device with
   that device's slot articulation bound to it (§7 step 8). `x` marks a struck step here and on a
   riff page, both from `stepGridRows`; the `█` of §4.2's arrangement row is a different figure,
   marking the span in which a part is active across a section.

   **Except where a hook resolved for that part's role *and the part can play notes*, in which
   case the hook is the pattern** and this phase prints a pointer to phase 4 rather than a grid
   (#100). The second half is §4.1/#369: a part whose notes select slices is handed no authority,
   so it draws its ordinary grid here and phase 4 says why it prints no notes. One authority per
   part:
   a hook states steps, lengths and pitches, a variant states steps of its own, and the two
   disagreed on the page with nothing saying which to play — Drone Study's `texture` was three
   sustained notes above and seven retriggers here, against a 1.8 second attack. The
   discriminator is **whether a hook was authored for the role**, not which group the role is in:
   `texture` is `body` and `bass-mid` is `low`, so a rule about tonal roles fixes neither case,
   and hook existence needs no fifth shared vocabulary (invariant 3). Only a *resolved* hook
   takes authority — an unresolved one has no notes, and deferring to it would leave the part
   with no rhythm stated anywhere. Selection itself still runs: it is a pure function of template
   and mood (§7 step 5) and the band it carries is what §6.3's trajectory reads, so a single-part
   template keeps its energy map. It is the grid that is not rendered, not the decision that is
   not made.

   **And except where the direction says the variants re-articulate that hook** (§4.3's
   `reArticulatesHook`), in which case the pointer comes *with* the grid rather than instead of
   it: the hook owns which note and how long, the steps own where it is lifted and struck again.
   Two authorities on one part, said in one sentence, so nothing is restated and there is nothing
   for a reader to choose between — which was #100's actual complaint. The sentence names the
   map's length in bars, because the chain plan below it is counted in the **hook's** bars: on
   Drone Study that is a 16-bar cycle over a 4-bar map, and a reader handed both with no relation
   between them would reasonably dial the wrong one. A re-articulating part whose every section
   came back `none` has no map to describe and falls back to the plain pointer rather than to a
   sentence about a grid that is not there (invariant 5).

   This is the half of #100 that had to come back. Without it the density knob moved nothing a
   reader could act on for those parts — the same three sections, the same silence, a different
   band label in phase 7 — and on a one-part direction that is the whole guide unaffected by its
   own arrangement.

   **And except where a `riser`'s direction authored no variant for it at any band** (#473), in
   which case the phase says so **once for the part** rather than once per section.
   This is a third sentence that replaces a grid, and it is the one that had been missing: a
   `riser` in Industrial Techno and a `sweep` in Ambient Dub printed *no pattern authored for
   `riser` at any band (asked for band 1)* under every heading the part occupied. Three things
   were wrong with that. It repeated one absence; it named a **band**, which reads as a near-miss
   when nothing exists at any band to have missed; and it left the reader with no instruction at
   all under a part that has one — a riser or a sweep is a single event, and its **placement** is
   the whole of what the direction is asking for. So the sentence states the absence first and
   then hands over the placement: *the direction authors no grid for this part. Place its single
   trig so the gesture arrives at the change.* A note line still follows where the part has one,
   because a trig is placed on a note.

   **The gesture arrives at the change; the trig does not.** The sentence said *where you put the
   trig is where it arrives* first, and that is false of every riser in the library — the trig is
   the onset and a four-bar rise lands four bars later, so a reader following it would place the
   trig on the downbeat they were building towards and hear the swell start there. Naming the
   target rather than the onset is the half a template can state. **How far ahead of the change
   the trig goes is the device's to say**, because it is a fact about that box's envelope or sweep
   and the seventeen answers differ — `dt-riser-bright` says *place that trig four bars before the
   change* in its `sourceAudio.need`, and `ot-riser-bright` says the file's length is not the
   gesture's at all. That split is the same one §3/#101 already draws: what the part needs is the
   direction's, what the box does with it is the recipe's.

   **`riser` alone, and the narrowness is the whole of what makes it true.** The predicate was
   written first over every pattern-bearing role, on the reasoning that the emptiness was the fact
   and the role was not — and a catalogue sweep refuted it. Every device against every direction
   over six seeds puts **522** parts into that emptiness, and **228 of them are `texture`**:
   Hip-Hop's crackle, which that direction's own note calls *a bed*, and Ambient Dub's, which
   *breathes*. Neither is an event that arrives anywhere.

   Scoping to §4.2's transitional roles fixed that and left one case still wrong. **A `sweep` is
   not always a lift.** Ambient Dub scopes one to `Swell` and one to `Recede`, and the second falls
   away from the crest — so *arrives at the change* is true of one instance of the role and reads
   as a climb the reader does not want for the other. A `riser` has no second reading: the name is
   the direction of travel. So the rule settles **every `riser` entry in the library** and nothing
   else yet.

   **The inventory this settles, and what is left.** `unpatternedArticulation`
   (`lib/core/reachability.ts`) is the list: recipes carrying articulation for a role some
   direction requests and no direction patterns, so no variant is ever selected and the gesture has
   nothing to land on. Across the library it is **35 entries — 17 `riser`, 13 `pad`, 5 `sweep`**.
   This settles all 17 risers, and each of the other two is waiting on something different:

   - **13 `pad`** need nothing here. They are already held-part semantics (`isSustainedPart`,
     *Held, not struck*), which is a different claim about a different thing and the right one.
   - **5 `sweep`** need **wording that distinguishes lifting from receding** before they can share
     a sentence. That is a copy problem rather than a predicate one, and until it is written they
     keep the band-specific report.

   Everything else with the same emptiness — `texture` above, which is not in this inventory
   because those recipes carry no articulation — **keeps the band-specific hole report**, which is
   what it always had and what invariant 5 asks for on a role a direction could reasonably have
   patterned: Drone Study patterns a `texture`.

   **Nothing in that list loses its articulation, and no variant is authored to make one land.**
   The entries are recipes that are correct as written against directions that are correct as
   written; what was missing was a sentence in phase 5, and that is the only thing that changed.
   A direction authoring variants for one of these roles later turns each entry into a live gesture
   or a genuine `deadArticulationSlots` finding, and this list stays the one to re-check.

   **It is a third claim beside the two above, not a variant of either.** `isSustainedPart` says
   the **role is held** (`NON_PATTERN_BEARING_ROLES`, `pad` alone), so it drops the note line with
   the grid. `isSingleTrigRiser` says the **part is one event aimed at a change**, so it keeps the
   note. No role may be both, and `test/vocabulary.test.ts` pins it, because a role in both would
   be told it sustains and that it is a single trig.

   **Only where *every* section came back `none`.** A direction that patterns a part in some
   sections and not others has said something about the ones it skipped, and §6.3's per-section
   report is what says it — those blocks are untouched, band number and all. And #100 is read
   first: a hooked part authors no variants by construction, so every one of them satisfies this
   predicate and would be told to place a trig for a figure phase 4 has already written out.

   **Invariant 5 is intact, and the first clause is why.** Nothing is being hidden — the guide
   still says the direction authored no grid, in the sentence's opening words, and phase 7's
   trajectory still reports the part as unpatterned across the arrangement. What changed is that
   the absence is stated once and followed by the instruction it implies, rather than restated
   under each heading with a band number that decides nothing.

   **Once per box, the phase says how to start what was entered** (§2.6's `patternPlayback`). The
   line reads `To play it back — …` with the device's own sentence after it, last under the first
   part the guide puts on that box. Starting a sequencer is done once for the box, so it is never
   repeated under a second part. It prints whatever the part's body was, including the pointer that
   says the hook is the pattern: those steps were entered too, and they need starting.

   `patternPlaybackNotice` (`lib/core/pipeline.ts`) decides it for both renderers. The `synced` line
   prints where `clockFollowing` names the box a follower, and the `free` line for the clock source
   and for any box the clock cannot reach. In a rig where nothing sends clock, phase 3 already says
   it has to come from outside, so a box that receives clock takes its `synced` line there. Where
   `synced` is authored per transport, the line is the entry for the transport the clock plan
   resolved. A rig with no clock source has resolved none, so a map prints nothing there and a
   single sentence still does. Where the line that applies was not authored, nothing prints,
   because any other one is wrong in this rig. A box with `patternEntry: external` prints nothing
   either.

   The decision reads the **whole guide's** assignments. The sequencer layout renders this phase one
   part at a time from a narrowed result in which every part is its box's first, so both renderers
   carry the full result down beside the narrowed one.

   Two limits are known and left alone:

   - **The line goes under the box's first part even where that part has nothing entered on it.** A
     held pad with no hook says *Nothing to program here*, and the line would follow that.
   - **A box that only drives others never prints one.** The line hangs off a part that sounds on
     the box, so a sequencer carrying no part of its own has nowhere to put it, though its pattern
     is the one being entered.

   **Sections that are not a whole number of repeats are named, with the arithmetic** (#105).
   Drone Study's sections are 9, 15, 21, 33, 18, 24 and 12 bars against a 16-bar cycle, a 16-bar
   hook and 4-bar variants: nothing divides, and that is authored intent — out-of-phase
   boundaries are "what stops 132 bars of one note reading as a loop". **The lengths are never
   rounded.** What the guide owes the reader is the other half of that decision, because on a box
   where you chain patterns in Song mode a 9-bar section made of a 4-bar pattern is not playable
   as written: the phase opens by saying the lengths are deliberate and gives the rule — chain
   full copies and cut the final one short, so 9 bars of a 4-bar pattern is 4 + 4 + 1 — and each
   part lists the sections it cannot fill evenly. The unit is what that part actually repeats:
   its variant, or its hook where the hook took authority above. A section shorter than one copy
   is one copy stopped early, never "0 copies", which is a repeat count no box can be given

   **A re-articulating map states its tightest re-strike, derived (#155).** A line reading
   `tightest re-strike — 0.42 Sec · derived from 2 steps at 72 BPM` sits under the slot list. It was a note on a device recipe before: `tm-texture-soft` fades in over 1.8
   Sec and said so in prose, then left the reader to work out at the machine whether *their* part
   struck faster than that — a sum over a tempo and a strike map the guide was already printing
   two headings apart. The guide holds both numbers, so the guide does the sum.

   **Only on the blocks that pose the question**, which is **a resolved hook *and*
   `reArticulatesHook`** — `reStrikesHeldNote` in `lib/core/timing.ts`, called by both renderers
   so neither can come to its own reading of a two-part condition.

   Both halves are needed and only one of them is obvious. `reArticulatesHook` is carried from
   the request, so it stays true when the hook it refers to resolved to nothing (§4.1's
   `unparsed-key`) — and with no hook there are no held notes, so the grid is the part's own
   ordinary rhythm and a timing line would be measuring the gap between two strikes of a note
   nothing is holding. The other half is unobservable through a renderer today: a part with a
   resolved hook that does *not* re-articulate it renders no grid at all (#100), so there is
   nothing for a line to hang off, which is exactly the sort of clause that rots unnoticed. It is
   pinned on the predicate rather than on rendered bytes for that reason. On a part whose hook owns the note and whose steps say where it is lifted and
   struck again, the interval between two strikes is the thing an envelope has to fit inside, and
   a reader choosing an attack needs it. On a kick or a hat the same number is the grid directly
   above it restated in a slower unit: every drum map in every guide would carry a line saying
   its sixteenths are a sixteenth apart, which is noise on a page §8 says is read standing at a
   rack with hands busy. The scope is the question, not the arithmetic — the arithmetic is
   available for any map, and `lib/core/timing.ts` computes it for any map, but a guide that
   answers questions nobody asked is longer without being more useful.

   **Stated, never enforced, and that is the whole design.** #143 settled the direction: capping
   a band to fit an envelope would put a device in charge of a direction's rhythm, which is
   invariant 3 backwards. So the line names no device and no parameter — it is a property of the
   tempo and the step map alone, which is why it can live in `lib/core/timing.ts` and be true of
   every direction on every box. The recipe keeps the consequence ("struck again before this
   completes, the part swells instead of articulating") and drops the arithmetic, because the
   half a device folder cannot see is the part. The reader holds both halves and decides which
   to move.

   **Per band, because that is the grain the fact has.** A single number per guide would be
   wrong: Drone Study's `texture` is 6.67 Sec apart in the quiet sections and 0.42 Sec apart in
   the loud ones. The wrap is counted — a map loops, so the distance from the last strike round
   to the first is a real interval, and a map hitting only its first and last step would
   otherwise be reported as becalmed. Nothing is printed where a map strikes once: that is not a
   gap being hidden (invariant 5), because an interval between one strike and nothing does not
   exist. The derivation is printed beside the answer rather than badged — `Provenance` means an
   authored point moved by a mood axis, and this is neither.

   **What the recipe keeps is the half phase 5 cannot state:** which of the two outcomes its
   value is chosen for. `tm-texture-soft`'s note reads *"1.8 Sec is deliberate — repeats run
   together into one continuous bed. For distinct hits, set it to the tightest re-strike Step
   programming prints, or shorter"*. A long attack is the recipe rather than a hazard, so the
   note says the value is deliberate first and gives the reader who wants the other outcome an
   action second. It quotes its own value, because the sentence turns on *which* value is
   deliberate — and that is the one number a device folder can state without seeing the part
6. **Sound design** — opening with **what to load**, where the recipe declares a source (§3/#101).
   `Source — a sustained tonal source, two seconds or longer …` goes first in the part, ahead of
   routing and ahead of every parameter, because that is the order it happens at the machine: a
   cutoff on a sampler track holding nothing is a setting with no subject. The prefix mirrors
   `Routing —` below it, since the two are the same kind of line — an instruction about the part
   rather than a value to dial.

   **The need and the procedure are two claims and stay two lines**, the need in prose and the
   procedure as a bullet of its own beneath it. That split is the model's rather than the
   renderer's: invariant 4 governs resolved *values* — something the resolver could have moved,
   with a range behind it and a page that could confirm it — and "a held synth note or a field
   recording" is none of those. It is an instruction about content to obtain, exactly as `routing`
   is an instruction about signal flow, and `resolveSourceAudio` keeps `prep`'s provenance apart
   from the need's in the model for that reason. Neither line is marked and neither carries a
   page: the asymmetry that used to be visible — a bare need above a `· manual` procedure — was
   ink, and the ink is gone (§3.2). What survives is the pair of instructions, which is the part a
   reader standing at the box acts on

   **`Sound — one of the ten supertone sounds …` is the same slot, in the same shape, for a sound
   the box makes itself** (§3/#516). It sits where the `Source` line does and precedes routing, on
   the same reasoning: a play mode set on a track whose sound has not been chosen is a setting with
   no subject. Two claims and two lines again — which of the box's sounds, then the gesture that
   opens them as a bullet beneath — because a procedure ending *choose one of the ten* leaves a
   reader holding all ten. Neither line is marked, like every other line in the phase. The two
   prefixes never meet on one part: `RecipeSchema` refuses a recipe declaring both, so there is no
   order to settle rather than an order settled quietly

   Then where the multi-note realisation becomes an *instruction* rather than a
   fact. "Load the chord sample(s) onto this one voice" is a step a reader will otherwise not
   take, and the plural is load-bearing: the instruction names no count, because the count is a
   property of the hook rather than of the recipe, so it points at phase 4 for which samples are
   needed. Then the recipe's own `routing` line, which is where anything device-specific about
   the trade lives — that a chord sample costs the Tracker Mini no synth slot is the device's
   claim, not the renderer's, which knows about no box. Then parameter values, device by device,
   each rendered per §3.2's table: the name, the value, its unit and its range
   (`DECAY 38 (0…100)`), and a mood move shown as the move it was (`52 → 45`).
   `ResolvedParam.provenance` is non-optional, so every value's provenance is decided before the
   renderer sees it — the guide printing none of it is a decision about this surface, never a
   case that fell through

   **A control's MIDI CC is a suffix on the value line, always, and never a line of its own**
   (§3.1/#414). Where `midiCc` is declared, the line ends `· MIDI CC 51`, after the value, the
   unit and the range: `CUTOFF 74 % (0…100 %) · MIDI CC 51`. It is set in the prose face rather
   than the value face — it is a label, not a number to dial and not a scale to read the value
   against — and it is **independent of whether the control has authored prose**. A control with a
   note gets both, in two places: the suffix on the value line and the note on its own line
   beneath, with no separator and no part of either in the other.

   **A bare CC is not a note, and that is the whole of what #414 decided.** The resolver used to
   compose the suffix into `note`, so on a control with nothing else to say a controller number
   became the entire content of a NOTE row — a row styled for prose, carrying a number, beside a
   sibling whose note said something real. The two carry different kinds of claim. A CC
   **identifies an automation address**: which controller reaches this control, true of the box
   and useful to anything driving it, and it says nothing whatever about the sound. A note **adds
   control-specific meaning the instruction cannot** — *"Bipolar, no modulation at noon"* tells a
   reader what the number beside it means on this control's own scale. Collapsing the second into
   the first cost the reader a distinction the model already carried: `note` and `midiCc` are two
   fields on `ResolvedParam` and now stay two things on the page

   **`RESOLVER_VERSION` stays at 7, and it is worth being exact about what that claims.** It is
   *not* the claim that the result is unchanged. `note` is a field on `ResolvedParam`, so the same
   Muse inputs now produce a `ResolveResult` with different bytes in it: on the `muse` rig, 77 of
   155 resolved parameters have a different `note` — 42 that had a bare `MIDI CC n` as their whole
   note now have none at all, and 35 keep their prose with the appended tail gone. That change is
   deliberate and is the point of #414.

   The stamp stays at 7 because of what this project uses it to version: **decisions the musical
   engine makes** — which device carries which part, what value a control lands on, which band a
   section plays, the harmony, and what is reported as a gap. Every one of those is untouched
   here. A permalink written before this change re-resolves to the same assignments, the same
   numbers and the same gaps; what moved is which of two fields a string sits in, and how it is
   drawn. Bumping the stamp for that would say to a reader "the guide under your link is not the
   guide its author saw" in the sense §8.2 means — a different resolution — when what they will
   see is the same resolution presented correctly.

   **The change is covered by the guide goldens, and could not have been covered by the resolver
   one.** `resolve.golden.json` is built on §7's synthetic fixture rig, which declares no `midiCc`
   anywhere, so it does not move and never could have caught this. The `muse` guide golden exists
   precisely to hold these bytes (`test/golden/guides.ts`), and it is where a regression in either
   direction becomes visible.

   Widening `midiCc` to `AuthoredEnumParam` does not move the stamp either, for the reason §7.5's
   placements did not: it is a field a device may now declare, and a device that declares none
   resolves exactly as it did

   **A parameter with a `scope` is stated once per device, above the parts** (§3.1/#107). A
   recipe is authored per voice, so everything in it reads as a per-voice setting; the Tracker
   Mini's `SWING` and the TR-1000's Pattern Shuffle are not, and the landing rig printed nine of
   them — four tracks and five voices — each carrying a note explaining that the other eight were
   the same number. The hoisted line keeps its value, note and hint: hoisting removes a
   repetition, never something the reader acts on. Above the parts rather than below, because that
   is the order it is done at the box. **A scope declaration alone is not enough to hoist:** every
   occurrence must render identically first, and when two recipes disagree the parameter stays in
   every part. One line under a heading claiming it covers a value it does not is an invented
   agreement, and invariant 5 forbids that more clearly than it forbids a repetition

   **A second kind of hoisting has gone entirely, and it is not this one.** A recipe whose ranges
   all cited one page printed that page under every line, so `dominantRangeCite` stated it once
   above them — *Ranges cite …* — and `citationSentence` did the same for a device's documents —
   *Values below cite …*. Both existed only to deduplicate a **citation**, so with no citation
   printed there is nothing to repeat and nothing to hoist, and both are gone from the model as
   well as from the page. #107's hoisting above is untouched, because it is about *where a setting
   is stated* — a fact about the box, not about evidence
7. **Finishing** — sidechain, master FX, tuning the low end by ear (#264), and the arrangement
   as a **band trajectory** (§6.3):
   which sections program identically part for part, and which parts do not follow the band.
   Deliberately not a second copy of phases 1–3 — it printed the device list, a bars-and-energy
   table and every role under every section heading, and all three already exist above it.

   **Each group is sized, because the band number alone is not actionable** (#152). A line
   reading `band 3 — Drop, Peak` labels the group and says nothing a reader can act on: whether
   band 3 is the busy one or the empty one is a property of the template, which authors each
   band's variants freely, and the number does not carry it. So each group states the parts and
   the strikes it asks for — `9 parts, 27 strikes` against `10 parts, 73 strikes` — which makes
   two lines comparable at a glance and is what the label was failing to do. On a one-part
   direction it is the density arc made legible: Drone Study runs 1 strike at band 0 to 7 at
   band 3, where four bare labels said nothing. Counted from the pattern that **plays**, so a
   part that fell back contributes what it fell back to; parts silent here contribute nothing
   and are reported separately.

   **An aggregate, never a roll-call**, and **no cycle length**. Per-role strike counts are
   phase 5's subject and it prints the grids themselves. A cycle length was tried and removed:
   phase 1 counts a section's bars and phase 5 a pattern's length, so a third number in bars
   would put three meanings of "how long" in one guide — #142 is the record of what two of them
   already cost a reader — and a group-level maximum is the least defensible of the three, since
   nobody programs the longest cycle, only their own part's.

   **Master FX names what processes audio, and nothing declares that.** There is no
   `features.fx`: the block reads three things a device already says about itself — `kind`
   (an `fx-processor` or a `mixer-recorder` *is* the processing), panel labels naming an effect
   (§10 — `MASTER FX` silkscreened on a TR-1000 is the box saying where its effects are, in the
   words you read standing at it), and effect parameters **the parts in this guide set** (a part
   asking for `REVERB SEND` will not sound as authored on a box with no reverb). Reading `kind`
   alone told a rig containing a TR-1000 and a Deluge that it had no effects at all, which is a
   false negative rather than a gap shown honestly (invariant 5). All three are name matches
   against a short, deliberately conservative effect vocabulary, and a name match is weaker than
   a declaration: a box with no panel drawing and no effect parameter goes unmentioned, and a
   knob labelled `DELAY` that is really an envelope delay would be read as an effect. Both are
   known limits of reading names rather than declarations, and both under- and over-claim quietly

   The parameter route reads `assignments`, not `device.recipes`. Scanning every authored recipe
   makes it a *capability* fact, and this section's sentences claim to describe the resolved
   guide: a Tracker Mini drone study assigning one `texture` part was told the box carries
   `DELAY SEND` and `REVERB SEND` in its recipes, when only the reverb send resolved and the
   delay send appears nowhere the reader can act on. `kind` and panel labels stay device-level,
   because what the box *is* and what is silkscreened on it are true of the hardware in front of
   you whether or not this guide gave it a part

   That narrowing cost a false negative of its own, and closing it is the rest of the rule. A box
   whose only evidence is its parameters and whose parameters this guide never reaches used to
   leave the section entirely — and where it was the only candidate the section printed *Nothing
   in this rig processes audio*, which is a claim about the **rack** and is false of a rack
   holding a Tracker Mini. Two facts were sharing one sentence. They no longer do: such a box
   stays in the list carrying `unused` evidence and reads *carries effects, though no part in
   this guide reaches them* — named, with the reason nothing is set on it, and **with no
   parameter named**, which is what keeps #106 fixed. The capability decides which sentence
   prints; it never reaches the page as a control the reader would go looking for and not find.
   `unused` is emitted only when nothing else speaks for the box, so a `MASTER FX` silkscreen is
   never followed by a weaker restatement of itself. *Nothing in this rig processes audio* now
   means what it says — no box in the rig has effects at all

   **Tuning parts against each other is mix work, and it sits between the master chain and the
   arrangement** (#264). It is the last thing done to the sound itself and the first thing done by
   ear: everything above it is set, and everything below it is structure. The block is one
   paragraph under *Tuning — derived from this arrangement*, naming the two boxes, the two parts
   and the section to loop while judging them — *Loop Peak with the TR-8S kick and Deluge sub.
   Sweep the kick's tuning slowly; stop where its tail adds weight instead of beating against the
   sub, then check the full progression in A minor before committing.* **One box carrying both
   parts is named once** — *the Tracker Mini's kick and sub* — for the reason the Master FX
   sentence above drops its "nothing else in this rig" clause at a rig of one: the two-box
   sentence prints the same name twice and reads as a rack the reader cannot see.

   **The kick against the sub, and nothing else yet.** #263 split in two: what a *box* needs —
   warm-up, a tuning routine — is a fact about hardware and lives in phase 3, and this is the
   musical half. The obvious pair is the low end, where two parts share a register narrow enough
   that a clash is what a listener hears first. Pitching a clap or a metallic hit out of something
   else's way is the same kind of judgement and is not here; the pair is one because the advice is
   only worth printing where the collision is certain.

   **It reads no parameter — not a name, not a value, not a unit** — and that is the correction
   #264 records rather than an implementation detail. The first draft was arithmetic: read
   `song.key`, find a `TUNE`, print *tune the kick to the root*. Swept over the whole catalogue —
   every device against all eleven directions on seeds 1–12, 132 resolved guides — the 98 distinct
   tune parameters those guides reached split **30 in an absolute unit (`st`, `c`, `Hz`) against 68
   in another unit or none**: 44 carrying no unit at all, 16 in `%`, 8 in `% travel`. A semitone
   offset cannot be computed from `TUNE = -96` on a TR-8S or from `30 % travel` on an RD-9, and
   inventing the mapping is what invariant 5 forbids. (#264's own first sample, over 21 guides,
   read 17 against 60.) Under the sound-engineering reading none of them are disqualified: *tune
   the kick until its tail stops clashing with the bass* is real, actionable guidance on a box
   printing `-96`, where *set it to C* would be a fabrication. The unit gate was solving the wrong
   problem, and the parts with no absolute unit are the ones whose reader most needs the
   instruction, because their own panel will not answer the question either. §4.1/#339's
   `followsKey` is untouched by this and stays where it is: that moves an authored value the
   direction asked to follow the key, and this asks a person to listen.

   **The section is the busiest one both parts occupy** — highest `energy` in `structure`, ties to
   the section authored first. A judgement made while listening needs a place to listen, and the
   busiest shared section is where the low end is most crowded; judging it in an intro that plays
   half the arrangement is judging the easy case.

   **Silent where there is no pair, or nowhere to hear it.** No sub requested, no box that can
   carry one, a part that became a §7.3 shortfall — all three mean the same thing to the reader
   and print nothing. So does a kick and a sub that never share a section: an instruction to loop
   one and listen to both would describe a moment the arrangement does not contain.

   **Labelled with where it comes from, once, on the block.** Nothing here is off a manual and it
   must not wear a citation's clothes, so the block names its source — the arrangement above it —
   where a device block names its documents. It says what the advice rests on rather than what the
   guide declined to give it, which is a sentence about our reasoning and not about their track.
   It is not a provenance mark on a value — §3.2 keeps those off the guide entirely, and #394 paid
   off the cost of one on every line. **And it is deliberately not spelled `· derived`**, which it
   was for one revision: that is the exact per-value badge #394 removed, banned by name in both
   guides, and a reader who learned it beside a value reads it as one wherever it appears.
   `Provenance`'s vocabulary is not borrowed here for the reason §8's re-strike derivation does
   not borrow it — that word means an authored point moved by a mood axis, and this is neither.
   The facts are derived once in `lib/core/mix.ts` and the sentence is written twice, like every
   other §8 claim (#33)

#### A statement has to have referents (#144)

**A sentence may name a set only where the rig has members of it.** §8 is read *at the machine*,
and a reader standing in front of one box can see the whole rack — which is what makes this class
of defect worse than clumsy rather than merely verbose. It reached four sentences, in three
phases, and not one of them failed a test, because every assertion in the suite had been written
against a rig large enough for the sentence to be true. A Deluge alone on `drone-study` read:

- *Sync everything else to it.* — there is no everything else. And one step less obviously, *sync
  everything else to it, except A and B* over a rig of exactly A and B is an instruction to sync
  nothing, written in the grammar of an instruction to do something. §7.4 now carries
  `clockFollowing`, which splits the rig into `followers`, `deaf` and `unwired`; the sentence is
  chosen by whether `followers` has members, never printed and then qualified. The exempted boxes
  are still named in every branch — a reader wants to know *which* box runs free far more than
  they want the clause to be short
- *Why this box — nothing here claims that job, so transport, then name, settled it* — two
  tie-breaks named, over a field of one candidate, neither of which ran. See the `eligible` rule
  above, and its sibling one tier down in §3.3: *nothing here claims that job, so the names
  settled it* has the same defect where `VoiceControlSource.ranked` equals `candidates`, meaning
  no other box offered a note-and-gate pair at all
- *nothing else in this rig processes audio* — a claim about the other boxes, made to a reader who
  owns none. A one-box rig reads *it is the only box here, so that is the whole master chain*,
  which is the fact worth stating in its place rather than an absence of one
- *Deluge — internal* under Sidechain — the field printed where an answer belongs. `lib/core/
  sidechain.ts` groups the rig by *where a trigger can come from*: boxes that can duck to another
  box's audio and have a jack for it to arrive at, boxes whose only documented trigger is one of
  their own parts, and boxes that declare the feature with neither. The one-box rig gets the
  honest version of the first group rather than an instruction to patch a box that is not there,
  and a multi-box rig where nothing can duck to anything else is told a rig-wide pump is built box
  by box — which is the fact `internal` was hiding, since the same word covered a box you can
  patch a trigger into and a box you cannot. Boxes declaring no sidechain are not listed as having
  none: a missing `features.sidechain` is an absence of documentation as often as an absence of
  capability (invariant 5)

The derivations live in `lib/core/` — `clockFollowing` in `pipeline.ts`, `sidechain.ts` beside
`fx.ts` — and each renderer writes its own sentences from them, which is §8's standing rule about
ink and the reason the two cannot drift on *which* boxes a sentence covers.

**Terminology.** Clock roles are `canSendClock` / `canReceiveClock` and the guide says *clock
source* and *sync to it*. Never master/slave. "Master FX" and "master bus" stay — that is the
master-copy sense, universal in music production, and not half of a pair.

**Parameter lists are grouped by module, where a device says what its modules are (#385).**

Reported from the machine: `muse-stab-hard` prints 75 parameters, and seventy-five rows is not a
thing anybody reads standing up. They were already grouped — by *scope*, per-part against
song-wide, which is a fact about our model rather than about the instrument in front of somebody.
By module they are the instrument's own named sections — silkscreened on most boxes, drawn on a
screen by the ones with a screen — and a reader crosses the machine in that order.

- **`module` is an optional authored string on a parameter** (§3.1), in the device's own words,
  carried through the resolver unchanged and never derived. Nothing in the model can work it out:
  a parameter knows its name, value, range, unit, scope, hint and note, and nothing about where it
  sits on a panel. Absent is the ordinary case and means only that nobody has said — a box whose
  panel is one undivided surface has nothing to put there, and an unmoduled parameter is not a gap
  (invariant 5).
- **A module is the named surface the reader walks to, and on a screen device that is not the
  panel.** The reading is always the *innermost named box a control sits in*, and what draws that
  box depends on the instrument. On the Muse or the Matriarch it is silkscreen. On the three MPCs
  it is a plugin editor: `panel.ts` there draws pads, a screen and four Q-Links, and not one
  control any recipe states is printed on any of them, while the manual names a tab and, inside
  it, the group each parameter row belongs to. `Transient` and `LP Filter` are boxes for the same
  reason `FILTER 1` is — somebody standing at the machine is looking at that word.
  - **Named by the document, not by us.** A tab whose table has no group column *is* the innermost
    group (DrumSynth's `Drum Sound`), and a group the manual labels for two things at once keeps
    that label even when one recipe reaches only half of it (TubeSynth's `LFO 1/LFO 2`). Trimming
    it to `LFO 1` would read better and would be a category we invented.
  - **A module is not a device's whole taxonomy.** Only the surfaces a recipe actually reaches are
    boxed. The MPCs leave their track and plugin selectors, Timing Correct and every insert-slot
    control unmoduled, because none of those sits inside a plugin editor — and an insert slot in
    particular is a *different* editor addressed by its slot number, where the slot is the only
    thing telling one `Mix` from another.
- **Not derived from the ` · ` name prefix.** #385 counted it: 3,419 parameters carry one against
  10,884 that do not, and one device in thirty-nine is consistent. It is a habit two authors had,
  not a structure to lift, and reading it would work by luck on one folder while teaching the next
  to rely on it.
- **Authored order is preserved.** Groups are maximal runs of *adjacent* parameters that agree, so
  concatenating them reproduces the list exactly. A module interrupted and resumed therefore opens
  two boxes with the same label; that is an authoring order which does not match the panel, it is
  visible immediately, and the fix belongs in the device folder. Collecting every occurrence into
  one box would read better and would silently reorder the instructions, which is the more
  expensive of the two. #107's hoisted block follows the same rule with one exception: with no
  module anywhere it keeps §7.2's name sort exactly, and with modules present it orders by first
  encounter, because an alphabetical sort splits modules into extra runs.
- **A module renders as a labelled box, and the label is trimmed off the lines inside it.** Where
  a parameter's name opens with the exact prefix `<module> · `, the box already carries it and the
  line prints only the remainder; any other name prints whole. **This is display only — the stored
  name is unchanged**, because it is the identity #107 hoists on and the string every fixture
  names, and sixteen of the Muse's seventy-seven suffixes appear under two modules. The two
  renderers share the decision (#33 governs the ink, not this), so one control cannot read two
  ways. The consequence is that the box becomes load-bearing: `CUTOFF` under `FILTER 1` and
  `CUTOFF` under `FILTER 2` are told apart by the box and by nothing else on the line.
- **Prose that names a control outside a box is not trimmed.** Finishing's Master FX sentence
  lists parameters as evidence, with no box around them, where the prefix is the only thing
  identifying which control is meant.

**Scope: a growing minority of the library, one device at a time.** The Muse piloted it (#413) on
all 1,328 of its parameter instances across 17 modules, and the Subsequent 37 (#416), the NEUTRON
(#425), the minilogue xd (#426), the Matriarch (#427), the Subharmonicon (#430), the MODEL D
(#429) and the three MPCs (#385) have followed. Every device that authors none renders exactly as
it did before, which is the property that makes this landable one folder at a time: module
membership for ten thousand parameters across the rest is device-authoring work at library scale,
and each box is a fresh reading of its own document rather than a pattern copied off the last one.

**The MPCs are what generalised the definition**, and they are worth reading before the next
screen device. They are the first boxes where the module is not silkscreened on anything, the
first where three plugins collide on four control names — `LP Cutoff` is Bassline's `Filter` on
p.428 and TubeSynth's `LP Filter` on p.516 — so the box is the only thing telling them apart, and
the first where the reading travels: `akai-mpc-xl` takes the recipes by reference and
`akai-mpc-one-g2` rebuilds every one of them onto a different document, so its `retargetParam`
throws if a stamp changes under it.

**Three semantic states are designed; two are implemented.**

- **`live` — the module is in the patch.** Still a **default rather than a finding**: with no init
  data, nothing can say whether a module differs from its initialised values, so a module renders
  as live unless something else is positively established about it. That a recipe authors a
  parameter is *not* evidence the module differs from init — an authored value may equal the init
  value, and often will. Live is what a box reads as while the question is unanswered.

  It is also what a box reads as when the `inert` check below **cannot match it**, which is the
  common case rather than the exceptional one. A group whose block or parameter count does not
  match a candidate exactly stays live, and so does #107's device-level block, which has no single
  recipe behind it. Live is the fallback in both directions.
- **`at init` — the module sits at its initialised values.** Not implemented. It requires
  **per-parameter init values read off the instrument** — `observed` provenance specifically
  (§3.1), not `manual`: the Muse's manual documents *that* there is an initialised patch and a
  button for it, which is a different claim from what each of ninety-four controls reads once it
  is loaded. No device carries any. Inferring it is forbidden: guessing that a value in the middle
  of its range means untouched would tell a reader to skip a control they have to set, which is
  invariant 5's "never invent an assignment" in a different hat.

  **An `at init` module is still rendered, dimmed and collapsed — never omitted.** It is not
  noise to be deleted: a reader scanning for what to touch is served by a module that recedes,
  and a reader checking their patch against the guide still needs to find it. Omission also
  destroys the distinction that must not blur — **"same as init" and "not authored" must never
  render alike**, one being a module left alone and the other a gap a reader is entitled to see
  (invariant 5), and both simply vanishing looks identical on the page.
- **`inert` — the module was configured and nothing in the recipe appears to be listening**,
  for one of three reasons, each its own `InertKind`:

  - `disconnected` — every route is off, every depth is zero, and the block has no level.
  - `destinationless` — a modulator has nowhere authored to point.
  - `neutral-depth` — a modulator is pointed somewhere and every depth is at rest, so nothing it
    reaches moves. The Sub 37's `MOD 1` is the case: neither `OSC` nor `DEST` has an OFF, so
    `disconnected` could not see fourteen recipes whose three `AMT` knobs all read `0`. It is asked
    only of modulator blocks (an LFO, a MOD OSC, or a numbered bus like `MOD 1`), only with no
    level above zero, and only where every depth is known to be at rest (§3.1). `FILTER · EG AMT 0`
    is therefore silent: an envelope left out of a filter that is still filtering.

  **Two issues, and the split matters when reading the code.** The *detection* is #388's: it
  landed as the audit's `INERT` block, it is what `npm run audit` reports, and it answers a
  library-wide question about the device folders. The *rendering* is #385's, and it is what this
  section describes — the same judgement asked one recipe at a time and drawn on the box a reader
  is standing in front of. One implementation serves both, so the report and the page cannot come
  to disagree about which values are doing nothing; what #385 added is the per-recipe entry point,
  the match to a rendered group, and the ink.

  It is a **candidate rather than a finding of fact** (invariant 5), and rests on one recipe's
  authored evidence — its parameters, its patch entries,
  its routing prose — which cannot see what the panel wires, what the manifest says elsewhere, or
  what a mechanism outside the parameter model would do.

  **The group is inferred from the parameter name prefix, and that inference can be wrong.** It
  can only group what a naming convention already groups, and a device that names its controls
  differently is invisible to the check rather than clean. Two consequences follow, and both are
  deliberate:

  - **The match to a rendered box is exact on both halves** — the block the candidate was raised
    on *is* the module the box is labelled with, and the box holds exactly as many controls as the
    block does. The two coordinate systems genuinely differ (the block is a name prefix, `module`
    is an authored field, and the Muse's `MIXER · MOD OSC` sits on the MIXER box while belonging
    to the MOD OSC block), and the renderer legitimately draws subsets: #107 lifts a control out
    of a part, and `groupedParams` cuts on adjacent runs. A count that has moved means the box is
    not the group that was judged, so it stays live. **Under-marking is the failure to prefer**: a
    box wrongly left live costs a reader nothing, and a box wrongly marked costs them a control
    they had to set.
  - **The evidence is rendered with the claim**, in both guides, as
    `Appears inert — 4 routes off, 2 depths 0, level 0.`,
    `Appears inert — 2 routes set, 3 depths 0, no level.` or
    `Appears inert — no authored destination found.` Routes are counted as they are set, and a
    typed depth resting somewhere other than zero is `at neutral` rather than `0`. The qualification says how sure this is and
    the evidence says exactly what was and was not looked at, so a reader who knows the panel
    wires the thing anyway can disagree on the spot. A flat "inert" would be asking to be believed
    instead, which an inference from a naming convention has not earned.
  - **The separator is a device-level fact, and the audit names the devices it still could not
    group** (#466). Before it, ` · ` was a constant: thirteen of forty-six manifests used it and
    the other twenty-six formed no group at all, so more than half the library's parameters had
    never been examined and `INERT` reported a candidate count over all of it with nothing to say
    so. A silence that cannot be told from a clean result is the failure the check itself exists
    to catch, one level up, so both halves were fixed.

    `Device.inertBlockSeparator` is the first: a manifest that names blocks `LFO RATE` rather than
    `LFO · RATE` declares `' '`, and one that declares nothing keeps the default — which is how
    `module` shipped. Nine manifests declare it, and the reach went **13 examined / 26 unreadable
    to 22 / 17**, with the seven parameterless manifests unchanged and the candidate list unchanged
    at what was then the Muse's two. That last part is the acceptance test: a widened grouping that found a new
    candidate would have to argue for it rather than bank it.

    It does not reach the harder case, and the report is what keeps that honest. Where a
    modulation source is the *value* of a `SOURCE` parameter rather than any part of a name — the
    Circuit Tracks' MOD MATRIX — no separator rule can group it. So `INERT` prints its own reach:
    a `reach` line for how many devices were examined, and a `gaps` line naming **every** device
    that was not, uncapped, because a reader asking whether their box was looked at is asking
    about one name. A manifest with no authored parameters is counted on `reach` and never named
    on `gaps` — it has nothing for a naming convention to hide.

    **A coarser separator makes coarser groups, and that is a loss of precision in both
    directions.** On ` `, the DFAM's `VCO 1 FREQUENCY` and `VCO 2 LEVEL` are one `VCO` group
    rather than two, so the conjunction is evaluated across controls belonging to different
    things. It can *manufacture* a candidate — a route from one sub-block pairing with a depth
    from another, where `LFO 1 DEST OFF` and `LFO 2 DEPTH 0` raise `disconnected` on an `LFO`
    block that is not a thing on the panel — and it can *silence* one, because a route authored
    anywhere in the merged group takes the whole group out of the destinationless branch.

    So the trade is not that the check stays correct at a coarser grain. It is that **nothing
    here gates anything**: every entry is a candidate a person judges, and a declared separator is
    an authored claim checked the way any other is. The nine were measured before they were
    declared, and the test suite pins the library's candidate list exactly, so a separator that
    begins manufacturing one fails a test rather than reaching a reader.

  **Rendered expanded and muted, not collapsed.** Every control stays visible and dialable —
  collapsing them would make the claim structural and unarguable, and it is neither. The web guide
  dims the ground, dashes the edge and steps the label down one token, going no dimmer than the
  ink the guide already uses for prose it expects read (§8 is read at the machine, in poor light);
  Markdown hangs the sentence off the module label and keeps every nested bullet. This is the
  difference from `at init` above, whose design is dimmed **and** collapsed: that state would be a
  reading of the instrument, and this one is an inference a reader may need to overrule.

**The module lamp is unchanged, and stays reserved for the `at init` distinction.** It is steady
and solid on every box, in both guides, and #388 gave it no second state. A lamp carries no
evidence — it would have to be taken on trust, which is the wrong shape for an inference — so the
inert claim is drawn on the box and said in words. The dark lamp remains #385's, waiting on the
`observed` init values that would make it a reading rather than a guess.

So a module box now distinguishes *some* modules from others, on a question authored evidence can
answer. It still distinguishes nothing about init, which is the question it was first designed
around, and that remains the honest description of what has not shipped.

Export as Markdown, plus a print stylesheet for PDF. A real PDF pipeline is disproportionate
work for v1.

### 8.1 Hints in the rendered guide

Global **Show hints** toggle, on by default, off once you know your boxes.

> Set **TUNE** to `52`  <sub>Select instrument, press INST</sub>
> Apply **cycle 2** to step 13  <sub>Hold STEP, MENU, C5 knob</sub>

Toggling must not reflow the page — this is read at the machine, mid-task. Inline hints
after the value *will* reflow as soon as a line wraps, so the column is reserved
structurally whether or not a hint exists:

```css
.instruction { display: grid; grid-template-columns: 1fr minmax(0, 14rem); align-items: baseline }
.hint        { visibility: hidden }
[data-hints="on"] .hint { visibility: visible }
```

On mobile the hint becomes a reserved second grid row with a fixed min-height. Toggling only
ever changes `visibility`.

Rules: a hint is a jog, under ~8 words, no full sentences. Where a hint is not enough, the answer
is the manual — named, with the pages this box's values came off, in the one sentence that opens
its block (§3.2) — rather than a longer hint. A jog that has grown into a paragraph is
documentation on the wrong surface. A missing hint is fine and common — render the instruction
alone, never invent one.

**Two kinds of subordinate line, not three.** A hint hangs under its instruction as `↳ hint:` and
an authored note as `↳ note:`, each its own nested item so that toggling hints changes
`visibility` and nothing reflows. There was a third, `↳ cite:`, and it is gone — which is what
makes `hints: false` exactly "the same document, minus the hint lines". A note is not
suppressible: it is part of the instruction rather than a jog you outgrow.

**And a MIDI CC does not earn a third kind** (§3.1/#414), which is the question that had to be
asked when it stopped being smuggled into `note`. It renders as a suffix on the value line
instead (§8's phase 6), for three reasons, and each of them is a property this surface holds a
subordinate kind to:

- **It is terse addressing metadata.** A subordinate line exists to carry something that will not
  fit beside the value — a jog, a sentence about what the control does. `· MIDI CC 51` is four
  tokens that fit, and a kind whose every instance is four tokens is a row heading with nothing
  under it.
- **It costs no semantic row.** §8's reader is standing at a machine in poor light with both
  hands busy, and a row is the scarce thing on that page. A third kind would spend one on every
  CC-bearing control — 41 of them in the `muse` golden's 141 parameter lines carry a bare CC, so
  the cost is not hypothetical — to say what fits on a line already there.
- **It has no suppression lifecycle.** The two kinds that exist are defined by what a reader does
  with them: a hint is a jog you outgrow and can turn off, a note is part of the instruction and
  cannot. A CC is neither. It does not become less true as you learn your boxes, and there is no
  state in which a reader wants it hidden but wants the value — so it would be a suppressible kind
  nothing suppresses, or an unsuppressible kind indistinguishable from `↳ note:` in everything but
  content. Both readings argue it is not a kind.

The rule this leaves is one sentence: **a subordinate line carries prose, and the value line
carries the value and how to address it.**

**A module box changes nothing about the reserved column (#385).** The box wraps the instruction
rows and touches none of their rules, so a hint inside a box keeps its reserved cell, at every
width, and toggling still changes `visibility` alone — the same promise a line outside a box has.
Verified at 390px, and the verification has a real limitation worth stating: macOS Chrome will not
open a window narrower than 500px, so the check is a 390px *column* inside a 500px window — guide
`scrollWidth` 390, widest box 372, no element crossing the right edge — and not a phone viewport.

**The block's citation sentence is not a third kind of subordinate line and must not become one.**
It sits at the top of a device's section, once, above everything that box has to say; it hangs
under no instruction, it is not suppressible, and it survives `hints: false` unchanged. §3.2 has
the argument for it and the four properties it is held to — the one that matters here is that
there is exactly one of them per box. A mark on a value, a `↳ cite:` line, a `· manual` label or a
second sentence would each rebuild the surface it replaced, one piece at a time, and
`test/citation-sentence.test.ts` asserts against all four in both renderers and both layouts.

### 8.2 Persistence

`localStorage` plus a URL-encoded permalink. **Inputs only, never resolved output** —
devices, template, inspirations, five mood ints, seed, §5.6's two optional song overrides, the
chosen clock source, and §7.5's placements. That packs to roughly 40 bytes plus a field per part
the reader moved.

The overrides are the first **optional** fields in the format, and the reason `FORMAT_VERSION`
went to 2. Absent means unset, which is a real state rather than a default standing in for a
missing value — so a v1 link opens unchanged, read as a guide that follows its direction, and
only the stamp it re-encodes with differs. A v1 link that hand-edits them in has them dropped and
reported: a field the link's own format does not have is not a field of that link.

v3 made the mood optional too — all five axes or none, where none means "open at the direction's".
Mood stays **required** when reading v1 and v2: every build that wrote one of those had the
reader's mood as the only mood there was, so silence in an older link is corruption rather than a
state. A link carrying *some* of the axes is malformed under every format, since an override is
total. Each optional scalar therefore records the format it arrived in — a v2 link is older than
this build and still has every field v2 had.

`FORMAT_VERSION` is **4**, for §7.5's placements. They are written as a repeated readable field,
`placement=<requestId>:<deviceId>`, one per part the reader moved, canonically ordered by request
id and then device id in code units. A colon because a repeated field needs no separator between
elements but a pair needs one between its halves, and `PERMALINK_ID` admits neither colons nor
anything else that would need escaping.

Placements are where the format's two kinds of bad value are furthest apart, so they are worth
stating. **Corruption** is refused: a pair that is not a pair, an id that could split a field in
half, one part placed on two boxes, or a device this build does not ship. **Staleness** is
decoded and handed to the resolver: a device this build ships that the link's rig does not select,
and a well-formed request id the direction no longer has. §7.5 refuses each of those by name in
`ResolveResult.placements`, where refusing the whole link would leave the reader in front of
nothing at all; phase 2 is what shows that report. A v1-v3 link carrying `placement=` has it
dropped and reported, like any other field a link's own format never had.

**A link carries placements; `localStorage` does not, and that is phase 1's boundary rather than
an omission.** The two persistences answer different questions — a link is the whole input state
of one guide, and `StudioDocV1` is the rig and score a person keeps between visits. Nothing in
phase 1 can author a placement except by hand-editing a URL, so a stored field would have no
writer, and adding one now would settle the doc's schema and version question before the control
that motivates it exists. The consequence, stated rather than discovered: a placed link resolves
and re-shares exactly as it should, and its placements do not survive a reload from storage. That
decision belongs with phase 2's control, which is what will write them.

Consequence: old links drift when the resolver changes — same inputs, same seed, different guide.
This is a real and accepted violation of invariant 6 as originally stated, and is why invariant 6
now reads "same inputs + same seed + **same resolver version**". Stamp `RESOLVER_VERSION` in the
permalink, bump it on any change that can alter output, and when a link carries an older version
say so in the UI rather than rendering a silently different guide under the old link's authority.

Encoding the resolved *output* in the permalink so old links freeze was considered and rejected:
it is orders of magnitude past the 40-byte budget, and it would freeze bugs into shared links as
firmly as it freezes intent.

---

## 9. Registry and build tooling

`lib/devices/*` cannot be globbed at runtime in a bundled Next.js app, and `require.context`
behaves differently under Turbopack and webpack. The deployable form of "adding a device is
one folder":

```
scripts/gen-registry.ts  →  lib/devices/registry.generated.ts   // static imports
package.json: "prebuild": "tsx scripts/gen-registry.ts"
```

Three guards:

- a test asserting the generated file matches a fresh generation (fails CI when stale)
- Zod validation over every manifest, run inside the codegen so a bad manifest fails the
  **build**, not a request
- a `verified` audit script reporting provisional points, unverified ranges and mood-inert
  params separately (§3.2), so none of the three quietly accumulates, and splitting the cited
  remainder into manual and observed so neither is read as the other. **This is where the debt is
  visible to the project.** A guide renders no provenance at all (§3.2) and a device page reports
  one box — its counts, and since #410 the page behind each of its values — so the audit is still
  the only surface that answers "how much of the *library* rests on somebody's ears", which is what
  makes invariant 4 a guarantee held by the compiler and this script rather than by ink — and,
  since #22, the
  capability facts a manifest has spoken about (§2.6), split six ways over two lines — `caps` for
  the states with a document behind them and `gaps` for the states without, because `undocumented`
  is finished work, `unchecked` is work nobody has started, and `unread` is work nobody here can
  start at all. Since #518 `caps` also holds the playback claims recipes make (§3): a claim about
  what a voice does with a file belongs with the claims about clocks and jacks. One fact per
  declared *axis*, since `boundary`, `timing` and `release` are established separately and each
  carries its own citation, and counted per recipe, so a recipe two manifests share by reference
  contributes once (#193). Since #506 a recipe's `sustain` claim is counted the same way, one per
  declared claim
- an `EDITIONS` block (§2.3/#480) splitting the manifests three ways: those carrying a date
  somebody confirmed their cited edition current on, then those where nobody has asked, then
  those naming a manual with no edition, so there is no cited edition to confirm. Both of those
  lists print in full, in that order, and the unchecked one is the work queue. A citation can be
  correct and its document superseded, which is how the Cascadia cited v1.1 against a published
  v1.4, and no other line here can see that

Authoring stays one folder; deployment stays static.

**This is the scope of invariant 2.** Adding a device *does* change a file outside that device's
folder — `registry.generated.ts` — so the invariant is false if read as "no file outside the
folder changes". It is true, and worth keeping, read as "no *authored* edit outside the folder":
the generated file is written by `prebuild` and never hand-edited. That makes the staleness test
above load-bearing rather than a nicety — it is the only thing enforcing the never-hand-edited
half. If the generated file is committed, that test is not optional.

---

## 10. UI direction

Eurorack panel, treated seriously as an interface rather than as decoration.

**Signature element: the rack.** Selected devices appear as panels of realistic relative
width in a rack frame — from `device.physical.panelSpanMm` and `device.panel.panelRiseMm` (§2.3),
both the front-panel spans in playing orientation, authored per device and cited, never estimated
from the artwork. A portrait box therefore reads as portrait. Each panel carries its own
simplified original drawing (`device.panel.features`, §2.3), rendered by one generic renderer with
no device-id switch anywhere. Once a guide resolves, patch cables (SVG bezier curves with real
sag) connect the panels to show signal flow and clock. The cables *are* the visualisation of the
resolver's output. This is the one place to spend effort.

**The rack wraps onto rows.** A row holds at most three panels on a phone, four on a tablet and
five on a desktop — a hard cap by breakpoint, not a minimum panel width, so the wrap is checkable
by counting rather than by measuring and two rigs of the same size never wrap differently. Adding
a box therefore grows the frame instead of shrinking every panel already in it, which is how a
physical rack behaves. Rows fill in registry order, and they are **ragged**: a row of three narrow
boxes is shorter than a row of three wide ones, and a short row is never stretched to justify it,
because one millimetre has to be the same length everywhere in the figure. There is one `viewBox`
in millimetres for the whole rack, so the shared scale is structural rather than arithmetic.

Wrapping is what makes the cables real work. Every row sits over a **cable corridor**, and the
left and right of the panel band are **gutters** reserved for cables that have to leave their row:
such a cable drops out of its jack into the corridor, crosses to a gutter, runs down (or up) the
side of the frame, travels the corridor *beneath* its target row and rises into its clock input
socket. Under, always — a cable arriving from above would have to cross the target's own face to
reach a jack on its bottom rail, which is the thing the bottom rail exists to prevent. A cable
between two boxes on one row still just hangs. A gutter is only reserved when a cable uses it, so a rig that fits on
one row is laid out to the millimetre as it was before rows existed.

**The `Song` panel** (#161) holds seed, key and tempo, mirroring §8's phase 1 rather than
grouping by what was left over. Tempo is typed first and dragged second: the number is the
accessible path, the precise one, and the only one that can express the out-of-range tempo §5.6
allows. A slider is added only where it can be honest — a range with room in it, holding a value
it can point at — because one that cannot represent the current value either lies about where the
value is or drags it back inside on first touch. Key is the direction's curated list plus an
`Other…` typed affordance: a select alone hides that any parseable key resolves (§4), a bare
field turns the common case into a spelling exercise at the machine, and a direction authoring
one key drops the select entirely and keeps the typed field. A stored key the engine *cannot*
read drops to the typed field too, marked invalid and naming the key the guide is actually in —
offering it as a selected option would name a key the guide is not in and hide the text that
needs fixing. Both controls carry a reset, because "follow the direction" is a state and not the
absence of one.

**The voice field is packed by cell shape, not only by cell area.** The one region a panel hands
to the resolver (`kind: 'voices'`, §2.3) is filled with one cell per assignable, and the column
count is chosen rather than fixed — the authored regions are too different for a constant cell
size, from a 314 x 22 mm instrument row to a 106 x 62 mm screen. The rule was "take the column
count with the largest cell area", and on a *shallow* region that rule fails: eleven voices in a
237.7 x 18 mm strip come out as 18.9 x 14.7 mm at eleven columns and 37.1 x 7.5 mm at six, which
are 278.1 mm2 and 278.4 mm2. Area chose two rows of slabs over one row of buttons on **0.3 mm2**,
three parts in a thousand, because area cannot see the difference between a 1.28:1 cell and a
4.95:1 one. So a candidate layout is now rejected when `cellW / cellH` exceeds `MAX_CELL_ASPECT`,
which is 3 — the same ceiling `test/rack.test.ts` has always asserted against every drawn panel,
now named once in `components/rack/model.ts` and imported by the test rather than written twice.

Two things about it, and the second is the one that would bite:

- **The constraint is a preference, never a veto.** A region so shallow that no column count
  clears the ceiling still gets the best layout that fits, squat cells and all. Drawing the voices
  badly is a cost; failing to draw them is a bug, and a strict ceiling would have shipped that bug
  on the first device authored with a shallower row than anything in the library today. The empty
  return keeps its original and much narrower meaning: nothing fits this region at all, so the
  "panel not drawn yet" sentence stays honest.
- **The cost is that a shallow region now trades a little coverage for shape.** On the 237.7 x 18
  strip, coverage moves from 0.7157 to 0.7149 — three cells short of nothing, and far above the
  0.55 floor. That is the direction the trade should go, but it is a trade: a future region could
  clear the ceiling only by giving up real area, and the packer will take that deal without
  saying so.

Adding the constraint moved exactly one panel in the nine-device library and left the other eight
byte-identical, which is the evidence that it bites only where it should. That check is worth
repeating on any future change to the packer, because both existing guards — coverage above 0.55
and aspect under 3 — can pass while a panel that was already right gets worse.

What the resolver actually produces that is spatial is **clock**: §7.4's source and the boxes that
can sync to it. Audio is not drawn, and the page says so beside the legend — the resolver assigns
parts to voices, never to a destination box or mixer channel, so there is no authored endpoint to
cable to and inventing one would be invariant 5's "never invent an assignment" wearing a different
hat. `PatchEntry` data is carried through to the panel for a future semi-modular box and rendered
as a count, never as a cable: those are patch points *inside* one box.

- **Palette** — anodized black and raw aluminium, one saturated accent for live signal
  (not the obvious acid green). Silkscreen white for labels.
- **Type** — a condensed industrial face for panel labels, matching real silkscreen
  (Doepfer, Make Noise). A monospace for every parameter value. Values must be visually
  distinct from prose throughout; do not use one face for both.
- **Controls** — knobs draggable *and* accepting typed numeric input. Vertical drag, shift
  for fine adjustment. A drag-only knob fails accessibility and is annoying at precision.
- **Restraint** — the rack is skeuomorphic; everything else (device picker, genre picker,
  the guide) is flat, quiet, highly legible. The guide is read at the machine, possibly on a
  phone, possibly in a dark room. Legibility beats atmosphere there. Resist screws, LEDs and
  wood cheeks on every other surface.

**Manual artwork is reference, never asset.** Panel diagrams in `manuals/` are the right thing
to *look at* while drawing: where the knobs and jacks actually sit, the proportions, the control
clusters. Getting those right is what makes a panel recognisable, and that is the point. What we
must not do is extract, embed, trace pixel-for-pixel, or ship any of it. patchscore.app is a
public site, the diagrams are vendor copyright, and `manuals/` is gitignored precisely so none of
it is redistributed. There is an aesthetic objection too, independent of the legal one: Roland,
Polyend and Synthstrom draw in completely different line weights and conventions, so a rack
assembled from their artwork would look like a scrapbook. This section asks for a designed
surface with silkscreen labels, not photorealism.

Wanting a device image to make a panel work is a signal that the panel design is not carrying
enough on its own. Say so and fix the design; do not reach for the manual.

Quality floor, unannounced: responsive to mobile, visible keyboard focus,
`prefers-reduced-motion` respected (the cable animation is the main thing to gate).

---

## 11. Build order

**Status lives in GitHub issues, not here.** Each step below is one issue labelled `build-step`
under the `v1` milestone, carrying its own detail, watch-outs and done-when. This section is the
*sequence and the reasoning for it*; the issues are the tracker.

| # | Step | Issue |
|---|---|---|
| 1 | Types, schemas, vocabulary | [#2](https://github.com/miclip/patchscore/issues/2) |
| 2 | Registry codegen + TR-1000 manifest | [#3](https://github.com/miclip/patchscore/issues/3) |
| 3 | Resolver + unit tests | [#4](https://github.com/miclip/patchscore/issues/4) |
| 4 | Tracker Mini + Deluge | [#5](https://github.com/miclip/patchscore/issues/5) |
| 5 | Templates | [#6](https://github.com/miclip/patchscore/issues/6) |
| 5.5 | Harmony and hooks | [#7](https://github.com/miclip/patchscore/issues/7) |
| 6 | Guide renderer → Markdown | [#8](https://github.com/miclip/patchscore/issues/8) |
| 7 | Inspirations | [#9](https://github.com/miclip/patchscore/issues/9) |
| 8 | UI: pickers and mood controls | [#10](https://github.com/miclip/patchscore/issues/10) |
| 9 | UI: the rack and patch cables | [#11](https://github.com/miclip/patchscore/issues/11) |
| 10 | Export, permalink, localStorage | [#12](https://github.com/miclip/patchscore/issues/12) |
| 11 | Deploy | [#13](https://github.com/miclip/patchscore/issues/13) |

### Why this order

Separate commits, and **do not start the UI before the resolver passes its tests.**

Step 1 freezes the type surface steps 2–5 are written against, which is why its two undecided
type shapes (§12.5, §12.6) had to be settled before it could start rather than after: a type-level
error found at step 1 costs an hour, and the same error found at step 4 invalidates the one
experiment the ordering exists to run.

**Step 4 is that experiment.** Adding Tracker Mini and Deluge exists to prove no engine changes
were needed — it is where §2.1's two-authored-shapes decision pays or fails. If adding a device
requires touching the engine, the abstraction is wrong and the fix belongs before step 4.

Step 7 (inspirations) is deliberately after a template is proven end to end, because inspirations
multiply the test surface across every template that exists.

## 12. Open questions

### Resolved

**12.1 — `sub` vs `bass-mid`: two roles.** See §1. Not one role plus a register modifier; a
register modifier becomes a fourth recipe-lookup dimension and reintroduces exactly the
combinatorics the closed union exists to bound.

**12.2 — Bars-per-pattern: authored variants, selected per section.** See §4.3 and §6.3. Step
patterns move out of device recipes and into templates, authored in four bands. The **section's
`energy`** picks the band and density leans it by one; neither mutates hits. Devices keep
`articulation`, addressed by `PatternSlot`. Accepted cost: both controls are quantised — four
bands, and density as three detents rather than a sweep.

**12.3 — Assignment weights: there are none.** See §7.1. A scalar cost needs an exchange rate
between incommensurable kinds of badness. Replaced by a lexicographic `Score` vector led by
priority-ordered required misses; the lower-order ordering (crowding > optional misses > recipe
distance > role fit > idle) is validated by a hand-authored rig fixture set that asserts relative
outcomes rather than cost numbers.

**12.4 — Polyphony: notes within one role, never role capacity.** See §2.2, §4 and §7.1. One
assignable serves exactly one request per section — the direction that has never moved. The
converse *has*: since #40 one request may be served by several assignables of one pool, one note
each (see the stacking note below). `polyphony` on an assignable is still simultaneous notes within
one voice; the note count on a request is still a count of notes and not of voices. Multitimbrality
is modelled by pools, not by polyphony. `comfortableVoices` counts *occupied assignables* — one per
assignable occupied in at least one section, and every voice of a stack is one of them.

*What a pool member can **be**, as opposed to how many notes it sounds (#86).* Polyphony settles
the second question. The first is `modes` (§2.2), and the two are independent: a mode says which
kind of thing a track has been made into, and every mode of a pool is available to every member,
so nothing about modes reaches the search. That boundary is deliberate and is where the first
slice stops.

**What #86 asks for, and which of it is built.** #86 is *"a device declaring alternative
configurations, with the resolver either choosing one or being told which"*, and it estimated that
such a change reaches the search, the permalink and the rack. Modes are the part of that which
reaches none of the three, and they were built first for exactly that reason:

- **Built.** A configuration that a *recipe* selects, whose only consequence is how the track is
  addressed. Every member can take every mode, so no candidate is added and none excluded; `Score`
  is untouched; the worst legal rig measures identically before and after. The Digitakt II is the
  first user; the Tracker Mini's `track-sample` is the second, and the shape earned its keep
  there — six modes, one of which carries `C5`, splitting a pool that had been forced to choose
  between a note that was false for a third of its recipes and no note at all.
- **Deferred: a configuration the reader chooses.** The MC-101's four tracks, where making a
  second one a drum track is the user's decision and leaves a different tonal allocation behind;
  the Octatrack MkII's `TRACK 8`, which is a master track or a normal one. Neither is a
  consequence of a recipe, so both are rig state: `RigSettingsV1` would gain fields
  (`STUDIO_DOC_VERSION` 2), `guideInputsFrom` could no longer flatten a rig to bare device ids, a
  permalink would need a repeated per-device field, and `FORMAT_VERSION` would move to 5. All
  three boxes still absorb this in `comfortableVoices` and a footnote, which is what #86 recorded
  three separate authors independently concluding was enough.
- **Deferred: a configuration that changes which members exist.** A mode restricted to some
  ordinals — `TRACK 8` again — is a feasibility constraint rather than an addressing fact, and
  that is §2.3/#25's shape: it reaches the search, needs a `RESOLVER_VERSION` bump for excluding
  allocations, and must keep the suffix bound admissible. `Assignable.modes` must therefore stay a
  table that no search code reads.
- **Deferred: a use of a track that costs the pool a member.** A Digitakt II track spent on MIDI
  is a track that has left the pool, and `comfortableVoices: 12` still carries that. Modes made
  the MIDI case *sayable*; they did not make it *countable*.

*And one correction the first slice carries (#421).* This section used to be able to point at the
Tracker Mini as the box where the split was already made. It is not one: p.22 gives its first
eight tracks sample instruments, synths **and** MIDI, so the sample/synth split was made across
its two pools and not inside pool A, whose `triggerNote` is a fact about one of its three uses.
Both Polyend boxes printed a trigger note that is false for some instrument on the track, and #421
was that repair: #422 declined the field on both pools of both boxes. The Mini has since taken the
third option this list offers rather than a fourth one — its sample pool declares modes, so the
note is back on the recipes p.90's sentence is true of and absent from the rest. Content, in a
device folder, not waiting on any of the deferred work above.

*Worked example, and the case that proves the demand belongs to the recipe:* the Tracker Mini
sounds one note per track — "Each track in Tracker Mini can handle one voice which can play
multiple notes, but not simultaneously... A triad would therefore need 3 tracks" (manual p.104) —
so a three-note pad was unreachable on that box under any patch. The same page documents
rendering the tracks to an audio chord and playing the result from one track, and once that
sample is loaded the chord *is* one note as far as the track is concerned. `tm-pad-soft-chord`
is that recipe. It also costs none of the box's three synth slots, a real advantage stated in
its `routing`.

The correctness this forces, and the reason it is not only a candidacy question: **a sampled
chord follows a progression by transposition, and transposition preserves shape.** The
industrial-techno pad hook is `i - VI - VII` — in F minor `0-3-7` then `0-4-7` twice — so it
needs two recordings: the minor triad, and one major triad reused a tone up. §8 phase 4
therefore groups such a hook by shape and prints the transposition per trigger.

Both of the obvious simplifications here are wrong, and the second one is the mistake this
paragraph exists to record. "One sample follows the whole progression" is wrong because no
transposition turns a minor triad into a major one. But "every chord needs its own sample" — the
first version of this feature, written as the *conservative* reading — is wrong too, and worse:
it is a false claim about what a sampler does, it made a reader record chords they already had,
and being over-cautious did not make it any less untrue. A guide is not allowed to be wrong in
the safe direction.

It sits on the **same voice, role and character** as the VAP synth pad `tm-pad-soft-sample` —
`pad`, `soft`, `track-sample` — and the two ask different things of that voice: 3 and 1. That
pair is the proof, and it is why §3's uniqueness key had to grow a fourth term. They are one
soft pad described twice, and the three-key form would have forced one of them to claim a
character it does not have simply to be authorable. Resolution is not ambiguous: on a one-note
track only the sampled one can carry a triad at all, on a track with three notes free §7.1 takes
the VAP patch, and for a *single*-note request the VAP patch wins on realisation at equal
character — without that last tie-break the choice would fall to id order, and a part asking for
one note would be handed a three-note sample. Nothing about the voice changed to allow any of
it.

*Amended:* the note count and the voice cost are two claims, and the first version conflated
them. Matching a request's note count straight against an assignable's `polyphony` says a
one-voice sampler cannot play a triad, which is false the moment someone samples a chord — and
the only ways out of it were both wrong: inflate the sampler's `polyphony` to 3 (a lie about the
box, and one that would let it carry a genuinely three-voice part) or lose the pad. So the count
stays on the request, and **how the notes are made moves to the recipe** as `realisation` (§3):
`polyphonic-voice` needs the voice's own polyphony to be at least the count, `sampled-chord`
needs polyphony 1. Both are capacity *within one assignable* — `requiredVoicePolyphony` is a
simultaneous-note figure, not a count of voices to collect — and a request is still served by
exactly one assignable. Candidacy asks the recipe, not the voice alone; `Score` gains a
`sampledChords` key, ranked **above `recipeDistance`**, so a rig holding both routes takes the
real voice even at the cost of a character substitution. `Assignable.polyphony` does not move —
it is still simultaneous notes, and a sampler playing a chord sample is still monophonic.

*Amended again, for the other place the two claims come apart: an arpeggiator*
([#645](https://github.com/miclip/patchscore/issues/645)). `realisation` is about how a voice
makes the notes it sounds at once. An arpeggiator changes how many it sounds at once at all: hold
four keys under one and the box plays them one at a time, so a held chord costs **one** voice
however wide it is. That is the difference between how many notes a box *plays* and how many it
*sounds*, and nothing in the model said it — the Subsequent 37 is `polyphony: 2` with its mono
recipes at `patchPolyphony: 1` (#632), which rightly refuses a second simultaneous note and so
refused a four-note hold on the one box a figure was written for, when the hold is the most
useful thing the arpeggiator does on a one-note synth. So a riff may declare `arpeggiatedHold`
(§5A.2), its request asks for one voice, and `patchVoiceCeiling` is satisfied by any recipe that
sounds one. **The declaration is a claim about the box and is only honoured where the box makes
it.** `resolveRiff` admits a candidate for an arpeggiated hold only from a device declaring
`features.arpeggiator`, cited (§2.6); a box without it is not a candidate however many voices it
has, because four voices holding a chord *as a chord* is a different figure from the one the
riff wrote, and the gap says `no-arpeggiator` (§5A.4). Without that join any figure could
exempt itself from polyphony by asserting an arpeggiator, and `patchPolyphony` would be
advisory. Where a figure is written for a patch a box ships, `presetSession` is where the two
meet at authoring time, and it throws there as it does for any figure the box cannot play.
`Assignable.polyphony` and `patchPolyphony` do not move for any of it: the box still sounds what
it sounds, and the arpeggiator is the reason one voice is enough.

*Built — multi-assignable stacking, and the ordering the paragraph below used to defer.* A request
of `n` notes may be satisfied by **`n` assignables of one pool on one device**, each carrying one
note of the chord. This is the third of §12.4's three realisations, and it was the one left
unbuilt: the sampled-chord route above made the reported pad resolvable, which is not the same
thing as building the mechanism, and #40 was reopened for saying so.

**The gate is `kind: 'pool'`, and that is the argument rather than a convenience.** Pool members
are interchangeable by construction — `roles`, `polyphony` and the recipe key are all per-pool
(§2.2) — so every voice of a stack provably runs the same patch, which is what makes the result
one chord rather than three sounds. Three *fixed* voices are three separately authored timbres; a
TR-1000's LT, MT and HT handed a triad would produce three differently tuned toms. That answers
the drum-machine worry this section used to raise without a tonal-role list and without a device
declaration: fungibility is exactly the property stacking needs, `kind: 'pool'` is exactly the
claim that the voices have it, and neither is a fifth shared vocabulary (invariant 3). Two further
conditions: enough members to go round, and a `polyphonic-voice` recipe — stacking a chord sample
would put the whole chord on each of three voices. A pool whose own polyphony already reaches the
count is refused outright rather than ranked last, because stacking it is strictly dominated.

**`Score` gains `stackedChords`, ranked below `sampledChords` — so a stack is the preferred
compromise of the two.** That ordering is the musical question this section deferred, and it is
decided with the fixtures in front of it (`test/polyphony.test.ts`). The argument: a stack plays
the voicing the hook authored, follows a progression through a change of chord quality, and can be
inverted or re-voiced — none of which a chord sample can do, since transposition preserves shape.
What a stack spends is *voices*, and `crowdOverflow` prices those two keys above. So charging the
stack again below would price one cost twice, and preferring the sample would be paying for shape
it cannot deliver. Both still sit below a genuine polyphonic voice, which is the requirement #40
made binding.

The consequence is a trade the box's own documentation describes. On a Tracker-Mini-only rig with
tracks to spare, `pad` and `stab` are each played across three tracks. Tighten `comfortableVoices`
and the same box reaches for the chord samples instead — which is precisely why p.104's render
procedure ends "Remove the other track samples to free them up". Crowding outranking both
compromises is what produces that, and neither realisation had to know about the other.

**Crowding is not softened.** §12.4 counts *occupied assignables*, so a stacked triad costs three.
It makes one pad on a tracker as expensive as three separate parts, which is a true statement
about a monophonic box and is asserted rather than assumed.

**One member set per pool per node, not every combination.** Which members a stack takes is chosen
at the node, since it depends on occupancy: already-occupied members first (a member busy in
another section costs no new occupied assignable, so reuse can only help `crowdOverflow` and
leaves a fully-free member for a later request — weakly dominant), then lowest ordinal, which
among never-occupied members is `breakPoolSymmetry`'s existing argument unchanged. Enumerating the
`C(count, n)` subsets would be 56 branches per pool per request on a Tracker Mini, re-explored at
every level below. Where this is a *restriction* rather than a canonicalisation is stated in the
code and is worth repeating: two members occupied in *different* sections are distinguishable, so
choosing between them by ordinal could in principle cost a later transient request its voice. That
needs a request of more than one note that is also `transient`, which no template authors — a
continuous request occupies every section, so every member occupied anywhere is already excluded.
The brute-force oracle in `test/rigs.ts` enumerates all the subsets and is the check on this.

**The guide says which realisation the reader got, and which voice takes which note.** §8 phase 4
renders a stacked hook **by voice rather than by chord**: on a tracker you fill one track top to
bottom and then move to the next, so a per-chord table would have a reader entering one note,
jumping two columns, entering one note and jumping back. Phase 6 states the instruction that stops
three voices becoming three sounds — every voice takes the same settings. Both renderers, written
out twice per §8.

**And the box may have to be told how wide the stack is** (#433). Saying it in prose is not the
same as setting it: a Tracker Mini pad on three tracks plays one synth slot, and that slot's own
voice count ships at `1`, so the triad sounded a single note until a reader found the control and
raised it. Where a device has such a control it declares `valueFrom: 'stack-width'` on it (§3.1)
and the resolver fills in the width it chose. It is the device's claim to make: nothing here
assumes a stack costs voices, because on a sampler pool it does not.

**12.5 — Section-transition patterns: fills are out of v1; `Pattern` stays flat.** See §4.3.
One variant per request per section; change happens at section boundaries only. A bar offset (or
a within-section variant sequence) is the v1.1 shape, and adding it later is a change to
`Pattern` that invalidates templates authored against the flat form — so the cost of this
decision is a template re-author, not an engine rewrite, and it is paid only if fills are
adopted. Rationale for deferring: §4.3 already gives four density bands per role per template,
which is substantial unexploited authoring surface. Exhaust it before adding a second axis of
pattern addressing.

**12.6 — Two requests, one role, one device: `distinct: true` on the role request.** See §4 and
§7.1. Not a same-role spread key in the `Score` vector. A `Score` insertion silently reorders
every key beneath it, which makes the lexicographic objective fragile to exactly the kind of
late tuning §12.3 was written to eliminate; `distinct` is a local authoring statement, made by
the person who knows whether two toms are meant to be two boxes. Semantics: requests sharing a
role and carrying `distinct: true` may not be assigned to the same `deviceId`. If the rig cannot
satisfy it, the surplus requests become ordinary shortfalls (§7.3) rather than being silently
collapsed. Default is `false`, so templates that do not care are unaffected.

**12.7 — Difficulty is a template-local selector, and its high end is an architectural project.**
See §4.1, §4.3 and §6. #476 asked whether difficulty is a sixth `MoodAxis`. It is not, and it is
not a `TrackMode` (§2.2) or an inspiration (§5) either. Nothing here is built; this records the
shape so the question is not re-derived.

**The objection #476 raises against itself is answered, and it is density that answers it.** An
axis is not confined to timbre and need not act late: density leans the section's band at §7 step
4, before assignment (§4.3, §6.3). So "a mood axis may only offset parameters, after recipes" is
not the rule, and it is not the reason difficulty fails to be one.

**The reason is what the two knobs address.** Density leans *within* a topology the template
already carries — four authored bands per role, one step either way — and the same axis has a
device-side meaning at the same time, through the params that declare it (§6.1). Difficulty would
select a whole authored harmony for the song, and no device parameter could ever declare it. A
`MoodAxis` is shared vocabulary both sides may utter (invariant 3); a name only templates can
speak weakens that union rather than extending it. `TrackMode` is a device's claim about one of
its own tracks and can say nothing about harmony, and an inspiration replaces on `(role, band)`
and never names a template (§5.1, §5.2). So the selector sits in the template, beside the
alternatives it selects among, and neither half names the other.

**It selects; it never generates — this proposal's boundary, not an impossibility.** A
deterministic reharmoniser would break no invariant: invariant 1 is LLM calls and determinism,
invariant 4 is resolved *parameter* provenance. What rules it out here is the premise the product
is built on — the authored library is the product, §4.1 has harmony and hooks authored rather
than generated, and invariant 5 makes an honest gap the standing alternative to filling one.
Generation is a different product, decided in the open rather than arriving as a level of a knob.

**The floor ships; it is just not selectable.** `acid-lineage` and `hip-hop` each carry
`{ cycleBars: 4, progression: [{ degree: 'i', bars: 4 }] }` — one chord for the whole track, as
those directions' own music. A low end *within* another direction is a different thing: nothing
plays `industrial-techno` with its `i - VI - VII` collapsed, and offering that means authoring a
second progression for it, per direction, by hand.

**The high end changes what a `Template` can express.** `harmony` is one `{ cycleBars,
progression }` for the whole guide, and the cheap part is what reads it mechanically — the type,
`HarmonySchema`, `inspiration.ts`'s copy, §8's progression table and the direction page that
shares it. The work is the model that does not exist: which progression is in force in a section,
and chords resolved and spelled against the chosen key per section. Around it sits a semantic
audit, per direction — hooks are authored to sit over one progression and have to be checked
against a changing one, and §12.4's chord realisations are chosen by no code but their §8
guidance (which shapes to record, one sample per shape, a voicing held in one order) assumes a
single progression. Then renderer, schema, copy and fixtures.

**Compatibility is a decision, not a foregone drift.** If levels default to the progression a
direction carries today and resolve identically, links are preserved and `RESOLVER_VERSION` need
not move; if any default output moves, it bumps and the affected prior permalinks render
different music. Define the default deliberately rather than discover it.

**Magnitude: a judgement, not a measurement.** One to two engineering weeks for the model,
resolution, rendering, compatibility and tests, before the progressions and hooks authored per
direction, which is content work and unbounded by anything that figure contains. It was offered by
one reader during #476 and written down without being derived against a scoping of the per-section
harmony work, so treat it as an order of magnitude and re-estimate before committing to it. The
rest of this section rests on things somebody checked; this sentence does not, and it is marked so
nobody later mistakes it for the same kind of claim.

**No level count is proposed, and no middle of the axis is described.** Whether difficulty should
also touch part count, pattern band or voice allocation is unexamined and stays that way.

**12.8 — Conditional voices: not built. Voice capacity is unconditional.** See §2.2, §3.3 and
§7.1. [#515](https://github.com/miclip/patchscore/issues/515) asked whether a Cascadia can carry
two parts when a guide tells the reader to patch it that way — over MIDI in Dual Mono (p.100), or
over CV from a Metropolix's two tracks, which needs no Dual Mono at all. The capability is real
and verified against the manual; the decision is still no. A device declares the voices it has out
of the case, and neither a recipe nor a cable adds one. Nothing moves in a manifest, nothing moves
in a recipe, and no authored kind is added.

**Two things block it, and they sit in different layers.**

- **The assignable does not exist while the search is running.** `expand` is a pure function of
  device data (§2.2), cached per `Device`, and `expandAll` produces the whole candidate set before
  the first node is opened. A voice that exists only once a recipe is chosen would have to be
  created *inside* the search by the step that is choosing among candidates, so the candidate set
  would depend on a choice being made from it.
- **§3.3 routes one pair, and it routes it after assignment.** `routeVoiceControl` reads the
  resolved assignments, and for each target reads `bundles(device, 'in')[0]` — the first input
  bundle, one pitch-and-gate pair, allocated once. Measured on the rig #515's own comment
  proposes: a Metropolix + Cascadia rig resolves **one** Cascadia part and routes `TRK 1 · PITCH`
  and `TRK 1 · GATE` into `EXT IN · PITCH` and `EXT IN · GATE`. The source offers two bundles and
  reports `candidates: 2`; `TRK 2` goes nowhere, because a target is a box rather than a voice.

**Making routing create the capacity closes a ring.** The voices would come from the cables; the
cables come from `routeVoiceControl`, which runs after assignment and reads the clock source, which
reads occupancy; and assignment needs the voices. Capacity → assignment → routing → capacity. A
repair has to break that ring rather than route around it, which is what makes this an architecture
change and not a field.

**External control does not itself add capacity, and the rule generalises that way.** Playing a
Mother-32, a DFAM or a Grandmother from a sequencer replaces where the part's notes come from; it
does not add a second part sounding at the same time, and the box carries the same number of
simultaneous voices either way. What makes the Cascadia case different is that Dual Mono, or a
second cable pair into VCO B and Envelope B, produces **another independent concurrent part**. So
if conditional capacity is ever reconsidered, that is the test to apply: capacity may change only
where patching creates a further independent concurrent part, and never where it relocates the note
source of the part already declared. Every "played from outside" box in the library fails that test
today.

**What a guide says today, which is an honest modelled limitation.** One part on the Cascadia,
one routed pair, and nothing about a second voice — not as a shortfall either, because the model
has no second voice to be short of and §7.3 reports what a request could not reach rather than what
a manifest does not say. Invariant 5 is what forbids the alternative: a two-voice Cascadia setup
would hand a reader an allocation no search made, on a box that has one voice until they patch it.
The limitation is recorded here, and this entry is where it stays visible.

**What it costs the search, measured rather than assumed.** #515 asked for the before-and-after
before anyone starts, and #229 is why. Baseline from `npm run measure:search`: **47,284** nodes on
the worst legal rig (weave seed 15) and **586,551** over the catalogue (industrial-techno seed 18),
against a 2,000,000 cap. Two no-write simulations then gave the Cascadia two equivalent
assignables, over the same 24-seed sweep of every direction: one adding a second `fixed` voice with
its recipes duplicated onto it, one turning the single voice into a pool of two with the recipes
shared.

```
                                          legal rig   catalogue
baseline                                     47,284     586,551
second fixed voice, recipes duplicated       47,284     585,721
one pool of 2, recipes shared                47,284     563,106
```

**The unchanged legal figure is arithmetic, not evidence.** The worst rig in that deterministic
stride sample contains no Cascadia, so nothing in it could move. Three of the eleven sampled
ten-device rigs do contain one, and those are the numbers worth reading — second fixed voice
first, pool of two second:

```
stride 2 offset 0     8,280  →  10,766  /  6,237
stride 4 offset 0     7,006  →   9,313  /  5,006
stride 3 offset 1     2,825  →   2,973  /  1,737
```

So a second fixed voice costs about 30% on a rig holding the box and a pool of two *saves* about
25% (one member set per pool per node, §12.4). Those three rigs peak at **10,766** nodes under
either shape, over 180x below the 2,000,000 cap — the catalogue row is not that far under it and
never was, which is #301's whole point about which number is the gate.

**The measured search cost is therefore not a blocker, and no cost measurement will unblock
this** — the two layers above are the reason, and a cheap change that returns a wrong
allocation is still wrong. The catalogue figure moving *down* in both shapes is the standing
reminder that cost is not monotonic (§7.1) — and *measured* is the operative word in the sentence
above it, because this is the deterministic stride sample `measure:search` sweeps rather than every
rig that could hold the box. It bounds what was sampled, not the worst case.

**What would reopen it — both, not either.**

1. **A second device case, proven from a manual.** A box in the library where the same kind of
   patch demonstrably creates another independent concurrent part, established the way #515
   established p.100. Until then the Cascadia's second voice is a capability this model does not
   support, and that is the whole of its status: **not a device owed an exception.** Special-casing
   one manifest to carry a voice the model cannot express would put the claim somewhere no
   invariant checks it, and the next box would arrive with the same argument and no shared answer.
   A second proven case is what justifies reopening the general model, and the general model is
   the only thing that would be reopened.
2. **A design that makes the enabling cables and settings a search-time feasibility question**
   rather than a post-assignment rendering one — a candidate assignable carrying the conditions
   that create it, so an infeasible one is pruned rather than priced (§7.1/#25 is the shape: a
   feasibility constraint cuts the tree rather than complicating it) — **and** a rendering that
   puts those conditions where the reader will act on them. For the CV route that is four cables:
   `TRK 1 · PITCH` → `VCO A · PITCH`, `TRK 1 · GATE` → `ENVELOPE A · GATE`, `TRK 2 · PITCH` →
   `VCO B · PITCH`, `TRK 2 · GATE` → `ENVELOPE B · GATE/SYNC` — plus
   `VCO B · PITCH SOURCE = PITCH B`, without which VCO B follows VCO A however the rig is patched
   (p.17), and `VCF · FM 1` off zero, without which Envelope B moves the cutoff by nothing. A
   design that routes the cables and leaves the switch to prose has not solved the case; it has
   printed a patch that does not sound like two parts.

### Still open

Neither item blocks build step 1: item 1 is a value inside an existing field and item 2 is a
question about test authority. Neither moves a type. Both are tracked as issues
([#14](https://github.com/miclip/patchscore/issues/14),
[#15](https://github.com/miclip/patchscore/issues/15)) — the rationale stays here, the status
does not.

1. **`comfortableVoices` for large pools.** The Deluge's real limit is CPU, not voice count — so
   what number does it declare? Currently unmodelled, and it will distort `crowdOverflow`, the
   second-highest key in the objective.
2. **Fixture authority.** §7.1's fixtures encode musical judgement about rigs nobody has played
   yet. They need one pass by someone with the boxes on a desk before they are treated as tests
   rather than as guesses.

---

## 13. Later, not now

- User-authored devices via a JSON schema and an import UI
- Community recipe sharing
- Sync back to hardware (SysEx, project file generation)
- Multiple variations per guide (A/B/C/D arrangements)

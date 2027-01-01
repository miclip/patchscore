import { z } from 'zod'
import type { DeviceId, PoolId, RecipeId, VoiceId } from './ids'
import {
  CharacterSchema,
  PatternSlotSchema,
  RoleSchema,
  type Character,
  type PatternSlot,
  type Role,
} from './vocabulary'
import {
  AuthoredParamSchema,
  CITE_KINDS,
  CiteSchema,
  VerifiedSchema,
  type AuthoredParam,
  type Cite,
  type Verified,
  citedDocument,
  effectiveVerified,
  hasAmount,
} from './params'

/**
 * §2. One self-contained module per device. Devices know their own capabilities and their own
 * recipes; they know nothing about genres, templates, or other devices.
 */

// ---------------------------------------------------------------------------
// §2.1 Two authored shapes
// ---------------------------------------------------------------------------

/**
 * §2.1/§4.1. **Which note plays this voice's sound as it is**, on a box where that is not the
 * reader's free choice.
 *
 * Most voices do not need one. A synth track plays the note you write on the step, and the note
 * *is* the pitch. A sample track is different: the Tracker Mini's `track-sample` plays a loaded
 * sample at its recorded pitch only at `C5`, and any other note is the same sample transposed
 * (p.128, *"Note value affects pitch"*). That is not musical information — it is how the box is
 * addressed — so it belongs to the device and not to any direction.
 *
 * **On the voice, and both alternatives fail on real data.** A device-wide field cannot say it:
 * the Tracker Mini's two pools disagree, `track-sample` having a trigger note and `track-synth`
 * having none, and one field per device would be wrong about one of them. Per recipe would repeat
 * one fact about the track on every sample recipe the folder ever gains, which is the duplication
 * `poolId ?? voiceId` lookup exists to prevent.
 *
 * **Not a fifth shared vocabulary (invariant 3).** It is a value a device authors about itself,
 * in the same class as `polyphony` or a cited range. No template names it and no template can.
 *
 * **`note` and `midi` are two spellings of one addressing fact, and they are not
 * interchangeable.** Octave numbering is a convention each maker picks for itself — §4.1 of
 * `DESIGN.md` records that drift and deliberately declines to model note *naming*, which this is
 * not. The Tracker Mini is the case that proves the point: its Middle C setting ships as `C-5`,
 * so the `C5` its screen prints is MIDI 60, not the 72 scientific pitch notation would give. An
 * author reading a note name off a manual page **must** find that box's own octave mapping before
 * writing `midi`, and cite it — a MIDI number derived from SPN by habit is an invented value
 * however carefully the note name beside it was read.
 *
 * **This models the whole-sample case only, and the boundary is permanent (#369).** A *sliced*
 * instrument is addressed by note too, and it is not the same fact: on the Tracker Mini's Beat
 * Slice mode `C2` selects the first slice and the next semitone the next slice, so a note there
 * is an ordinal rather than a pitch or an original-pitch marker. Authoring a slice base in this
 * field would make two different kinds of value share one name — which reads as correct right up
 * to the first sliced instrument somebody uses for something pitched. #334 named this as its
 * third category and #369 decided it: a slice ordinal is not the guide's business, because the
 * only thing worth printing about a slice is which one carries the syllable and that lives in the
 * reader's audio file. So a sliced voice authors nothing here, permanently, and the field carries
 * an original pitch and nothing else. What a guide does say about slices it says through the
 * device's own slice params and articulation, which are unaffected. See `DESIGN.md` §4.1.
 *
 * **`verified` is a `Cite`, so an uncited trigger note cannot be authored at all.** Not
 * `Verified`, and the difference is invariant 5 rather than invariant 4. Most authored values are
 * a starting point a reader adjusts, and `false` is the honest word for one nobody has checked
 * against a document. This is not that kind of value: a note that does not address the voice does
 * not sound it, so a guessed one is not a rough setting but an instruction that fails at the
 * machine — and it would fail invisibly, since the reader has no way to tell an uncited `C5` from
 * a cited one. There is no state between "the manual says which note" and "we do not model this
 * voice's addressing", so the schema refuses `false` exactly as it refuses omission.
 */
export type TriggerNote = {
  /** As the device's own screen spells it: 'C5' on a box whose middle C is C5. */
  note: string
  /** The MIDI note number that note sends **on this box**, under its own default octave mapping. */
  midi: number
  /**
   * §4.1/#571. **The middle-C option this pair is true under, on a box where middle C is a
   * setting** — as the menu prints it, `'C-5'` on a Polyend. Required there and refused
   * everywhere else, by `DeviceSchema`.
   *
   * On such a box `note` is fixed and `midi` is not: the Tracker Mini's screen calls the note
   * that plays a sample as recorded `C5` whatever the setting says (p.90), and what the setting
   * moves is the MIDI number that note sends. So `C5 · MIDI 60` is true with Middle C at `C-5`
   * and false with it at `C-4`, where the same screen note sends 72. A line printing the pair
   * with no condition on it reads as unconditional, and the device block beside it tells the
   * reader to choose `C-4` — which is how #571 found the two lines contradicting each other.
   * The condition is authored rather than derived, so the schema can check it: the option has
   * to exist on the menu and its octave has to be the one the pair implies.
   */
  withMiddleC?: string
  /** A citation, never `false`: an uncited trigger note is not authorable (see above). */
  verified: Cite
}

export const TriggerNoteSchema = z.strictObject({
  note: z.string().min(1),
  midi: z.int().min(0).max(127),
  withMiddleC: z.string().min(1, 'name the option as the menu prints it').optional(),
  verified: CiteSchema,
})

/**
 * §2.2/#86. **A configuration one member of a pool can be in**, declared by the device and
 * selected by a recipe.
 *
 * The problem it solves is one pool holding members that are not addressed alike. `triggerNote`
 * sits on the voice, so a pool's note reaches every member — which is right where the ordinals
 * are interchangeable *and* addressed the same way, and wrong where the box lets a track be
 * three different kinds of thing. The Digitakt II is the case: p.17 makes any of its sixteen
 * tracks an audio track or a MIDI track, and its `SRC MACHINE` set (p.93) splits the audio ones
 * again into whole-sample machines and sliced ones. `C5` is printed, cited and true of the first
 * group only, so before this the box could state nothing at all — a fact its manual supplies in
 * full, that the model had no shape to hold.
 *
 * **A mode is a table entry, never a selection.** `Assignable.modes` carries the whole table,
 * identical for every guide ever resolved, so `expand` stays a pure function of device data and
 * sixteen tracks stay sixteen assignables. Putting the *chosen* mode on the assignable instead
 * would make expansion depend on the recipe, multiply sixteen members by three modes, and hand
 * the search a different tree for no gain. Which mode is in force is decided where the recipe and
 * the assignable meet, in `triggerNoteFor`, and lands on the resolved part.
 *
 * **This is deliberately not all of #86.** That issue also covers *whole-device* configurations a
 * reader chooses before any part is placed — the MC-101's drum/tone split, the Octatrack's
 * `TRACK 8` — which reach the search, the permalink and the rack. Nothing here does: a mode is a
 * consequence of a recipe the resolver already picks, so a rig is still a list of device ids and
 * the wire format is untouched. See §2.2 and §12.4 of `DESIGN.md` for the stages that were
 * deferred, and which of them cost what.
 *
 * **Not a fifth shared vocabulary (invariant 3).** Mode ids are device-local strings validated
 * inside the folder, the same class as `PoolId` and `RecipeId`. No template names one and none
 * can; the four shared vocabularies are untouched.
 */
/**
 * §2.1/§4.1/#369. **What a note written on a step does here, when it is not a pitch.**
 *
 * One kind, and the field exists to carry exactly that one: `kind: 'slice-ordinal'` says *notes on
 * this part select slices*. Successive notes select successive slices, and no pitch is touched.
 *
 * **Which note is the first slice is exactly what this does not say**, and the omission is the
 * design rather than a gap in it: the base is `C2` on the Tracker Mini, `C1` on both Digitakts and
 * `C0` on the Octatrack, every one of them printed, and none of them written here. It is the third
 * category §4.1 names — neither `RoleRequest.pitch` (a part that wants a musical note) nor
 * `TriggerNote` (a voice that wants one particular note).
 *
 * **Ordinal-value-free, and that is the whole design.** It carries no base note, no ordinal and no
 * count, because #369 decided a slice ordinal is outside what a guide can say: the mapping is
 * printed in every manual that has one, and the fact that would make a number worth writing —
 * which slice holds the syllable — lives in audio the reader recorded. So this says *what kind of
 * thing a note is here* and stops. Anything carrying a slice number would be the slice base in
 * `TriggerNote`'s clothing, which is the failure the whole issue is about.
 *
 * **It is cited all the same, and for `TriggerNote`'s reason rather than for invariant 4's.**
 * `verified` is a `Cite`, never a `Verified`, so `false` is refused exactly as omission is. Most
 * authored values are a starting point a reader adjusts and `false` is the honest word for one
 * nobody has checked; this is not that kind of value. It *removes* things — a hook's notes, the
 * note line above a grid — so a guessed one deletes the only instruction a part had, and it
 * deletes it invisibly, since a page that prints nothing looks the same however the claim was
 * arrived at. There is no state between "the manual says a note selects a slice here" and "we do
 * not know how this voice is addressed", so the schema admits none.
 *
 * The citation is an **authoring gate, not ink**: §8 renders no per-value citation (invariant 4),
 * and there is no note on the page to hang one beside. What it buys is that the claim cannot be
 * made without evidence — which matters most on the five sliced recipes in this library that
 * could not produce that evidence and are therefore unmarked.
 *
 * **What it is for is refusing, not printing.** Three consumers read it and all three subtract:
 * `noteInstruction` says nothing above the grid, `hookAuthority` is not granted, and phase 4 says
 * the hook cannot apply rather than printing pitches at a part that would read them as slice
 * numbers. Nothing downstream turns it into an instruction.
 *
 * **A discriminated object rather than a bare flag**, so the *kind* of addressing is what a
 * consumer tests. A second kind would be a different subtraction, and code keyed on presence alone
 * would apply this one's rules to it.
 *
 * **Not a fifth shared vocabulary (invariant 3).** It is a fact a device states about its own
 * addressing, the same class as `polyphony`, `triggerNote` or a cited range. No template names it
 * and none can; what a template contributes is a hook, and this is the engine's answer to whether
 * that hook has a subject here.
 */
export type NoteAddressing = {
  /** The one kind there is: successive notes select successive slices, and no pitch is touched. */
  kind: 'slice-ordinal'
  /** The page that says so. A `Cite`, never a `Verified` — see above. */
  verified: Cite
}

export const NoteAddressingSchema = z.strictObject({
  kind: z.literal('slice-ordinal'),
  verified: CiteSchema,
})

export type TrackMode = {
  /** Device-local: 'whole-sample', 'sliced', 'midi'. Unique within the voice that declares it. */
  id: string
  /** What the panel calls it: 'ONESHOT / WERP / STRETCH / REPITCH'. */
  label: string
  /**
   * §2.1. The note that addresses a member **in this mode**, where the box has one. Omitted where
   * the mode has no such note, which is the settled answer for a sliced track (the note is an
   * ordinal, and #369 put ordinals outside the guide's business for good) and for a MIDI track
   * (the note is being sent out, not sounding a sample).
   */
  triggerNote?: TriggerNote
  /**
   * §4.1/#369. **What a note does in this mode, where it is not a pitch** — see `NoteAddressing`.
   *
   * Mutually exclusive with `triggerNote`, and `TrackModeSchema` refuses both: one says the note
   * plays the sound as it is and the other says the note is not a pitch at all, so a mode claiming
   * both is claiming a `C5` that is simultaneously an original pitch and slice 49.
   *
   * Omitted is the ordinary answer and means *a note here is an ordinary note*. Absence is not a
   * claim that the mode is pitched — a MIDI mode carries neither field — so nothing may read
   * `undefined` as "pitched" beyond declining to subtract.
   */
  noteAddressing?: NoteAddressing
  /**
   * §3.2. **The param that puts this mode in force, and the values that select it.**
   *
   * Optional, and where it is present it is enforced: a recipe naming this mode must carry that
   * param at one of those values, or the device fails to build. That is not belt-and-braces. A
   * recipe already names its machine as an ordinary cited-option param, so `mode` beside
   * `SRC MACHINE` is two spellings of one fact, and the drift is silent and dangerous — switch a
   * recipe to `SLICE` and forget the mode, and the guide prints `C5` for a slice address. It is
   * the same failure `CLAUDE.md` records for the TR-8S's tone table and the minilogue xd's
   * `SHAPE`, and the same repair: the recipe carries the switch as a param, so the pairing cannot
   * come apart.
   *
   * Omitted where the box has no single printed param that says which mode a member is in.
   */
  selectedBy?: { param: string; values: string[] }
}

export const TrackModeSchema = z
  .strictObject({
    id: z.string().min(1),
    label: z.string().min(1),
    triggerNote: TriggerNoteSchema.optional(),
    noteAddressing: NoteAddressingSchema.optional(),
    selectedBy: z
      .strictObject({
        param: z.string().min(1),
        values: z.array(z.string().min(1)).min(1),
      })
      .optional(),
  })
  // §2.1/#369. The two fields are contradictory claims about one note, so a mode carrying both
  // fails the build rather than letting `triggerNoteFor` and `noteAddressingFor` disagree on the
  // page about whether a `C5` is an original pitch or slice 49.
  .refine((mode) => !(mode.triggerNote !== undefined && mode.noteAddressing !== undefined), {
    message:
      'a mode states either a trigger note or a note addressing, never both — a note cannot be an original pitch and a slice ordinal at once (§2.1/§4.1)',
    path: ['noteAddressing'],
  })

/**
 * Some devices have fixed, named voices (TR-1000: BD, SD, LT...). Others have fungible
 * capacity (Tracker Mini: 16 tracks, as *two* pools — 1-8 take samples, synths or MIDI, 9-16
 * take synths or MIDI only). Modelling only the first does not survive contact with the second,
 * and a device declaring more than one pool needs nothing further: a pool is a voice like any
 * other.
 *
 * `polyphony` means *notes*, never roles (§12.4): how many simultaneous notes one assignable
 * can sound while serving one role.
 */
export type VoiceSpec =
  | {
      kind: 'fixed'
      id: VoiceId
      label: string
      roles: Role[]
      polyphony: number
      /** §2.1. The note that addresses this voice, where the box has one. See `TriggerNote`. */
      triggerNote?: TriggerNote
    }
  | {
      kind: 'pool'
      id: PoolId
      label: string
      count: number
      /** §2.2/#86. The panel's own name for each member, where counting is not what the box does. */
      memberLabels?: string[]
      roles: Role[]
      polyphony: number
      /**
       * §2.1. The note that addresses every member of this pool, where the box has one. On the
       * pool rather than the member: the ordinals are interchangeable and they are addressed
       * alike, which is the same reason recipe lookup keys on `poolId`.
       *
       * Mutually exclusive with `modes`: a pool whose members are *not* addressed alike says so
       * by declaring modes, and one note plus a table of notes is two answers to one question.
       */
      triggerNote?: TriggerNote
      /**
       * §2.2/#86. **The configurations a member of this pool can be in**, where the box lets one
       * track be more than one kind of thing. See `TrackMode`.
       *
       * At least two, because a pool with one mode is a pool addressed alike, and that is what
       * `triggerNote` above already says with less machinery.
       */
      modes?: TrackMode[]
    }

const voiceCommon = {
  id: z.string().min(1),
  label: z.string().min(1),
  roles: z.array(RoleSchema).min(1),
  polyphony: z.int().min(1),
  triggerNote: TriggerNoteSchema.optional(),
}

export const VoiceSpecSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('fixed'), ...voiceCommon }),
  z.strictObject({
    kind: z.literal('pool'),
    count: z.int().min(1),
    /**
     * §2.2/#86. **What the panel calls each member**, when an ordinal is not what it calls them.
     *
     * A pool's members are interchangeable, so the guide names one by counting: `Track 1`,
     * `Pad 37`. That works for a box whose panel counts the same way, and fails for one that does
     * not. The EP-133 has forty-eight pads in four groups of twelve labelled `.`, `0`, `enter` and
     * `1`-`9` — **nothing on it says `37`**, so a reader told to use `Pad 37` is looking for a
     * control that is not there, which is the one thing §8 exists to prevent.
     *
     * Display only, and that is deliberate. `voiceId` stays `${id}-${ordinal}` and `ordinal` stays
     * the number, so occupancy keys, recipe lookup and §7.1's symmetry breaking are untouched —
     * this changes the word a reader sees and nothing the resolver does.
     *
     * Length must equal `count`: a partial list would name some members and count others, which
     * is worse than counting all of them.
     */
    memberLabels: z.array(z.string().min(1)).optional(),
    /** §2.2/#86. See `TrackMode`. Two or more, or the field says nothing `triggerNote` does not. */
    modes: z.array(TrackModeSchema).min(2).optional(),
    ...voiceCommon,
  }).superRefine((voice, ctx) => {
    if (voice.modes === undefined) return
    if (voice.triggerNote !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message:
          'a pool declares either one trigger note or a table of modes, never both — see TrackMode (§2.2)',
        path: ['triggerNote'],
      })
    }
    const ids = voice.modes.map((m) => m.id)
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'mode ids must be unique within a voice',
        path: ['modes'],
      })
    }
  }),
])

// ---------------------------------------------------------------------------
// §2.2 One resolved shape
// ---------------------------------------------------------------------------

/**
 * What the registry flattens both authored shapes into, before the resolver ever runs.
 *
 * `Assignable` is a pure function of device data (§4.2): it is identical for every guide ever
 * resolved, carries no per-guide state, and is therefore safe to expand once and cache.
 * Occupancy lives in `Occupancy`, not here.
 */
export type Assignable = {
  deviceId: DeviceId
  /** 'bd' or 'track-3' - pool ordinal already folded in. */
  voiceId: VoiceId
  /** undefined or 'track'. Recipe lookup keys on `poolId ?? voiceId`. */
  poolId?: PoolId
  /** 'BD' or 'Track 3' */
  label: string
  /** 1..count, for pool members. */
  ordinal?: number
  roles: Role[]
  polyphony: number
  /**
   * §2.1. The voice's own trigger note, carried through expansion unchanged — a pool's members
   * share the pool's, because they are addressed alike. Nothing between here and the page
   * changes it: there is no per-recipe override, deliberately (see `TriggerNote`).
   *
   * Absent on a voice that declares `modes`, where the note is the mode's rather than the pool's.
   */
  triggerNote?: TriggerNote
  /**
   * §2.2/#86. The voice's whole mode **table**, carried through expansion unchanged.
   *
   * A table and not a selection, which is the property that keeps `expand` a pure function of
   * device data: every member of the pool carries the same one, it is identical for every guide
   * ever resolved, and sixteen tracks stay sixteen assignables. `triggerNoteFor` reads it where
   * the recipe is known. Nothing in §7.1's search reads it, and nothing may — a mode that
   * narrowed which *members* can serve a request would be a feasibility constraint, which is
   * §2.3/#25's shape and a different change. See `TrackMode`.
   */
  modes?: readonly TrackMode[]
}

/**
 * How a device passes clock and transport ('midi-din', 'usb', an analog clock jack). Left
 * open: DESIGN.md gives an example list but never freezes the vocabulary, and a closed union
 * guessed here would reject a legal manifest for a box with a transport nobody anticipated.
 *
 * Declared here rather than beside `ClockSpec` below, where the rest of §2.3's clock data lives,
 * because `JackSpec.clock` names one of these and a Zod schema is a value: the reference has to
 * be initialised before the object literal that reads it, not merely before the type-checker
 * sees it.
 */
export type ClockTransport = string
export const ClockTransportSchema = z.string().min(1)

/**
 * §3.3. **What a cable plugged into this socket is carrying.** The semantic vocabulary, not the
 * connector and not the protocol: `midi` is a MIDI stream whether the hole is a 5-pin DIN, a
 * 3.5mm TRS or a USB port, and `clock` is tempo whether it arrives as MIDI Clock or as pulses.
 *
 * **Closed, where `ClockTransport` above is open, and the difference is not an inconsistency.**
 * A transport is a piece of engineering a manufacturer can invent — DIN sync, USB, whatever ships
 * next year — so a closed union guessed here would reject a legal manifest. What a cable *means*
 * is not like that: these seven are the vocabulary hardware manuals themselves use, and a socket
 * outside them is a signal nobody in this project could describe to a reader standing at the
 * machine. If one turns up, adding a member is the honest change and the compiler will name every
 * place that has to think about it — which is exactly what an open `string` would have hidden.
 *
 * **The members are meant to be disjoint**, so a list means "this hole really does carry two
 * different things", never "the author could not choose". Disjoint is not the same as unrelated —
 * see the note on `pitch-cv` below, which is a kind plain `cv` inputs accept and not one they
 * share:
 *
 *     audio     a signal meant to be heard
 *     cv        a continuous level that controls something: an envelope, an LFO, a modulation
 *     pitch-cv  a continuous level that *is* a note: 1V/oct, or whatever scaling the box tracks
 *     gate      a sustained on/off whose *duration* matters
 *     trigger   a momentary pulse whose duration does not
 *     clock     a periodic pulse train carrying tempo
 *     midi      MIDI messages, over any of its three physical carriers
 *
 * `gate`, `trigger` and `clock` are one waveform electrically and three different things to the
 * reader — which of the three is written next to the hole is the whole question when somebody is
 * deciding what to patch, and collapsing them would put the guide back to guessing. The real
 * two-kind cases are the ones this being a list exists for: a DC-coupled input the manual itself
 * offers for audio-rate modulation is `['cv', 'audio']`, and a socket whose meaning a setting
 * chooses — the TR-1000's `TRG IN`, where p.32's `Trig In` decides whether arriving pulses are
 * clock or triggers — is `['clock', 'trigger']`, the same socket the `clock` list is plural for.
 *
 * **`pitch-cv` is separate from `cv`, and a pitch jack does not also carry `cv`.** Electrically
 * they are one thing, and this vocabulary is not electrical. The case that decides it is a
 * consumer matching an output's kinds against an input's: with one `cv` member, an LFO output and
 * a 1V/oct pitch input share it, so the LFO reads as a legal thing to plug into the note socket.
 * That is invariant 5's failure in its usual shape — a plausible answer to a question the data
 * could not actually answer — and it is worse than the authoring cost of splitting the member,
 * because a reader standing at the machine is *told* to make the patch.
 *
 * So the split is real, and the rule for authoring it is **what the voltage means, not how it is
 * scaled**: `pitch-cv` is the socket a note's pitch enters or leaves by. The Cascadia's
 * `VCF · FM 2` is the jack that tests it — p.49 says it "accepts 1 V/oct signals" and is "ideal
 * for tracking keyboards", and it is still `cv`, because what arrives there is a filter cutoff
 * however it is scaled. 1V/oct is evidence for `pitch-cv` and not the definition of it.
 *
 * **A consumer matching these must not use raw set overlap, and that is not something this type
 * can enforce.** Disjointness fixes the false positive above and creates the mirror false
 * negative: a keyboard CV output is `['pitch-cv']`, a filter FM input is `['cv']`, and patching
 * the first into the second is a real and useful cable that no longer shares a member. Pitch is
 * usable wherever plain control voltage is wanted; the reverse is what must be refused. So what
 * routing needs is a *compatibility relation* with `pitch-cv` accepted by `cv` one-way — not
 * intersection — and building it on intersection instead would trade this slice's false positives
 * for false negatives and look correct while doing it.
 */
export type JackSignalKind =
  | 'audio'
  | 'cv'
  | 'pitch-cv'
  | 'gate'
  | 'trigger'
  | 'clock'
  | 'midi'
export const JackSignalKindSchema = z.enum([
  'audio',
  'cv',
  'pitch-cv',
  'gate',
  'trigger',
  'clock',
  'midi',
])

/**
 * §3.3. **Whether one kind of signal may arrive at a socket that accepts another.** Not equality,
 * and emphatically not set intersection.
 *
 * Intersection is the obvious implementation and it is wrong in both directions at once. With a
 * single `cv` member it made an LFO output a legal source for a note socket; splitting
 * `pitch-cv` out fixes that and creates the mirror error, because a keyboard's pitch output and
 * a filter FM input now share no member at all while the cable between them is real and useful.
 *
 * So there is one asymmetric rule and it is the whole content of this function: **a note voltage
 * is accepted where plain control voltage is wanted, and never the reverse.** Pitch is CV put to
 * a particular use, so an input asking for CV can have it; an input asking for a note cannot be
 * fed an envelope, which is the failure the member exists to prevent.
 *
 * Everything else is exact match. That is deliberate rather than unfinished — `gate` into
 * `trigger` looks like a second candidate for a one-way rule and is not one, because a socket
 * documented as a trigger input responds to the edge and discards the duration, so feeding it a
 * gate silently loses the thing that made it a gate. If a box's own manual says a socket takes
 * either, the socket says so by declaring both kinds, which is what the list on `JackSpec` is for.
 */
export function jackSignalAccepts(into: JackSignalKind, from: JackSignalKind): boolean {
  if (into === from) return true
  return into === 'cv' && from === 'pitch-cv'
}

/**
 * §3.3. Whether a cable leaving an output that carries `from` may arrive at an input that accepts
 * `to`. True when **any** kind on the output is accepted by **any** kind on the input, by the
 * one-way relation above.
 *
 * `some`/`some` rather than a subset test: a jack's list is what the socket *can* carry, not what
 * every cable in it does carry at once, so one usable pairing is enough to make the cable legal.
 * A passive multiple declaring five kinds is the case that settles it — it is a legal destination
 * for any of the five, and requiring containment would refuse all of them.
 */
export function compatibleJackSignals(
  from: readonly JackSignalKind[],
  to: readonly JackSignalKind[],
): boolean {
  return from.some((out) => to.some((into) => jackSignalAccepts(into, out)))
}

// ---------------------------------------------------------------------------
// §2.6 Capability provenance
// ---------------------------------------------------------------------------

/**
 * §2.6/#22/#120. **A capability fact somebody went looking for and did not come back with a
 * claim from.** Three states, because #120 found that one state was doing the work of three.
 *
 * `Verified` has two and neither is any of these. `false` is *authored, nothing checked
 * against* — nobody opened the book. What follows is what happens once somebody does:
 *
 *  - **`unknown` — read, and the document does not say.** Finished work: it does not need doing
 *    again, and it is the strongest evidence there is that the box's own documentation is
 *    silent. This is #117's original third state and it keeps its name unchanged.
 *  - **`unread` — the document could not be read.** Unfinished work, and *not* the same
 *    unfinished work `false` is: nobody has to open the book, somebody has to find it. Thirteen
 *    manuals are absent from `manuals/` and #119 records that three of them have no automatable
 *    URL at all, so for a new box this is the normal state rather than the exception. It arrived
 *    with its own incident: during #118 an `unknown` was written whose reason was "the manual is
 *    not in `manuals/`", by an author citing that manual's p.110 in the same file. Collapsing it
 *    into `unknown` renders a missing document as a finished finding, which is the failure
 *    `unknown` was built to prevent one level up.
 *  - **`cited-against` — read, and it answers no.** The document does not fail to answer the
 *    question; it answers it in the other direction, which is a positive finding and the only
 *    one of the three with a page to cite.
 *
 * `reason` is required on all three, for the reason #117 gave about the first: "the manual never
 * says what KNOB ASSIGN can target" is a finding, and a bare state is an author giving up in a
 * field that reads like diligence.
 */
export type UndocumentedFact = { kind: 'unknown'; reason: string }

/**
 * §2.6/#120. **Nobody here could open the document**, so the fact is not merely unstated — it is
 * unlooked-at, and the looking is blocked on a file rather than on an author's afternoon.
 *
 * `reason` names *which* document and why it is out of reach, because "unread" without that is
 * indistinguishable from `false` to anybody deciding what to work on next. §2.5's rule is the
 * companion to this state and is not weakened by it: what was cited while a manual was present
 * stays cited, and a fact recorded `unread` waits for the file instead of being inferred from
 * the pages a manifest already quotes.
 */
export type UnreadFact = { kind: 'unread'; reason: string }

/**
 * §2.6/#120, §7.4/#80. **Read, and the evidence is against the claim** — the state the Cascadia
 * needed and could not have.
 *
 * That manual does not fail to answer whether leading a rig is the box's job. It answers no: the
 * cover calls it a performance-oriented semi-modular synthesizer, p.7 a "stand-alone
 * instrument", p.11 and p.78 have a controller or a sequencer playing it. Recorded as `unknown`,
 * that finished reading rendered as silence.
 *
 * **A plain `Cite` on the path is the wrong shape and it is worth saying why, because it looks
 * like the right one.** `Verified` at `clock.preferredSource` reads as evidence *for* the field.
 * The field is absent by decision, so the audit would count the Cascadia's non-claim identically
 * to the Tracker Mini's claim and print "83 of 83 cited" over two opposite decisions. The
 * citation therefore hangs off its own state rather than standing in for one.
 *
 * **This is the provenance slot a reasoned non-claim never had.** `capabilityEvidence` is keyed
 * by field path and the field is deliberately absent, so before #120 the pages behind four such
 * decisions lived in prose comments — which is exactly the page-numbers-in-comments that #22
 * existed to end.
 *
 * `cite` is a full `Cite` rather than a page string: a non-claim can be read off a manual or off
 * a unit, and `observed` here would mean somebody tried it and the box does not do it.
 */
export type CitedAgainstFact = { kind: 'cited-against'; reason: string; cite: Cite }

/**
 * §2.6/#236. **A document that proves part of a claim**, which none of the states above can say.
 *
 * `capabilityEvidence` keys one entry per field path, and some fields assert more than one thing.
 * `voices` is the case that forced this: the Circuit Tracks' array asserts two pools at their
 * counts, six-note polyphony on one and one-note on the other. p.35 and p.64 establish two of
 * those three; nothing anywhere states a drum track's playback polyphony, and the 1 is an
 * authoring choice.
 *
 * Every state available was wrong about that. A `Cite` claims the manual backs the whole array.
 * `unknown` says the reading came back with nothing, when it came back with two thirds. The
 * manifest picked `unknown` and wrote the missing distinction into its `reason` — *"one `voices`
 * path covers all three claims, so it cannot say two of them are cited and the third is not"* —
 * which is an author working around the model in prose, and prose is what #22 exists to stop.
 *
 * **The failure this prevents is understatement, not overclaim**, which is why it went unnoticed:
 * the guide said less than the manual supports and the audit counted a two-thirds-cited fact as
 * undocumented. Invariant 5 asks for gaps shown honestly, and a gap reported as larger than it is
 * is still not honest.
 *
 * `proven` and `open` rather than one `reason`, because the whole point is that the two halves are
 * different: one has a page behind it and one does not, and collapsing them into a sentence is the
 * workaround this replaces.
 */
export type PartlyVerifiedFact = {
  kind: 'partly'
  /** The page behind the half that *is* established. */
  cite: Cite
  /** What that page establishes. */
  proven: string
  /** What it leaves open, which is why this is not a plain citation. */
  open: string
}

/**
 * §2.6/#22/#120. How a **device capability fact** was checked — `manual` and `observed` from
 * `Verified`, plus `false`, plus the three states above.
 *
 * Deliberately a superset of `Verified` rather than a separate vocabulary: a cited capability is
 * cited in exactly the sense a cited range is, and the renderers, the audit and the device page
 * all branch on `kind` the way they already do. It is **not** shared template vocabulary
 * (invariant 3): this travels device → renderer, like `unit` and `note`, and no template names
 * any of it.
 */
export type CapabilityEvidence =
  | Verified
  | UndocumentedFact
  | UnreadFact
  | CitedAgainstFact
  | PartlyVerifiedFact

export const UndocumentedFactSchema = z.strictObject({
  kind: z.literal('unknown'),
  reason: z.string().min(1, 'an unknown capability fact needs a reason'),
})

export const UnreadFactSchema = z.strictObject({
  kind: z.literal('unread'),
  reason: z.string().min(1, 'an unread capability fact needs a reason naming the document'),
})

export const CitedAgainstFactSchema = z.strictObject({
  kind: z.literal('cited-against'),
  reason: z.string().min(1, 'a cited-against capability fact needs a reason'),
  cite: CiteSchema,
})

export const PartlyVerifiedFactSchema = z.strictObject({
  kind: z.literal('partly'),
  cite: CiteSchema,
  proven: z.string().min(1, 'a partly-verified fact must say what the page establishes'),
  open: z.string().min(1, 'a partly-verified fact must say what it leaves open'),
})

export const CapabilityEvidenceSchema = z.union([
  CiteSchema,
  UndocumentedFactSchema,
  UnreadFactSchema,
  CitedAgainstFactSchema,
  PartlyVerifiedFactSchema,
  z.literal(false),
])

/**
 * §2.6/#22. **The capability facts a manifest may cite, as a closed list of paths.**
 *
 * ## Why a map rather than a field
 *
 * `clock`, `io`, `voices` and `features` are read off a manual exactly as a parameter range is,
 * and until now they had nowhere to record it: the TR-1000 carried nine Owner's Manual page
 * references for these facts **in comments**, where `npm run audit` cannot see them and a reader
 * of the device page cannot either. Three shapes were available and the other two were rejected:
 *
 *  - **One `verified` on `Device`**, meaning "the structural facts were checked against this
 *    document". One field, no migration, and false in practice the moment it is written: the
 *    TR-1000's transports come off p.30, its jack list off p.12, its tracks off p.14 and its
 *    per-step gestures off pp.17-18. A single citation would name one of those four and imply
 *    the other three, which is the shape of claim invariant 4 exists to prevent — it is the
 *    recipe-level `verified` mistake (§3.1) with a wider blast radius.
 *  - **Per-field `Verified`** on `clock`, `io`, `voices` and `features`. Precise, and it doubles
 *    the device schema surface for a dozen facts per box that almost never change. Worse, it
 *    forces every device to answer for every field: `io.usbAudio` on a Eurorack module would
 *    need a slot filled in with `false` on fourteen manifests to say nothing at all.
 *
 * The map costs one optional field and buys per-fact precision, so an author cites what they
 * actually checked and stays silent about the rest. Silence is the honest default here and is
 * not a debt: invariant 4 is scoped to parameter values, and the audit counts a capability fact
 * only once a manifest has said something about it.
 *
 * ## Why the paths are closed
 *
 * A free-text key is a key nothing can check, and an evidence map whose keys drift away from the
 * fields they describe is worse than no map: it reads as provenance and cites nothing. So the
 * scalar facts are enumerated here, the two keyed families are checked against the collections
 * they index, and an unrecognised path fails the build (§9) rather than sitting in the manifest
 * looking authoritative.
 *
 * `physical` and `panel` are absent on purpose. Both already carry a required `verified` of their
 * own (§10), because both are *drawn* rather than merely stated and neither is optional for the
 * rack — moving them here would make a required claim optional. `comfortableVoices` is absent for
 * the opposite reason: it is a musical judgement about a box (§12.4), no page states it, and a
 * slot to cite it in is an invitation to cite a page that does not say what it is being made to
 * say.
 *
 * `features.*` paths are accepted whether or not the feature is declared, and that is the point
 * rather than a hole in the checking. "The manual documents no LFO topology this shape can hold"
 * is evidence *about an absence*, and invariant 5 asks for exactly that — the gap shown honestly
 * instead of an omission a reader has to guess at. The TR-1000's `features.lfo` is the case.
 *
 * ## Why a judgement field is in the list anyway
 *
 * `clock.preferredSource` is a judgement, so the line is not "judgements stay out" — and the
 * difference from `comfortableVoices` is what a page can be asked. Nothing prints "this box is
 * comfortable at eight voices", so a slot there only invites p.14, which says ten. A manual does
 * say what a box is *for*: Metropolix's manual opens by calling it a musical sequencer, and the
 * Tracker Mini's calls it "a perfect fit for the centre piece of a setup". Those two sentences are
 * the whole basis of the two `preferredSource: true` claims in the library. §7.4 asks a person to
 * make the claim; this records what they read when they made it.
 *
 * #80 is the case for the map rather than for the field. Nine boxes were asked and one qualified,
 * so the interesting entries are the eight that did not — and the Tracker Mini's own manifest
 * records **two pages it read and rejected**, p.11's "all in one workstation" (which the sentence
 * scopes to being battery-powered) and p.295 (a keypress procedure). A comment can argue that; a
 * map is what makes the argument countable, and `npm run audit` reports it.
 *
 * The `unknown` state is the half that was missing and is worth more here than the citation. The
 * Model 2400 claimed the field for two commits on a manual proving the desk can generate clock
 * and cannot receive it — a capability, not a job — and when the claim came back out there was
 * nowhere to write down that the manual had been read and did not answer the question. That is
 * finished work, and it read as silence.
 *
 * **The citation still has to be for the right claim.** p.30 proves `clock.canSendClock`; it is
 * not evidence that driving a rig is the box's job, and copying one path's source onto the other
 * is the `comfortableVoices` mistake wearing this field's name. Like `features.*` and for the
 * same reason, the path is accepted whether or not `preferredSource` is declared: omitting it is
 * the common case, and "the manual states what this box can do and never what it is for" is
 * evidence about that omission rather than an empty slot.
 */
/**
 * §2.6/#111. **What audio this box plays, and whether anybody has established it.**
 *
 * Four states, and before this only two were sayable. `sourceAudio.need` (§3/#101) answers
 * "what audio" in prose, which is right for a box whose content is genuinely the reader's and
 * wrong for one that ships a named library — and nothing in the model decided which case a box
 * was in. A recipe on a box nobody here owns therefore asserted *bring your own* on no evidence
 * at all, which is #101's own failure mode one level up: every field that exists resolves, so
 * the hole is invisible. This hole is in **our knowledge**, not in the rig.
 *
 * It gets worse rather than better on its own. The device backlog (#57) is mostly boxes nobody
 * here owns, so unknown is the default state for every device added from here on.
 *
 * ## The three states a manifest can declare
 *
 *  - `enumerable` — the box ships a **named list a document prints**, and a recipe *references*
 *    an entry from it rather than describing what to load, exactly as the TR-1000's `GEN` does:
 *    the options list is the legality claim and carries the page, the selected value is taste
 *    and stays uncited (§3.2). `library` names the list so the guide can point at it once per
 *    device instead of once per part. A recipe on such a box **may not carry `sourceAudio`** —
 *    prose describing audio is the thing referencing replaces, so a box doing both is the state
 *    below wearing this one's name, and `DeviceSchema` refuses the pair.
 *  - `shipped-library` — the box **arrives with factory content and no document enumerates it**.
 *    A page establishes the content exists and says where it lives; no page anywhere prints the
 *    filenames. `library` is what a reader recognises (a directory, a count of packs, a browser
 *    screen), `location` is where they go on the box, and `reason` says why a recipe here still
 *    describes its audio in prose instead of naming an entry.
 *  - `user-supplied` — the box ships nothing usable for these parts, so every recipe's audio is
 *    a file the reader makes or loads. **No device in the library is in this state.** #111
 *    nominated the Tracker Mini for it and the manual says the opposite: p.34 is a drawing of
 *    the card's default structure, annotated with fifty factory packs. Establishing this one is
 *    the expensive direction — it means proving an absence — which is why the guide's most
 *    confident sentence hangs off it and why nothing has earned it yet.
 *
 * ## Why `shipped-library` is not one of the other three
 *
 * It was written as each of them first, and every one of those was wrong in a way that looked
 * careful:
 *
 *  - not `enumerable` — no page names a file, so a recipe cannot reference a list. Saying it
 *    ships one would promise a reader entries they can look up and find nothing.
 *  - not `user-supplied` — a stock unit *has* the content, and telling that owner to go and
 *    source their own sustained tonal source is wrong and unhelpful.
 *  - not `unknown` — the reading finished. The manual answers, and it answers *yes*; what it
 *    declines to do is enumerate. Recording that as unknown tells a reader nothing is
 *    established about content the box demonstrably ships.
 *  - not `cited-against` — that state is a document answering **no** to the claim the field
 *    would make. A manual saying "fifty factory genre-based packs" answers yes and then stops.
 *
 * It is also the more useful answer at the machine: `location` points at where to look **on this
 * box** — a folder, a browser, a screen icon — instead of describing audio in the abstract.
 *
 * ## The fourth state is the absence of this field, and it is not a `kind`
 *
 * `unknown` is deliberately **not** a member of the union. A manifest that has not
 * established the answer has made no claim, and a claim of not-knowing is still a field somebody
 * has to remember to write — which is exactly how the state stayed invisible. Absence is the
 * default, and `contentNotice` below turns it into a sentence a reader sees.
 *
 * Where somebody *did* the work and came back empty, the reason belongs in `capabilityEvidence`
 * at `content` as an `unknown`, `unread` or `cited-against` fact — the same slot and the same
 * three states a reasoned non-claim about the clock uses (§2.6/#120). Each has a bar and they
 * are not interchangeable: `unread` needs a **specific named document** nobody here can open,
 * `unknown` is documents opened and the reading running out, `cited-against` is a document
 * answering no. "Documented somewhere else" names no document and is a reading that stopped.
 * That is the whole reason
 * this waited on #22: doing it first would have meant inventing a second provenance mechanism
 * beside the one #22 is for.
 *
 * **This is not a fifth shared vocabulary** (invariant 3). Nothing in a template names a content
 * kind and nothing joins on one; it travels device → renderer exactly as `unit` and `note` do.
 */
export const CONTENT_FACT = 'content'

export type DeviceContent =
  /** `'the GEN generator list'` — a printed list, referenced by a cited enum in a recipe. */
  | { kind: 'enumerable'; library: string }
  /** Factory content a reader can browse but no document lists — the whole sampling library. */
  | {
      kind: 'shipped-library'
      /** What a reader recognises it as: a directory, a count of packs, a browser screen. */
      library: string
      /** Where they go on the box to find it — a path, a screen, a card. */
      location: string
      /** Why a recipe still describes its audio rather than naming an entry from this. */
      reason: string
    }
  /** No factory content usable for a part; every recipe's audio is the reader's own file. */
  | { kind: 'user-supplied' }

export const DeviceContentSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('enumerable'),
    library: z.string().min(1, 'an enumerable content library needs a name a reader can look up'),
  }),
  z.strictObject({
    kind: z.literal('shipped-library'),
    library: z.string().min(1, 'a shipped library needs a name a reader recognises on the box'),
    location: z.string().min(1, 'a shipped library needs the place a reader goes to find it'),
    // Required, and the point of the state: a reader is being handed prose instead of a named
    // entry, and this is the sentence saying that is the manual's limit and not an omission here.
    reason: z
      .string()
      .min(1, 'a shipped library needs a reason no recipe can reference an enumerated entry'),
  }),
  z.strictObject({ kind: z.literal('user-supplied') }),
])


// ---------------------------------------------------------------------------
// §2.6/#142 How a box expresses note duration
// ---------------------------------------------------------------------------

/**
 * §2.6/#142. **How this box says how long a note lasts** — the fact the Hook phase had no way
 * to ask for, and the absence three separate defects grew out of.
 *
 * ## Why the phase needed a device fact and not a format
 *
 * Every other phase in §8 is device-specific by design. Sound design cites a page and gives a
 * value on the actual box; step programming names the track; the rig phase names the sockets on
 * the reader's own panels. The Hook phase printed `step · len · degree · MIDI` and handed the
 * device-specific half over as homework, because `hookLines` consulted exactly two things about
 * the carrying part — `recipe.realisation` and whether it was stacked — and **both are
 * properties of the recipe**. It asked nothing about the device, and it could not: nothing on
 * `Device` said how a note ends.
 *
 * #142 reported that absence three times over, once per symptom:
 *
 *  - `len 128` collided with the Tracker Mini's cited `LENGTH 640 ms` in phase 6, for the same
 *    part — because nothing knew the box already had a parameter by that name.
 *  - `len` described a field the Tracker Mini does not have — because nothing knew how that box
 *    ends a note.
 *  - `len 128` was eight bars printed as arithmetic — because nothing knew the reader was
 *    entering steps into a tracker rather than drawing a piano roll.
 *
 * ## Device-level, not per voice
 *
 * How a note ends is a property of the *pattern editor*, and every box in the library has one of
 * those. The Tracker Mini's two pools are two kinds of track in one tracker; the TR-8S's eleven
 * voices are eleven triggers in one step sequencer. A per-voice override is the right shape the
 * day a box genuinely holds two answers at once, and no manifest here does — the escape hatch is
 * a keyed fact family (`jackFact`'s shape), not a fifth vocabulary.
 *
 * **This is not shared template vocabulary** (invariant 3). It travels device → renderer exactly
 * as `unit`, `note` and `content` do, and no template names a note-duration kind or joins on one.
 *
 * ## The states
 *
 *  - **`per-note-value`** — the box carries a length on each note. `control` is what sets it,
 *    named the way the box names it, so the guide can point at it instead of describing it: a
 *    field on a screen (`LEN`), a knob turned while a step is selected (`GATE LENGTH`), or a
 *    gesture on a grid (the note's extent). A reader gets a duration on every note *and* where it
 *    goes.
 *  - **`tied-steps`** — a note is one step long and nothing sets a length; a **tie** joins it to
 *    the next step, and stacking ties is how anything longer is entered. `control` is what the
 *    tie is called. This is the whole Moog sequencer family and it is not `per-note-value` in
 *    disguise: there is no value, only a count of steps you join, and a reader told to "set the
 *    length" on a Grandmother would look for a control that does not exist.
 *  - **`until-next`** — there is no length field. A note runs until the next note on that voice,
 *    or until an explicit note-off entered in the pattern; `noteOff` is what that value is called.
 *    Durations are not printed for these boxes, because a printed duration is an instruction to
 *    enter something, and there is nothing to enter. What is printed instead is where the
 *    note-offs go, which is the same fact turned into the reader's own gesture.
 *  - **`gate`** — duration is a gate, and its length comes from somewhere that is not the
 *    pattern: a knob, a held key, a voltage on a cable. `source` names it. The duration still
 *    prints — how long the note should last is a real instruction on these boxes — but it prints
 *    beside a sentence saying no step holds it.
 *  - **`trigger`** — a step fires the sound and the sound's own decay is its length. Nothing to
 *    set, so nothing is printed. `reason` says what does decide it, because "there is no length"
 *    is a claim a reader will want a word of support for while holding the box.
 *
 * ## The fifth state is the absence of this field
 *
 * Exactly as `content` does it (§2.6/#111), and for the same reason: a claim of not-knowing is
 * still a field somebody has to remember to write. Absence is the default, `noteDurationNotice`
 * turns it into a sentence a reader sees, and the *reason* lives in `capabilityEvidence` at
 * `noteDuration` as one of #120's three reasoned non-claims.
 */
export const NOTE_DURATION_FACT = 'noteDuration'

export type NoteDuration =
  /** A length carried per note — `'LEN'`, `'GATE LENGTH'`, the note's extent on a grid. */
  | {
      kind: 'per-note-value'
      /** What sets it, named the way the box names it. Not a description of what it does. */
      control: string
      /**
       * What it is measured in, **only where the manual states it**. Optional on purpose: the
       * Crave's quick-start names the knob and ranges nothing, and inventing a scale to fill this
       * would be the invented claim §3.1 exists to refuse. Absent, the guide names the control
       * and stops.
       */
      unit?: string
    }
  /** One step per note, joined by ties — the Moog sequencers. */
  | {
      kind: 'tied-steps'
      /** What the tie is called on this box, exactly as printed — `'TIE'`. */
      control: string
    }
  /** No length field: the next note ends this one, or an explicit note-off does. */
  | {
      kind: 'until-next'
      /** What the note-off value is called on this box, exactly as printed — `'OFF'`. */
      noteOff: string
    }
  /** Duration is a gate whose length is set somewhere other than the pattern. */
  | {
      kind: 'gate'
      /** What holds the gate — a knob, a key, a cable. Named as the reader would name it. */
      source: string
    }
  /** A step is a trigger; the sound's own decay is its length. */
  | {
      kind: 'trigger'
      /** What decides how long it sounds instead, since nothing the reader enters does. */
      reason: string
    }

export const NoteDurationSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('per-note-value'),
    control: z.string().min(1, 'a per-note length needs the control the box names'),
    unit: z.string().min(1, 'a stated unit is a claim; omit it rather than writing none').optional(),
  }),
  z.strictObject({
    kind: z.literal('tied-steps'),
    control: z.string().min(1, 'a tied-steps box needs the name of its tie'),
  }),
  z.strictObject({
    kind: z.literal('until-next'),
    noteOff: z.string().min(1, 'an until-next box needs the name of its note-off value'),
  }),
  z.strictObject({
    kind: z.literal('gate'),
    source: z.string().min(1, 'a gate needs the thing that holds it named'),
  }),
  z.strictObject({
    kind: z.literal('trigger'),
    reason: z.string().min(1, 'a trigger needs what decides its length instead'),
  }),
])

/**
 * §8/#65. **Whether the pattern phase 5 prints can be entered on this box at all.**
 *
 * Phase 5 is called *Step programming* and draws a grid for every part. That is right for a
 * TR-1000 and a Deluge and wrong for a box with no sequencer, where the notes arrive from
 * somewhere else entirely — the reader is handed a grid with nowhere to put it.
 *
 * **Only the negative case is declarable, and that is deliberate.** A box that sequences itself
 * needs no field; the grid is already the right instruction. This says the opposite, and it is a
 * positive claim about the instrument, so it carries a citation like every other capability fact.
 *
 * **`features.perStep` is a different claim and must not be read as this one.** Its absence means
 * no per-step lanes, which a box with a sequencer can also be true of. Reading one as the other
 * is the failure `CLAUDE.md` records for the TR-8S's INST table and the minilogue xd's SHAPE
 * knob, wearing a third field's name.
 *
 * `reason` is what the manual established, in the author's words, and the renderers print it.
 */
export const PATTERN_ENTRY_FACT = 'patternEntry'

export type PatternEntry = { kind: 'external'; reason: string }

export const PatternEntrySchema = z.strictObject({
  kind: z.literal('external'),
  reason: z.string().min(1, 'say what the manual established about how the box is played'),
})

/**
 * §7.4/#79. **A box that takes transport from a computer rather than from a clock wire.**
 *
 * The Model 2400 declares `canReceiveClock: false`, and that is right: its MIDI Implementation
 * Chart recognises no clock, no song position and no quarter frame. But it emulates HUI and
 * Mackie Control over USB, so a DAW drives its transport — play, stop, locate — and telling a
 * reader it "runs free" is wrong in the one workflow the box is built for.
 *
 * **This does not make it a clock follower and must not be read as one.** `canReceiveClock` stays
 * false, it never becomes a `follower`, and no cable is drawn. What it changes is a sentence: the
 * guide says the box runs free *unless a computer is driving it*, which is the honest form of a
 * claim that depends on a workflow the guide cannot see.
 *
 * The DAW itself stays unexpressed — a participant with no panel, no assignables and no span is
 * the feature #79 defers, and this is deliberately not it.
 */
export const DAW_TRANSPORT_FACT = 'dawTransport'

export type DawTransport = { protocol: string }

export const DawTransportSchema = z.strictObject({
  protocol: z.string().min(1, 'name the protocol the manual names'),
})

/**
 * §3.1/#324. **A panel whose continuous controls cannot be set by looking at them.**
 *
 * Some boxes print a scale beside every control and some print none. Where none is printed, a
 * parameter value is only reachable exactly over MIDI, and by hand the reader is listening rather
 * than reading — which is a real thing to tell somebody standing at the machine, and the honest
 * form of invariant 5: state the gap rather than invent a knob position to fill it.
 *
 * **It is one fact about one manual, and it belongs once per device.** The Muse carried it as a
 * sentence appended to every parameter its CC helper built — 76 resolved parameters carried it on
 * the rig #324 reported, 25 words each, on a page §8 says is read at the machine on a phone (#21).
 * The placement was wrong; so, in two ways, was the scope of the claim (#325, and see `mapped`).
 *
 * **Only the negative case is declarable**, exactly as at `patternEntry`. A box whose panel prints
 * real scales needs no field; the value beside the control is already the instruction. This says
 * the opposite, so it carries a citation like every other capability fact.
 *
 * **`mapped` is the part that keeps the claim from over-reaching.** A panel is rarely all one
 * kind: the Muse's two ENVELOPE banks *are* scaled — five printed lines, and p.19 reads the second
 * from the bottom as 25% — while its knobs and its other faders are not (#325). A device with such
 * an exception names it here, and both renderers print it, because a notice that quietly covered
 * the scaled controls too would be the same false negative claim #325 removed, moved up a level.
 *
 * **The exception carries its own page, and it is a `Cite` rather than prose.** It is the one
 * positive claim in this declaration — *a page maps these positions* — and a positive claim
 * about a document is checkable by anyone holding it, so it is cited the way §3.2 cites every
 * other one. Left as free text the page number would be a string inside a sentence, which cannot
 * be audited, cannot be grouped with the device's other citations, and drifts out of the reader's
 * view the first time somebody rewords the sentence around it.
 *
 * ## The evidence at this fact is `unknown`, and a page there would be the wrong claim
 *
 * The declaration's own half is an **absence**: the manual was read and it does not pair a mark
 * with a value. No page says that, and no page ever could — a citation names a document that
 * *asserts* something, and the assertion here is that nothing asserts it. §2.6/#120's three
 * reasoned non-claims exist for exactly this, and this is the middle one: `unread` needs a named
 * document nobody can open, `cited-against` needs a document answering no, and `unknown` is the
 * documents opened and the reading running out. So `DeviceSchema` requires an `unknown` finding
 * here and **refuses a citation**, which is the same discipline `CLAUDE.md` states as *a cited
 * range can still be the wrong range* — a page beside a claim it does not make reads as evidence
 * and is not.
 *
 * The pages a reader would want are not lost by that: they are what the author *read*, so they
 * belong in the `reason`, which both renderers print under the notice. What changes is the word
 * over them. It says undocumented rather than manual, which is true.
 *
 * The three prose fields are the author's words about their own panel, as `reason` and `location`
 * are elsewhere. The renderers own the sentence around them (#33) and neither owns the facts.
 */
export const CONTROL_POSITION_FACT = 'controlPositions'

/** The one positive claim here: controls a page *does* map, and the page that maps them. */
export type MappedControls = { controls: string; cite: Cite }

export type ControlPositions = {
  kind: 'unmapped'
  /** The controls this is true of: `'The knobs, and the MIXER and WAVE MIX faders'`. */
  controls: string
  /** What the panel *does* draw beside them, which is not a scale: `'unnumbered ticks'`. */
  markings: string
  /** The addressing that is exact, and the only one: `'MIDI CC'`. */
  exact: string
  /** Controls this explicitly excludes, because a page does map their position. */
  mapped?: MappedControls
}

export const MappedControlsSchema = z.strictObject({
  controls: z.string().min(1, 'name the controls the page maps, in the panel\'s own words'),
  cite: CiteSchema,
})

export const ControlPositionsSchema = z.strictObject({
  kind: z.literal('unmapped'),
  controls: z.string().min(1, 'name the controls this is true of, in the panel\'s own words'),
  markings: z.string().min(1, 'say what the panel does print beside them, since it prints something'),
  exact: z.string().min(1, 'name the addressing that is exact'),
  mapped: MappedControlsSchema.optional(),
})

/**
 * §4.1/#571. **Where this box puts middle C**, read off its manual and cited like every other
 * capability fact.
 *
 * Every note this site prints is scientific pitch with middle C at C4 (§4.1). Boxes disagree
 * three ways — the Deluge and the Cascadia call MIDI 60 `C3`, the Elektrons and the Hapax call
 * it `C5`, Roland agrees — and until #571 no device declared which, so `A#4` on a page read as
 * `A#5` on one screen and `A#3` on another with nothing in between saying so. The guide's note
 * convention warned in general terms; this is the fact the warning was standing in for.
 *
 * ## Two declarable kinds
 *
 *  - **`fixed`** — the box calls MIDI 60 `C<octave>` and nothing on it changes that. `octave` is
 *    the number after the C, so the Deluge is `3`, the Digitakt II is `5` and a Roland is `4`. A
 *    `fixed` at 4 is worth declaring: it is a finished reading that agrees, it counts in the
 *    audit, and the guide prints nothing for it because there is nothing to translate.
 *  - **`setting`** — the reader chooses. Both Polyend trackers print *"Sets middle C as C-3, C-4,
 *    C-5, C-6"*, so a `fixed` octave on either would be a false claim of exactly the kind
 *    `CLAUDE.md` describes as a cited range read off the wrong printed scale. `control` is the
 *    setting's path as the box names it, and each option carries the **label the menu prints**
 *    beside the octave it means — `C-4` is what a Polyend reader has to find, and `C4` is what
 *    the check below has to compare. Options are as printed, in the order printed, and nothing
 *    here names a default: the Mini's p.298 shows `C-5` in a suggested setup and calls it
 *    nothing, and a default no page states is invented.
 *
 * ## The third state is the absence of the field
 *
 * Exactly as `content` and `noteDuration` do it, and for the same reason: absence is the
 * default, and the *reason* somebody came back empty lives in `capabilityEvidence` at `middleC`
 * as one of #120's three reasoned non-claims. Most of the 46 manuals are expected to be silent,
 * and `unknown` with the pages read is the honest and finished result there. The guide prints
 * nothing for an unsettled box — a sentence saying *we do not know where this box puts middle C*
 * on thirty-six of forty-six device blocks is the note convention's caveat multiplied, not
 * improved — and the device page carries the reason, where a reader at a desk can ask.
 *
 * ## What it checks, and why it is not the note-naming field §4.1 refuses
 *
 * §4.1 declines a per-device *transformation* of the template's notes, because that is device
 * knowledge leaking toward the template (invariant 3). This is not that. No template reads it,
 * no resolved note is respelled by it, and the guide prints one sentence per device block saying
 * how to read the page against the screen. What it does reach is `TriggerNote`: a voice's
 * `note` and `midi` are two spellings of one fact under the box's own mapping, and where the
 * mapping is declared, `DeviceSchema` checks that the pair implies it. A `C5` beside `60` on a
 * box declared `fixed` at 3 is two citations disagreeing in one folder, and before #571 it was
 * silent.
 */
export const MIDDLE_C_FACT = 'middleC'

/** The octave number scientific pitch notation gives MIDI 60 — what every printed note assumes. */
export const PRINTED_MIDDLE_C = 4

/** One entry of a middle-C setting: what the menu prints, and the octave it puts MIDI 60 in. */
export type MiddleCOption = {
  /** Exactly as the box's menu prints it: `'C-4'` on a Polyend. */
  label: string
  /** The octave number that choice gives MIDI 60. */
  octave: number
}

export type MiddleC =
  /** The box calls MIDI 60 `C<octave>`, and nothing on it changes that. */
  | { kind: 'fixed'; octave: number }
  /** The reader chooses, at `control`, from `options`. */
  | { kind: 'setting'; control: string; options: MiddleCOption[] }

/**
 * MIDI 60 as C3, C4 or C5 covers every convention a maker has shipped; the bound is wider than
 * that so a manifest stating what a manual says is never refused for it, and narrow enough that
 * a MIDI number written where an octave was meant fails.
 */
const MiddleCOctaveSchema = z.int().min(0).max(8)

export const MiddleCOptionSchema = z.strictObject({
  label: z.string().min(1, 'an option carries the label the menu prints'),
  octave: MiddleCOctaveSchema,
})

export const MiddleCSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('fixed'), octave: MiddleCOctaveSchema }),
  z
    .strictObject({
      kind: z.literal('setting'),
      control: z.string().min(1, 'name the setting as the box names it'),
      options: z.array(MiddleCOptionSchema).min(2, 'a setting offers a choice, so at least two'),
    })
    .superRefine((setting, ctx) => {
      const octaves = new Set<number>()
      const labels = new Set<string>()
      setting.options.forEach((option, i) => {
        if (octaves.has(option.octave)) {
          ctx.addIssue({
            code: 'custom',
            message: `two options put MIDI 60 in octave ${option.octave}; a menu offers each once`,
            path: ['options', i, 'octave'],
          })
        }
        if (labels.has(option.label)) {
          ctx.addIssue({
            code: 'custom',
            message: `two options are labelled '${option.label}'; a menu prints each once`,
            path: ['options', i, 'label'],
          })
        }
        octaves.add(option.octave)
        labels.add(option.label)
      })
    }),
])

/**
 * A note name as a `TriggerNote` spells it — letter, one accidental, octave — read into the
 * pitch class and octave the check needs. `undefined` for anything else, so a spelling this
 * cannot read is refused loudly rather than checked wrongly: `C 5` with the Elektron's space
 * would parse as nothing, and an author writes `C5`.
 *
 * **`pitchClass` is the letter's plus the accidental, unwrapped**: `Cb4` is `-1` in octave 4
 * and `B#3` is `12` in octave 3, because the octave number belongs to the letter. Wrapping it
 * would put `Cb4` a semitone under C5 rather than under C4, and the octave the check implies
 * would be off by one on exactly the two spellings that sit on the boundary.
 *
 * Local rather than borrowed from `harmony.ts`, which imports the resolver, which imports this.
 */
const TRIGGER_NOTE_NAME = /^([A-G])(#|b)?(-?\d+)$/
const LETTER_PITCH_CLASS: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
}

export function parseTriggerNoteName(
  note: string,
): { pitchClass: number; octave: number } | undefined {
  const match = TRIGGER_NOTE_NAME.exec(note)
  if (match === null) return undefined
  const [, letter, accidental, octave] = match as unknown as [
    string,
    string,
    string | undefined,
    string,
  ]
  const shift = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0
  return { pitchClass: (LETTER_PITCH_CLASS[letter] as number) + shift, octave: Number(octave) }
}

/**
 * §4.1/#571. **The octave a box must be calling MIDI 60, for this note name to send this MIDI
 * number.** `C5` beside `60` implies 5; `B4` beside `59` implies 5 too, since B4 is the semitone
 * under C5 on any box, and `Cb4` beside `59` implies 4, since it is the semitone under C4.
 * `undefined` where the name cannot be read or the two disagree on pitch class, which is a
 * different mistake from an octave and is reported as one.
 */
export function middleCImpliedBy(note: TriggerNote): number | undefined {
  const parsed = parseTriggerNoteName(note.note)
  if (parsed === undefined) return undefined
  const semitones = note.midi - 60 - parsed.pitchClass
  if (semitones % 12 !== 0) return undefined
  return parsed.octave - semitones / 12
}

/**
 * §4.1/#571. **What a guide should say about this box's note names, once, above its parts** — or
 * nothing, which is the ordinary case and the deliberate one.
 *
 * Nothing for a box that declares nothing, nothing for one whose reading is unsettled, and
 * nothing for one that calls MIDI 60 `C4`, because a page that already reads the same as the
 * screen has nothing to translate. What is left is the two states a reader has to act on: a box
 * that is fixed an octave away, and a box that offers the choice. The decision lives here and
 * the sentences live in each renderer, the arrangement `contentNotice` and `controlPositionNotice`
 * already sit in (#33).
 */
export type MiddleCNotice =
  | { state: 'fixed'; octave: number; evidence: Cite }
  | { state: 'setting'; control: string; options: readonly MiddleCOption[]; evidence: Cite }

export function middleCNotice(device: Device | undefined): MiddleCNotice | undefined {
  if (device === undefined) return undefined
  const declared = device.middleC
  if (declared === undefined) return undefined
  const evidence = evidenceFor(device, MIDDLE_C_FACT)
  if (evidence === undefined || !isCite(evidence)) return undefined
  if (declared.kind === 'fixed') {
    if (declared.octave === PRINTED_MIDDLE_C) return undefined
    return { state: 'fixed', octave: declared.octave, evidence }
  }
  return { state: 'setting', control: declared.control, options: declared.options, evidence }
}

/**
 * §2.6/§4.1/#659. **What a box's keyboard reaches**, as two claims that are read off two
 * different things and are kept apart because of it.
 *
 * ## The defect this answers
 *
 * No device said how many keys it had, so `TRIPLET 5THS` was authored spanning MIDI 41 to 76 on
 * a 37-key box and nothing in the model noticed; the operator did, by playing it. The question
 * *can this box play that note* had nowhere to be asked, because a device declared voices, roles
 * and polyphony, and every check was about how many notes at once. None was about which notes.
 *
 * ## Reach is not keys, and the manual proves it in two directions
 *
 * The Subsequent 37's p.14 says the KB OCTAVE buttons *"extend the Subsequent 37's keyboard from
 * its normal three-octave range to a full seven octaves"*, one press an octave and two presses two,
 * each way, and, under QUICK KEYBOARD TRANSPOSE on the same page, that holding both and playing
 * a key sets KB TRNSPOSE anywhere from -12 to +12 half-steps, stored with the preset. So the
 * board is a window of `keys` semitones wide and the two controls *move* it without widening it;
 * what a player can reach by hand is the union of every placement, and a figure fits if its span
 * is inside the window and some placement holds both ends. #659's first reading missed the
 * second control and concluded a window had to open on a C; it does not, and the arithmetic in
 * `keyboardPlacement` is what settles that rather than a comment.
 *
 * This says nothing about what arrives over MIDI: the same box's oscillators track notes 18 to
 * 116 (p.61), which is a fact about the oscillator and not the keyboard, and reading it as the
 * reach would be a cited range read off the wrong scale (`CLAUDE.md`).
 *
 * ## Two paths, because the two halves are read off different things
 *
 * `keys` and `lowestMidi` are the board: how many keys are cast into the chassis and which MIDI
 * note the lowest one sends with nothing lit and KB TRNSPOSE at 0. `shift` is how far the two
 * controls move the window. On the Subsequent 37 the shift is p.14 word for word and the board
 * is a derivation across three pages (its manifest carries the steps); on another box the board
 * may be a spec-sheet line and the shift a unit reading, and `kind` is one discriminator. So the
 * board is cited at `keyboardReach` and the shift at `keyboardReach.shift`, both required when
 * the field is declared and both refused when it is not, and each says what it rests on.
 *
 * ## The third state is the absence of the field
 *
 * As at `middleC` (#571): absent means nobody here has established it, and the reason lives in
 * `capabilityEvidence` at `keyboardReach` as one of #120's reasoned non-claims. A key count is
 * not a reach: the Muse's specifications give a 61-key Fatar keybed and no page says which note
 * its lowest key plays, so it is `unknown` with the pages read, and nothing is inferred from 61.
 *
 * ## Where it is checked, and where it is not
 *
 * A keyboard binds hands and not MIDI. A preset figure is played at the instrument it is named
 * for, by hand, so `presetSession` (`lib/studio/preset-session.ts`) throws for one the keyboard
 * cannot reach, the way it already throws for one with no voice. A riff resolved onto whatever
 * rig a reader ticked is not checked: the page cannot know whether the part will be fingered or
 * sequenced, and the same box's oscillators track 18 to 116 over MIDI. A guide's recipes state
 * values rather than pitches and are not checked either. `keyboardPlacement` is the one
 * predicate, so a surface that later needs the question asks it rather than re-deriving it.
 */
export const KEYBOARD_REACH_FACT = 'keyboardReach'

/** The path the shift half is cited at: what moves the window, off the page that says so. */
export const KEYBOARD_SHIFT_FACT = 'keyboardReach.shift'

/** How far a control moves the window each way, in its own unit. Zero where the box has no such control. */
export type KeyboardShift = { down: number; up: number }

export type KeyboardReach = {
  /** Physical keys on the board. */
  keys: number
  /** The MIDI note the lowest key sends at the standard octave with no transpose in force. */
  lowestMidi: number
  /** What moves the window: whole octaves on the octave buttons, semitones on a transpose. */
  shift: {
    octaves: KeyboardShift
    semitones: KeyboardShift
  }
}

/**
 * MIDI is 0 to 127, and a shift wide enough to leave it is a MIDI number written where a count
 * was meant. Ten octaves each way is wider than any box and narrower than a note number.
 */
const KeyboardShiftSchema = z.strictObject({
  down: z.int().min(0).max(120),
  up: z.int().min(0).max(120),
})

export const KeyboardReachSchema = z
  .strictObject({
    keys: z.int().min(1, 'a keyboard has at least one key').max(128),
    lowestMidi: z.int().min(0).max(127),
    shift: z.strictObject({
      octaves: z.strictObject({ down: z.int().min(0).max(10), up: z.int().min(0).max(10) }),
      semitones: KeyboardShiftSchema,
    }),
  })
  .superRefine((reach, ctx) => {
    const top = reach.lowestMidi + reach.keys - 1
    if (top > 127) {
      ctx.addIssue({
        code: 'custom',
        message: `${reach.keys} keys from MIDI ${reach.lowestMidi} reach ${top}, past the top of MIDI; one of the two is wrong`,
        path: ['keys'],
      })
    }
  })

/** The notes the board sends with nothing lit and no transpose in force, both ends inclusive. */
export function keyboardWindow(reach: KeyboardReach): { lo: number; hi: number } {
  return { lo: reach.lowestMidi, hi: reach.lowestMidi + reach.keys - 1 }
}

/**
 * Every note some key can send at some setting, clipped to MIDI. Wider than the window by the
 * shift each way, and the reason a 37-key box reaches 109 notes.
 */
export function keyboardReachRange(reach: KeyboardReach): { lo: number; hi: number } {
  const window = keyboardWindow(reach)
  const down = 12 * reach.shift.octaves.down + reach.shift.semitones.down
  const up = 12 * reach.shift.octaves.up + reach.shift.semitones.up
  return { lo: Math.max(0, window.lo - down), hi: Math.min(127, window.hi + up) }
}

/**
 * §4.1/#659. **One setting that puts both ends of a figure on the board**, or nothing if none
 * does. `octaves` is what the octave buttons are set to and `semitones` what the transpose is.
 *
 * A figure fits when its span is inside the window *and* some placement holds both ends, and the
 * two fail differently: a span wider than the board fits nowhere however it is moved, and a span
 * inside it can still sit where no placement reaches. The second was #659's mistake in reverse:
 * it read the window as opening only on a C, and MIDI 41 to 76 does fit, at 40-76 or 41-77.
 *
 * Deterministic and preferring the least moved: no transpose before any, then the fewest
 * semitones, then the fewest octave presses. A transpose is stored with the preset and set by a
 * two-handed gesture, where an octave is one button, so a figure that fits on the buttons alone
 * is placed on them alone. Down is tried before up at each distance, and for a window that is
 * one contiguous run that never decides anything, since if both neighbours hold a span so does
 * the placement between them. It is an order, not a preference.
 */
export function keyboardPlacement(
  reach: KeyboardReach,
  lo: number,
  hi: number,
): { octaves: number; semitones: number } | undefined {
  if (hi < lo || hi - lo > reach.keys - 1) return undefined
  const { octaves, semitones } = reach.shift
  const semitoneSteps = outward(semitones.down, semitones.up)
  const octaveSteps = outward(octaves.down, octaves.up)
  for (const t of semitoneSteps) {
    for (const o of octaveSteps) {
      const bottom = reach.lowestMidi + 12 * o + t
      if (bottom <= lo && bottom + reach.keys - 1 >= hi) return { octaves: o, semitones: t }
    }
  }
  return undefined
}

/** 0, -1, +1, -2, +2 … out to each bound: the settings in the order a player would try them. */
function outward(down: number, up: number): number[] {
  const steps = [0]
  for (let n = 1; n <= Math.max(down, up); n++) {
    if (n <= down) steps.push(-n)
    if (n <= up) steps.push(n)
  }
  return steps
}

/**
 * §2.6/§8/#653. **How a box carrying more than one part is addressed**, and only then.
 *
 * The Muse expands to two assignables, and the resolver puts two parts on it in 76 of 104
 * resolves across the shipped directions. The voice half of that was modelled at #424:
 * `TIMBRE A VOICE COUNT` reads the allocation and prints `4`. The routing half was absent. Two
 * parts on one keyboard, and nothing said whether one pair of hands reaches them by splitting
 * the keyboard or a sequencer reaches them on two MIDI channels — which on that box are two
 * mutually exclusive setups (p.110: *"In MULTI MODE the STACK and SPLIT buttons in VOICE
 * CONTROL are ignored"*), and only one of them is playable by hand.
 *
 * ## An instruction, not a parameter, and the boundary `valueFrom` drew is why
 *
 * `MULTI MODE` and `SPLIT` are enums whose correct option depends on the allocation, which is
 * precisely the mapping from a count onto an authored option set `PARAM_VALUE_SOURCES` declined
 * (`lib/core/params.ts`). The decline still stands, and this is the caller it anticipated,
 * answered the other way: the routing is a **setup step** a reader does once for the box, not a
 * control whose value a recipe states. Widening `valueFrom` to enums would have put the mode on
 * every recipe as a per-recipe fact about a box-wide state and needed a mapping table nothing
 * else wants. So it is a device-level declaration, rendered once per device block beside
 * `content`, `controlPositions` and `middleC`, and rendered **only where the box carries more
 * than one part**. A box carrying one part says nothing new, because its printed default is
 * already right and an instruction there is noise (§8).
 *
 * ## Two routes, and the guide cannot know which
 *
 * The guide knows the parts but not what plays them. A player at the keyboard needs the split;
 * a sequencer needs the channels; the same allocation is right under both. So a device authors
 * **both routes with their condition**, in its own control names, and the reader takes the line
 * that matches what they are doing. Either may be omitted where the box has no such route — a
 * module with no keyboard has no `played`, a box with one MIDI channel has no `sequenced` — and
 * at least one is required, because a declaration with neither says nothing.
 *
 * **Plain text.** Each route is printed verbatim by two renderers that share no code path
 * (#33), and one of them is React text where a backtick is a backtick. No markup, no trailing
 * full stop: the renderer labels and punctuates.
 *
 * **Refused on a box that expands to one assignable.** Such a box never carries two parts, so
 * the instruction could never print, and a declaration nothing can render is a sentence nobody
 * will ever check.
 *
 * ## The third state is the absence of the field
 *
 * As at `content`, `noteDuration` and `middleC`: absence is the default, and most multi-voice
 * boxes are expected to stay absent. A drum machine's eight voices or a tracker's eight tracks
 * are addressed by the track the reader is standing on, and there is nothing to say. The field
 * is for the box where two parts share one keyboard and one MIDI input and the reader has to
 * put the box in a mode before either part answers. A reasoned non-claim lives in
 * `capabilityEvidence` at `partAddressing`, and a citation there with no declaration is
 * refused, as it is at `middleC`.
 */
export const PART_ADDRESSING_FACT = 'partAddressing'

export type PartAddressing = {
  /** How one player reaches every part from the box's own keyboard. Omitted where it has none. */
  played?: string
  /** How a sequencer reaches each part over MIDI. Omitted where the box offers no such route. */
  sequenced?: string
}

/**
 * One plain sentence without its full stop, for the device-level instructions two renderers print
 * verbatim. The renderer adds the label and the stop, so an authored one would print twice;
 * markup would print literally in the web guide. `noun` names the field in the refusal and
 * `says` what it owes, so `partAddressing` and `patternPlayback` share the rules and not the words.
 */
function plainInstruction(noun: string, says: string) {
  return z
    .string()
    .min(1, `${noun} says ${says}, or is omitted`)
    .refine((text) => !/[.!?]$/.test(text), {
      message: `${noun} ends without a full stop; the renderer punctuates it`,
    })
    .refine((text) => !/[`*_]/.test(text), {
      message: `${noun} is plain text; the web guide prints markup literally`,
    })
}

const PartAddressingRouteSchema = plainInstruction('a route', 'how the parts are reached')

export const PartAddressingSchema = z
  .strictObject({
    played: PartAddressingRouteSchema.optional(),
    sequenced: PartAddressingRouteSchema.optional(),
  })
  .refine((a) => a.played !== undefined || a.sequenced !== undefined, {
    message: 'partAddressing names at least one route; a declaration with neither says nothing',
  })

/** How many parts this box can carry at once — every assignable it expands to (§2.2). */
export function assignableCount(device: Pick<Device, 'voices'>): number {
  let total = 0
  for (const voice of device.voices) total += voice.kind === 'pool' ? voice.count : 1
  return total
}

/**
 * §2.6/§8/#653. **What a guide should say about reaching this box's parts, once, above them** —
 * or nothing, which is the ordinary case and the deliberate one.
 *
 * Nothing for a box that declares nothing, nothing for one whose evidence is not a citation, and
 * nothing for a box carrying one part, where the default is already right. `parts` is how many
 * the allocation put on the box, which is the renderer's to count: the notice is a fact about
 * the guide's allocation as much as about the device, and the device alone cannot answer it.
 * The decision lives here and the sentences live in each renderer, the arrangement `contentNotice`,
 * `controlPositionNotice` and `middleCNotice` already sit in (#33).
 */
export type PartAddressingNotice = {
  parts: number
  played?: string
  sequenced?: string
  evidence: Cite
}

export function partAddressingNotice(
  device: Device | undefined,
  parts: number,
): PartAddressingNotice | undefined {
  if (device === undefined) return undefined
  const declared = device.partAddressing
  if (declared === undefined) return undefined
  if (parts < 2) return undefined
  const evidence = evidenceFor(device, PART_ADDRESSING_FACT)
  if (evidence === undefined || !isCite(evidence)) return undefined
  return {
    parts,
    ...(declared.played === undefined ? {} : { played: declared.played }),
    ...(declared.sequenced === undefined ? {} : { sequenced: declared.sequenced }),
    evidence,
  }
}

/**
 * §2.6/§8. **How to start the pattern a reader has just entered on this box.**
 *
 * Phase 5 says what to program and stopped one step short of sound. On a Subsequent 37 whose
 * steps were entered correctly nothing plays until several controls agree, and none of them is a
 * step or a parameter of the part, so no recipe had a place to say it.
 *
 * **Two fields because starting is two different acts.** `synced` is how the pattern starts when
 * the box syncs to a clock source; `free` is how when it runs on its own clock. Unlike
 * `partAddressing`, whose two routes print together because the guide cannot know what plays the
 * parts, the clock plan (§7.4) already knows which of these a reader is in. So they are kept
 * apart here for one to be chosen, and a box that documents one of them declares that one alone:
 * the missing field is a gap, never a reason to offer the other (invariant 5).
 *
 * **`synced` is one sentence, or one per transport.** One sentence where starting is the same act
 * whatever the clock arrives over, as on the Subsequent 37. A map where it is not: a box may start
 * itself on a MIDI start message and need its own PLAY pressed when pulses drive it. The map is
 * keyed by the transport names `clock.sourceSetup` uses, never by index, and every key is a
 * transport this box can receive clock over, since no other could ever be the one in use. A
 * transport with no entry prints nothing; another transport's line is the wrong instruction.
 *
 * One citation covers the declaration, sentence or map. `free` and every entry answer one
 * question off one reading, so the source string names all the pages.
 *
 * In the box's own control names, as plain text with no full stop, for `partAddressing`'s reason:
 * two renderers that share no code path print it verbatim (#33).
 *
 * **Refused beside `patternEntry: external`.** That declaration says the box holds no pattern, so
 * instructions for starting one contradict it and could never print.
 *
 * Absence is the ordinary third state, as at `middleC`. A reasoned non-claim lives in
 * `capabilityEvidence` at `patternPlayback`, and a citation there with no declaration is refused.
 */
export const PATTERN_PLAYBACK_FACT = 'patternPlayback'

export type PatternPlayback = {
  /**
   * How the box's own pattern starts when it syncs to a clock source: one sentence, or one per
   * transport the clock can arrive over. Omitted if not documented.
   */
  synced?: string | Record<ClockTransport, string>
  /** How it starts when the box runs on its own clock. Omitted if not documented. */
  free?: string
}

const PatternPlaybackStartSchema = plainInstruction('a playback line', 'how the pattern starts')

export const PatternPlaybackSchema = z
  .strictObject({
    synced: z
      .union([
        PatternPlaybackStartSchema,
        z
          .record(ClockTransportSchema, PatternPlaybackStartSchema)
          .refine((m) => Object.keys(m).length > 0, {
            message: 'synced names at least one transport, or is omitted',
          }),
      ])
      .optional(),
    free: PatternPlaybackStartSchema.optional(),
  })
  .refine((p) => p.synced !== undefined || p.free !== undefined, {
    message:
      'patternPlayback says how the pattern starts synced, free or both; a declaration with neither says nothing',
  })

/**
 * §2.6/§8. The `synced` line for a clock arriving over `transport`, or nothing. `undefined` is a
 * transport nobody knows, which a single sentence covers and a map cannot answer for.
 */
export function syncedPlayback(
  playback: PatternPlayback,
  transport: ClockTransport | undefined,
): string | undefined {
  const { synced } = playback
  if (synced === undefined || typeof synced === 'string') return synced
  // Own keys only: a transport is free text, and `constructor` is on every object.
  return transport !== undefined && Object.hasOwn(synced, transport) ? synced[transport] : undefined
}

/**
 * §2.6/#592. **The factory patches a box ships, by name, as a device-level fact.**
 *
 * `Recipe.factoryPatch` (§3/#553) says *this recipe's parameters reach a sound the box also
 * ships*. That is a judgement, and #563 declined it for seven of the twelve Muse patches this
 * library names riffs after, correctly: no recipe's settings reach *Aegean Organ* closely enough,
 * and a weak pairing sends a reader to the wrong preset with nothing to check it against. But the
 * decline recorded nothing, because two facts were sharing one field. That the box *ships* a
 * patch called Aegean Organ is not a judgement; the operator owns the unit and read the name off
 * its screen. This is the slot for that fact alone.
 *
 * **A name, an optional bank, an optional address, nothing else.** No per-entry evidence: one reading produced
 * the whole list, so the evidence is one entry at `factoryPatches` in `capabilityEvidence`, and
 * `DeviceSchema` accepts two kinds there, because two kinds of reading exist (#617). A `manual`
 * page proves the maker ships the name: the minilogue xd's Owner's Manual prints all 200 of its
 * programs on pp.61-64. An `observed` unit proves this unit has it, with its firmware in the
 * source string: the Muse's manual counts 224 on p.12 and names none, so its twelve came off the
 * screen. Neither ranks above the other and neither substitutes for the other; a `maker` page
 * is refused until one in this library names a patch. **`bank` is never a slot number**, for
 * `FactoryPatch`'s reason: slots move across firmware and across any owner who has reordered a
 * bank, and a maker printing the slot in a table does not make it stable — Korg's `No` column
 * is exactly that. The ban is on *identity*: `bank` is half of `shippedPatchKey`, what
 * `patchUses` matches on, and an identity that moves when somebody reorders a bank is not one.
 * **It does not ban saying where a patch sat** (#629). `slot` is a separate optional field for
 * that, in the box's own words (`9.11`, `Bank 9, Preset 11`), and it is an address rather than
 * an identity: nothing keys on it, no slug carries it, and it may go stale without breaking
 * anything. It rides the same reading as the names — the citation at `factoryPatches` covers
 * it, and it is declared only where somebody navigated to that address on a unit and found the
 * name there. A printed slot column is not that reading, so the minilogue xd's `No` stays out
 * of both fields. **No description**, deliberately: what a patch sounds like is a sonic claim,
 * and the only verifiable thing about a factory patch from here is that it exists under that
 * name.
 *
 * **The list is as wide as its reading and no wider.** Off a unit that is what somebody named:
 * the Muse declares twelve of 224, because twelve is what the operator read. Off a page it can
 * be the whole page: a manual that prints 200 names supports declaring 200. A box with an empty
 * list declares nothing rather than `[]`, and the schema refuses the empty list so that a
 * declaration is always a claim.
 *
 * **It reaches a reader on the device page and nowhere else** (#593). A preset belongs to
 * exactly one box and a riff is rig-agnostic by design, so a box listing its own patches is a
 * device page describing itself. What each patch is *for* is the judgement this list refuses,
 * and it has its own field beside this one: `PatchUse`, keyed to the same name and bank.
 * `presetSession` (`lib/studio/preset-session.ts`) joins the two.
 */
export const FACTORY_PATCHES_FACT = 'factoryPatches'

export type ShippedPatch = {
  /** As it reads on the box's own screen. */
  name: string
  /**
   * Where it lives, in the words the box uses — a bank or a category, never a slot number.
   * Identity: half of `shippedPatchKey`, so it has to be as stable as the name. Where it sat is
   * `slot`.
   */
  bank?: string
  /**
   * Where it sat when somebody looked — `9.11`, `Bank 9, Preset 11`, in the box's own words.
   * A convenience and not an identity (#629): never part of `shippedPatchKey`, never in a slug,
   * matched by nothing. Free text for `bank`'s reason: one box navigates by bank and preset,
   * another by one program number, and a structured field would be a fifth vocabulary. Declared
   * only where the reading behind `factoryPatches` navigated to this address and found the name
   * there, so a device may carry it on some entries and not others.
   */
  slot?: string
}

export const ShippedPatchSchema = z.strictObject({
  name: z.string().min(1, 'a shipped patch is named as the box prints it'),
  bank: z.string().min(1).optional(),
  slot: z.string().min(1).optional(),
})

/**
 * `name` alone, or `name` NUL `bank`: the key two shipped patches may not share. `slot` is not
 * in it, on purpose: two entries differing only by address are one patch declared twice.
 */
export function shippedPatchKey(patch: ShippedPatch): string {
  return patch.bank === undefined ? patch.name : `${patch.name}\u0000${patch.bank}`
}

export const ShippedPatchesSchema = z
  .array(ShippedPatchSchema)
  .min(1, 'a box that declares factory patches names at least one; omit the field otherwise')
  .superRefine((patches, ctx) => {
    const seen = new Set<string>()
    patches.forEach((patch, i) => {
      const key = shippedPatchKey(patch)
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: `factory patch '${patch.name}'${patch.bank === undefined ? '' : ` in ${patch.bank}`} is declared twice; a box ships each once`,
          path: [i],
        })
      }
      seen.add(key)
    })
  })

/**
 * §2.6/#593. **What each shipped patch is for, in the words of whoever knows the box.**
 *
 * `ShippedPatch` is the fact and refuses a description, because what a patch sounds like is a
 * claim nobody can check against a document. This is the judgement, in its own field, keyed to
 * the same `(name, bank)` so the two cannot come apart: *Aegean Organ* is a name off the unit;
 * *Greek modal writing in the Vangelis manner* is one person's ear, and it is the reason a
 * reader would open the page. It reads as description and carries no hedge (§5A.5 holds here
 * as it does on a riff title), because a hedge on every line says nothing a reader can act on.
 *
 * **At most one `use` per shipped patch, and not every shipped patch needs one** (#617). A box
 * authors these as one list, and `DeviceSchema` refuses a list that names a patch the box does
 * not declare or names one twice. It does not refuse a declared patch without a line, because
 * the fact and the judgement need not come off the same reading: a page can name 200 programs
 * where fifty are `TPL Snare`-style templates about which nothing musical is owed, and a use
 * written for each of those would be fifty lines saying nothing. The rule the old all-or-none
 * check enforced still holds where it matters, on the page: a row with a name and nothing under
 * it is not an entry, so `presetSession` carries only the patches with a use and never grows a
 * silent row. A box with `factoryPatches` and no `patchUses` has declared the fact and not the
 * judgement, and no page prints the fact alone (`presetSession` answers `undefined` for it).
 *
 * **The authored order is the reading order, whether or not the maker prints one.** A printed
 * order is a slot order — the sequence a bank was filled in — and the point of this field is to
 * put next to each other the patches a reader would compare, which the Muse's `PATCH_USES`
 * argues at length and which does not depend on the absence of a list. The folder decides, and
 * a resolver walks this list as written and sorts nothing.
 */
export type PatchUse = {
  /** `ShippedPatch.name`, matched exactly. */
  name: string
  /** `ShippedPatch.bank`, matched exactly; absent means absent. */
  bank?: string
  /** What it is for, unhedged: *Delay-driven bell pattern*. */
  use: string
}

export const PatchUseSchema = z.strictObject({
  name: z.string().min(1, 'a patch use names the shipped patch as the box prints it'),
  bank: z.string().min(1).optional(),
  use: z.string().min(1, 'a patch use says what the patch is for'),
})

export const PatchUsesSchema = z
  .array(PatchUseSchema)
  .min(1, 'a box that describes its factory patches describes at least one; omit the field otherwise')

/**
 * §2.6/#593. **Every way a `patchUses` list can disagree with `factoryPatches`**, as messages:
 * a use naming a patch the box does not declare, and a use declared twice. A declared patch with
 * no use is not a disagreement (#617): the judgement may cover a subset of the fact, and the
 * page renders only the covered patches. `DeviceSchema` reports these at authoring time and
 * `presetSession` throws on them, so a device built past the schema is still refused rather
 * than rendered with a row keyed to nothing.
 */
export function patchUseIssues(
  shipped: readonly ShippedPatch[],
  uses: readonly PatchUse[],
): { index: number; message: string }[] {
  const issues: { index: number; message: string }[] = []
  const declared = new Set(shipped.map(shippedPatchKey))
  const seen = new Set<string>()
  const label = (p: { name: string; bank?: string }) =>
    `'${p.name}'${p.bank === undefined ? '' : ` in ${p.bank}`}`
  uses.forEach((use, index) => {
    const key = shippedPatchKey(use)
    if (!declared.has(key)) {
      issues.push({
        index,
        message: `patch use ${label(use)} names a patch factoryPatches does not declare; the use is keyed to the shipped name and bank exactly (§2.6/#593)`,
      })
    } else if (seen.has(key)) {
      issues.push({
        index,
        message: `patch use ${label(use)} is declared twice; a box ships each patch once and says once what it is for (§2.6/#593)`,
      })
    }
    seen.add(key)
  })
  return issues
}

/**
 * §2.6/§12.4/#645. The path `features.arpeggiator` is cited at. See `DeviceFeatures.arpeggiator`:
 * it is the one capability fact a riff reads, so the declaration is refused uncited.
 */
export const ARPEGGIATOR_FACT = 'features.arpeggiator'

/** §12.4/#645. Whether this box declares an arpeggiator — the join `Riff.arpeggiatedHold` needs. */
export function hasArpeggiator(device: Pick<Device, 'features'>): boolean {
  return device.features?.arpeggiator === true
}

export const CAPABILITY_FACTS = [
  'clock.canSendClock',
  'clock.canReceiveClock',
  'clock.transport',
  'clock.preferredSource',
  'io.main',
  'io.individualOuts',
  'io.audioIn',
  'io.usbAudio',
  'voices',
  'features.perStep',
  'features.sidechain.internal',
  'features.sidechain.fromExternalAudio',
  'features.lfo',
  ARPEGGIATOR_FACT,
  'resources',
  CONTENT_FACT,
  NOTE_DURATION_FACT,
  PATTERN_ENTRY_FACT,
  DAW_TRANSPORT_FACT,
  CONTROL_POSITION_FACT,
  MIDDLE_C_FACT,
  KEYBOARD_REACH_FACT,
  KEYBOARD_SHIFT_FACT,
  PART_ADDRESSING_FACT,
  PATTERN_PLAYBACK_FACT,
  FACTORY_PATCHES_FACT,
] as const

export type CapabilityFact = (typeof CAPABILITY_FACTS)[number]

/**
 * The two keyed families. A jack and a clock-output setup are *rendered* capability facts — a
 * reader standing at the machine patches the one and dials the other — so each declared member
 * carries an entry, checked at device level. That requirement is what the per-field `verified`
 * these two used to carry was buying, and it survives the move intact: the check moved from the
 * type to `DeviceSchema`, and a jack with no evidence still fails the build.
 *
 * Keyed by **id and transport, never by index.** An array position is an authoring accident that
 * changes when a jack is inserted, and a citation that silently re-points at the neighbouring
 * socket is the failure this map exists to prevent.
 */
export function jackFact(jackId: string): string {
  return `jacks[${jackId}]`
}

export function clockSourceSetupFact(transport: ClockTransport): string {
  return `clock.sourceSetup[${transport}]`
}

/** `jacks[MIDI IN]` -> `{ family: 'jacks', key: 'MIDI IN' }`, or nothing for a scalar path. */
export function parseKeyedFact(
  path: string,
): { family: 'jacks' | 'clock.sourceSetup'; key: string } | undefined {
  const at = path.indexOf('[')
  if (at === -1 || !path.endsWith(']')) return undefined
  const family = path.slice(0, at)
  const key = path.slice(at + 1, -1)
  if (key === '') return undefined
  if (family !== 'jacks' && family !== 'clock.sourceSetup') return undefined
  return { family, key }
}

/**
 * What this manifest says about one capability fact, or nothing if it has said nothing.
 *
 * One lookup shared by both renderers, the audit and the device page, for the reason
 * `clockSourceSetup` gives about itself: which entry answers a path is not prose, it has one
 * right answer, and four copies of it are four things to keep in step.
 */
export function evidenceFor(device: Device, path: string): CapabilityEvidence | undefined {
  return device.capabilityEvidence?.[path]
}

/**
 * The same lookup where the schema guarantees an answer — a declared jack, a declared clock
 * setup. The fallback is unreachable for any manifest that has been through `DeviceSchema`, and
 * it is an `unknown` rather than a throw because a hand-built fixture reaching a renderer should
 * render honestly, not crash the page.
 */
export function requiredEvidence(device: Device, path: string): CapabilityEvidence {
  return (
    evidenceFor(device, path) ?? {
      kind: 'unknown',
      reason: 'no evidence recorded for this fact',
    }
  )
}

/**
 * Is this piece of evidence a citation *for* the fact, as opposed to one of the four ways of
 * having no claim? `false` is "authored, nothing checked against"; `unknown`, `unread` and
 * `cited-against` all support an *absence* (§2.6/#120). The `CITE_KINDS` say yes.
 *
 * Written against `CITE_KINDS` rather than naming the kinds, so #191's `maker` — and any kind
 * after it — is a citation here without a second edit. Listing them by hand is how a new kind
 * silently stops counting as evidence while every type still checks.
 */
export function isCite(evidence: CapabilityEvidence): evidence is Cite {
  return evidence !== false && (CITE_KINDS as readonly string[]).includes(evidence.kind)
}

/**
 * §2.6/#111. **What a guide should say about this box's content, once, above its parts** — or
 * nothing, when there is nothing to say.
 *
 * The decision lives here and the *words* live in each renderer, which is the same arrangement
 * `hoistedParams` and `citedSources` already sit in (#33): one right answer to which of the
 * four states a box is in, two hand-written vocabularies around it. Both renderers must reach the same
 * verdict, and a second copy of this reasoning would let one of them be quietly wrong about the
 * box in front of somebody.
 *
 * **When it returns nothing: no assigned part loads anything.** A Moog with three self-generating
 * voices has no content to ship or to lack, and a box whose sample recipes all went unassigned is
 * not being asked to load anything *in this guide*. Printing there would be a hole invented to
 * fill (invariant 5), and it would bury the boxes where the state matters under the ones where it
 * does not. It is the only silence, and it does not depend on what the manifest recorded: a box
 * that declares a library still says nothing in a guide that asked nothing of it.
 *
 * **When it returns `shipped-library`.** The box arrives with content and no document lists it,
 * which is every sampling device in this library. A reader is told what is already on the box
 * and where to look for it, and the `Source` line below still says what the part needs — that
 * pairing is the honest one, and it is what `reason` on the declaration exists to explain.
 *
 * **When it returns `unknown`.** Somebody asked and did not settle it, and the *reason* they
 * did not is carried through to the reader — the manual is silent, the document that would
 * answer is not here, or the reading came back against the claim. It never returns an unknown
 * with nothing behind it for a box a recipe loads audio onto: `DeviceSchema` requires an entry
 * at `content` from any device with a `sourceAudio` recipe, and refuses `false` there, so an
 * unreasoned shrug cannot reach a reader in the first place. That requirement is #111 — a
 * sentence reading as *bring your own* on no evidence is a confident claim about our own
 * knowledge that nobody made.
 *
 * `recipes` is what is actually *assigned* in this guide, not the device's whole library — the
 * question is about the parts a reader is being asked to build, so a box with one unused sample
 * recipe owes its manifest an entry (`DeviceSchema` asks of the authored recipes, because a
 * schema cannot see a guide) and still says nothing on a page that did not assign it.
 *
 * The two branches that produce an unknown with no evidence at all are unreachable for any
 * manifest that has been through `DeviceSchema` — a declaration needs its citation, and a
 * source-audio device needs an entry. They fall to `unknown` rather than throwing for the reason
 * `requiredEvidence` does: a hand-built fixture reaching a renderer should render honestly, not
 * crash the page somebody is holding at the machine.
 */
/**
 * The one field `contentNotice` reads of a recipe, structurally — an authored `Recipe` and the
 * renderer's `ResolvedRecipeRef` (§7 step 9) both satisfy it, and the resolver strips everything
 * else on the way through. Naming the whole `Recipe` here would have made the Markdown renderer,
 * which never sees one, unable to ask the question.
 */
type LoadsAudio = { sourceAudio?: unknown }

export type ContentNotice =
  | { state: 'enumerable'; library: string; evidence: Cite }
  | { state: 'shipped-library'; library: string; location: string; reason: string; evidence: Cite }
  | { state: 'user-supplied'; evidence: Cite }
  | { state: 'unknown'; evidence: CapabilityEvidence | undefined }

export function contentNotice(
  device: Device,
  recipes: readonly LoadsAudio[],
): ContentNotice | undefined {
  /*
   * §2.6/#516. **`sourceAudio` and nothing else.** The notice exists to tell a reader what the
   * box already ships *for the parts it is sending them to find audio for*, so a recipe that
   * selects a sound the box generates — `soundSetup` (§3) — must not trigger it: the EP–40's
   * factory sample library has nothing to do with reaching its supertone engine, and a notice
   * about 300 samples above a part that loads none is an answer to a question nobody asked.
   *
   * This gate is why `LoadsAudio` names one field. Widening it would have been the easy reading
   * of #516's *"arguably more useful there, not less"*, and it is the wrong one — the sentence
   * that would print (*"Ships … — look in …, so the Source line below says what the part needs"*)
   * describes a `Source` line the part does not have.
   */
  if (!recipes.some((recipe) => recipe.sourceAudio !== undefined)) return undefined
  const evidence = evidenceFor(device, CONTENT_FACT)
  const content = device.content
  if (content !== undefined && evidence !== undefined && isCite(evidence)) {
    switch (content.kind) {
      case 'enumerable':
        return { state: 'enumerable', library: content.library, evidence }
      case 'shipped-library':
        return {
          state: 'shipped-library',
          library: content.library,
          location: content.location,
          reason: content.reason,
          evidence,
        }
      case 'user-supplied':
        return { state: 'user-supplied', evidence }
    }
  }
  return { state: 'unknown', evidence }
}

/**
 * §8/#65. **Whether phase 5's grid is an instruction this box can carry out.**
 *
 * One decision in one place, the arrangement `contentNotice` and `noteDurationNotice` already
 * sit in (#33): two hand-written vocabularies around one verdict is how the Markdown guide and
 * the page come to disagree about the box a reader is holding.
 *
 * Returns `undefined` for the ordinary case, like `contentNotice` and unlike
 * `noteDurationNotice`. A box that sequences itself has no question here — the grid is already
 * the right instruction, and a sentence saying so on every part of every guide would be noise.
 */
export type PatternEntryNotice = { state: 'external'; reason: string; evidence: Cite }

export function patternEntryNotice(device: Device | undefined): PatternEntryNotice | undefined {
  if (device?.patternEntry === undefined) return undefined
  const evidence = evidenceFor(device, PATTERN_ENTRY_FACT)
  if (evidence === undefined || !isCite(evidence)) return undefined
  return { state: 'external', reason: device.patternEntry.reason, evidence }
}

/**
 * §3.1/#324. **What the Sound-design phase should say about setting this box's controls by
 * hand** — decided once, so the Markdown guide and the page cannot disagree about the panel
 * somebody is standing in front of.
 *
 * The arrangement `contentNotice` and `patternEntryNotice` sit in (#33): one verdict here, two
 * hand-written vocabularies around it.
 *
 * **It reads the declaration, never a parameter's prose and never a device id.** The fact used to
 * live as a tail appended to each parameter's note, so the obvious dedupe is to match that string
 * and hoist it — which fails the moment a note is reworded, and fails silently, because a
 * mismatched string simply prints 41 times again. It is a claim about the panel, so it is asked
 * of the panel's declaration.
 *
 * Returns `undefined` for the ordinary box, like `patternEntryNotice`: most panels print a scale
 * somewhere, and a sentence about the ones that do not would be noise under every other device.
 *
 * Not gated on the guide actually containing a value for such a control. Every parameter a
 * declaring box authors is on the panel this describes, and the alternative — sniffing the
 * parameters for the addressing named in `exact` — is the string matching this exists to avoid.
 */
export type ControlPositionNotice = {
  state: 'unmapped'
  controls: string
  markings: string
  exact: string
  mapped: MappedControls | undefined
  /**
   * The reading, not a page. `UndocumentedFact` rather than the whole `CapabilityEvidence` union
   * so a renderer cannot be handed a citation for an absence and print *manual* over it — the
   * type is the claim, exactly as `ResolvedParam.provenance` is (invariant 4).
   */
  evidence: UndocumentedFact
}

export function controlPositionNotice(
  device: Device | undefined,
): ControlPositionNotice | undefined {
  const positions = device?.controlPositions
  if (device === undefined || positions === undefined) return undefined
  const evidence = evidenceFor(device, CONTROL_POSITION_FACT)
  // `DeviceSchema` refuses every other state at this key, so this is the hand-built-fixture path
  // rather than a state a shipped manifest can be in. It falls silent rather than throwing, for
  // the reason `contentNotice` does: a page somebody is holding at the machine should render
  // honestly or not at all, never crash.
  if (evidence === undefined || evidence === false || evidence.kind !== 'unknown') return undefined
  return {
    state: 'unmapped',
    controls: positions.controls,
    markings: positions.markings,
    exact: positions.exact,
    mapped: positions.mapped,
    evidence,
  }
}

/**
 * §2.6/#142. **What the Hook phase should say about how this box ends a note** — the one
 * decision, made here so both renderers reach the same verdict about the box in front of
 * somebody.
 *
 * The same arrangement `contentNotice` sits in, and for the same reason (#33): one right answer
 * to which state a device is in, two hand-written vocabularies around it. A second copy of this
 * reasoning would let the Markdown guide and the page disagree about a device the reader is
 * holding.
 *
 * **It always returns something**, unlike `contentNotice`, and the difference is real rather
 * than an inconsistency. Content says nothing when no assigned part loads anything — a box can
 * genuinely have no content question. Every part with a hook has notes with durations in them,
 * so the question is always live once a hook renders at all, and the honest answer where nobody
 * has established it is a sentence saying so rather than silence that reads as *there is nothing
 * to know here*.
 *
 * `undefined` for the device is the unassigned part — a hook whose role nothing in the rig
 * carries. It resolves to `unknown` with no evidence, which is what the renderers already say
 * about that part in another way.
 */
export type NoteDurationNotice =
  | { state: 'per-note-value'; control: string; unit: string | undefined; evidence: Cite }
  | { state: 'tied-steps'; control: string; evidence: Cite }
  | { state: 'until-next'; noteOff: string; evidence: Cite }
  | { state: 'gate'; source: string; evidence: Cite }
  | { state: 'trigger'; reason: string; evidence: Cite }
  | { state: 'unknown'; evidence: CapabilityEvidence | undefined }

export function noteDurationNotice(device: Device | undefined): NoteDurationNotice {
  if (device === undefined) return { state: 'unknown', evidence: undefined }
  const evidence = evidenceFor(device, NOTE_DURATION_FACT)
  const duration = device.noteDuration
  if (duration !== undefined && evidence !== undefined && isCite(evidence)) {
    switch (duration.kind) {
      case 'per-note-value':
        return {
          state: 'per-note-value',
          control: duration.control,
          unit: duration.unit,
          evidence,
        }
      case 'tied-steps':
        return { state: 'tied-steps', control: duration.control, evidence }
      case 'until-next':
        return { state: 'until-next', noteOff: duration.noteOff, evidence }
      case 'gate':
        return { state: 'gate', source: duration.source, evidence }
      case 'trigger':
        return { state: 'trigger', reason: duration.reason, evidence }
    }
  }
  return { state: 'unknown', evidence }
}

/**
 * §2.6/#142. **Does a duration printed beside a note tell this reader to do anything?**
 *
 * The one question both renderers ask of the notice, and it is deliberately not a fifth state on
 * it: a printed duration is an *instruction to enter something*, so it belongs where there is
 * something to enter and is noise where there is not.
 *
 *  - `per-note-value` — yes. There is a field and this is what goes in it.
 *  - `gate` — yes. Nothing in a step holds it, but how long the note should last is still the
 *    instruction; a reader sets a knob or holds a key to that length.
 *  - `until-next` — no. The duration is a consequence of where the *next* note sits, and #142
 *    reported it printed as though it were an instruction. `noteOffSteps` renders the same fact
 *    as the gesture the reader actually makes.
 *  - `trigger` — no. The sound's own decay decides, and a number here would be a value to enter
 *    into a field that does not exist.
 *  - `tied-steps` — yes, and it is the number that matters most there: the duration in steps is
 *    exactly how many steps the reader ties together.
 *  - `unknown` — **yes**, and this is the one that looks wrong and is not. The duration is a
 *    musical fact about the hook, true whatever box plays it (§4.1). Withholding it because we
 *    have not established how *this* box takes it would drop authored content over a gap in our
 *    own knowledge — invariant 5 backwards. What is withheld instead is the device claim.
 */
export function printsNoteDuration(notice: NoteDurationNotice): boolean {
  return notice.state !== 'until-next' && notice.state !== 'trigger'
}

/**
 * §2.6/#142. **Where the note-offs go on a box that has no length field**, in step order.
 *
 * On an `until-next` box a note runs until the next note on that voice. So a note whose sustain
 * ends exactly where the next one starts needs nothing entered between them — which is the whole
 * of Drone Study on a Tracker Mini, three notes at steps 1, 129 and 193 and nothing else — and a
 * note that stops short of the next one needs a note-off placed at the step it ends on.
 *
 * `notes` is one voice's notes, in any order; `steps` is the pattern's length in sixteenths. A
 * note running to or past the end of the pattern gets no note-off: there is no step to put it on,
 * and the pattern ending is what stops it.
 *
 * Sorted and de-duplicated, so two notes ending on one step produce one gesture. Pure
 * arithmetic on authored values — no locale, no float, nothing to drift across platforms
 * (invariant 6).
 */
export function noteOffSteps(notes: readonly { step: number; len: number }[], steps: number): number[] {
  const ends = new Set<number>()
  const starts = new Set(notes.map((n) => n.step))
  for (const note of notes) {
    const end = note.step + note.len
    if (end > steps) continue
    if (starts.has(end)) continue
    ends.add(end)
  }
  return [...ends].sort((a, b) => a - b)
}

// ---------------------------------------------------------------------------
// §3 Recipes
// ---------------------------------------------------------------------------

/**
 * §3.3. A patch point on the panel, declared **once by the device** and referenced by name from
 * every recipe that uses it.
 *
 * ## Why this is device data and not part of the cable
 *
 * A cable carries three separate claims, and the project has now walked into this same shape
 * three times:
 *
 *     the `from` jack exists      documented — p.27
 *     the `to` jack exists        documented — p.68
 *     connecting them is right    taste
 *
 * That is exactly a numeric param (`range` cited, point taste, §3.1) and exactly the enum repair
 * from step 4 (`options` cited, selection taste, §3.2). Three unrelated device kinds pushing on
 * one assumption means the assumption is wrong, not the devices.
 *
 * The fix is *not* three `verified` fields on `PatchEntry`. That would copy one jack's citation
 * onto every cable that touches it — twenty-seven cables restating the same handful of pages —
 * and make each cable responsible for facts that belong to the box. **A jack exists or it does
 * not; that is device-level, and it is documented on one page.** So the device declares its
 * jacks, cited once each, and a `PatchEntry` names two of them.
 *
 * This is the pattern the codebase already had: an articulation's `set` keys must appear in the
 * device's `features.perStep`, checked by Zod at device level, because the capability belongs to
 * the device and the recipe only references it. Jacks are the same kind of thing.
 *
 * `id` is **section-qualified**, exactly as the panel prints it — `VCO A · FM 1`, not `FM 1`.
 * Panels reuse jack names freely: `IN` appears in five sections of a Cascadia, and `PITCH`,
 * `SYNC`, `LEVEL`, `TRIG` and `FM 1` all repeat. A bare name is unresolvable at the machine.
 *
 * **A position would hang here**, and that is the point of listing them: §10's rack draws
 * inter-device cables but cannot draw a cable between two jacks on one panel, because
 * `PanelFeature` has no jack and there are no coordinates to draw between. Nothing here carries
 * a position yet and this is deliberately not the change that adds one — but the list is the
 * foundation that change would extend, rather than something it would have to invent first.
 */
/**
 * §3.3/#213. **What to set so this socket carries a given kind.**
 *
 * A socket declaring several kinds means one of two opposite things, and the model had one word
 * for both:
 *
 *  - **Ambiguous.** The Cascadia's `ENVELOPE A · EOA` is `['gate','trigger']` because its page
 *    says the socket is a trigger by default and a gate only if a global setting changes. The
 *    manual hedges; nothing tells a reader how to make it the thing they want. Ranked on
 *    membership alone, this once told somebody to play a synth from an end-of-attack pulse, which
 *    is why `soleKind` refuses a multi-kind socket in the first place.
 *  - **Configurable.** The Torso T-1's `cv · a` is `['pitch-cv','cv','gate']` because a per-socket
 *    Function setting *chooses* one, and the manual says which to pick. The socket becomes a pitch
 *    output because the reader makes it one.
 *
 * A `setup` is the difference, and it is evidence rather than a flag: a manifest can only write
 * one if the manual prints the path and the option. Ambiguity has no instruction to cite;
 * configurability does. So `soleKind` honours a socket that declares how it is set, and goes on
 * refusing one that merely lists what it might be.
 *
 * Deliberately the same shape as `ClockSourceSetup`, which #104 added for a port that ships
 * silent: same problem — a socket that does not yet do the job and a menu step that makes it —
 * so it should not be a second vocabulary.
 */
export type JackSetup = {
  /** The kind this setting makes the socket carry. Must be one of the jack's declared `signal`s. */
  signal: JackSignalKind
  /** The menu path, as the box prints it: 'T1 Config > CV/Gate > Function'. */
  path: string
  /** The option to select there, in the menu's own words: 'Pitch'. */
  value: string
  /** Anything a reader would otherwise discover at the machine — a scaling that must match, say. */
  note?: string
}

export const JackSetupSchema = z.strictObject({
  signal: JackSignalKindSchema,
  path: z.string().min(1),
  value: z.string().min(1),
  note: z.string().min(1).optional(),
})

export type JackSpec = {
  /** Section-qualified, as the panel prints it: 'VCO A · FM 1'. */
  id: string
  /** A cable leaves an `out` and arrives at an `in`. Checked, per patch entry. */
  direction: 'in' | 'out'
  /**
   * §3.3. **What this socket carries**, in the semantic vocabulary of `JackSignalKind`.
   *
   * Required, and for the same reason `direction` is: it is a property of the hole that the page
   * describing the hole already states, so it costs one more word beside a citation the manifest
   * was writing anyway — and every consumer that does not have it has to guess. §10 is the
   * standing lesson. The rack derived `CLK OUT` and `CLK IN` from two booleans and was wrong on
   * both boxes whose manuals could check it, because a renderer answering a question the data
   * cannot answer is invariant 5's fault in a new place. "Is this an audio hole or a CV hole" is
   * that question again, one field earlier.
   *
   * It is not separately cited, again like `direction`: the jack's one entry at `jacks[<id>]`
   * (§2.6) is the page that says this socket exists and what it does, and those are not two
   * pages. A jack whose signal an author could not settle from that page is a jack that should
   * not be declared with a guess in this field — a wrong `audio` here reads exactly like a read
   * manual, which is the failure mode CLAUDE.md's cited-wrong-range note is about.
   */
  signal: JackSignalKind[]
  /**
   * §10/#103. **This is the socket clock uses on this box, over this transport.**
   *
   * Set it and the rack's clock cable is drawn into a jack the manual prints; leave it off and
   * the rack draws the socket with no silkscreen at all, which is the honest rendering of "this
   * box syncs, and nobody has read its rear panel yet".
   *
   * It is a property of the *jack*, not of the clock: `canSendClock` says a box can drive a rig,
   * and no boolean anywhere says what is written next to the hole. The rack derived `CLK OUT`
   * and `CLK IN` from those two booleans and drew them on all fourteen devices, including a
   * Tracker Mini whose panel reads `Line In / Line Out / MIDI In / MIDI Out` and a TR-1000 that
   * has a `CLK OUT` but no clock input jack of any name.
   *
   * **Keyed by transport because the socket moves with it.** A TR-1000 takes clock at `MIDI IN`
   * over `midi-din` and at `TRG IN` over `analog-clock`; naming one socket per box would put the
   * cable in the wrong hole for every rig that resolved the other transport, which is the same
   * defect in a new place. Every entry must be one of the device's own `clock.transport` values.
   *
   * **A list, because one hole can speak more than one protocol.** The TR-1000's `TRG IN` is the
   * endpoint for `analog-clock` and for `trigger` both — p.32's `Trig In` chooses which, on the
   * same socket — and ids are unique per device, so a single-valued field would have forced a
   * coin-flip between two true answers. The reverse is what must not happen, and is checked: two
   * *jacks* claiming the same transport in the same direction leaves the rack choosing.
   *
   * **`signal` did not replace this, and the two are not the same claim.** `signal: ['clock']`
   * says a reader plugging in here is carrying tempo; `clock` says *which wire protocol* that
   * tempo arrives over, and that is what selects a socket once a rig has resolved a transport.
   * Folding them together would either lose the transport — putting the cable in the wrong hole
   * on every box that syncs two ways, which is the defect this field was added to fix — or push
   * transports into the semantic vocabulary and reopen it. So they stay apart, and the schema
   * checks the one implication that must hold: a jack with `clock` carries `clock` in `signal`.
   * The converse is deliberately unchecked — a jack can be known to carry clock while nobody has
   * yet established the transport, which is the Cascadia's `MIDI / CV · MIDI CLK` today.
   */
  clock?: ClockTransport[]
  /** Anything a name alone would mislead a reader about. */
  note?: string
  /**
   * §3.3/#213. How this socket is set to carry a kind it can be configured for — see `JackSetup`.
   * Only meaningful on a socket declaring more than one `signal`; a single-kind socket is already
   * the thing, and the schema refuses a `setup` there.
   */
  setup?: JackSetup[]
}

/**
 * §2.6/#22. **The page documenting this jack is not here.** It lives at `jacks[<id>]` in the
 * device's `capabilityEvidence`, with every other capability citation, and `DeviceSchema` refuses
 * a declared jack that has no entry — so the claim is exactly as required as it was when it was a
 * field, and one lookup now answers "who checked this?" for a socket, a menu path, a transport
 * and a track count alike.
 */
export const JackSpecSchema = z
  .strictObject({
    id: z.string().min(1),
    direction: z.enum(['in', 'out']),
    signal: z.array(JackSignalKindSchema).min(1),
    clock: z.array(ClockTransportSchema).min(1).optional(),
    setup: z.array(JackSetupSchema).min(1).optional(),
    note: z.string().min(1).optional(),
  })
  .superRefine((jack, ctx) => {
    /**
     * §3.3/#213. **A setup names a kind the socket actually declares**, and a single-kind socket
     * has nothing to set. Both refusals keep `setup` meaning one thing: the way a *configurable*
     * socket is made into one of the things it can be. A setup pointing at a kind the jack does
     * not carry is a manifest disagreeing with itself, and one on a socket that is already the
     * kind is a menu step a reader does not need to take.
     */
    for (const [i, step] of (jack.setup ?? []).entries()) {
      if (!jack.signal.includes(step.signal)) {
        ctx.addIssue({
          code: 'custom',
          message: `setup names '${step.signal}', which this jack does not declare in 'signal' (§3.3/#213)`,
          path: ['setup', i, 'signal'],
        })
      }
    }
    if (jack.setup !== undefined && jack.signal.length === 1) {
      ctx.addIssue({
        code: 'custom',
        message: `a single-kind socket is already what it carries; 'setup' is for choosing between declared kinds (§3.3/#213)`,
        path: ['setup'],
      })
    }
    /**
     * §3.3. **A repeated kind is an authoring slip, not emphasis.** The list is plural for a
     * socket that carries two *different* things; `['cv', 'cv']` says nothing the singleton did
     * not and would render a duplicate label at the machine.
     */
    const seen = new Set<JackSignalKind>()
    jack.signal.forEach((kind, i) => {
      if (seen.has(kind)) {
        ctx.addIssue({
          code: 'custom',
          message: `jack '${jack.id}' lists signal '${kind}' twice`,
          path: ['signal', i],
        })
      }
      seen.add(kind)
    })

    /**
     * §3.3. **A jack that carries clock says so in its signal list.**
     *
     * The two fields answer different questions (see `clock` above) and this is the one place
     * they are not free of each other: `clock: ['midi-din']` is a claim that tempo arrives here,
     * so a `signal` omitting `clock` contradicts the field beside it. Left unchecked, a consumer
     * reading `signal` — the vocabulary the rest of the project is meant to route on — would be
     * told this socket carries notes and no tempo, while `clock` told the rack the opposite. One
     * manifest saying two things is worse than either answer.
     *
     * Membership, not position: nothing else in this file gives an order within a jack's lists a
     * meaning, and a rule the data does not need is a rule authors trip over for no reason.
     */
    if (jack.clock !== undefined && !seen.has('clock')) {
      ctx.addIssue({
        code: 'custom',
        message: `jack '${jack.id}' carries clock over ${jack.clock.map((t) => `'${t}'`).join(', ')} but its signal list does not include 'clock'`,
        path: ['signal'],
      })
    }
  })

/**
 * §3.3. A patchable device's recipe is a patch list plus knob positions.
 *
 * `from` and `to` name jacks the device declares in `jacks` — Zod refuses a patch entry naming
 * one it does not, the same way it refuses an articulation key absent from `features.perStep`,
 * and refuses a cable that leaves an input or arrives at an output.
 *
 * **`verified` here claims exactly one thing: that *this connection* is the right choice.** Not
 * that the jacks exist — their own declarations say that, once each. So a cable somebody patched
 * because it sounded good is `false` and renders provisional, which is the honest answer and the
 * one the shape could not express before; a cable the manual itself instructs ("Patch the ENV B
 * output jack to the S&H section's TRIG input jack", p.14) carries that page.
 *
 * Inheritance is §3.1's, unchanged: omitted inherits the recipe's, a citation overrides it, an
 * explicit `false` overrides an inherited citation.
 */
export type PatchEntry = { from: string; to: string; note?: string; verified?: Verified }

export const PatchEntrySchema = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1),
  note: z.string().min(1).optional(),
  verified: VerifiedSchema.optional(),
})

/**
 * §3/§4.3. What this device does to the steps it is handed, addressed by slot rather than by
 * absolute index. Every key in `set` must appear in the device's `features.perStep`; that is
 * checked at device level, where `perStep` is in scope.
 */
export type ArticulationEntry = {
  slot: PatternSlot
  set: Record<string, number | string | boolean>
  /** A key into the device's `hints` table. */
  hint?: string
  /**
   * §3.1's inheritance, per entry, exactly as on `PatchEntry` and `AuthoredParam`: omitted
   * inherits the recipe's, a citation overrides it, an explicit `false` overrides an inherited
   * citation.
   *
   * It is here for the same reason and in the same pass as the patch one. The two entry kinds
   * had the identical defect and only one of them was found by a device — but §3 names all
   * three shapes in one sentence, and a design sentence that is true of one of the three things
   * it names is worse than one that is true of none, because it reads as authoritative. The
   * concrete case is the same shape too: a per-step capability documented on the page that
   * describes that gesture, sitting in a recipe whose parameters came off a different page.
   */
  verified?: Verified
}

export const ArticulationEntrySchema = z.strictObject({
  slot: PatternSlotSchema,
  set: z.record(z.string().min(1), z.union([z.number().finite(), z.string(), z.boolean()])),
  hint: z.string().min(1).optional(),
  verified: VerifiedSchema.optional(),
})

/**
 * §3/#518. **What the voice does with the file, as three claims that do not decide each other.**
 *
 * #506 asked every file-fed recipe on a held role to say how long a source has to be, and #517
 * wrote that sentence into seventeen of them. Neither settled the question, because a stated
 * duration is not a sufficient one: `mpc-texture-soft` says *two seconds or longer* against a
 * `texture` a direction holds for 32 seconds, and `rytm-texture-soft` says the same two seconds
 * beside `LOP`, which holds it for the length of the note. One of those two is short by a factor
 * of sixteen and the other is correct, and nothing in the model told them apart.
 *
 * **The classification was tried over prose four times and gave a wrong number four times.**
 * #517's own detector flagged itself; #516's count of built-in sources was wrong in both
 * directions; #518's session read nine recipes as silent that all state something, then missed
 * the Octatrack's `LOOP MODE ON` and the Rytm's `LOP` because a loop is spelled differently on
 * every box. That is `CLAUDE.md`'s standing rule arriving here: a matching identifier is not
 * evidence. So the recipe says what its own voice does, and no pattern has to guess.
 *
 * ## Why this is not one choice
 *
 * The first two drafts of this shape were a discriminated union — one `kind` per recipe, three
 * states and then four. The manuals refuse it, and two boxes say so in opposite directions.
 *
 * `dt2-texture-soft` sets `SRC MACHINE` to `STRETCH` **and** `PLAY` to `FORWARD LOOP`. Its own
 * title is *"Looped texture stretched under the track"*. A union makes an author pick one of the
 * two facts and drop the other, and either choice is a true sentence about a recipe that does
 * both.
 *
 * The MPC pushes the other way. On p.216 of the v3.7 guide, looping is not a setting but a
 * conjunction: *"For Pad Loop to work, you must (1) set the Sample Play field (in the Global tab)
 * to Note On instead of One Shot and (2) set the Slice field (in the first Samples tab) to Pad
 * instead of All or a slice number."* `Sample Play: Note On` is the release behaviour — p.212,
 * *"The sample will play only as long as the pad is held"* — so on that box a looping pad is
 * **necessarily** a gated one. A union would have made *loops* and *gated* alternatives, when the
 * manual makes one a precondition of the other.
 *
 * So there are three axes, each a claim in its own right:
 *
 *     boundary   loops | stops-at-end     what happens when the file runs out
 *     timing     stretches | unaltered    whether the file is fitted to a musical length
 *     release    gated | plays-through    what a note release does
 *
 * ## Every axis is optional, and silence is not a guess
 *
 * A recipe declares the axes somebody established and leaves the rest out. `dt2-texture-soft` has
 * a page for its boundary and its timing and nothing anywhere about what its `AMP MODE` envelope
 * does on release, so it would declare two and stay silent on the third. Requiring all three is
 * what turns a model into a guessing game, which is the whole failure #518 records.
 *
 * `SourcePlaybackSchema` refuses an empty object: a `playback` declaring nothing is the same
 * claim as no `playback` at all, spelled so it looks like work was done.
 *
 * ## What this settles, and what it does not
 *
 * **It settles #518's question, which is about the source's boundary.** *Is a two-second file
 * enough?* is answered by `boundary` and `timing` together: a file that loops or is stretched is
 * not short, and a file that stops at its end has to be as long as the hold.
 *
 * **It does not settle #506's, which is about the voice's sustain.** A looping source can still
 * be cut short — by a trigger length shorter than the note, by an amp envelope whose decay runs
 * out under a held pad, by a mute group. `boundary: 'loops'` says the *file* does not run out; it
 * is not a promise the *part* sounds for the whole hold. The first version of this shape carried
 * a `needsSourceCoveringHold` boolean that collapsed the two, and a boolean answering two
 * questions is the shape #516 took out of `sourceAudio` and #236 took out of `unknown`. The
 * sustain question needs its own fact and is not this field's to answer.
 *
 * ## `control` says how the state is reached, and every named parameter is checked
 *
 *  - `inherent` — the box does this with nothing to set. The claim still carries a page.
 *  - `parameters` — one or more settings in this recipe, named. `RecipeSchema` refuses any name
 *    no entry in `params` carries, as it refuses a patch entry naming an undeclared jack (§3.3).
 *
 * **`params` is a list because the MPC's loop is a conjunction of four of them**: `Sample Play`
 * (p.212), `Slice` and `Pad Loop` (p.216), and `Repeats` (p.215), which the same page pins to the
 * behaviour — *"a Repeat value of 0 will create infinite repeats, and a value of 1 will play a
 * sample one time through"*, a difference *"only evident when a Pad's Sample Play parameter is
 * set to Note On"*. A single name there would have been a quarter of the setup, presented as all
 * of it. Where a conjunction spans pages, the `evidence` source names the span.
 *
 * There is no `value` beside a name, because the parameter already holds one and a second copy is
 * one edit away from disagreeing with it. Naming the parameters is also what keeps the pairing
 * from coming apart, which is `CLAUDE.md`'s rule for a value read off a scale a switch selects.
 *
 * ## `evidence` is a page or a unit, and it is required on each claim
 *
 * Two kinds where `Cite` has three. Whether a voice loops is read in the manual or watched on the
 * hardware; a `maker` citation is a published figure (#191), and a product page does not describe
 * what a track does with a note it is holding. It is required because the point is that the
 * classification rests on something checkable, and it is not a `Verified`: `false` there would
 * mean the claim was made and nothing was checked, which is the state this replaces.
 *
 * Per axis rather than per recipe, because the axes are established separately and often on
 * different pages — the MPC's release is p.212 and its boundary is p.216. One citation over three
 * claims is the recipe-level `verified` mistake (§3.1) in a smaller box.
 *
 * The audit counts **each declared axis** as one capability fact (§9): a claim about what the
 * voice does, which is what `capabilityEvidence` holds, made per recipe because the same box
 * loops under one recipe and does not under another.
 */
export type SourcePlayback = {
  /** What happens when the file runs out. */
  boundary?: PlaybackClaim<'loops' | 'stops-at-end'>
  /** Whether the file is fitted to a musical length. */
  timing?: PlaybackClaim<'stretches' | 'unaltered'>
  /** What a note release does. */
  release?: PlaybackClaim<'gated' | 'plays-through'>
}

/** One axis of `SourcePlayback`: the state, how it is reached, and what establishes it. */
export type PlaybackClaim<K extends string> = {
  kind: K
  control: PlaybackControl
  evidence: PlaybackEvidence
}

/**
 * How the voice comes to be in that state. `parameters` are settings the reader makes here and
 * are checked against this recipe's `params`; `inherent` is the box doing it with nothing to set,
 * and there is nothing to check beyond the citation the claim already carries.
 */
export type PlaybackControl =
  | { kind: 'inherent' }
  | { kind: 'parameters'; params: [string, ...string[]] }

export const PlaybackControlSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('inherent') }),
  z.strictObject({
    kind: z.literal('parameters'),
    /*
     * A variadic tuple rather than a `.min(1)` array, so the non-emptiness is in the *type* and
     * not only at the boundary. `z.array().nonempty()` still infers `string[]`, which would let
     * a hand-built fixture and the binding test disagree with the schema about whether an empty
     * list is sayable. One parameter is the floor: a control with no names is `inherent`.
     */
    params: z.tuple(
      [z.string().min(1, 'name a parameter of this recipe, in the words the box prints')],
      z.string().min(1, 'name a parameter of this recipe, in the words the box prints'),
    ),
  }),
])

/**
 * A page somebody can re-read or a reading somebody took off the unit. The two halves of `Cite`
 * that can establish a behaviour, spelled out here rather than derived, so the reason for the
 * narrowing is next to the narrowing.
 */
export type PlaybackEvidence =
  | { kind: 'manual'; source: string }
  | { kind: 'observed'; source: string }

export const PlaybackEvidenceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('manual'),
    source: z.string().min(1, 'a playback citation needs a source'),
  }),
  z.strictObject({
    kind: z.literal('observed'),
    source: z.string().min(1, 'a playback citation needs a source'),
  }),
])

/** The three axes, in the order they read: what the file does, what it is fitted to, what stops it. */
export const PLAYBACK_AXES = ['boundary', 'timing', 'release'] as const

export type PlaybackAxis = (typeof PLAYBACK_AXES)[number]

const playbackClaim = <K extends string>(kinds: readonly [K, ...K[]]) =>
  z.strictObject({
    kind: z.enum(kinds),
    control: PlaybackControlSchema,
    evidence: PlaybackEvidenceSchema,
  })

export const SourcePlaybackSchema = z
  .strictObject({
    boundary: playbackClaim(['loops', 'stops-at-end'] as const).optional(),
    timing: playbackClaim(['stretches', 'unaltered'] as const).optional(),
    release: playbackClaim(['gated', 'plays-through'] as const).optional(),
  })
  // A `playback` claiming nothing says exactly what no `playback` says, in a shape that looks
  // like somebody did the reading. Absence is the honest spelling of an unestablished axis.
  .refine((p) => PLAYBACK_AXES.some((axis) => p[axis] !== undefined), {
    message: 'a playback declares at least one of boundary, timing or release, or is omitted (§3/#518)',
  })

/**
 * §3/#101. **What audio this recipe plays**, for a recipe whose voice does not make its own.
 *
 * A generator-based recipe answers this in a parameter: the TR-1000 has an internal generator
 * selector, so `GEN 9X Bass Drum` is an enum with an options list and a manual page behind it.
 * A sampler's equivalent is a file on an SD card. There is no controlled vocabulary to pick
 * from, nothing in the manifest that could hold one, and no page that says which recording
 * suits a dark kick — so the question has no parameter to live in, and every parameter that
 * *does* exist resolves. `tm-texture-soft` set a play mode, a filter, a grain length, a cutoff,
 * a reverb send and an attack, and never said what was being granulated.
 *
 * **This is not a fourth kind of shortfall (#81), and that route was rejected on purpose.**
 * A sampler voice with no declared source could have been reported as a gap, which would have
 * needed no new field: §7.3's renderer already has the voice for it. At the time, `gap` was
 * collapsing three unrelated situations — the hardware cannot, the recipe was never authored, the
 * role is one the direction is finished without — into one word and one rendering, and a fourth
 * tenant would have made pulling them apart harder. #81 has since done that, and the three are
 * now `rig-limit`, `unauthored` and `not-needed`; this is still not one of them, because it says
 * the wrong thing: a resolved recipe with resolved parameters on a voice that can carry the part
 * is not an absence.
 * Nothing is missing from the rig or from the library. What is missing is a *sentence in the
 * recipe*, which is authoring metadata, and authoring metadata belongs on the recipe.
 *
 * **Two claims, kept apart, because they are checkable by different people.**
 *
 *     need   what to load        taste — never cited, because no page states it
 *     prep   how to obtain it    the manual's own procedure, or nobody's
 *
 * This is the same split `range`/`value` makes for a numeric and `options`/`value` makes for an
 * enum (§3.1, §3.2), arriving at the third shape that pushed on it. It also dissolves a real
 * tension: the Tracker Mini's chord recipes carried p.104's render-to-audio procedure as the
 * `verified` of a `text` param's *point*, because a text param has no legality gate and that was
 * the only slot available — which badged the reader's choice of sample with the manual's page.
 * Here the page goes on the procedure, where it is true, and the choice stays uncited.
 *
 * `verified` inside `prep` is **required**, not inherited: a procedure has a page or nobody
 * checked it, exactly as a `JackSpec` does. There is no third state to inherit toward.
 *
 * `need` is prose and stays prose. A closed vocabulary of source kinds would be a fifth shared
 * vocabulary (invariant 3) built out of the one thing we cannot enumerate — other people's
 * sample libraries — and it would be the wrong shape anyway: what a reader needs is a phrase
 * they can search their own folders with, not a category we invented. It names no device and no
 * genre, and travels device → renderer exactly as `routing` and `note` do.
 */
export type SourceAudio = {
  /**
   * What to load, in terms a reader can search their own library by. Never cited: no page
   * anywhere states which recording suits this part, which is the same reason no *point* value
   * on a sample recipe is ever cited.
   *
   * §3/#521. **Where the reader can make the file themselves, this is also where to say so.**
   * Seventeen `vox-chop` recipes described a vocal to obtain and stopped there, and a reader
   * with no sample library was left to go and find one when a phone in a quiet room records
   * what every one of them asks for. The offer is direct help, *You can record one on a phone*,
   * and states the three constraints a recording has to meet: one voice, close to the mic so it
   * stays dry, nothing playing behind it. It is advice about what to obtain, no page states it,
   * and it belongs beside those constraints, so it lives here and not in `prep`: `prep` is the
   * box's own procedure with a citation on it, and a transfer step nobody read off a page would arrive there wearing the
   * manual's badge. The four recipes that already said *record* in `need` or `prep` (the two
   * Deluge ones, the two EPs) carry no phone sentence, since the reader is already told where
   * the file comes from.
   *
   * The offer is authored in each `need`, with no shared constant behind it, because the
   * seventeen split by what they ask for: an ordinary phrase to slice, several separate
   * one-shots (*one word per take*, on the boxes that want one file per slot), transient-heavy
   * material (*hard consonants to slice on*), and two phrases that have to be at the project
   * tempo (`tr-vox-chop-bright`, `tm-vox-chop-dirty`). A phone recording is not at tempo on its
   * own, so those two say what to do about it; both Trackers have a metronome, but it only runs
   * while the sequencer is live-recording, so the instruction is to sing against the project
   * playing in headphones, which puts the bar at tempo while the phone still hears one dry
   * voice with nothing playing behind it. Unlike
   * #496, one resolved guide carries one `vox-chop` part, so wording that recurs across recipes
   * never recurs on a page. `test/vox-chop-record.test.ts` holds the set and the constraints
   * every form states.
   */
  need: string
  /**
   * §3/#518. **The shortest source that can carry this part, in seconds.**
   *
   * A number beside the prose, for the reason four readings of the prose gave four wrong counts
   * (#516, #517, #518): stated durations are written as *"ten seconds or longer"*, *"a second or
   * two"*, *"Several seconds"* and *"a sustained two- or four-bar loop"*, and a parser over that
   * is a parser somebody will be wrong about again. `need` keeps saying what to look for. This
   * says how much of it, once, in a unit a rule can compare.
   *
   * **It is not a capability fact and carries no citation.** No manual states it, because it is
   * not about the box: it is the longest hold some direction asks of this recipe's role, at the
   * slowest tempo that direction allows, which is a fact about `TEMPLATES` and arithmetic. A page
   * beside it would be a page made to say something it does not, which is `comfortableVoices`'
   * reason for staying out of `capabilityEvidence` (§2.6). The audit leaves it alone.
   *
   * **It is owed where nothing rescues the file.** A recipe whose `playback` declares
   * `boundary: 'loops'` or `timing: 'stretches'` has a source the voice makes last, so its length
   * is a question of a clean loop point rather than of covering the hold. Where the file stops at
   * its end, the file is the hold, and this is the number that says so — 32 seconds for a
   * `texture` under `drone-study` at 60 bpm, 9.52 for a `sub` under `weave`, 8.89 for a `pad`
   * under `ambient-dub`, 2.70 for an `acid` under `acid-lineage`.
   *
   * Rounded up to something a reader can act on rather than carried to two decimals: nobody
   * auditions a sample against 9.52 seconds.
   */
  minimumSeconds?: number
  /** A documented way to obtain or prepare it, when the box's manual prints one. */
  prep?: { text: string; verified: Verified }
  /**
   * §3/#518. **What the voice does with the file once it is loaded**, on three independent axes —
   * see `SourcePlayback`.
   *
   * Optional, and so is every axis inside it: absence says nothing has been established, which is
   * the only honest thing to say about a page nobody has read. Every shipped recipe predates the
   * field, so a required one would be a claim forty-one manifests never made.
   */
  playback?: SourcePlayback
  /** A key into the device's `hints` table, checked at device level like an articulation's. */
  hint?: string
}

export const SourceAudioSchema = z.strictObject({
  need: z.string().min(1),
  // Positive and finite: a source of no length is not a source, and `Infinity` would pass every
  // comparison a rule could make of it while saying nothing.
  minimumSeconds: z
    .number()
    .finite()
    .positive('a minimum source length is a number of seconds greater than zero')
    .optional(),
  prep: z
    .strictObject({ text: z.string().min(1), verified: VerifiedSchema })
    .optional(),
  playback: SourcePlaybackSchema.optional(),
  hint: z.string().min(1).optional(),
})

/**
 * §3/#516. **How to reach the sound this recipe plays, where the box generates it itself.**
 *
 * `sourceAudio` was carrying two different reader actions and rules written over it could not
 * tell them apart. *Load a file you supply* and *select a sound the box already has* differ in
 * every way a rule cares about: only a file has a length, only a file can be missing, and only a
 * file makes the box's shipped content relevant. Three EP–40 recipes reached for the built-in
 * supertone engine through `sourceAudio` and one of them had a **disclaimer written into the
 * `need`** — *"Nothing is loaded and nothing is stretched here"* — which is what a field carrying
 * a second meaning looks like from inside (#516).
 *
 * So `sourceAudio` now means one thing only: **a sample or file asset the recipe's voice does not
 * generate, which the reader has to load or select from their own library or the box's.** This
 * field is the other action.
 *
 * **A parameter was the obvious alternative and it does not fit.** A generator selector is an
 * enum with an options list and a cited page — `GEN 9X Bass Drum` on the TR-1000, `OSC 1 TYPE
 * Analog Saw` on the Deluge after #507 — and where a device has one, that is still the right
 * place. The supertone has none to build: the guide gives the count and a category (*"ten
 * supertone sounds including synthesizers and dub sirens"*) and names not one of the ten, so an
 * enum here would need an options list nobody printed. `Device.content` cannot hold it either —
 * it describes the box's *factory sample pool*, which on this box is a second and separate
 * library of 300+ sounds, and one field has no room for both (§2.6).
 *
 * **Two claims, kept apart, exactly as `SourceAudio` keeps them:**
 *
 *     sound   which of the box's sounds   taste — never cited, because no page states it
 *     prep    how to get at it            the manual's own procedure, or nobody's
 *
 * The first draft of this type collapsed them into one instruction, on the reasoning that there
 * is nothing to *choose* when the sound is already in the box. That is wrong, and #516 says why
 * before anybody had to find out: *"the guide gives the count and a category — 'including
 * synthesizers and dub sirens' — while naming none of the ten."* A procedure that ends *choose
 * one of the ten supertone sounds on pads 0-9* leaves the reader holding the whole ten, and the
 * three EP–40 recipes want three different ones — a bass tone, a lead tone, a dub siren. That
 * sentence is the author's ear against a list no page prints, which is the definition of the
 * uncited half, and dropping it would have made every supertone part read alike.
 *
 * So `verified` lives on `prep` and nowhere else, and is **required** there: a procedure has a
 * page or nobody checked it, exactly as `SourceAudio.prep` and a `JackSpec` do. `prep` itself is
 * required, unlike `SourceAudio`'s, because this field exists to record a gesture — a built-in
 * sound with no way in is a recipe, not a setup.
 *
 * **Never beside `sourceAudio` — `RecipeSchema` refuses the pair.** The two say opposite things
 * about one voice: this one says the box generates the sound, that one says it does not and the
 * reader must supply a file. A recipe asserting both is a recipe that has not decided, and the
 * rules written over `sourceAudio` — #506's source-length sweep above all — read it as a fact
 * about the voice rather than as one of two possible hats. The exclusion is what lets that sweep
 * carry no exclusion list.
 *
 * **It does not trigger the factory-content notice, and that is deliberate.** `contentNotice`
 * (§2.6/#111) exists to tell a reader what the box ships *for the parts being sent to find
 * audio*. A recipe selecting a built-in sound is not being sent anywhere, so a notice about the
 * sample library would be answering a question nobody asked. The gate stays `sourceAudio`.
 */
export type SoundSetup = {
  /**
   * Which of the box's own sounds, in the words a reader picks one by. Never cited: where a
   * document names the entries a recipe should reference them instead (`enumerable`, §2.6), so
   * a `sound` line exists precisely where no page narrows the choice — which is the same reason
   * no *point* value on a sample recipe is ever cited.
   */
  sound: string
  /**
   * How to get at it. Required, and `verified` inside it is required too and never inherited: a
   * procedure is the manual's or it is nobody's, the shape `SourceAudio.prep` and `JackSpec`
   * carry. There is no third state to inherit toward.
   */
  prep: { text: string; verified: Verified }
  /** A key into the device's `hints` table, checked at device level like an articulation's. */
  hint?: string
}

/**
 * §3/#553. A factory patch this recipe's sound is available as. See `Recipe.factoryPatch`.
 */
export type FactoryPatch = {
  /** As it reads on the box's own screen. */
  name: string
  /**
   * Where it lives, in the words the box uses — a bank or a category, never a slot number.
   * Optional, because some boxes present one flat list and there is nothing to say. The ban is
   * on identity, which is what this field and `ShippedPatch.bank` are; where a patch *sat* is a
   * different claim and has its own field on the device-level list, `ShippedPatch.slot` (#629).
   * A recipe pairing names the patch and does not carry an address.
   */
  bank?: string
  /**
   * `observed` only, on this field. `Device.factoryPatches` accepts a manual page as well
   * (#617); every recipe pairing in the library so far came off a unit, and this field has not
   * been widened ahead of one that comes off a page.
   */
  evidence: { kind: 'observed'; source: string }
}

export const FactoryPatchSchema = z.strictObject({
  name: z.string().min(1),
  bank: z.string().min(1).optional(),
  evidence: z.strictObject({
    kind: z.literal('observed'),
    source: z.string().min(1, 'name the unit and its firmware — a patch list moves between them'),
  }),
})

export const SoundSetupSchema = z.strictObject({
  sound: z.string().min(1),
  prep: z.strictObject({ text: z.string().min(1), verified: VerifiedSchema }),
  hint: z.string().min(1).optional(),
})

/**
 * §3/#506. **Whether this recipe's amplitude stage holds a note for as long as the note is held.**
 *
 * A Deluge running `lydian-house` printed *held for 64 steps (4 bars)* against a pad the reader
 * at the machine could not hold, and nothing in the model could have said so. A template authors
 * `HookNote.len`, the resolver hands the hook to whichever voice serves the role, and if that
 * voice cannot hold a note there was no fact anywhere for a rule to read. Invariant 5 says a gap
 * is shown honestly; this one was not expressible, which is worse than unshown.
 *
 * ## One claim, about the amplitude stage and nothing else
 *
 * The *amplitude stage* is whatever decides the voice's level while a note is held — and the
 * manuals refuse to make that one thing. On most boxes it is an envelope routed to the VCA with a
 * sustain level (the MicroFreak's ADS, the Digitone's ADSR, the Minitaur's amplifier EG); on the
 * Mother-32 with `VCA MODE ON` it is a VCA held open with no envelope in the path at all; on the
 * Subharmonicon under a gate it is an AD envelope that holds its peak until the gate ends. The
 * claim is about the *level while the note is held*, not about the shape that produces it, and
 * a vocabulary that said "ADSR" would be wrong about two of those three.
 *
 *  - **`sustains`** — with the note held, the level settles above silence and stays there for
 *    the length of the gate. A sustain level above zero on an envelope routed to the VCA, a VCA
 *    switched always-open, an envelope that holds its peak under a gate.
 *  - **`decays`** — the level falls to silence on its own, whatever the hold. A sustain level of
 *    zero, an AD or a percussion envelope on the VCA, a decay that runs out under a held pad.
 *
 * **A file running out is not a `decays`.** A one-shot sample and a wavetable with no loop both
 * stop under a held note, and both are the *source's* boundary — `sourceAudio.playback.boundary:
 * 'stops-at-end'` (#518), which already owns that fact and cites it per recipe. Recording it here
 * as well would be one fact with two spellings, one drift from disagreeing with itself. The
 * eventual rule over a hook's `len` reads both: a part sounds for the whole hold only where the
 * amplitude stage sustains *and* the file does not run out. #518 wrote down the other half of the
 * same sentence — that `boundary: 'loops'` is not a promise the part sounds, because every
 * Elektron loop entry ends *"also constrained by the AMP page envelope parameters HLD and DEC"*.
 * This is the amplitude's half.
 *
 * ## Per recipe, because the fact is
 *
 * A TubeSynth pad with `Amp Sustain 78` holds and a stab with `Amp Sustain 0` decays, on the same
 * voice of the same box; a Mother-32 holds with `VCA MODE ON` and decays with `SUSTAIN OFF` under
 * `EG`. A device-level flag would be wrong about whichever half it did not mean. It sits beside
 * `sourceAudio` and `soundSetup` rather than inside either, because a voice has an amplitude
 * stage whether it loads a file or makes its own sound — the MicroFreak's is p.56 and the box
 * loads nothing.
 *
 * ## Two other things it is not, and each already has an owner
 *
 *  - **Not the trigger's length.** `Device.noteDuration` (§2.7/#142) says how the *pattern
 *    editor* ends a note — a `LEN` field, a tie, a gate. A `trigger` box there fires a step and
 *    lets the sound's decay be its length, which is a fact about how the box takes a note, not
 *    about whether the amplitude stage could have held it.
 *  - **Not a mute group.** A second voice choking the first is a property of the kit rather than
 *    of either recipe, and is not modelled here.
 *
 * ## Control and evidence
 *
 * `control` names the settings in this recipe that put the amplitude stage where the claim says
 * it is — `Sustain` and `Amp Mod` on the MicroFreak, `Amp Sustain` on the MPC, `VCA MODE` on the
 * Mother-32 — and `RecipeSchema` refuses any name no entry in `params` carries, so the claim
 * cannot rest on a knob the reader is never told to set. `inherent` is a voice that does this
 * with nothing to set. `evidence`
 * is required and is a page or a unit: it is not a `Verified`, because `false` there would say
 * the claim was made and nothing was checked, which is the state this field replaces.
 *
 * The shape matches a `PlaybackClaim`'s part for part, and the types are deliberately its own
 * rather than shared: the two claims are about different things, and a rule or a message written
 * over one must not be able to reach the other by accident.
 *
 * **Absence says nothing was established.** Every shipped recipe predates the field, and a
 * required one would be a claim hundreds of manifests never made. The audit counts each declared
 * claim as one capability fact (§9), beside the playback axes.
 *
 * **What reads it: the schema, the audit, and one sentence in the guide.** `ResolvedRecipeRef`
 * carries the kind, `sustainNotice` (§8/#506) decides whether a hook's hold is one this envelope
 * will not carry out, and both renderers say so above the row. The resolver does not prefer a
 * voice that holds and search eligibility is untouched; that is #506's open question.
 */
export const SUSTAIN_KINDS = ['sustains', 'decays'] as const

export type SustainKind = (typeof SUSTAIN_KINDS)[number]

/**
 * How the amplitude stage comes to be in that state. `parameters` are settings the reader makes
 * here and are checked against this recipe's `params`; `inherent` is a voice that does it with
 * nothing to set.
 */
export type SustainControl =
  | { kind: 'inherent' }
  | { kind: 'parameters'; params: [string, ...string[]] }

export const SustainControlSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('inherent') }),
  z.strictObject({
    kind: z.literal('parameters'),
    // A variadic tuple for `PlaybackControlSchema`'s reason: the non-emptiness is in the type.
    params: z.tuple(
      [z.string().min(1, 'name a parameter of this recipe that sets the amplitude stage, in the words the box prints')],
      z.string().min(1, 'name a parameter of this recipe that sets the amplitude stage, in the words the box prints'),
    ),
  }),
])

/** A page somebody can re-read or a reading somebody took off the unit. */
export type SustainEvidence =
  | { kind: 'manual'; source: string }
  | { kind: 'observed'; source: string }

export const SustainEvidenceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('manual'),
    source: z.string().min(1, 'a sustain claim needs the page that establishes it'),
  }),
  z.strictObject({
    kind: z.literal('observed'),
    source: z.string().min(1, 'a sustain claim needs the unit it was read off'),
  }),
])

export type SustainClaim = {
  kind: SustainKind
  control: SustainControl
  evidence: SustainEvidence
}

export const SustainClaimSchema = z.strictObject({
  kind: z.enum(SUSTAIN_KINDS),
  control: SustainControlSchema,
  evidence: SustainEvidenceSchema,
})

/**
 * §12.4. How a recipe turns the notes a request asks for into sound.
 *
 * The request says *how many notes* the part needs; the recipe says *how this box makes them*,
 * and the two are not the same claim. A triad pad can be a real three-note voice or a chord
 * baked into one sample, and a sampler that plays the second is not thereby polyphonic —
 * `polyphony` on the assignable still means simultaneous notes (§2.2, §12.4) and is not bent
 * to accommodate it.
 *
 *  - `polyphonic-voice` — the voice sounds every note itself, so it needs polyphony of *at
 *    least* the note count. The default: a recipe that says nothing claims nothing special.
 *  - `sampled-chord` — the notes are already inside one sample (or one wavetable, one preset
 *    stab), so polyphony 1 suffices however many notes are heard.
 *
 * It is a property of the *recipe*, not of the device and not of the template: the same
 * assignable can hold a real polyphonic patch under one recipe and a chord sample under
 * another, and only the recipe knows which.
 */
export const REALISATIONS = ['polyphonic-voice', 'sampled-chord'] as const

export type Realisation = (typeof REALISATIONS)[number]
export const RealisationSchema = z.enum(REALISATIONS)

/** A recipe that says nothing sounds its notes itself. Silence is not a claim of cleverness. */
export function realisationOf(recipe: Recipe): Realisation {
  return recipe.realisation ?? 'polyphonic-voice'
}

/**
 * The **floor** on one assignable's polyphony for this recipe to deliver `notes` simultaneous
 * notes — callers compare with `<=`, so more polyphony than this is always fine and a three-note
 * part is served perfectly well by an eight-voice track. This is capacity *within* a single
 * voice, never a count of voices: a request is served by exactly one assignable (§12.4), and
 * nothing here spreads it over several.
 *
 * A sampled chord is one note as far as the voice is concerned, whatever is heard; anything else
 * needs the whole count.
 */
export function requiredVoicePolyphony(recipe: Recipe, notes: number): number {
  return realisationOf(recipe) === 'sampled-chord' ? 1 : notes
}

/**
 * §12.4/#85. **How many notes this patch can actually sound**, which is not always what the box
 * can.
 *
 * `realisation` is demand-side: `sampled-chord` says a patch needs *fewer* voices than the
 * request implies. There was no supply-side counterpart, and two minilogue xd controls are
 * exactly that — UNISON stacks all four voices onto one note, *"as a mono synth"* (p.17), and a
 * non-zero VOICE MODE DEPTH under POLY halves four into two by stacking a pair per key.
 * `Assignable.polyphony: 4` stays correct and stays 4: it is a fact about the box, and what a
 * patch spends is a fact about the patch.
 *
 * Without this a UNISON recipe could be handed a dyad, or a DUO one a triad, and nothing would
 * catch it — every cited range still right, `requiredVoicePolyphony` still satisfied, and a guide
 * that reads as correct describing a patch that cannot play the part.
 *
 * The lower of the two, because both are real limits: a four-voice box cannot exceed four, and a
 * patch that stacks them cannot exceed what it stacked them into.
 */
export function patchVoiceCeiling(recipe: Recipe, assignablePolyphony: number): number {
  const cap = recipe.patchPolyphony
  return cap === undefined ? assignablePolyphony : Math.min(assignablePolyphony, cap)
}

/**
 * §7.1 ranks a `polyphonic-voice` recipe ahead of a `sampled-chord` one when both can carry a
 * part of more than one note, and ranks it ahead of character fidelity. A chord sample does
 * transpose, so it follows a progression; what it cannot do is change shape — no re-voicing, no
 * inversion, no quality it was not recorded with (§4.1). That is still a limit on what the part
 * can *do*, where a substituted character only approximates how it sounds.
 */
export function realisationRank(recipe: Recipe): number {
  return realisationOf(recipe) === 'polyphonic-voice' ? 0 : 1
}

/**
 * §2.3/#25. **What one recipe spends of a device-global resource** — see `ResourceSpec`.
 *
 * `amount` omitted means one, which is what a slot-shaped resource always costs. A recipe that
 * declares nothing spends nothing, and that is the ordinary case: every recipe in the library
 * was written before this field existed and none of them had to change.
 *
 * ## `sharedAs`, and the thing it exists to stop being counted twice
 *
 * The budget is spent by **a patch loaded into the box**, and a recipe id is only *usually* the
 * name of one. The Tracker Mini is where the two come apart: recipe lookup keys on
 * `poolId ?? voiceId` (§2.2), so a synth recipe authored for one pool cannot reach the other, and
 * `onBothPools` writes every synth-based recipe twice — identical but for `id`, `voice` and a
 * routing line. Those twins are **one patch**. Counting them as two would refuse the fourth part
 * on a box holding three patches while only two are loaded, which is the same class of false
 * statement as the guide this whole field exists to prevent, pointing the other way.
 *
 * So the unit is the sharing key, and the recipe id is its default. An ordinary recipe writes
 * nothing and gets its own id, which is what makes every existing consumption correct without
 * saying anything; twins written from one source declare that source's id and cost one between
 * them. It is per *consumption* rather than per recipe because a recipe may spend two different
 * resources whose identity is shared differently — one patch in the slot, one voice per part.
 *
 * `DeviceSchema` refuses two recipes that share a key for one resource and disagree about the
 * amount: the pair claims to be one thing, and one thing has one cost.
 */
export type ResourceUse = {
  /** A resource this device declares. `DeviceSchema` refuses one it does not. */
  resource: string
  /** How much of it, defaulting to 1. */
  amount?: number
  /**
   * What is *actually* being loaded, where several recipe records are one of it. Defaults to the
   * recipe's own id, which is right for every recipe that is the only copy of itself.
   */
  sharedAs?: string
}

export const ResourceUseSchema = z.strictObject({
  resource: z.string().min(1),
  amount: z.int().min(1).optional(),
  sharedAs: z.string().min(1).optional(),
})

/**
 * §2.3/#25. What this consumption loads, as the resolver counts it. The recipe's own id unless
 * the recipe says otherwise — see `ResourceUse.sharedAs`.
 *
 * One function rather than `use.sharedAs ?? recipe.id` written at each site, because the default
 * is the whole of the rule for every recipe in the library and a second spelling of it could
 * drift: the search charges on this, the search's feasibility test reads it, and `DeviceSchema`
 * validates against it.
 */
export function sharedAs(recipe: Recipe, use: ResourceUse): string {
  return use.sharedAs ?? recipe.id
}

/**
 * `verified` here is a *default citation* only. It is inherited by any param, patch entry or
 * articulation entry that does not carry its own (§3.1) — all three of those now genuinely
 * carry one, which they did not until #49. It is not itself a provenance state.
 */
export type Recipe = {
  id: RecipeId
  role: Role
  character: Character
  /** Matches `poolId ?? voiceId` (§2.2). */
  voice: string
  /**
   * §2.2/#86. **Which configuration this recipe puts the track in**, naming a mode the voice
   * declares. Required on a voice that declares modes and refused on one that does not.
   *
   * Choosing a recipe therefore chooses the mode, which is why this needs no rig state and no
   * new permalink field: it is a consequence of an allocation the resolver already makes. What it
   * decides is how the track is *addressed* — see `TrackMode` and `triggerNoteFor`.
   */
  mode?: string
  /**
   * §4.1/#369. **What a note does on this recipe, where it is not a pitch** — see `NoteAddressing`.
   *
   * **Here only for a voice that declares no modes.** Where a voice has a mode table the addressing
   * belongs to the mode, because that is what the mode table *is*, and `DeviceSchema` refuses this
   * field on a moded voice for the same reason it refuses a pool that declares both a note and a
   * table: one fact with two spellings is one drift from disagreeing with itself. The Tracker Mini
   * and the Digitakt II therefore mark a mode; the boxes with no modes mark the recipe.
   *
   * It is on the recipe rather than the voice because a sliced instrument is what a recipe *loads*,
   * not what a track *is* — the same pool holds a whole-sample chop and a Beat Slice one, and a
   * voice-wide field would be wrong about whichever it did not mean.
   */
  noteAddressing?: NoteAddressing
  title: string
  /** §12.4. How the notes are made. Omitted means `polyphonic-voice`. */
  realisation?: Realisation
  /**
   * §3/#101. **A sample or file asset this recipe's voice does not generate**, which the reader
   * has to go and load. Before `params` because that is the order it happens: a cutoff on a track
   * with nothing loaded is a setting with no subject.
   *
   * #516 narrowed this to files alone. Selecting a sound the box already generates is
   * `soundSetup` below, and the two are different reader actions with different failure modes.
   */
  sourceAudio?: SourceAudio
  /**
   * §3/#516. **Which of the box's own sounds this recipe plays, and how to get at it** — see
   * `SoundSetup`.
   *
   * Beside `sourceAudio` rather than inside it, and never with it: the two make opposite claims
   * about the voice, and the schema refuses the pair below.
   */
  soundSetup?: SoundSetup
  /**
   * §3/#553. **A factory patch on this box that arrives at this sound already**, for a reader who
   * would rather load it than dial it.
   *
   * **Not `soundSetup`, and the difference is what each is for.** `soundSetup` is how a reader
   * *gets a sound at all* on a box whose voice is chosen rather than built — the EP-40's supertone
   * engine, where the recipe carries one parameter because there is nothing else to set. This is
   * the opposite case: the recipe below builds the sound in full from cited values, and this says
   * the box also ships one like it. Delete it and the recipe still works; delete a `soundSetup`
   * and the recipe says nothing.
   *
   * **By name, never by bank and slot.** Slots move across firmware and across any owner who has
   * reordered their banks, so a number would be wrong for most readers and unfalsifiable for the
   * rest. A name is searchable on the box. That is a rule about what identifies the patch; where
   * it *sat* when somebody looked is `ShippedPatch.slot` on the device-level list (#629), an
   * address nothing keys on, and this pairing does not repeat it.
   *
   * **`observed` only, and the schema enforces it here.** Every pairing so far came off a unit:
   * the Muse's manual counts 224 on p.12 and names none, and the Subsequent 37's omits them
   * entirely. The firmware goes in the source string the way every other `observed` cite carries
   * it, because a patch list is a thing that changes between releases. A maker *can* print the
   * names — the minilogue xd's manual does, and `Device.factoryPatches` accepts that page (#617)
   * — and this field is widened to match when a recipe first pairs with a printed name rather
   * than ahead of it.
   *
   * The *match* is the library's judgement and stays uncited, which is the same split `verified`
   * already draws: what exists is evidence, which one to reach for is taste.
   */
  factoryPatch?: FactoryPatch
  /**
   * §3/#506. **Whether the amplitude stage holds a note for as long as it is held** — see
   * `SustainClaim`. Beside both of the above rather than inside either: a voice has an amplitude
   * stage whether it loads a file or makes its own sound, and the claim is about that stage, not
   * the source.
   */
  sustain?: SustainClaim
  /**
   * §12.4/#85. The most simultaneous notes this patch can sound, when that is fewer than the
   * voice offers — a UNISON or mono-legato mode, a pair-per-key stack. Omitted means the patch
   * spends nothing the box does not have, which is the ordinary case and the pre-#85 behaviour.
   */
  patchPolyphony?: number
  /**
   * §2.3/#25. What loading this patch spends of the box's global budgets — see `ResourceUse`.
   * Omitted means nothing, which is what nearly every recipe on nearly every box costs.
   */
  consumes?: ResourceUse[]
  params: AuthoredParam[]
  patch?: PatchEntry[]
  articulation?: ArticulationEntry[]
  routing?: string
  /**
   * §3.7/#496. **The half of `routing` that is about the box rather than about this sound**, split
   * out so a surface laying every recipe open can say it once.
   *
   * Six device folders route every recipe through one shared constant — *Plays its own 8-step
   * analog sequencer…*, *played from MIDI IN or EXT IN PITCH/GATE…* — because it is the first
   * thing a reader of any one of those recipes needs. On the kit page (§3.7) the same recipes are
   * open at once, and the Cascadia printed 194 identical characters eight times, two thirds of
   * that page's routing prose (#496).
   *
   * **§8 repeats it too — once per routed part, not once per box — and #496 left that alone on
   * purpose.** A guide is not exempt because repetition is right there; it is untouched because
   * the measured case is mild and the fix is not free. Swept over every shipped direction, seeds
   * 0-23 and four rig shapes, no guide put any of these six preambles on a page more than twice,
   * against the eight and fifteen the kit pages carried. Hoisting in §8 would move guide bytes,
   * and the guide goldens are the byte contract that proves a rendering change changed nothing it
   * did not mean to. So the halves compose back into exactly the string that was there before —
   * see `recipeRouting`, which is what §8 and the audits read — and §8 can hoist the day a
   * direction makes a second occurrence worth a golden diff.
   *
   * **Authored, never computed.** The alternative was a longest common prefix over the rendered
   * strings, and a prefix that happens to match is not the same claim as a fact an author marked
   * as being about the box: it would hoist a coincidence the day two recipes opened alike, and
   * stop hoisting the day one of them gained a comma.
   */
  routingPreamble?: string
  /**
   * §3.7/#496. How `routing` attaches to `routingPreamble`: as a clause of its sentence rather
   * than as a new one. Omitted means a new sentence, which is what five of the six folders do.
   *
   * The join is prose and cannot be guessed. The Matriarch's twenty recipes read *…or over MIDI
   * IN, VOICE MODE 1 so all four oscillators sound one note*; the DFAM's read *…the TEMPO knob is
   * then ignored. No patch cable…*. Composing both with a full stop would rewrite twenty routing
   * lines, and #496 is a rendering fix: no guide byte moves.
   */
  routingJoin?: 'clause'
  verified?: Verified
}

export const RecipeSchema = z
  .strictObject({
    id: z.string().min(1),
    role: RoleSchema,
    character: CharacterSchema,
    voice: z.string().min(1),
    mode: z.string().min(1).optional(),
    noteAddressing: NoteAddressingSchema.optional(),
    title: z.string().min(1),
    realisation: RealisationSchema.optional(),
    sourceAudio: SourceAudioSchema.optional(),
    soundSetup: SoundSetupSchema.optional(),
    factoryPatch: FactoryPatchSchema.optional(),
    sustain: SustainClaimSchema.optional(),
    patchPolyphony: z.int().min(1).optional(),
    consumes: z.array(ResourceUseSchema).min(1).optional(),
    params: z.array(AuthoredParamSchema),
    patch: z.array(PatchEntrySchema).min(1).optional(),
    articulation: z.array(ArticulationEntrySchema).min(1).optional(),
    routing: z.string().min(1).optional(),
    routingPreamble: z.string().min(1).optional(),
    routingJoin: z.literal('clause').optional(),
    verified: VerifiedSchema.optional(),
  })
  /*
   * §3/#516. **A voice either generates the sound or it does not.** `sourceAudio` says the reader
   * has to supply a file; `soundSetup` says the box already holds the sound and names the gesture
   * that reaches it. Both on one recipe is a recipe that has not decided which of its two voices
   * it is describing.
   *
   * This is a schema rule rather than an authoring convention because the rules written over
   * `sourceAudio` read it as a fact about the voice. #506's source-length sweep demands a duration
   * of every recipe fed from a file on a role some hook holds for a bar; the EP–40's supertone
   * recipes matched it while loading nothing, and #517 shipped an exclusion list of one to get
   * past that. The list is gone, and this refusal is what replaced it — the sweep asks one
   * question of one field and the schema guarantees the answer means what it says.
   */
  .refine((r) => !(r.sourceAudio !== undefined && r.soundSetup !== undefined), {
    message:
      'a recipe plays a file (`sourceAudio`) or a sound the box makes (`soundSetup`), never both — the two make opposite claims about the voice (§3/#516)',
    path: ['soundSetup'],
  })
  /*
   * §3/#518. **Every parameter a playback claim names is one this recipe authors**, and the
   * schema checks all of them, on all three axes.
   *
   * The claim is that these settings, in this recipe, are what loop or stretch or gate the file.
   * A name matching nothing in `params` reads as evidence and carries none, which is the failure
   * `capabilityEvidence`'s closed path set is for (§2.6) and the one a patch entry naming an
   * undeclared jack has been refused for since §3.3.
   *
   * **Every name, not the first one.** The MPC's loop is four parameters at once (p.212, p.215,
   * p.216), so checking one of them would leave three unchecked in the case the list exists for.
   * Each failure is reported at its own index, because an author fixing a conjunction needs to
   * know which of the four names is wrong.
   *
   * An `inherent` control is left alone because there is nothing to check: it says the box does
   * this with no setting to make, and the citation the claim already carries is the whole of the
   * evidence. Demanding a parameter there is what pushes an author into naming an adjacent one.
   *
   * It is here rather than inside `SourceAudioSchema` because that shape cannot see `params`.
   */
  .superRefine((r, ctx) => {
    const playback = r.sourceAudio?.playback
    if (playback === undefined) return
    const authored = new Set(r.params.map((param) => param.name))
    for (const axis of PLAYBACK_AXES) {
      const control = playback[axis]?.control
      if (control?.kind !== 'parameters') continue
      control.params.forEach((name, i) => {
        if (authored.has(name)) return
        ctx.addIssue({
          code: 'custom',
          message: `sourceAudio.playback.${axis} names parameter '${name}', which this recipe does not set — the claim is about a setting the reader makes here (§3/#518)`,
          path: ['sourceAudio', 'playback', axis, 'control', 'params', i],
        })
      })
    }
  })
  /*
   * §3/#553. **`factoryPatch` and `soundSetup` answer opposite questions and cannot both apply.**
   * `soundSetup` says the voice is *chosen* rather than built, so the recipe sets almost nothing;
   * `factoryPatch` says the recipe builds the sound in full and the box happens to ship one like
   * it. A recipe claiming both is claiming its parameters are and are not the sound.
   */
  .refine((r) => !(r.factoryPatch !== undefined && r.soundSetup !== undefined), {
    message:
      'a recipe either selects a built-in sound (`soundSetup`) or builds one a factory patch also reaches (`factoryPatch`) — not both (§3/#553)',
    path: ['factoryPatch'],
  })
  /*
   * §3/#506. **Every parameter a sustain claim names is one this recipe authors.** The claim is
   * that these settings, in this recipe, are what hold the amplitude stage open; a name matching
   * nothing in `params` is evidence that carries none. Its own rule rather than a branch of the
   * playback one above, because the two claims are about different things and an author fixing
   * one should be told which — the message and the path say `sustain`.
   */
  .superRefine((r, ctx) => {
    const control = r.sustain?.control
    if (control?.kind !== 'parameters') return
    const authored = new Set(r.params.map((param) => param.name))
    control.params.forEach((name, i) => {
      if (authored.has(name)) return
      ctx.addIssue({
        code: 'custom',
        message: `sustain names parameter '${name}', which this recipe does not set — a sustain claim rests on a setting the reader makes here (§3/#506)`,
        path: ['sustain', 'control', 'params', i],
      })
    })
  })
  /*
   * §8/#548. **Two parameters in one scope may not share a name.** A guide's parameter list is
   * flat rows of `name` and `value`, so a repeated name inside one scope is two rows a reader
   * cannot tell apart — the Digitone II printed `RSET ON` and `RSET OFF` on one part, with
   * position as the only clue, which is no clue at §8's viewing distance.
   *
   * **Scoped separately is fine and is why this keys on the pair.** The same silkscreen word can
   * be a per-part control and a pattern-wide one — the Digitone's `FDBK` is the SYN1 feedback on
   * the part and the DELAY page's feedback at `pattern` — and those render in different sections,
   * so a reader never sees them together.
   *
   * The repair is to qualify the name with the box's own page or section, never to lean on a
   * `note`: invariant 4 makes names ink and notes the layer a reader skips. `behringer-crave`
   * states the constraint on the qualifier — it has to come off the page too.
   */
  .superRefine((r, ctx) => {
    const seen = new Map<string, number>()
    r.params.forEach((param, i) => {
      const key = `${param.name}\u0000${param.scope ?? ''}`
      const first = seen.get(key)
      if (first === undefined) {
        seen.set(key, i)
        return
      }
      ctx.addIssue({
        code: 'custom',
        message: `two parameters are named '${param.name}' in the same scope — a guide prints them as two rows a reader cannot tell apart, so qualify the name with the page it is on (§8/#548)`,
        path: ['params', i, 'name'],
      })
    })
  })
  // §3.7/#496. A preamble is one half of a routing line, so the other half has to exist. Without
  // this a folder could put its whole routing in the shared field, where the kit page would hoist
  // it into the header and the sound itself would say nothing at all.
  .refine((r) => !(r.routingPreamble !== undefined && r.routing === undefined), {
    message:
      'routingPreamble is the shared half of a routing line — the sound-specific half goes in `routing` (§3.7)',
    path: ['routing'],
  })
  // The join describes how one field meets another, so it needs both of them.
  .refine((r) => !(r.routingJoin !== undefined && r.routingPreamble === undefined), {
    message: 'routingJoin says how `routing` attaches to `routingPreamble`, so it needs one (§3.7)',
    path: ['routingJoin'],
  })
  // `recipeRouting` supplies the punctuation the halves meet on, and the kit header prints the
  // preamble as a sentence of its own. A preamble that ends in its own stop or comma gets one of
  // each in a guide and a stray mark in the header, and neither would fail anything.
  .refine((r) => !/[.,;:]$/.test(r.routingPreamble ?? ''), {
    message:
      'routingPreamble carries no trailing punctuation — `recipeRouting` supplies the join (§3.7)',
    path: ['routingPreamble'],
  })

/**
 * §3.7/#496. **A recipe's routing as one string**: the shared preamble, the join, and the recipe's
 * own half, composed back into the sentence a device folder used to write whole.
 *
 * Every reader but the kit surfaces goes through this — §8's part block, the web guide's routing
 * line, and `lib/core/inert.ts`'s walk over what a recipe *says*, which has to see all of it or it
 * starts raising a module the preamble already points. The kit surfaces are the one exception:
 * they hoist the preamble into the page header and print the halves apart (§3.7).
 *
 * Undefined in, undefined out. A recipe with no `routing` has no preamble either — `RecipeSchema`
 * refuses that pair — so there is nothing to compose.
 */
export function recipeRouting(
  recipe: Pick<Recipe, 'routing' | 'routingPreamble' | 'routingJoin'>,
): string | undefined {
  const { routing, routingPreamble, routingJoin } = recipe
  if (routing === undefined || routingPreamble === undefined) return routing
  return `${routingPreamble}${routingJoin === 'clause' ? ',' : '.'} ${routing}`
}

// ---------------------------------------------------------------------------
// §2.3 Device manifest
// ---------------------------------------------------------------------------

/**
 * §2.3. What the box *is*, as a closed list.
 *
 * Closed on purpose: the kind drives the picker's filter, and a free-text kind would make that
 * filter a list of typos. It is **not** one of invariant 3's four shared vocabularies — a kind is
 * a fact about hardware, not a term templates and devices meet on — but the same discipline
 * applies for a different reason. Adding one widens a filter every user sees, so a kind earns its
 * place only when the alternatives would make a manifest *say something false*, never when they
 * would merely be a loose fit.
 *
 * `sequencer` is here because both alternatives failed that test for a Eurorack sequencer with no
 * sound engine at all. `semi-modular` implies a normalised audio instrument — the Cascadia's whole
 * point is that it makes a sound with nothing patched — and would imply voices, assignables and
 * recipes for a box that has none. `groovebox` implies self-contained sound generation, which is
 * the one thing such a box is defined by not doing. §2.4 already says a device with no voices is
 * modelled properly rather than special-cased; this is that rule reaching the kind list.
 *
 * The order here is not a display order. `kindsPresent` derives the picker's options from the
 * registry in first-mention order, so nothing reads this array's sequence.
 */
export const DEVICE_KINDS = [
  'drum-machine',
  'groovebox',
  'sampler',
  'sequencer',
  'synth',
  'semi-modular',
  'mixer-recorder',
  'fx-processor',
] as const

export type DeviceKind = (typeof DEVICE_KINDS)[number]
export const DeviceKindSchema = z.enum(DEVICE_KINDS)

/**
 * §7.4. `preferredSource` is the one *topology judgement* a manifest is allowed to make: "this
 * box's job in a rig is to drive it". A dedicated sequencer or transport says `true`; everything
 * else omits the field.
 *
 * It is deliberately not derivable, and `kind` in particular cannot answer it. The library's two
 * `mixer-recorder`s make the point on real data: the Model 2400 is the one box that claims this
 * field, and the LiveTrak L-8 cannot send clock at all. Same kind, opposite ends of the topology.
 * Whether a box's job is to drive a rig is a fact about how it is used, which is exactly the sort
 * of thing §2.3 says the manifest states rather than the engine infers.
 *
 * (This argument used to be made with "a groovebox and a dedicated sequencer can both be
 * `groovebox`", which stopped being true when §2.3 gained a `sequencer` kind. The claim survives
 * the loss of that example; it did not depend on it.)
 *
 * Omitted, never `false`, when the device makes no claim: absent and "explicitly not preferred"
 * would rank identically and the second spelling only invites an author to write it out eleven
 * times. It is meaningless without `canSendClock`, and the schema refuses that combination
 * rather than silently ignoring it.
 *
 * **A manifest may record what it read** at `clock.preferredSource` in `capabilityEvidence`
 * (§2.6) — a citation for the page that says what the box is for, or an `unknown` saying
 * somebody looked and the manual states only what it can do. Optional, like every scalar fact
 * in that map, and accepted whether or not the field is declared, because the omission is the
 * thing most manifests have to account for. What it must not carry is a `canSendClock` page:
 * that proves a capability, and the whole point of this field is that a capability is not a job.
 */
/**
 * §7.4/#104. **What to set on this box so that it actually emits clock over a transport.**
 *
 * `canSendClock` says a box *can* drive a rig. On plenty of boxes that is a capability behind a
 * switch, and the guide was naming a clock source without ever saying how to turn it on: the rig
 * phase said "Tracker Mini over `midi-din`. Sync everything else to it", and a reader who did
 * exactly that got silence, because clock output on that box is routed in a menu (Off / USB /
 * MIDI Out jack / USB + MIDI Out jack, p.54) and nothing in the guide mentioned the menu. Every
 * later phase depends on the transport running, so one unstated setting stalls the whole guide.
 *
 * **Per transport, because the setting is.** The same menu takes `USB` for a USB rig and
 * `MIDI Out jack` for a MIDI one, and printing the wrong one is worse than printing neither.
 *
 * `path` and `value` are the box's own words, and stay in the box's own words: `Config > MIDI >
 * Clock Out`, not "the clock output setting". §8 is read at the machine, and a reader is looking
 * for that string on a screen.
 *
 * **The page is required and no longer a field here** (§2.6/#22): it sits at
 * `clock.sourceSetup[<transport>]` in the device's `capabilityEvidence`, and `DeviceSchema`
 * refuses a setup with no entry. A menu path has a page, or somebody looked and the manual does
 * not print one, or nobody looked — three states now where the field had two, and there is still
 * nothing to inherit from: this is device data and no recipe is above it.
 *
 * **Nothing here is derived and nothing is guessed.** A box that needs no setting declares none,
 * and a box whose manual does not print one declares none either; both render as they do today,
 * which is the honest gap rather than an invented menu path (invariant 5).
 */
export type ClockSourceSetup = {
  /** Which transport this enables. Must be one the device declares. */
  transport: ClockTransport
  /** The menu path, as the box prints it: 'Config > MIDI > Clock Out'. */
  path: string
  /** The option to select there, in the menu's own words: 'MIDI Out jack'. */
  value: string
  /** Anything a reader would otherwise have to discover at the machine. */
  note?: string
}

export const ClockSourceSetupSchema = z.strictObject({
  transport: ClockTransportSchema,
  path: z.string().min(1),
  value: z.string().min(1),
  note: z.string().min(1).optional(),
})

/**
 * §2.3/§7.4. **Clock is directional, and on some boxes the two directions are different wires.**
 *
 * `transport` used to be the whole answer: one list, read as "this is how clock moves in and out
 * of this box". That is true of almost everything, and false in a way nothing could express of
 * the Mother-32 — it *receives* clock over MIDI DIN and over an analog clock at `IN · TEMPO`, and
 * *sends* it only as pulses out of `OUT · ASSIGN`. It has no MIDI output of any kind. The two
 * sets do not merely differ, they do not intersect.
 *
 * Declaring one list for both directions made the guide print a falsehood, and not a subtle one.
 * §7.4 ranks transports `midi-din > usb` when it picks a source, reading that ranking off the
 * undirected list — so a rig with the Mother-32 as its highest-ranked sender was told **"Clock
 * source — Mother-32 over `midi-din`. Sync everything else to it."** over a socket the box does
 * not have. That is invariant 5's failure in the one place a reader cannot check it against the
 * panel: a capability stated with a wire that does not exist.
 *
 * **`transport` keeps its meaning — every transport this box carries clock on, in any direction**
 * — and the two optional fields below narrow it per direction. That is what makes this change
 * cost nothing at the twelve manifests that were already symmetric: they omit both fields and
 * mean exactly what they meant before. A box states an asymmetry only when it has one, and the
 * schema then holds `transport` to being the union of the two, so the undirected list can never
 * drift into naming a transport neither direction uses.
 *
 * **Read through `sendTransports` / `receiveTransports`, never off these fields.** The defaults
 * are two rules (an absent list means all of `transport`; a `false` capability means none at
 * all), and a consumer that reimplements them is the way this asymmetry gets lost again.
 */
export type ClockSpec = {
  canSendClock: boolean
  canReceiveClock: boolean
  /** Every transport this box carries clock on, **in either direction**. */
  transport: ClockTransport[]
  /**
   * The subset of `transport` clock can *leave* by. Omitted when that is all of them, which is
   * the common case and the reason this is not a required field.
   */
  sendTransport?: ClockTransport[]
  /** The subset of `transport` clock can *arrive* by. Omitted when that is all of them. */
  receiveTransport?: ClockTransport[]
  preferredSource?: boolean
  /** §7.4/#104. How to make this box emit clock, per transport. */
  sourceSetup?: ClockSourceSetup[]
}

/**
 * §7.4. The transports clock can **leave** this box by, and the only sound way to ask.
 *
 * Three states folded into one answer: a box that cannot send clock sends over nothing whatever
 * its `transport` list says, a box that declared `sendTransport` means that list, and a box that
 * declared none means all of `transport`. Every one of those is a rule about defaults rather than
 * data, which is exactly why it lives here once instead of at each of the five call sites that
 * need it.
 */
export function sendTransports(device: Device): readonly ClockTransport[] {
  if (!device.clock.canSendClock) return []
  return device.clock.sendTransport ?? device.clock.transport
}

/** §7.4. The transports clock can **arrive** at this box by. The mirror of `sendTransports`. */
export function receiveTransports(device: Device): readonly ClockTransport[] {
  if (!device.clock.canReceiveClock) return []
  return device.clock.receiveTransport ?? device.clock.transport
}

/** §7.4. Can this box follow a clock arriving over `transport`? */
export function canFollow(device: Device, transport: string): boolean {
  return receiveTransports(device).includes(transport)
}

/**
 * §8/§10. **Which wires an inventory line may name, and whether it has to say which way.**
 *
 * Three renderers print this — `lib/core/render.ts`'s rig inventory, `components/guide/format.ts`
 * and `lib/studio/device-page.ts` — and by the standing rule they each write their own *words*.
 * The four cases below are not words: they are one question with one right answer, and the same
 * thing `clockSourceSetup` is shared for. Restating them three times is how the box that needed
 * the distinction ends up described correctly in one place and wrongly in the other two.
 *
 * `both` is the overwhelmingly common answer and keeps the rendering that existed before
 * directions did — one list, no labels, because with the two directions equal a label would be
 * noise on every device in the library but one.
 */
export type ClockWires =
  | { kind: 'none' }
  | { kind: 'both'; transport: readonly ClockTransport[] }
  | { kind: 'split'; send: readonly ClockTransport[]; receive: readonly ClockTransport[] }

export function clockWires(device: Device): ClockWires {
  const send = sendTransports(device)
  const receive = receiveTransports(device)
  // Naming a wire implies a clock travels on it, so a box with neither capability names none.
  if (send.length === 0 && receive.length === 0) return { kind: 'none' }
  // One-directional: the claim beside this already says which way ("receives clock only"), so the
  // list needs no label — and it is that direction's list, never the undirected one.
  if (send.length === 0) return { kind: 'both', transport: receive }
  if (receive.length === 0) return { kind: 'both', transport: send }
  const same =
    send.length === receive.length && send.every((t) => receive.includes(t))
  return same ? { kind: 'both', transport: send } : { kind: 'split', send, receive }
}

/**
 * §7.4/#104. The setup this box needs to drive a rig over `transport`, or nothing.
 *
 * One lookup shared by both renderers rather than two. The project's standing rule is that the
 * Markdown renderer and the React one **do not share code** — a sentence appears in both only
 * because someone wrote it in both, in the same words — and that rule is about *prose*. Which
 * entry matches is not prose: it is the same question with one right answer, and two copies of
 * it are two things to keep in step for no benefit. The wording around it stays written twice.
 */
export type ResolvedClockSourceSetup = ClockSourceSetup & { evidence: CapabilityEvidence }

export function clockSourceSetup(
  device: Device,
  transport: ClockTransport,
): ResolvedClockSourceSetup | undefined {
  const setup = device.clock.sourceSetup?.find((s) => s.transport === transport)
  if (setup === undefined) return undefined
  // §2.6. The authored shape carries the menu path; the map carries who checked it. They are
  // joined here, once, so neither renderer has to know the path spelling.
  return { ...setup, evidence: requiredEvidence(device, clockSourceSetupFact(transport)) }
}

/**
 * §8/#103. **What a reader has to know about the sockets this rig's clock actually uses.**
 *
 * A `JackSpec.note` is "anything a name alone would mislead a reader about", and the sockets
 * carrying clock are exactly where that bites: the Tracker Mini's MIDI jacks are 3.5mm TRS and
 * need the supplied **Type B** adapter for a 5-pin cable (p.13, p.284). Type B is the uncommon
 * one. A reader who reaches for a Type A gets silence, with nothing on screen to explain it, on
 * the phase whose whole job is "what do I plug where".
 *
 * **Filtered by the resolved transport**, so a USB rig is not told about a MIDI adapter it will
 * never touch, and **deduped**, because that note is true of the In and the Out both and the
 * manifest rightly states it on each — a guide that printed it twice would read as two different
 * warnings about two different problems.
 *
 * Deduped on the note *and its citation*: two jacks saying the same thing on different pages are
 * two claims, and merging them would put one page's name to the other's sentence.
 */
export type ClockJackNote = {
  /** The jacks this is about, in manifest order: 'MIDI Out', 'MIDI In'. */
  jacks: string[]
  note: string
  /** §2.6. Fetched from `capabilityEvidence` at `jacks[<id>]`, not carried by the jack. */
  evidence: CapabilityEvidence
}

/**
 * A dedup key for one piece of evidence. Not `JSON.stringify`: key order in an object literal is
 * an authoring accident, and two identical citations written in the other order must not read as
 * two claims.
 */
export function evidenceKey(evidence: CapabilityEvidence): string {
  if (evidence === false) return 'false'
  switch (evidence.kind) {
    // The reason *is* the claim in these two, so two findings that read differently are two
    // findings however alike their kind (§2.6/#120).
    case 'unknown':
    case 'unread':
      return `${evidence.kind}\u0000${evidence.reason}`
    // Both halves, for the reason above and the reason below: a non-claim carries a page and a
    // sentence, and either one differing makes it a different claim.
    case 'cited-against':
      return `cited-against\u0000${evidence.reason}\u0000${evidence.cite.kind}\u0000${evidence.cite.source}`
    // Three parts, for the same reason `cited-against` has four: each is part of the claim, and
    // any one differing makes it a different finding.
    case 'partly':
      return `partly\u0000${evidence.proven}\u0000${evidence.open}\u0000${evidence.cite.kind}\u0000${evidence.cite.source}`
    default:
      return `${evidence.kind}\u0000${evidence.source}`
  }
}

export function clockJackNotes(device: Device, transport: ClockTransport): ClockJackNote[] {
  const byClaim = new Map<string, ClockJackNote>()
  for (const jack of device.jacks ?? []) {
    if (jack.note === undefined) continue
    if (!(jack.clock ?? []).includes(transport)) continue
    const evidence = requiredEvidence(device, jackFact(jack.id))
    const key = `${jack.note}\u0000${evidenceKey(evidence)}`
    const seen = byClaim.get(key)
    if (seen === undefined) {
      byClaim.set(key, { jacks: [jack.id], note: jack.note, evidence })
    } else {
      seen.jacks.push(jack.id)
    }
  }
  return [...byClaim.values()]
}

export const ClockSpecSchema = z
  .strictObject({
    canSendClock: z.boolean(),
    canReceiveClock: z.boolean(),
    transport: z.array(ClockTransportSchema).min(1),
    sendTransport: z.array(ClockTransportSchema).min(1).optional(),
    receiveTransport: z.array(ClockTransportSchema).min(1).optional(),
    preferredSource: z.boolean().optional(),
    sourceSetup: z.array(ClockSourceSetupSchema).min(1).optional(),
  })
  .refine((c) => !(c.preferredSource === true && !c.canSendClock), {
    message: 'clock.preferredSource requires canSendClock',
    path: ['preferredSource'],
  })
  // A direction's transport list without the capability describes a state that cannot exist, and
  // the same refusal `preferredSource` and `sourceSetup` already get: the alternative is a field
  // silently ignored, which is how a manifest comes to say something the engine never reads.
  .refine((c) => !(c.sendTransport !== undefined && !c.canSendClock), {
    message: 'clock.sendTransport requires canSendClock',
    path: ['sendTransport'],
  })
  .refine((c) => !(c.receiveTransport !== undefined && !c.canReceiveClock), {
    message: 'clock.receiveTransport requires canReceiveClock',
    path: ['receiveTransport'],
  })
  // `transport` stays the union, so a per-direction list can only ever *narrow* it. Without this
  // a manifest could send over a transport it never declared, and every consumer that still reads
  // the undirected list — the device page, the jack checks — would be reasoning from a short list.
  .refine((c) => (c.sendTransport ?? []).every((t) => c.transport.includes(t)), {
    message: 'every clock.sendTransport must appear in clock.transport',
    path: ['sendTransport'],
  })
  .refine((c) => (c.receiveTransport ?? []).every((t) => c.transport.includes(t)), {
    message: 'every clock.receiveTransport must appear in clock.transport',
    path: ['receiveTransport'],
  })
  // The other half of "union": with both directions stated, a transport in neither is one no
  // clock can travel on, which makes `transport` a claim about a wire nothing uses. Only checked
  // when both are declared — with one absent it defaults to all of `transport` and the union is
  // total by construction.
  .refine(
    (c) =>
      c.sendTransport === undefined ||
      c.receiveTransport === undefined ||
      c.transport.every((t) => c.sendTransport?.includes(t) || c.receiveTransport?.includes(t)),
    {
      message:
        'clock.transport must be the union of sendTransport and receiveTransport: a transport in neither carries no clock',
      path: ['transport'],
    },
  )
  // #104. The same three checks `JackSpec.clock` gets, for the same reason: a setup naming a
  // transport this box does not carry can never be reached, one on a box that cannot send clock
  // describes a state that does not exist, and two for one transport leaves the renderer picking
  // which menu path a reader should follow.
  .refine((c) => !(c.sourceSetup !== undefined && !c.canSendClock), {
    message: 'clock.sourceSetup requires canSendClock',
    path: ['sourceSetup'],
  })
  // **A send transport, not merely a declared one** (§7.4/#104). A `sourceSetup` is the switch
  // that makes this box *emit* over a transport, so naming one it can only receive on describes a
  // menu item that turns on an output the box does not have. Before directions existed this could
  // only be checked against the undirected list, which is the weaker claim.
  .refine((c) => (c.sourceSetup ?? []).every((s) => (c.sendTransport ?? c.transport).includes(s.transport)), {
    message: 'every clock.sourceSetup transport must be one this box can send over',
    path: ['sourceSetup'],
  })
  .refine(
    (c) => new Set((c.sourceSetup ?? []).map((s) => s.transport)).size === (c.sourceSetup ?? []).length,
    {
      message: 'clock.sourceSetup declares one setup per transport',
      path: ['sourceSetup'],
    },
  )

/**
 * §2.3. The audio the box has, as the manifest states it.
 *
 * **`main: 'none'` is a real answer**, and adding it dropped an assumption that had been true of
 * every device in the library: that everything has an audio output. A Eurorack sequencer has
 * pitch, gate, modulation and clock outputs and no audio path at all, so `mono` would make both
 * renderers print a "mono main out" that does not exist and make the rack draw a jack nobody can
 * plug into. Invariant 5 forbids inventing an assignment to fill a hole; a fictional output is
 * the same fault wearing different clothes.
 *
 * `none` says only that there is no *main* bus. A box may still declare `individualOuts`,
 * `audioIn` or `usbAudio` alongside it, and consumers have to handle that combination rather than
 * treating `none` as "no audio anywhere".
 */
export type IoSpec = {
  main: 'mono' | 'stereo' | 'none'
  individualOuts: number
  audioIn: boolean
  usbAudio: boolean
}

export const IoSpecSchema = z.strictObject({
  main: z.enum(['mono', 'stereo', 'none']),
  individualOuts: z.int().min(0),
  audioIn: z.boolean(),
  usbAudio: z.boolean(),
})

export type SidechainSpec = { internal: boolean; fromExternalAudio: boolean }
export type LfoSpec = { count: number; syncable: boolean; destinations: string[] }

/**
 * `perStep` is an open list of this device's own per-step feature names, not a shared closed
 * vocabulary: it is only ever compared against this device's own articulation keys.
 *
 * §3/#514. **`perStepUnreachable` is the subset of those an `ArticulationEntry` may not carry**,
 * and it is a claim about our model rather than about the box: everything it names is something
 * the sequencer really does, which is why it stays in `perStep` and needs no evidence entry of
 * its own — `features.perStep` already cites the lane.
 *
 * Three reasons put a lane here, and eight device folders had all three written out in prose
 * before this field existed:
 *
 *  - **No shape to hold the value.** `set` is one name and one scalar, so a lane whose value is
 *    *another parameter* cannot be said at all: the Octatrack's `parameter-lock`, the SP-404's
 *    `knob-motion` (a curve, and one number for it says the knob was parked), the MPC's and the
 *    Deluge's `automation`.
 *  - **Stateful.** `condition` and `fill` depend on what the previous step evaluated to or what
 *    mode the box is in; a `set` is static and has no evaluation order.
 *  - **A value nobody can know** (invariant 5). `sample-lock`, `sound-lock`, `preset-lock`: the
 *    value would be the name of a file or a slot in somebody else's box.
 *
 * The distinction was already being drawn — every one of those folders exported an
 * `ARTICULABLE_PER_STEP` constant and pinned it with a test — but each drew it *beside* the
 * manifest rather than in it, so nothing stopped a recipe from setting an excluded key and only
 * a device's own test would have caught it. #514 found the second and third instances of the
 * failure this invites, on a box that had no such constant at all: the Deluge's
 * `{ automation: 1 }`, a lane named with no destination and no value, which #452 had already
 * removed once.
 *
 * Every name here must appear in `perStep`. A name that does not excludes nothing, and reads as
 * if it did.
 */
export type DeviceFeatures = {
  perStep?: string[]
  perStepUnreachable?: string[]
  sidechain?: SidechainSpec
  lfo?: LfoSpec
  /**
   * §2.6/§12.4/#645. **The box has an arpeggiator: hold notes, and it sounds them one at a
   * time.** Declared `true` or omitted, cited at `ARPEGGIATOR_FACT` like every other capability
   * fact, and `DeviceSchema` refuses the declaration without a citation.
   *
   * It is the one capability a riff reads. A held chord under an arpeggiator costs **one**
   * voice, whatever its width, and `Riff.arpeggiatedHold` claims exactly that; the claim is
   * about the box rather than about the figure, so a riff may only make it where the box says
   * so here. Without the join any figure could exempt itself from polyphony by asserting the
   * arpeggiator, and `patchPolyphony` would become advisory.
   *
   * **Only the positive case is declarable.** A box with no arpeggiator says nothing, which is
   * what most boxes say; a manifest that read the manual and found none records that at the
   * fact's path as `cited-against`, and the omission is what the resolver reads either way.
   */
  arpeggiator?: true
}

export const DeviceFeaturesSchema = z.strictObject({
  perStep: z.array(z.string().min(1)).optional(),
  perStepUnreachable: z.array(z.string().min(1)).optional(),
  sidechain: z.strictObject({ internal: z.boolean(), fromExternalAudio: z.boolean() }).optional(),
  arpeggiator: z.literal(true).optional(),
  lfo: z
    .strictObject({
      count: z.int().min(0),
      syncable: z.boolean(),
      destinations: z.array(z.string().min(1)),
    })
    .optional(),
})

/**
 * §2.3/#480. The document a manifest's citations point into, and when somebody last checked that
 * it is still the document the maker publishes.
 *
 * `edition` is the printing: a firmware string, a Roland `eng02`, a version and date off the
 * cover. It says which copy was read. It says nothing about whether a newer one exists, and that
 * is the gap #480 opened: the Cascadia cited v1.1 on all 175 of its citations while Intellijel
 * were publishing v1.4, three firmware releases later, with an Entropic Sequence Generator that
 * changes what `RISE`, `FALL` and `SHAPE` do on Env B. Every citation was correct against the
 * document it named. Nothing in the repo could ask whether that document was still current.
 *
 * `currentEditionConfirmedOn` is that question answered by hand, as an ISO date: on this day
 * somebody went to the maker's downloads page and found this edition to be the one on offer. A
 * date rather than a boolean, because the claim decays. Confirmed in April says something in
 * April and less every month after, and only a date lets a reader decide how much.
 *
 * **It is not a link check.** `manuals/README.md` records the day a URL last answered, which is a
 * different fact about a different thing: a live link to a superseded PDF is exactly the state the
 * Cascadia was in. That column now says "link checked" for the same reason this field is named
 * for the edition.
 *
 * The schema refuses the date on a manual with no `edition`, since there is no printing for it to
 * be about. `npm run audit` prints the split and names every manifest still unchecked; nothing
 * gates on it, because an unchecked edition is a question nobody has asked rather than an error.
 */
export type ManualRef = {
  title: string
  edition?: string
  /** ISO `YYYY-MM-DD`. Only meaningful beside an `edition`, and refused without one. */
  currentEditionConfirmedOn?: string
}

export const ManualRefSchema = z
  .strictObject({
    title: z.string().min(1),
    edition: z.string().min(1).optional(),
    currentEditionConfirmedOn: z.iso.date().optional(),
  })
  .superRefine((manual, ctx) => {
    if (manual.currentEditionConfirmedOn !== undefined && manual.edition === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'currentEditionConfirmedOn confirms an edition, so name the edition it confirms',
        path: ['currentEditionConfirmedOn'],
      })
    }
  })

/**
 * §10. How much horizontal room the box takes up in a rack view, and where that was checked.
 *
 * **`panelSpanMm` is the front-panel horizontal span in normal playing orientation** — how wide
 * the box reads when it is sitting in front of you and you are playing it. That is the only
 * quantity a rack of side-by-side panels needs, and it is deliberately *not* called `width`,
 * because "width" is what a spec sheet calls the long axis regardless of which way up the box is
 * played, and the two disagree.
 *
 * They disagree in the seed set, today. The Tracker Mini is portrait: Polyend's specifications
 * call 170 mm its width, but that is the *vertical* span of the panel as played, and its
 * horizontal span is 130 mm. Rendering it at 170 would draw it lying on its side. So a
 * manufacturer's stated width is a *candidate* for this field and never automatically the answer:
 * confirm the orientation on a panel diagram before authoring, and prefer citing that diagram,
 * because it is the thing actually measured.
 *
 * Getting this wrong produces a rack that looks entirely plausible and is wrong, which is the
 * failure mode hardest to notice later. The contrast is worth having: in a row of landscape boxes
 * a portrait one should read as narrow and tall, because it is, and that is what §10's "realistic
 * relative width" was asking for.
 *
 * `verified` is the same `Verified` that carries a numeric range's provenance (§3.1), and it means
 * the same thing here: a `Cite` names the document and page anybody can turn to, and `false` says
 * nobody has checked. A panel span is citable device data exactly like a parameter range — the
 * manufacturers do publish the dimensions and do draw the panels — so `false` is for a box whose
 * figure genuinely is not published, and it renders provisional. It is never the place to park a
 * guess: a fabricated span would be the first plausible fiction in this codebase, and an
 * honestly-provisional panel beats it.
 *
 * Span only. Depth does not exist in a front-panel view and height only matters if the rack ever
 * stacks rows; a field nobody reads is a field nobody keeps accurate.
 */
export type PhysicalSpec = {
  /** Front-panel horizontal span in millimetres, in normal playing orientation. */
  panelSpanMm: number
  /** Manual and page — ideally the panel diagram — or `false` for a span nobody has checked. */
  verified: Verified
}

export const PhysicalSpecSchema = z.strictObject({
  panelSpanMm: z.number().finite().positive(),
  verified: VerifiedSchema,
})

/**
 * §10. A simplified, **original** drawing of the front panel, authored per device.
 *
 * Why this is data rather than a React component per box: invariant 2 says adding a device must
 * not require a UI edit, so the rack has exactly one renderer and it switches on `kind` below —
 * a closed, device-agnostic vocabulary of shapes — never on a device id. A manifest describes
 * where its controls sit; it does not draw them.
 *
 * **Reference, never asset** (§10). These coordinates are read off the manual's hardware-overview
 * drawing the way a parameter value is read off a specifications table: look at where the screen,
 * the knob clusters and the pads actually are, then lay out our own simplified version in our own
 * line weights. Nothing is extracted, embedded or traced, and no vendor artwork is shipped.
 *
 * Optional, deliberately. A device that authors no layout still gets a panel — the rack falls
 * back to a generated one built from the jacks and voices it declares — so a fourth manifest is
 * never blocked on someone having drawn it.
 */
export type PanelFeature =
  /** A display. Draw the voice field on top of one to show a box whose screen lists its tracks. */
  | { kind: 'screen'; x: number; y: number; w: number; h: number }
  /**
   * `d` is the diameter, because that is what you measure off a drawing. `x`/`y` are the
   * top-left of the bounding box, like every other feature — not the centre.
   */
  | { kind: 'knob'; x: number; y: number; d: number; label?: string }
  | { kind: 'button'; x: number; y: number; w: number; h: number; round?: boolean; label?: string }
  /**
   * A block of identical controls — a step-key row is `rows: 1`, a knob matrix is
   * `shape: 'knob'`. Decorative: no voice binding, so it never claims anything about this guide.
   */
  | {
      kind: 'grid'
      x: number
      y: number
      w: number
      h: number
      cols: number
      rows: number
      shape?: 'pad' | 'knob' | 'fader' | 'key'
      label?: string
    }
  /**
   * The one region the resolver writes into: it is filled with one cell per *assignable*, lit
   * where this guide occupies it. Put it where the box's own voice or track selection lives — the
   * TR-1000's instrument row, the Tracker Mini's screen — so the readout lands somewhere true.
   * At most one per panel.
   */
  | { kind: 'voices'; x: number; y: number; w: number; h: number; label?: string }
  /** Silkscreen. Section names and the like; not a substitute for a control's own `label`. */
  | { kind: 'label'; x: number; y: number; text: string; align?: 'start' | 'middle' | 'end' }
  /** A hairline cluster boundary, the way a panel groups a section. */
  | { kind: 'group'; x: number; y: number; w: number; h: number; label?: string }

const featureBox = { x: z.number().finite(), y: z.number().finite() }
const featureSize = { w: z.number().finite().positive(), h: z.number().finite().positive() }

export const PanelFeatureSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('screen'), ...featureBox, ...featureSize }),
  z.strictObject({
    kind: z.literal('knob'),
    ...featureBox,
    d: z.number().finite().positive(),
    label: z.string().min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal('button'),
    ...featureBox,
    ...featureSize,
    round: z.boolean().optional(),
    label: z.string().min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal('grid'),
    ...featureBox,
    ...featureSize,
    cols: z.int().min(1),
    rows: z.int().min(1),
    shape: z.enum(['pad', 'knob', 'fader', 'key']).optional(),
    label: z.string().min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal('voices'),
    ...featureBox,
    ...featureSize,
    label: z.string().min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal('label'),
    ...featureBox,
    text: z.string().min(1),
    align: z.enum(['start', 'middle', 'end']).optional(),
  }),
  z.strictObject({
    kind: z.literal('group'),
    ...featureBox,
    ...featureSize,
    label: z.string().min(1).optional(),
  }),
])

export type PanelLayout = {
  /**
   * Vertical span of the front panel in normal playing orientation, millimetres.
   *
   * **This is the trap `panelSpanMm` already sprang once, from the other side.** For a desktop
   * box lying flat, the surface you play is the top panel, so its vertical span is the figure the
   * manufacturer calls *depth* — a Deluge is 305 × 208 on the desk and its specifications say
   * "305 x 208 x 46". Read it off the drawing, not off the axis letters, and check that
   * `panelSpanMm / panelRiseMm` matches the drawn aspect before believing either.
   */
  panelRiseMm: number
  /** Manual and page for the drawing these coordinates were read off. */
  verified: Verified
  /** Panel-local millimetres, origin at the top-left corner. Drawn in order. */
  features: PanelFeature[]
}

export const PanelLayoutSchema = z.strictObject({
  panelRiseMm: z.number().finite().positive(),
  verified: VerifiedSchema,
  features: z.array(PanelFeatureSchema).min(1),
})

/**
 * §10/#263. **How long this box needs before it holds pitch.**
 *
 * An analog instrument switched on cold drifts until its oscillators reach temperature, and every
 * manual that says so says it in the first few pages, where nobody standing at a rack is looking.
 * The rig knows which boxes are in front of you; no single manual can.
 *
 * **This is not the musical question.** What a part should be tuned *to* changes with the
 * direction and belongs in the guide (#264). This is a property of the box, true every session.
 *
 * **Calibration is deliberately not here.** Both procedures in the library are service work — the
 * MODEL D's §5 lifts the front panel to reach trimpots with a voltmeter and SysEx, and the
 * Mother-32's is four holes and a supplied tool under the maker's own warning that the trimpots
 * *"are not designed for unlimited use"* and to calibrate *"only when absolutely necessary"*.
 * Restating those as steps on a public page would read as an invitation to do them.
 */
export type WarmUp = {
  /** The claim in this repo's words, short enough to read standing at a rack (§8). */
  note: string
  /**
   * Minutes, **only where the manual states a number**.
   *
   * The library holds all three shapes, which is why this is optional rather than a plain number.
   * The Matriarch and the Grandmother print `10-15 minutes`, a range. The MODEL D prints
   * `15 minutes or more`, a floor with no ceiling, so `max` is absent. The Subharmonicon and the
   * Mother-32 print *"a few minutes"*, which is not a number at all — they carry a `note` and no
   * `minutes`, because turning "a few" into 5 would be a figure with no source behind it.
   */
  minutes?: { min: number; max?: number }
  verified: Verified
}

/**
 * §10/#263. **A tuning routine a player runs, as opposed to one a technician does.**
 *
 * The third shape, and the one the issue originally imagined before the library turned out not to
 * contain it. `warmUp` is time you wait; `Calibration` is service work behind a maker's caution.
 * This is neither: a control on the front panel, pressed during a session, which takes seconds.
 *
 * The Muse is the only box in the library with one. Its QUICK TUNE *"touches up the tuning for the
 * current temperature conditions and takes a few seconds"* (p.112) — a normal thing to do after
 * the rig has warmed, and the same page carries the full TUNING and AUTOCAL routines under *"do
 * not run ... unless there is a significant problem"*, which is the `calibration` pointer instead.
 * One page, two different claims, and putting them in one field would have blurred exactly the
 * distinction that makes either safe to print.
 *
 * **`path` is what a reader presses**, in the panel's own words, the way a jack `setup` is. It
 * belongs in the guide rather than only on the device page, because unlike a calibration it is
 * something to do *now*, standing at the machine.
 */
export type QuickTune = {
  /** What it does and roughly how long, short enough to read at a rack (§8). */
  note: string
  /** The control, as a reader would find it on the panel. */
  path: string
  verified: Verified
}

export const QuickTuneSchema = z.strictObject({
  note: z.string().min(1),
  path: z.string().min(1),
  verified: VerifiedSchema,
})

/**
 * §10/#263. **That a calibration routine exists, and what its maker says about doing it.**
 *
 * A pointer, deliberately, and never the steps. Both routines in the library are service work
 * carried out inside the instrument, and both makers say so in their own words:
 *
 *   - the MODEL D's §5 lifts the front panel to reach trimpots on the PCB, with a DC voltmeter
 *     and SysEx from a computer, under a warning triangle reading *"undertaken only by an
 *     experienced service technician, to prevent personal injury, or damage to the unit"*
 *   - the Mother-32's is four holes and a supplied tool, under *"the internal tuning trimpots are
 *     not designed for unlimited use"* and *"only calibrate ... when it is absolutely necessary"*
 *
 * Restating either as a numbered procedure on a public page would read as an invitation to do it,
 * and a reader who followed one out of curiosity could void a warranty or hurt themselves. Saying
 * the routine exists, where it is, and what the maker said about it reports the fact — invariant 5
 * — and sends them to the document that carries the liability.
 *
 * **`caution` is optional but nearly mandatory in practice.** Both entries have one because both
 * manuals do. A routine documented with no caution at all is worth a second look before it lands
 * here: it may be an ordinary front-panel tuning function, which is not this field.
 */
export type Calibration = {
  /** What the routine adjusts, in a few words. Never how. */
  summary: string
  /** The maker's own warning, restated. */
  caution?: string
  verified: Verified
}

export const CalibrationSchema = z.strictObject({
  summary: z.string().min(1),
  caution: z.string().min(1).optional(),
  verified: VerifiedSchema,
})

export const WarmUpSchema = z.strictObject({
  note: z.string().min(1),
  minutes: z
    .strictObject({
      min: z.number().finite().positive(),
      max: z.number().finite().positive().optional(),
    })
    .refine((m) => m.max === undefined || m.max >= m.min, 'a warm-up ceiling below its floor')
    .optional(),
  verified: VerifiedSchema,
})

/**
 * §2.3/#25. **A device-global budget that assignments draw on, distinct from the voices they
 * occupy.**
 *
 * The Tracker Mini has three project-global synth slots shared across all sixteen tracks: every
 * track can play, and only three distinct synth patches can be loaded at once. Nothing in §2.1
 * could say that. `expand()` produces sixteen assignables and `comfortableVoices` bounds
 * *occupied tracks*, not a shared thing sitting behind them, so the resolver could hand out four
 * distinct synth recipes and print a guide the box cannot hold. Two more boxes want the same
 * missing thing — the Digitone II's sixteen voices across sixteen tracks, the Muse's eight shared
 * between two timbres — which is what made it a model gap rather than one box's quirk.
 *
 * **The unit is the loaded patch, not the assignment**, and that is the whole subtlety: the
 * same patch on three tracks is one slot, three different patches on one track apiece is three.
 * §7.1 charges it that way, and it is also why the pre-#25 containment worked as an authoring
 * rule — "at most three distinct synth recipes authored" guarantees every resolvable guide is
 * realisable, without the resolver knowing anything.
 *
 * **It is a feasibility constraint and never a cost.** `Score` ranks allocations; this one
 * excludes them. So it does not enter the vector, no key was re-ordered to make room for it, and
 * an over-budget allocation is not an expensive one — it is not an allocation.
 *
 * `label` is the box's own word for the thing, plural and in a reader's language — `synth slots`,
 * never `synth-slot` — because §7.3 puts it in a sentence read at the machine when a part could
 * not be made for want of one.
 *
 * A limit is a manual-read number like any other capability fact, and `capabilityEvidence` takes
 * a citation for it at `resources` (§2.6). Optional there, as every scalar fact is.
 */
export type ResourceSpec = {
  /** Referenced by `ResourceUse.resource`, and unique within a device. */
  id: string
  /** How many are available at once, across the whole box. */
  limit: number
  /** What to call them in a gap sentence: 'synth slots'. */
  label: string
}

export const ResourceSpecSchema = z.strictObject({
  id: z.string().min(1),
  limit: z.int().min(1),
  label: z.string().min(1),
})

/**
 * §2.4: a device with no voices (a mixer-recorder, an fx-processor) contributes no assignables
 * and still appears in rig integration. `voices` and `recipes` may therefore both be empty.
 */
export type Device = {
  id: DeviceId
  name: string
  maker: string
  kind: DeviceKind
  clock: ClockSpec
  io: IoSpec
  /** §10. Panel width and its source. Required — the rack draws it. */
  physical: PhysicalSpec
  /** §10. A simplified original drawing of the panel. Optional; the rack generates one without. */
  panel?: PanelLayout
  /**
   * §10/#263. How long before this box holds pitch, where the manual says. Absent for every box
   * whose manual is silent, which is every digital one.
   */
  warmUp?: WarmUp
  /**
   * §10/#263. That a service calibration exists and what its maker cautions, never its steps.
   */
  calibration?: Calibration
  /**
   * §10/#263. A front-panel tuning routine a player runs in seconds, unlike `calibration`.
   */
  quickTune?: QuickTune
  /**
   * §3.3. The patch points this device declares, each cited once. Required only in the sense
   * that a recipe cannot name a jack that is not here — a box nobody patches declares none.
   */
  jacks?: JackSpec[]
  voices: VoiceSpec[]
  /**
   * How many *occupied assignables* this device is comfortable carrying (§12.4).
   * Omitted means it defaults to the assignable count.
   */
  comfortableVoices?: number
  /**
   * §2.3/#25. Device-global budgets that recipes consume — see `ResourceSpec`. Omitted by nearly
   * every box, and the omission means what it says: nothing behind the voices runs out.
   */
  resources?: ResourceSpec[]
  features?: DeviceFeatures
  /**
   * §2.6/#111. What audio this box plays — see `DeviceContent`. Optional, and the omission is
   * the third state: absent means nobody here has established the answer, and the guide says so
   * rather than defaulting to *bring your own*.
   */
  content?: DeviceContent
  /**
   * §2.6/#142. How this box says how long a note lasts — see `NoteDuration`. Optional, and the
   * omission is the fifth state: absent means nobody here has established the answer, and the
   * Hook phase says so rather than printing a step count as though it were a field to fill in.
   */
  noteDuration?: NoteDuration
  /**
   * §8/#65. Declared only by a box that cannot hold a pattern itself — see `PatternEntry`.
   * Absence is not ignorance here but the ordinary case: nearly every box sequences itself, and
   * the grid phase 5 draws is the right instruction for it.
   */
  patternEntry?: PatternEntry
  /**
   * §7.4/#79. Declared by a box whose transport a computer drives over a control-surface
   * protocol, where a clock wire cannot reach it. See `DawTransport`.
   */
  dawTransport?: DawTransport
  /**
   * §3.1/#324. Declared only by a box whose panel prints no scale a reader can set a value by —
   * see `ControlPositions`. Absence is the ordinary case, not ignorance: most panels print
   * something, and the value beside the control is already the instruction.
   */
  controlPositions?: ControlPositions
  /**
   * §4.1/#571. Where this box puts middle C — see `MiddleC`. Optional, and the omission is the
   * third state: absent means nobody here has established it, the reason lives at `middleC` in
   * the evidence map, and the guide prints nothing rather than a caveat on every block.
   */
  middleC?: MiddleC
  /**
   * §2.6/§4.1/#659. What this box's keyboard reaches; see `KeyboardReach`. Optional, and the
   * omission is the third state as at `middleC`: absent means nobody here has established it,
   * and the reason lives at `keyboardReach` in the evidence map. Cited at two paths, the board
   * at `keyboardReach` and what moves it at `keyboardReach.shift`, because the two come off
   * different things.
   */
  keyboardReach?: KeyboardReach
  /**
   * §2.6/§8/#653. How more than one part on this box is reached, in the box's own control names
   * and by route — see `PART_ADDRESSING_FACT`. Optional, and absent on every box whose parts are
   * addressed by the track the reader is standing on; cited at `partAddressing` in the map below.
   */
  partAddressing?: PartAddressing
  /**
   * §2.6/§8. How a pattern entered on this box is started, synced to a clock source and on its
   * own clock — see `PATTERN_PLAYBACK_FACT`. Optional, and absent means nobody here has read it;
   * cited at `patternPlayback` in the map below.
   */
  patternPlayback?: PatternPlayback
  /**
   * §2.6/#592. The factory patches this box ships, by name — see `ShippedPatch`. Optional, and
   * absent on every box nobody has read a list off; the evidence for the whole list sits at
   * `factoryPatches` in the map below and is `manual` where a page prints the names or
   * `observed` where a unit did (#617).
   */
  factoryPatches?: ShippedPatch[]
  /**
   * §2.6/#593. What those patches are for — see `PatchUse`. Optional, and only legal beside
   * `factoryPatches`, each entry keyed to one of its patches: the judgement rides on the fact
   * and never without it. It may cover a subset (#617); the page renders only what it covers.
   */
  patchUses?: PatchUse[]
  /**
   * §2.6/#22. **Who checked the capability facts above, keyed by field path.**
   *
   * Optional, and silence is the honest default — an author cites what they checked. Required in
   * one place: every declared jack and every declared clock setup has an entry, because both are
   * rendered at the machine and both used to carry the claim as a field.
   */
  capabilityEvidence?: Record<string, CapabilityEvidence>
  /**
   * §3.1/#466. **What this manifest puts between a block and the control on it**, for the inert
   * check's grouping only (`lib/core/inert.ts`). Defaults to ` · `; a device naming its controls
   * `LFO RATE` declares `' '` instead.
   *
   * The default is not the library's habit — **thirteen of forty-six manifests used ` · ` and
   * twenty-six used nothing the check knew about**. It is the default because it was the constant
   * this field replaced, so a manifest that declares nothing keeps exactly today's behaviour,
   * which is how `module` shipped.
   *
   * **It is a naming fact, not a capability**, and it changes no value, no render and no search.
   * The check groups parameters by the prefix their names share, so a box whose names carry no
   * separator it knows about forms no group at all and every parameter on it is invisible to the
   * check rather than clean — which is the state those twenty-six were in, their silence reading
   * as a clean result. This is the cheap half of the repair: a manifest consistent with itself
   * says which separator it is consistent on.
   *
   * **It does not reach the harder case and must not be read as doing so.** Where a modulation
   * source is the *value* of a `SOURCE` parameter rather than any part of a name — the Circuit
   * Tracks' MOD MATRIX — no separator rule can group it, and those boxes stay unexamined and are
   * named as such by `npm run audit`.
   *
   * **A coarser separator makes coarser groups, and that is a real loss of precision in both
   * directions rather than a quieter reading.** On ` `, the DFAM's `VCO 1 FREQUENCY` and
   * `VCO 2 LEVEL` are one `VCO` group rather than two, so the conjunction is evaluated across
   * controls belonging to different things. Both directions follow:
   *
   * - **It can manufacture a candidate.** A route from one sub-block pairs with a depth from
   *   another, and neither would have raised anything alone. `LFO 1 DEST OFF` with
   *   `LFO 2 DEPTH 0` raises nothing under ` · ` beyond a `destinationless` note on `LFO 2`;
   *   merged under ` `, it raises `disconnected` on a block called `LFO` that is not a thing on
   *   the panel, citing evidence from two different oscillators.
   * - **It can also silence one.** A route authored anywhere in the merged group takes the whole
   *   group out of the `destinationless` branch, so an unrouted second modulator stops being
   *   asked about.
   *
   * What makes the trade acceptable is not that the check stays correct — it is that **nothing
   * here gates anything**. Every entry is a candidate a person judges (`recipeInertFindings`),
   * and a declared separator is a claim the author makes about their own manifest, checked the
   * way any other authored claim is: the nine that declare `' '` were measured first, and
   * `test/audit-inert.test.ts` pins the library's candidate list exactly, so a separator that
   * starts manufacturing one fails a test rather than reaching a reader.
   */
  inertBlockSeparator?: string
  /** A flat lookup keyed by action, referenced by recipes. A few words to jog you. */
  hints?: Record<string, string>
  manual?: ManualRef
  /**
   * §10/#291. **The maker's own page for this box.** A link out, and the only one here.
   *
   * Not a retailer. A shop link is an affiliate slot with a price on it that goes stale, in a
   * country the reader may not be in, for stock we cannot see; the maker's page is the one that
   * still describes the instrument in ten years and has the manual on it. Where a maker has
   * retired a box and kept the page up, that page is still the right target.
   *
   * Optional, and the absence is the ordinary honest gap (invariant 5): the device page prints an
   * invitation to send the link rather than a dead row or a guessed URL. Guessing is the failure
   * this field is most exposed to, because a plausible-looking maker URL 404s silently and reads
   * as a real citation until somebody clicks it. Every entry here was fetched and answered 200 to
   * a **GET** — `curl -I` is not the check, since Tascam and others 404 a HEAD for a page they
   * serve.
   */
  productPage?: string
  recipes: Recipe[]
}

export const DeviceSchema = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    maker: z.string().min(1),
    kind: DeviceKindSchema,
    clock: ClockSpecSchema,
    io: IoSpecSchema,
    physical: PhysicalSpecSchema,
    panel: PanelLayoutSchema.optional(),
    warmUp: WarmUpSchema.optional(),
    calibration: CalibrationSchema.optional(),
    quickTune: QuickTuneSchema.optional(),
    jacks: z.array(JackSpecSchema).optional(),
    voices: z.array(VoiceSpecSchema),
    comfortableVoices: z.int().min(1).optional(),
    resources: z.array(ResourceSpecSchema).min(1).optional(),
    features: DeviceFeaturesSchema.optional(),
    content: DeviceContentSchema.optional(),
    noteDuration: NoteDurationSchema.optional(),
    patternEntry: PatternEntrySchema.optional(),
    dawTransport: DawTransportSchema.optional(),
    controlPositions: ControlPositionsSchema.optional(),
    middleC: MiddleCSchema.optional(),
    keyboardReach: KeyboardReachSchema.optional(),
    partAddressing: PartAddressingSchema.optional(),
    patternPlayback: PatternPlaybackSchema.optional(),
    factoryPatches: ShippedPatchesSchema.optional(),
    patchUses: PatchUsesSchema.optional(),
    capabilityEvidence: z
      .record(z.string().min(1), CapabilityEvidenceSchema)
      .refine((m) => Object.keys(m).length > 0, {
        message: 'capabilityEvidence declares at least one fact, or is omitted',
      })
      .optional(),
    // §3.1/#466. Omitted by every manifest that names blocks with ` · `; see the field above.
    inertBlockSeparator: z.string().min(1).optional(),
    hints: z.record(z.string().min(1), z.string().min(1)).optional(),
    manual: ManualRefSchema.optional(),
    productPage: z
      .url({ message: "the maker's product page, as a full URL" })
      .refine((u) => u.startsWith('https://'), { message: 'https, so the link is not downgraded' })
      .optional(),
    recipes: z.array(RecipeSchema),
  })
  .superRefine((device, ctx) => {
    const voiceIds = device.voices.map((v) => v.id)
    if (new Set(voiceIds).size !== voiceIds.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'voice ids must be unique within a device',
        path: ['voices'],
      })
    }

    const recipeIds = device.recipes.map((r) => r.id)
    if (new Set(recipeIds).size !== recipeIds.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'recipe ids must be unique within a device',
        path: ['recipes'],
      })
    }

    // §3's authoring rule: one recipe per (role, character, voice, realisation). Uniqueness must
    // match the lookup key (`poolId ?? voiceId`, §2.2), and the original device-wide key did not:
    // it rejected two toms of one flavour on a drum machine, and every tonal recipe a two-pool
    // device needs on both of its pools.
    //
    // `realisation` joined the key (§12.4) because two recipes can describe the *same* sound on
    // the same voice and still be different jobs: a triad played on a polyphonic voice and the
    // same triad loaded as one sample are not variants of each other, and forbidding the pair
    // forced a device to pretend one of them did not exist. The pair is unambiguous where the
    // older key was not — at a given note count and voice polyphony either only one of them is
    // usable at all, or §7.1's realisation ranking decides between them on a stated principle
    // rather than on which id sorts first. Two recipes agreeing on all four keys remain a
    // genuine duplicate and are still refused.
    const slots = device.recipes.map(
      (r) => `${r.role}\u0000${r.character}\u0000${r.voice}\u0000${realisationOf(r)}`,
    )
    if (new Set(slots).size !== slots.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'at most one recipe per (role, character, voice, realisation) in a device (§3)',
        path: ['recipes'],
      })
    }

    /**
     * §2.3/#25. **Resource ids are unique, and a recipe spends only what its device declares.**
     *
     * An undeclared resource is refused rather than ignored, because ignoring it *is* the failure
     * the field exists to prevent: a consumption the resolver silently drops produces exactly the
     * guide the box cannot hold, now with a citation on top of it.
     *
     * A recipe asking for more than the whole limit is refused for a quieter version of the same
     * thing. It could never be assigned in any rig, in any direction, so it would present forever
     * as a gap with no reachable fix — and the author would be told nothing at the one moment the
     * mistake is cheap to correct.
     */
    const resourceLimit = new Map<string, number>()
    for (const resource of device.resources ?? []) {
      if (resourceLimit.has(resource.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `resource ids must be unique within a device: ${resource.id}`,
          path: ['resources'],
        })
        continue
      }
      resourceLimit.set(resource.id, resource.limit)
    }
    /**
     * §2.3/#25. Two recipes sharing a key for one resource claim to be **one loaded thing**, and
     * one thing has one cost. Disagreeing amounts would make the charge depend on which of the
     * two the search happened to place first — a guide that differs by traversal order, which is
     * invariant 6's failure wearing a device manifest.
     */
    const sharedAmount = new Map<string, number>()
    device.recipes.forEach((recipe, i) => {
      const named = new Set<string>()
      ;(recipe.consumes ?? []).forEach((use, j) => {
        if (named.has(use.resource)) {
          ctx.addIssue({
            code: 'custom',
            message: `recipe '${recipe.id}' names resource '${use.resource}' twice; one entry says the whole cost`,
            path: ['recipes', i, 'consumes', j],
          })
        }
        named.add(use.resource)
        const limit = resourceLimit.get(use.resource)
        if (limit === undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `recipe '${recipe.id}' consumes '${use.resource}', which this device does not declare (§2.3/#25)`,
            path: ['recipes', i, 'consumes', j],
          })
          return
        }
        const amount = use.amount ?? 1
        if (amount > limit) {
          ctx.addIssue({
            code: 'custom',
            message: `recipe '${recipe.id}' spends ${amount} of '${use.resource}' and this device has ${limit}; it could never be assigned`,
            path: ['recipes', i, 'consumes', j],
          })
        }
        const shared = `${use.resource}\u0000${sharedAs(recipe, use)}`
        const agreed = sharedAmount.get(shared)
        if (agreed === undefined) sharedAmount.set(shared, amount)
        else if (agreed !== amount) {
          ctx.addIssue({
            code: 'custom',
            message: `recipe '${recipe.id}' spends ${amount} of '${use.resource}' as '${sharedAs(recipe, use)}', which another recipe spends ${agreed} of; one loaded thing has one cost (§2.3/#25)`,
            path: ['recipes', i, 'consumes', j],
          })
        }
      })
    })

    /**
     * §2.2/#86. A `memberLabels` list that does not cover the pool would name some members and
     * count the rest, which reads as two naming schemes on one box and is worse than counting all
     * of them. Checked here rather than in the schema because the rule relates two fields.
     */
    for (const voice of device.voices) {
      if (voice.kind !== 'pool' || voice.memberLabels === undefined) continue
      if (voice.memberLabels.length !== voice.count) {
        ctx.addIssue({
          code: 'custom',
          message: `pool '${voice.id}' has ${voice.count} members and ${voice.memberLabels.length} memberLabels; a partial list names some and counts others (§2.2/#86)`,
          path: ['voices'],
        })
      }
    }

    // §10. Panel geometry is checked here rather than in `PanelLayoutSchema` because the
    // horizontal bound lives on `physical`, which is only in scope at device level — the same
    // reason articulation keys are checked here and not on `Recipe`.
    if (device.panel !== undefined) {
      const span = device.physical.panelSpanMm
      const rise = device.panel.panelRiseMm
      const voiceFields = device.panel.features.filter((f) => f.kind === 'voices')
      if (voiceFields.length > 1) {
        ctx.addIssue({
          code: 'custom',
          message: 'at most one voice field per panel (§10)',
          path: ['panel', 'features'],
        })
      }
      device.panel.features.forEach((feature, i) => {
        const w = feature.kind === 'knob' ? feature.d : feature.kind === 'label' ? 0 : feature.w
        const h = feature.kind === 'knob' ? feature.d : feature.kind === 'label' ? 0 : feature.h
        if (feature.x < 0 || feature.y < 0 || feature.x + w > span || feature.y + h > rise) {
          ctx.addIssue({
            code: 'custom',
            message: `panel feature falls outside the ${span} x ${rise} mm panel`,
            path: ['panel', 'features', i],
          })
        }
      })
    }

    // §3.3. Jack ids are unique within a device, for the same reason voice ids are: a patch
    // entry names one, and two declarations of one name make the citation and the direction
    // ambiguous rather than merely redundant.
    const jackDirection = new Map<string, 'in' | 'out'>()
    const duplicateJacks: string[] = []
    for (const jack of device.jacks ?? []) {
      if (jackDirection.has(jack.id)) duplicateJacks.push(jack.id)
      else jackDirection.set(jack.id, jack.direction)
    }
    if (duplicateJacks.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: `jack ids must be unique within a device: ${duplicateJacks.join(', ')}`,
        path: ['jacks'],
      })
    }

    /**
     * §10/#103. A jack claiming to carry clock is checked against the clock spec three ways,
     * because all three failures draw a cable into a hole that is not there.
     *
     * The transport has to be one the box declares — `clock: 'analog-clock'` on a device whose
     * `transport` is `['midi-din']` is a socket no rig can ever resolve onto. The direction has
     * to match the capability: a clock-carrying `out` on a box that cannot send is the same
     * fiction `CLK OUT`-from-a-boolean was. And one socket per (transport, direction), because
     * the rack draws exactly one, and a device offering two would have the *renderer* choosing
     * which of the box's jacks the reader should patch — a decision that belongs in the manifest
     * beside its citation.
     */
    const clockSockets = new Set<string>()
    /**
     * **Checked against the transports that direction actually carries** (§7.4). A jack is a
     * socket in one direction, so an `out` claiming a transport the box can only receive on is a
     * clock output that does not exist — the same fiction as an unbacked `CLK OUT`, one level
     * down. Against the undirected list this was uncheckable: the Mother-32's `MIDI IN` and a
     * fictional `MIDI OUT` would both have passed, because `midi-din` is on the box.
     */
    const sendable = new Set(sendTransports(device))
    const receivable = new Set(receiveTransports(device))
    ;(device.jacks ?? []).forEach((jack, i) => {
      if (jack.clock === undefined) return
      const outward = jack.direction === 'out'
      const capable = outward ? device.clock.canSendClock : device.clock.canReceiveClock
      if (!capable) {
        ctx.addIssue({
          code: 'custom',
          message: `jack '${jack.id}' carries clock ${jack.direction} on a device that cannot ${outward ? 'send' : 'receive'} clock`,
          path: ['jacks', i, 'clock'],
        })
      }
      const carried = outward ? sendable : receivable
      jack.clock.forEach((transport, j) => {
        if (capable && !carried.has(transport)) {
          ctx.addIssue({
            code: 'custom',
            message: `jack '${jack.id}' carries clock ${jack.direction} over '${transport}', which this device does not ${outward ? 'send' : 'receive'} over`,
            path: ['jacks', i, 'clock', j],
          })
        }
        const key = `${transport}\u0000${jack.direction}`
        if (clockSockets.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: `two jacks carry clock ${jack.direction} over '${transport}'; the rack draws one`,
            path: ['jacks', i, 'clock', j],
          })
        }
        clockSockets.add(key)
      })
    })

    /**
     * §2.6/#22. **Capability evidence is checked against the fields it claims to describe.**
     *
     * An unrecognised path is refused rather than ignored, because an evidence map is only worth
     * having if a key that no longer names anything is loud. A citation on `jacks[MIDI 1N]` reads
     * exactly like diligence and cites nothing at all — that is the failure a free-text key set
     * makes silent, and it is the same class as a patch entry naming a jack the device does not
     * declare, which this schema has refused since §3.3.
     *
     * The reverse direction is checked too: every declared jack and every declared clock setup
     * has an entry. Both were required fields before the move (#103/#104) and both are rendered
     * at the machine, so requiring them here is not new discipline — it is the same discipline in
     * the one place the compiler can no longer enforce it.
     */
    const facts = new Set<string>(CAPABILITY_FACTS)
    const jackIds = new Set((device.jacks ?? []).map((j) => j.id))
    const setupTransports = new Set((device.clock.sourceSetup ?? []).map((s) => s.transport))
    const evidence = device.capabilityEvidence ?? {}

    for (const path of Object.keys(evidence)) {
      const keyed = parseKeyedFact(path)
      if (keyed === undefined) {
        if (!facts.has(path)) {
          ctx.addIssue({
            code: 'custom',
            message: `capabilityEvidence names '${path}', which is not a capability fact (§2.6)`,
            path: ['capabilityEvidence', path],
          })
        }
        continue
      }
      if (keyed.family === 'jacks' && !jackIds.has(keyed.key)) {
        ctx.addIssue({
          code: 'custom',
          message: `capabilityEvidence cites jack '${keyed.key}', which this device does not declare`,
          path: ['capabilityEvidence', path],
        })
      }
      if (keyed.family === 'clock.sourceSetup' && !setupTransports.has(keyed.key)) {
        ctx.addIssue({
          code: 'custom',
          message: `capabilityEvidence cites a clock setup for '${keyed.key}', which this device does not declare`,
          path: ['capabilityEvidence', path],
        })
      }
    }

    for (const jack of device.jacks ?? []) {
      if (evidence[jackFact(jack.id)] === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `jack '${jack.id}' has no capabilityEvidence entry at '${jackFact(jack.id)}' (§2.6)`,
          path: ['capabilityEvidence', jackFact(jack.id)],
        })
      }
    }

    /**
     * §2.6/#111. **A content declaration is a positive claim and carries a citation; a citation
     * with no declaration behind it is refused.**
     *
     * Both halves matter and they fail in opposite directions. "This box ships no factory
     * content" is exactly the kind of capability fact #22 exists to give a page to, and it is
     * the more expensive one to establish — the Tracker Mini's took a 344-page manual and the
     * unit in hand — so declaring it uncited would put the guide's most confident sentence on
     * nobody's reading. The reverse is the Cascadia's lesson (#120) in the other direction: a
     * `Cite` at a path whose field is absent reads as evidence *for* a claim nobody made. The
     * three reasoned states are how a manifest records finished work that came back empty, and
     * they are accepted here precisely because they support the absence rather than a claim.
     */
    const contentEvidence = evidence[CONTENT_FACT]
    if (device.content !== undefined) {
      if (contentEvidence === undefined || !isCite(contentEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `content is declared '${device.content.kind}' with no citation at '${CONTENT_FACT}'; establishing it is a positive claim (§2.6/#111)`,
          path: ['capabilityEvidence', CONTENT_FACT],
        })
      }
    } else if (contentEvidence !== undefined && isCite(contentEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${CONTENT_FACT}' carries a citation but no content is declared; a reading that supports no claim is 'cited-against' (§2.6/#111)`,
        path: ['capabilityEvidence', CONTENT_FACT],
      })
    }

    /**
     * §2.6/#111. **`false` says nothing here that the omission does not**, so it is refused at
     * this one path.
     *
     * Everywhere else `false` is a real state — "authored, nothing checked against" — and it is
     * worth recording because the *field* is a claim somebody made. `content` is the other way
     * round: the claim is the declaration, and an entry exists here only to say something about
     * a declaration that is absent. An entry that adds no reason to that absence is the shrug
     * §2.6 refuses, wearing a field name.
     */
    if (contentEvidence === false) {
      ctx.addIssue({
        code: 'custom',
        message: `'${CONTENT_FACT}' is 'false', which says nothing the omission does not; record why with 'unknown', 'unread' or 'cited-against' (§2.6/#111)`,
        path: ['capabilityEvidence', CONTENT_FACT],
      })
    }

    /**
     * §2.6/#111. **A box a recipe tells you to load something onto has to have been asked the
     * question**, and silence is not an answer it may give.
     *
     * This is the whole of #111 as a build failure. `sourceAudio.need` is prose that reads as
     * *bring your own*, and on a box nobody here has checked that is a confident claim about our
     * own knowledge which nobody made. Silence stays available — and is the ordinary case — for
     * a box whose voices generate their own sound: it was never asked, so it owes nothing.
     *
     * Keyed on the device's **authored** recipes rather than on what a guide assigns, because a
     * schema cannot see a guide. The renderer's `contentNotice` asks the narrower question about
     * the parts a reader was actually given, which is why an unused sample recipe obliges the
     * manifest here and still prints nothing there.
     */
    if (device.recipes.some((recipe) => recipe.sourceAudio !== undefined)) {
      if (contentEvidence === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `a recipe on this device declares sourceAudio, so '${CONTENT_FACT}' must say what this box ships — a declaration with its citation, or why it is not settled (§2.6/#111)`,
          path: ['capabilityEvidence', CONTENT_FACT],
        })
      }

      /**
       * §2.6/#111. **`enumerable` is a printed list a recipe names an entry from, and prose
       * describing audio is the thing that referencing replaces.** A box claiming both is
       * `shipped-library` wearing the wrong name.
       *
       * This is the rule the library got wrong for four commits, and it went wrong silently: the
       * five sampling devices were declared `enumerable` while every recipe on them still
       * described its audio in `sourceAudio.need`, so the declaration promised a reader entries
       * they could look up and the parts below handed them a prose description instead. Nothing
       * caught it because both halves are individually well-formed. The declaration is a claim
       * about the *document* — that a page prints the names — and the recipes are the evidence
       * for or against it being usable, so the pair is checkable here and nowhere else.
       *
       * `shipped-library` deliberately does not carry this rule: no document lists its entries,
       * so prose is the only honest thing a recipe there can say, and `reason` is where the
       * manifest says so.
       */
      const declared = device.content
      if (declared !== undefined && declared.kind === 'enumerable') {
        device.recipes.forEach((recipe, i) => {
          if (recipe.sourceAudio === undefined) return
          ctx.addIssue({
            code: 'custom',
            message: `content is declared 'enumerable', so a recipe names an entry from ${declared.library} rather than describing audio in sourceAudio; a library no document lists is 'shipped-library' (§2.6/#111)`,
            path: ['recipes', i, 'sourceAudio'],
          })
        })
      }
    }

    /**
     * §2.6/#142. **A note-duration declaration is a positive claim and carries a citation**, and
     * a citation with no declaration behind it is refused — the `content` rules above, applied
     * to the fact the Hook phase reads. Both halves fail in the same two directions and for the
     * same reasons, so the wording follows them deliberately rather than inventing a second
     * dialect for a second fact.
     */
    const durationEvidence = evidence[NOTE_DURATION_FACT]
    if (device.noteDuration !== undefined) {
      if (durationEvidence === undefined || !isCite(durationEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `noteDuration is declared '${device.noteDuration.kind}' with no citation at '${NOTE_DURATION_FACT}'; how a box ends a note is read off its manual (§2.6/#142)`,
          path: ['capabilityEvidence', NOTE_DURATION_FACT],
        })
      }
    } else if (durationEvidence !== undefined && isCite(durationEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${NOTE_DURATION_FACT}' carries a citation but no noteDuration is declared; a reading that supports no claim is 'cited-against' (§2.6/#142)`,
        path: ['capabilityEvidence', NOTE_DURATION_FACT],
      })
    }

    /**
     * §8/#65. Same two directions again, and for the same reason. "This box cannot hold a
     * pattern" is a positive claim about an instrument and needs the page that establishes it;
     * a citation with no declaration behind it is a reading that supports no claim, which is
     * what `cited-against` is for.
     */
    /**
     * §7.4/#79. The same two directions as `patternEntry` and `content`. "A computer drives this
     * box's transport" is a positive claim about an instrument and carries the page that says so;
     * a citation with no declaration is a reading supporting no claim.
     */
    const dawEvidence = evidence[DAW_TRANSPORT_FACT]
    if (device.dawTransport !== undefined) {
      if (dawEvidence === undefined || !isCite(dawEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `dawTransport is declared with no citation at '${DAW_TRANSPORT_FACT}'; that a computer drives this box is read off its manual (§7.4/#79)`,
          path: ['capabilityEvidence', DAW_TRANSPORT_FACT],
        })
      }
      // A box that takes clock on a wire does not need this, and declaring both invites a reader
      // to wonder which one the guide means. #79 is about the box a clock cable cannot reach.
      if (device.clock.canReceiveClock) {
        ctx.addIssue({
          code: 'custom',
          message: `dawTransport is for a box that cannot receive clock; this one declares canReceiveClock (§7.4/#79)`,
          path: ['dawTransport'],
        })
      }
    } else if (dawEvidence !== undefined && isCite(dawEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${DAW_TRANSPORT_FACT}' carries a citation but no dawTransport is declared; a reading that supports no claim is 'cited-against' (§7.4/#79)`,
        path: ['capabilityEvidence', DAW_TRANSPORT_FACT],
      })
    }

    /**
     * §2.6/§12.4/#645. The same two directions once more, and this one is load-bearing in a way
     * the others are not: `features.arpeggiator` is the fact a riff's `arpeggiatedHold` rests
     * on, and the exemption from polyphony it buys is only as good as the page behind it. A
     * declaration with no citation would let a figure off the check on nobody's reading, and a
     * citation with no declaration is a reading supporting no claim.
     */
    const arpEvidence = evidence[ARPEGGIATOR_FACT]
    if (hasArpeggiator(device)) {
      if (arpEvidence === undefined || !isCite(arpEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `features.arpeggiator is declared with no citation at '${ARPEGGIATOR_FACT}'; a riff holds a chord under it for one voice, so the page that says the box has one is the whole claim (§2.6/§12.4/#645)`,
          path: ['capabilityEvidence', ARPEGGIATOR_FACT],
        })
      }
    } else if (arpEvidence !== undefined && isCite(arpEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${ARPEGGIATOR_FACT}' carries a citation but no features.arpeggiator is declared; a reading that supports no claim is 'cited-against' (§2.6/#645)`,
        path: ['capabilityEvidence', ARPEGGIATOR_FACT],
      })
    }

    const entryEvidence = evidence[PATTERN_ENTRY_FACT]
    if (device.patternEntry !== undefined) {
      if (entryEvidence === undefined || !isCite(entryEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `patternEntry is declared '${device.patternEntry.kind}' with no citation at '${PATTERN_ENTRY_FACT}'; that a box cannot sequence itself is read off its manual (§8/#65)`,
          path: ['capabilityEvidence', PATTERN_ENTRY_FACT],
        })
      }
    } else if (entryEvidence !== undefined && isCite(entryEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${PATTERN_ENTRY_FACT}' carries a citation but no patternEntry is declared; a reading that supports no claim is 'cited-against' (§8/#65)`,
        path: ['capabilityEvidence', PATTERN_ENTRY_FACT],
      })
    }

    /**
     * §3.1/#324. **An absence is `unknown`, never a page.** What the declaration asserts is that
     * no page pairs a panel mark with a value, and a citation beside that claim would name a
     * document making it — which no document does. The pages the author read belong in the
     * finding's `reason`, where both renderers print them under the word *undocumented*.
     */
    const positionEvidence = evidence[CONTROL_POSITION_FACT]
    if (device.controlPositions !== undefined) {
      if (positionEvidence === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `controlPositions is declared '${device.controlPositions.kind}' with no finding at '${CONTROL_POSITION_FACT}'; record the reading as 'unknown' with the pages it covered (§3.1/#324)`,
          path: ['capabilityEvidence', CONTROL_POSITION_FACT],
        })
      } else if (positionEvidence === false || positionEvidence.kind !== 'unknown') {
        ctx.addIssue({
          code: 'custom',
          message: `'${CONTROL_POSITION_FACT}' is evidence of kind '${positionEvidence === false ? 'unchecked' : positionEvidence.kind}', but that no page maps a mark to a value is an absence and no page asserts it; record it as 'unknown' (§3.1/#324)`,
          path: ['capabilityEvidence', CONTROL_POSITION_FACT],
        })
      }
    } else if (positionEvidence !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `'${CONTROL_POSITION_FACT}' carries a finding but no controlPositions is declared; a reading that supports no claim says nothing (§3.1/#324)`,
        path: ['capabilityEvidence', CONTROL_POSITION_FACT],
      })
    }

    /**
     * §4.1/#571. **Middle C is a positive claim about the box and carries a citation**, in the
     * same two directions as `noteDuration`: a declaration with no page behind it, and a page
     * with no declaration behind it, both fail. `false` is refused as it is at `content` — an
     * entry here exists to say something about a field that is absent, and one with no reason
     * says nothing the omission does not.
     */
    const middleCEvidence = evidence[MIDDLE_C_FACT]
    if (device.middleC !== undefined) {
      if (middleCEvidence === undefined || !isCite(middleCEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `middleC is declared '${device.middleC.kind}' with no citation at '${MIDDLE_C_FACT}'; where a box puts middle C is read off its manual (§4.1/#571)`,
          path: ['capabilityEvidence', MIDDLE_C_FACT],
        })
      }
    } else if (middleCEvidence !== undefined && isCite(middleCEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${MIDDLE_C_FACT}' carries a citation but no middleC is declared; a reading that supports no claim is 'cited-against' (§4.1/#571)`,
        path: ['capabilityEvidence', MIDDLE_C_FACT],
      })
    }
    if (middleCEvidence === false) {
      ctx.addIssue({
        code: 'custom',
        message: `'${MIDDLE_C_FACT}' is 'false', which says nothing the omission does not; record why with 'unknown', 'unread' or 'cited-against' (§4.1/#571)`,
        path: ['capabilityEvidence', MIDDLE_C_FACT],
      })
    }

    /**
     * §2.6/§4.1/#659. **A keyboard's reach is a positive claim and carries two citations**, one
     * per half, in the same two directions as `middleC`: a declaration with no page or unit
     * behind it fails, and a citation with no declaration behind it fails. Both paths are
     * checked, because the board and what moves it are read off different things and a manifest
     * that cites one and not the other has proved half of what it prints. `false` is refused at
     * both for the reason it is at `middleC`.
     */
    const reachEvidence = evidence[KEYBOARD_REACH_FACT]
    const shiftEvidence = evidence[KEYBOARD_SHIFT_FACT]
    if (device.keyboardReach !== undefined) {
      if (reachEvidence === undefined || !isCite(reachEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `keyboardReach is declared with no citation at '${KEYBOARD_REACH_FACT}'; how many keys a box has and what the lowest one sends is read off its manual or its unit (§4.1/#659)`,
          path: ['capabilityEvidence', KEYBOARD_REACH_FACT],
        })
      }
      if (shiftEvidence === undefined || !isCite(shiftEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `keyboardReach is declared with no citation at '${KEYBOARD_SHIFT_FACT}'; how far the octave and transpose controls move the window is read off the page that says so (§4.1/#659)`,
          path: ['capabilityEvidence', KEYBOARD_SHIFT_FACT],
        })
      }
    } else {
      if (reachEvidence !== undefined && isCite(reachEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `'${KEYBOARD_REACH_FACT}' carries a citation but no keyboardReach is declared; a reading that supports no claim is 'cited-against' (§4.1/#659)`,
          path: ['capabilityEvidence', KEYBOARD_REACH_FACT],
        })
      }
      if (shiftEvidence !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `'${KEYBOARD_SHIFT_FACT}' carries a finding but no keyboardReach is declared; what is not established belongs at '${KEYBOARD_REACH_FACT}' (§4.1/#659)`,
          path: ['capabilityEvidence', KEYBOARD_SHIFT_FACT],
        })
      }
    }
    for (const path of [KEYBOARD_REACH_FACT, KEYBOARD_SHIFT_FACT]) {
      if (evidence[path] === false) {
        ctx.addIssue({
          code: 'custom',
          message: `'${path}' is 'false', which says nothing the omission does not; record why with 'unknown', 'unread' or 'cited-against' (§4.1/#659)`,
          path: ['capabilityEvidence', path],
        })
      }
    }

    /**
     * §2.6/§8/#653. **How the parts are addressed is a positive claim about the box and carries
     * a citation**, in the same two directions as `middleC`, and `false` is refused for the same
     * reason. One more rule: a box that expands to one assignable never carries two parts, so an
     * instruction on it could never print, and a declaration nothing can render is refused
     * rather than left to read as a fact somebody checked.
     */
    const addressingEvidence = evidence[PART_ADDRESSING_FACT]
    if (device.partAddressing !== undefined) {
      if (addressingEvidence === undefined || !isCite(addressingEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `partAddressing is declared with no citation at '${PART_ADDRESSING_FACT}'; how a box reaches two parts is read off its manual (§2.6/#653)`,
          path: ['capabilityEvidence', PART_ADDRESSING_FACT],
        })
      }
      if (assignableCount(device) < 2) {
        ctx.addIssue({
          code: 'custom',
          message: `partAddressing is declared on a box that expands to ${String(assignableCount(device))} assignable, which never carries two parts, so the instruction could never print (§2.6/#653)`,
          path: ['partAddressing'],
        })
      }
    } else if (addressingEvidence !== undefined && isCite(addressingEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${PART_ADDRESSING_FACT}' carries a citation but no partAddressing is declared; a reading that supports no claim is 'cited-against' (§2.6/#653)`,
        path: ['capabilityEvidence', PART_ADDRESSING_FACT],
      })
    }
    if (addressingEvidence === false) {
      ctx.addIssue({
        code: 'custom',
        message: `'${PART_ADDRESSING_FACT}' is 'false', which says nothing the omission does not; record why with 'unknown', 'unread' or 'cited-against' (§2.6/#653)`,
        path: ['capabilityEvidence', PART_ADDRESSING_FACT],
      })
    }

    /**
     * §2.6/§8. **How a pattern is started is a positive claim and carries a citation**, in the
     * same two directions as `partAddressing`, and `false` is refused for the same reason. A box
     * declared to hold no pattern cannot also say how to start one.
     */
    const playbackEvidence = evidence[PATTERN_PLAYBACK_FACT]
    if (device.patternPlayback !== undefined) {
      if (playbackEvidence === undefined || !isCite(playbackEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `patternPlayback is declared with no citation at '${PATTERN_PLAYBACK_FACT}'; how a box starts its pattern is read off its manual (§2.6)`,
          path: ['capabilityEvidence', PATTERN_PLAYBACK_FACT],
        })
      }
      if (device.patternEntry !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `patternPlayback is declared on a box whose patternEntry is '${device.patternEntry.kind}'; it holds no pattern to start, so the instruction could never print (§2.6)`,
          path: ['patternPlayback'],
        })
      }
      // As `clock.sourceSetup` must name a transport the box sends over, this must name one it
      // receives over: a line for any other could never print, and is most likely a misspelling.
      const { synced } = device.patternPlayback
      if (synced !== undefined && typeof synced !== 'string') {
        const receives = device.clock.canReceiveClock
          ? (device.clock.receiveTransport ?? device.clock.transport)
          : []
        for (const transport of Object.keys(synced)) {
          if (receives.includes(transport)) continue
          ctx.addIssue({
            code: 'custom',
            message: `patternPlayback.synced names '${transport}', which is not a transport this box receives clock over (§2.6)`,
            path: ['patternPlayback', 'synced', transport],
          })
        }
      }
    } else if (playbackEvidence !== undefined && isCite(playbackEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${PATTERN_PLAYBACK_FACT}' carries a citation but no patternPlayback is declared; a reading that supports no claim is 'cited-against' (§2.6)`,
        path: ['capabilityEvidence', PATTERN_PLAYBACK_FACT],
      })
    }
    if (playbackEvidence === false) {
      ctx.addIssue({
        code: 'custom',
        message: `'${PATTERN_PLAYBACK_FACT}' is 'false', which says nothing the omission does not; record why with 'unknown', 'unread' or 'cited-against' (§2.6)`,
        path: ['capabilityEvidence', PATTERN_PLAYBACK_FACT],
      })
    }

    /**
     * §2.6/#592, #617. **A shipped patch list is a positive claim about the box and its evidence
     * is a reading**, in the same two directions as `middleC`, with one more rule: the citation
     * is `manual` or `observed`. A page proves the maker ships the name; a unit proves this unit
     * has it. Neither is ranked above the other, and `maker` is refused until a maker page in
     * this library names a patch. `false` is refused as it is at `middleC`.
     */
    const patchesEvidence = evidence[FACTORY_PATCHES_FACT]
    if (device.factoryPatches !== undefined) {
      if (patchesEvidence === undefined || !isCite(patchesEvidence)) {
        ctx.addIssue({
          code: 'custom',
          message: `factoryPatches is declared with no citation at '${FACTORY_PATCHES_FACT}'; a patch list is read off a page or off the unit, so cite it 'manual' with the page or 'observed' with the firmware (§2.6/#592, #617)`,
          path: ['capabilityEvidence', FACTORY_PATCHES_FACT],
        })
      } else if (patchesEvidence.kind !== 'manual' && patchesEvidence.kind !== 'observed') {
        ctx.addIssue({
          code: 'custom',
          message: `'${FACTORY_PATCHES_FACT}' is cited '${patchesEvidence.kind}'; a factory patch list is evidenced by 'manual', where a page proves the maker ships the name, or by 'observed', where a unit proves this unit has it, with its firmware (§2.6/#592, #617)`,
          path: ['capabilityEvidence', FACTORY_PATCHES_FACT],
        })
      }
    } else if (patchesEvidence !== undefined && isCite(patchesEvidence)) {
      ctx.addIssue({
        code: 'custom',
        message: `'${FACTORY_PATCHES_FACT}' carries a citation but no factoryPatches is declared; a reading that supports no claim is 'cited-against' (§2.6/#592)`,
        path: ['capabilityEvidence', FACTORY_PATCHES_FACT],
      })
    }
    if (patchesEvidence === false) {
      ctx.addIssue({
        code: 'custom',
        message: `'${FACTORY_PATCHES_FACT}' is 'false', which says nothing the omission does not; record why with 'unknown', 'unread' or 'cited-against' (§2.6/#592)`,
        path: ['capabilityEvidence', FACTORY_PATCHES_FACT],
      })
    }

    /**
     * §2.6/#593, #617. **A patch use rides on a shipped patch.** The list is refused without
     * `factoryPatches` to key against, and with it every entry must name a declared patch once.
     * A declared patch may go without an entry — `patchUseIssues` is the single statement of
     * that, shared with `presetSession`.
     */
    if (device.patchUses !== undefined) {
      if (device.factoryPatches === undefined) {
        ctx.addIssue({
          code: 'custom',
          message:
            'patchUses is declared with no factoryPatches to key against; what a patch is for rides on the fact that the box ships it (§2.6/#593)',
          path: ['patchUses'],
        })
      } else {
        for (const issue of patchUseIssues(device.factoryPatches, device.patchUses)) {
          ctx.addIssue({
            code: 'custom',
            message: issue.message,
            path: ['patchUses', issue.index],
          })
        }
      }
    }

    /**
     * §4.1/#571. **Every trigger note on the box agrees with where it puts middle C.**
     *
     * A `TriggerNote` is two spellings of one fact — the name the screen shows and the number
     * the box sends — and both are cited. A `middleC` declaration is a third citation about the
     * same mapping, and three cited claims about one fact can disagree with every one of them
     * individually well-formed. `C5` beside `60` on a box declared `fixed` at 3 is that: two
     * pages read, two facts recorded, and one of them wrong. Before #571 nothing compared them.
     *
     * On a `setting` box the pair is true under one option and the note has to say which:
     * `withMiddleC` is required there, names an option the menu prints, and that option's
     * octave has to be the one the pair implies. On a `fixed` box, and on one that declares
     * nothing, `withMiddleC` is refused — a condition on a mapping that does not move is a
     * claim the box does not make. Where no `middleC` is declared there is otherwise nothing
     * to compare against, and the pair stands on its own citation as it always has.
     */
    const declaredMiddleC = device.middleC
    {
      const checkTriggerNote = (note: TriggerNote, path: (string | number)[]) => {
        if (declaredMiddleC?.kind !== 'setting') {
          if (note.withMiddleC !== undefined) {
            ctx.addIssue({
              code: 'custom',
              message: `triggerNote '${note.note}' says it holds with middle C set to '${note.withMiddleC}', but this box ${declaredMiddleC === undefined ? 'declares no middleC' : 'declares middle C fixed'}; the condition belongs only on a box where middle C is a setting (§4.1/#571)`,
              path: [...path, 'withMiddleC'],
            })
          }
          if (declaredMiddleC === undefined) return
        }
        const parsed = parseTriggerNoteName(note.note)
        if (parsed === undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `triggerNote '${note.note}' cannot be read as a note name, so it cannot be checked against middleC; spell it as letter, accidental, octave (§4.1/#571)`,
            path,
          })
          return
        }
        const implied = middleCImpliedBy(note)
        if (implied === undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `triggerNote '${note.note}' and MIDI ${note.midi} disagree on pitch class; no octave mapping makes them the same note (§4.1/#571)`,
            path,
          })
          return
        }
        if (declaredMiddleC.kind === 'fixed') {
          if (implied !== declaredMiddleC.octave) {
            ctx.addIssue({
              code: 'custom',
              message: `triggerNote '${note.note}' = MIDI ${note.midi} puts middle C at C${implied}, but middleC declares C${declaredMiddleC.octave}; one of the two citations is wrong (§4.1/#571)`,
              path,
            })
          }
          return
        }
        if (note.withMiddleC === undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `triggerNote '${note.note}' = MIDI ${note.midi} is true under one setting of ${declaredMiddleC.control} and does not say which; name the option in withMiddleC as the menu prints it (§4.1/#571)`,
            path: [...path, 'withMiddleC'],
          })
          return
        }
        const option = declaredMiddleC.options.find((o) => o.label === note.withMiddleC)
        if (option === undefined) {
          const offered = declaredMiddleC.options.map((o) => `'${o.label}'`).join(', ')
          ctx.addIssue({
            code: 'custom',
            message: `triggerNote names middle-C option '${note.withMiddleC}', which ${declaredMiddleC.control} does not print (${offered}) (§4.1/#571)`,
            path: [...path, 'withMiddleC'],
          })
          return
        }
        if (option.octave !== implied) {
          ctx.addIssue({
            code: 'custom',
            message: `triggerNote '${note.note}' = MIDI ${note.midi} puts middle C at C${implied}, but the option it names, '${option.label}', puts it at C${option.octave}; one of the two citations is wrong (§4.1/#571)`,
            path: [...path, 'withMiddleC'],
          })
        }
      }
      device.voices.forEach((voice, i) => {
        if (voice.triggerNote !== undefined) {
          checkTriggerNote(voice.triggerNote, ['voices', i, 'triggerNote'])
        }
        if (voice.kind === 'pool') {
          voice.modes?.forEach((mode, j) => {
            if (mode.triggerNote !== undefined) {
              checkTriggerNote(mode.triggerNote, ['voices', i, 'modes', j, 'triggerNote'])
            }
          })
        }
      })
    }

    /** `false` says nothing the omission does not, exactly as at `content` (§2.6/#111). */
    if (durationEvidence === false) {
      ctx.addIssue({
        code: 'custom',
        message: `'${NOTE_DURATION_FACT}' is 'false', which says nothing the omission does not; record why with 'unknown', 'unread' or 'cited-against' (§2.6/#142)`,
        path: ['capabilityEvidence', NOTE_DURATION_FACT],
      })
    }

    /**
     * §2.6/#142. **A box a guide can ask to play a part has to have been asked how it ends a
     * note**, and silence is not an answer it may give.
     *
     * The `sourceAudio` rule above in the other key. Any recipe at all is the trigger, not a
     * tonal one: a schema cannot see a guide, so it cannot know which parts get hooks, and the
     * roles that do are not a closed set — #100 found that `texture` and `bass-mid` both carry
     * one while neither is `tonal`. A box with no recipes carries no part and owes nothing, which
     * is the mixers and the ZOIA.
     *
     * A declaration answers it; so does any of #120's three reasoned non-claims. What cannot
     * reach a reader is a hook printing a duration on a box nobody asked the question about,
     * with the guide silent about which of the five states that is.
     */
    if (device.recipes.length > 0 && durationEvidence === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `this device carries parts, so '${NOTE_DURATION_FACT}' must say how it ends a note — a declaration with its citation, or why it is not settled (§2.6/#142)`,
        path: ['capabilityEvidence', NOTE_DURATION_FACT],
      })
    }

    for (const setup of device.clock.sourceSetup ?? []) {
      const path = clockSourceSetupFact(setup.transport)
      if (evidence[path] === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `clock setup for '${setup.transport}' has no capabilityEvidence entry at '${path}' (§2.6)`,
          path: ['capabilityEvidence', path],
        })
      }
    }

    const perStep = new Set(device.features?.perStep ?? [])
    const unreachable = new Set(device.features?.perStepUnreachable ?? [])
    const hintKeys = new Set(Object.keys(device.hints ?? {}))

    // §3/#514. A lane `articulation` may not carry is still a lane the box has, so it is named
    // twice on purpose. Naming it only here would be the manifest saying the sequencer does
    // something and does not do it in the same breath.
    device.features?.perStepUnreachable?.forEach((key, i) => {
      if (!perStep.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: `features.perStepUnreachable names '${key}', which is not in features.perStep — it excludes nothing and reads as if it did`,
          path: ['features', 'perStepUnreachable', i],
        })
      }
    })

    const modesByVoice = new Map<string, readonly TrackMode[]>(
      device.voices.flatMap((v) =>
        v.kind === 'pool' && v.modes !== undefined ? [[v.id, v.modes] as const] : [],
      ),
    )

    device.recipes.forEach((recipe, i) => {
      // A recipe must address a voice this device actually has (§2.2: `poolId ?? voiceId`).
      if (!voiceIds.includes(recipe.voice)) {
        ctx.addIssue({
          code: 'custom',
          message: `recipe addresses voice '${recipe.voice}', which this device does not declare`,
          path: ['recipes', i, 'voice'],
        })
      }

      /**
       * §2.2/#86. **A recipe on a moded voice names one of its modes, and only there.**
       *
       * Both halves fail the build rather than resolving to silence. A recipe that names no mode
       * on a voice that has them would resolve with no trigger note — the same output as a box
       * that states nothing, so the omission would look exactly like the honest gap it is not.
       * A recipe naming a mode on a voice with none is a typo the author meant to be load-bearing.
       */
      /**
       * §4.1/#369. **The addressing has exactly one home per voice, and this is what keeps it
       * there.**
       *
       * On a moded voice the mode owns it: a recipe naming `sliced` is already saying which
       * addressing it is in, so a second copy on the recipe is the drift `selectedBy` exists to
       * prevent, arriving one field over. On an unmoded voice the recipe owns it, because that is
       * the only place a sliced instrument is named at all.
       *
       * And on either, a slice-addressed part must not also resolve to a trigger note: `C5` cannot
       * be an original pitch and slice 49 at once. `TrackModeSchema` catches the mode case; this
       * catches the recipe case, where the note sits on the voice a field away.
       */
      const modes = modesByVoice.get(recipe.voice)
      if (recipe.noteAddressing !== undefined) {
        if (modes !== undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `voice '${recipe.voice}' declares modes, so its note addressing belongs to the mode rather than to this recipe (§2.2/§4.1)`,
            path: ['recipes', i, 'noteAddressing'],
          })
        }
        // `poolId ?? voiceId` (§2.2), which for both authored shapes is the voice's own `id`.
        const voice = device.voices.find((v) => v.id === recipe.voice)
        if (voice?.triggerNote !== undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `recipe is '${recipe.noteAddressing.kind}' addressed, but voice '${recipe.voice}' declares a trigger note — a note cannot be an original pitch and a slice ordinal at once (§2.1/§4.1)`,
            path: ['recipes', i, 'noteAddressing'],
          })
        }
      }

      if (modes === undefined) {
        if (recipe.mode !== undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `recipe names mode '${recipe.mode}', but voice '${recipe.voice}' declares no modes (§2.2)`,
            path: ['recipes', i, 'mode'],
          })
        }
      } else if (recipe.mode === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `voice '${recipe.voice}' declares modes, so this recipe must name the one it puts the track in (§2.2)`,
          path: ['recipes', i, 'mode'],
        })
      } else {
        const mode = modes.find((m) => m.id === recipe.mode)
        if (mode === undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `recipe names mode '${recipe.mode}', which voice '${recipe.voice}' does not declare`,
            path: ['recipes', i, 'mode'],
          })
        } else if (mode.selectedBy !== undefined) {
          // The mode and the param that selects it are one fact with two spellings, and this is
          // what stops them drifting: switch a recipe's machine and forget the mode, and the
          // device stops building instead of printing a note for the wrong kind of track.
          const param = recipe.params.find((p) => p.name === mode.selectedBy?.param)
          // #511: a modulation's value is its depth, a number, so it selects no mode either.
          const value = param === undefined || hasAmount(param) ? undefined : param.value
          if (value === undefined || !mode.selectedBy.values.includes(value)) {
            ctx.addIssue({
              code: 'custom',
              message: `mode '${mode.id}' is in force when ${mode.selectedBy.param} is one of ${mode.selectedBy.values.join(', ')}; this recipe carries ${value === undefined ? 'no such param' : `'${value}'`} (§2.2)`,
              path: ['recipes', i, 'mode'],
            })
          }
        }
      }

      // §3.3: a cable names two jacks the device declares, and runs from an output to an
      // input. Both are the same class of check as an articulation key against `features.perStep`
      // below — the capability is the device's and the recipe only references it — and both fail
      // the build rather than a request (§9). Before this existed, a typo in a jack name rendered
      // happily and sent a reader hunting for a socket that is not on the box.
      recipe.patch?.forEach((entry, j) => {
        for (const [end, name] of [
          ['from', entry.from],
          ['to', entry.to],
        ] as const) {
          const direction = jackDirection.get(name)
          if (direction === undefined) {
            ctx.addIssue({
              code: 'custom',
              message: `patch entry names jack '${name}', which this device does not declare`,
              path: ['recipes', i, 'patch', j, end],
            })
            continue
          }
          const wanted = end === 'from' ? 'out' : 'in'
          if (direction !== wanted) {
            ctx.addIssue({
              code: 'custom',
              message: `a cable's '${end}' must be an ${wanted}put; '${name}' is an ${direction}put`,
              path: ['recipes', i, 'patch', j, end],
            })
          }
        }
      })

      // §3/#101. A source-audio hint is a key into this device's own table, checked here for the
      // same reason an articulation's is: the table is device-level and the recipe references it.
      if (recipe.sourceAudio?.hint !== undefined && !hintKeys.has(recipe.sourceAudio.hint)) {
        ctx.addIssue({
          code: 'custom',
          message: `sourceAudio references hint '${recipe.sourceAudio.hint}', which this device does not author`,
          path: ['recipes', i, 'sourceAudio', 'hint'],
        })
      }

      // §3/#516. The same check for the other setup instruction. Written out rather than folded
      // into a loop over the two, because the `path` a failure reports is the field's own name
      // and that is the half of the message an author acts on.
      if (recipe.soundSetup?.hint !== undefined && !hintKeys.has(recipe.soundSetup.hint)) {
        ctx.addIssue({
          code: 'custom',
          message: `soundSetup references hint '${recipe.soundSetup.hint}', which this device does not author`,
          path: ['recipes', i, 'soundSetup', 'hint'],
        })
      }

      recipe.articulation?.forEach((entry, j) => {
        // §3: an articulation the box physically cannot do fails the build, not a request.
        for (const key of Object.keys(entry.set)) {
          if (!perStep.has(key)) {
            ctx.addIssue({
              code: 'custom',
              message: `articulation sets '${key}', which is not in features.perStep`,
              path: ['recipes', i, 'articulation', j, 'set', key],
            })
          } else if (unreachable.has(key)) {
            // §3/#514. The box does this; a `set` cannot say it. One name and one scalar is not
            // a destination, an evaluation order or a filename, and a lane written down without
            // one of those renders as the appearance of movement (#452).
            ctx.addIssue({
              code: 'custom',
              message: `articulation sets '${key}', which features.perStepUnreachable declares an ArticulationEntry cannot carry`,
              path: ['recipes', i, 'articulation', j, 'set', key],
            })
          }
        }
        if (entry.hint !== undefined && !hintKeys.has(entry.hint)) {
          ctx.addIssue({
            code: 'custom',
            message: `articulation references hint '${entry.hint}', which this device does not author`,
            path: ['recipes', i, 'articulation', j, 'hint'],
          })
        }
      })
    })
  })

/**
 * §3/#514. **The per-step lanes an `ArticulationEntry` on this device may actually set** — what
 * the box does, less what our model cannot say (`features.perStepUnreachable`).
 *
 * Derived rather than declared, for the reason a device folder learned by hand: the two lists
 * were maintained side by side in eight folders, and a subset kept in a second literal is a
 * subset that drifts. Declaration order is kept, because it is the order the manual introduces
 * the lanes in and nothing else here gives position a meaning.
 */
export function articulablePerStep(device: Device): readonly string[] {
  const unreachable = new Set(device.features?.perStepUnreachable ?? [])
  return (device.features?.perStep ?? []).filter((key) => !unreachable.has(key))
}

/**
 * The documents a device's ranges actually cite, most-cited first, ties by code unit (§7.2).
 *
 * Derived rather than declared, because `Device.manual` is a separate assertion that nothing
 * keeps in agreement with the citations and that has drifted: a TR-1000 declares its Owner's
 * Manual and every range cites the Reference Manual, which is a different book and the only one
 * that prints a range at all. An MC-101 and a Deluge each cite two documents, which one title
 * cannot express however it is worded.
 */
export function rangeDocuments(device: Device): readonly string[] {
  const counts = new Map<string, number>()
  for (const recipe of device.recipes) {
    for (const param of recipe.params as AuthoredParam[]) {
      // #511: a modulation's depth sits in cited bounds exactly as a knob's position does, so
      // the documents its ranges come off belong in this list on the same terms.
      if (!hasAmount(param)) continue
      const verified = effectiveVerified(param.range.verified, recipe.verified)
      if (verified === undefined || verified === false || verified.kind !== 'manual') continue
      const document = citedDocument(verified.source)
      counts.set(document, (counts.get(document) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([document]) => document)
}

import type {
  Assignable,
  Device,
  ProgressionRow,
  ResolvedHook,
  ResolvedNote,
  HookResolution,
  Riff,
  CompanionGap,
  RiffCompanion,
  RiffGap,
  RiffPart,
  RiffResolution,
  RiffVoicing,
} from '@/lib/core'
import {
  chordAtStep,
  STEPS_PER_BAR,
  citationSentence,
  count,
  num,
  progressionRows,
  resolveHook,
  resolvedClaims,
  slotGroups,
  stepGridRows,
} from '@/lib/core'

/**
 * §5A/#495. **Everything a riff page says in words, and the shapes both renderings walk.**
 *
 * `kit-text.ts`' job, for the surface beside it: the Markdown export and the React page are
 * *siblings*, and a sentence that exists twice is a sentence two people can edit half of. So the
 * prose lives here once and each renderer supplies only its own emphasis — backticks on one side,
 * `.mono` on the other.
 *
 * The split is **words and structure here, ink there**. A function belongs in this file when two
 * renderers would otherwise have to agree about it: a whole sentence, a grouping decision (which
 * notes share a line), a derived row (the grid). It stays in the renderer when it is purely how
 * that medium marks something up.
 *
 * **Nothing here names a device from the riff.** A riff names no device (invariant 3); the only
 * box names on the page come from the reader's own rig, and they arrive as `Device` objects.
 */

// ---------------------------------------------------------------------------
// Titles and the header
// ---------------------------------------------------------------------------

/** The page's title and the document's `# ` heading — one string, so a tab and a print agree. */
export function riffTitle(riff: Riff): string {
  return riff.name
}

/**
 * The one sentence a search result and a card show.
 *
 * **Two things a reader can do, rather than a list of what the page contains.** *A written figure,
 * a step grid, and settings* is a table of contents: it describes the document to somebody who has
 * not opened it, and gives them no reason to. What they came for is to get the sound out of the
 * gear on their desk and then play the part.
 *
 * **It describes a technique, never a recording or a patch.** *The bass-mid figure from Blue
 * Monday* reads as a claim that the notes came off the record, which would be false: the figure
 * is authored here (§5A.5). So the reference names the *sound* to build, and the figure is one
 * **written here** to practise the technique against. The sentence reads the same whether the
 * reference is a record or a factory patch, which is why it names neither kind.
 */
export function riffDescription(riff: Riff): string {
  return (
    `Build the ${riff.reference.name} ${riff.request.role} sound on the boxes you own, then practise the ` +
    'technique against a figure written here.'
  )
}

/**
 * §5.6. The tempo the figure is written at, with the span it lives in.
 *
 * The span prints as well as the centre because §5.6's rule holds here unchanged: the range is
 * the author's taste, nothing downstream reads it, and a reader taking the figure somewhere else
 * is being told what was meant rather than what is allowed.
 */
export function riffTempo(riff: Riff): string {
  const { bpm } = riff
  const span = bpm.min === bpm.max ? '' : ` (${num(bpm.min)}–${num(bpm.max)})`
  return `${num(bpm.default)} BPM${span}`
}

/**
 * How long the figure is, and how many steps that is on §4.3's grid.
 *
 * **Bars alone on a riff with no grid** (§5A.2/#608/#623). A step count is a fact about a grid,
 * and a riff on a held role has none, nor does a through-composed one on a struck role; printing
 * the hook's length in steps would name a grid the page then fails to draw.
 */
export function riffLength(riff: Riff): string {
  const bars = count(riff.hook.bars, 'bar')
  return riff.pattern === undefined ? bars : `${bars} · ${count(riff.pattern.length, 'step')}`
}

/**
 * §5A/§4.1. **The chords the figure is played over**, as one sentence and a row per chord.
 *
 * Only where the entry carries a `harmony`. Most riffs are one part in one key and need nothing
 * here; this exists for a figure whose melody *follows* the chords, where the notes print altered
 * degrees that say nothing on their own — `raised 3rd` beside `A#4` is a fact, and the chord is
 * the reason for it.
 *
 * The rows are the degrees exactly as authored, which is the same thing a direction's harmony
 * table prints. Roman numerals resolve against `key` in the reader's head and name no device
 * (invariant 3).
 *
 * **This used to refuse chord names**, on the grounds that spelling them out would be a second
 * harmony implementation living on the riff surface, against #33's rule that a surface renders
 * and does not decide. That refusal was right about the version it was imagining and is worth
 * keeping as a boundary: a surface that worked out `Cm` from a numeral and a key would be
 * deciding harmony in the wrong place.
 *
 * `name` (#661) is not that. The root is `notes[0]`, which `spellChord` already spelt, and the
 * suffix is the `quality` and `seventh` that `parseChordDegree` already read. Both facts exist
 * before the surface is reached and neither is re-derived; the name is a rendering of them. It
 * is beside the degree rather than instead of it, because the degree is how a progression is
 * reasoned about and the name is how it is played.
 */
/**
 * A row of the chord table: the degree, the notes it spells in the key shown, how long it
 * lasts, the bar it starts on, and whether the figure is playing over it.
 *
 * `from` and `underFigure` exist because a table without them is a table a reader has to align by
 * guessing (#552). A four-bar figure printed against a twelve-bar cycle reads as starting at bar
 * one, and that is the wrong chord whenever it does not.
 *
 * `notes` comes from `progressionRows` (#570), the same rows a guide's table is built from, so
 * a riff and a direction cannot spell one degree two ways. `key` defaults to the riff's own: the
 * Markdown and the prerendered page are in it, and only the page's key control (§5A.6, view
 * state) ever passes another. The degrees, the bars and the marker do not move with it.
 */
export type ChordRow = ProgressionRow & { from: number; underFigure: boolean }

export function chordRows(riff: Riff, key: string = riff.key): readonly ChordRow[] {
  const { harmony } = riff
  if (harmony === undefined) return []
  const start = riff.figureStartsAtBar ?? 1
  const end = start + riff.hook.bars - 1
  // #623. A figure as long as the cycle or longer goes round it, so every chord is under it
  // wherever it starts; the span test is for a figure shorter than the cycle.
  const wholeCycle = riff.hook.bars >= harmony.cycleBars
  const rows: ChordRow[] = []
  let from = 1
  for (const row of progressionRows(harmony, key)) {
    const last = from + row.bars - 1
    rows.push({ ...row, from, underFigure: wholeCycle || (from <= end && last >= start) })
    from += row.bars
  }
  return rows
}

/**
 * The bars a chord-table row covers: `3–4`, or `3` for a chord that lasts one bar. `1–1` read
 * as a typo, and the table and its Markdown share this so the two cannot drift.
 */
export function barSpan(row: Pick<ChordRow, 'from' | 'bars'>): string {
  return row.bars === 1 ? num(row.from) : `${num(row.from)}\u2013${num(row.from + row.bars - 1)}`
}

/**
 * `6 chords over 12 bars, in F# minor. The figure is bars 7-10.` — the line above the rows.
 *
 * The second sentence appears only where the figure and the cycle differ in length. Shorter, it
 * says which bars the figure sits on. Longer (§5A.2/#623), it says the cycle repeats under the
 * figure, with the count where the figure is a whole number of cycles: `The 12-bar cycle repeats
 * 4 times under this 48-bar figure.` A page that printed a twelve-bar table under a forty-eight
 * bar figure and said nothing left the reader to work out that the chords come round. Where the
 * two are the same length there is nothing to align and saying so would be noise.
 */
export function riffChordSummary(riff: Riff, key: string = riff.key): string | undefined {
  const { harmony } = riff
  if (harmony === undefined) return undefined
  const head =
    `${count(harmony.progression.length, 'chord')} over ` +
    `${count(harmony.cycleBars, 'bar')}, in ${key}.`
  if (riff.hook.bars === harmony.cycleBars) return head
  if (riff.hook.bars > harmony.cycleBars) {
    const cycle = `The ${num(harmony.cycleBars)}-bar cycle repeats`
    const figure = `under this ${num(riff.hook.bars)}-bar figure.`
    const whole = riff.hook.bars % harmony.cycleBars === 0
    const times = whole ? ` ${count(riff.hook.bars / harmony.cycleBars, 'time')}` : ''
    return `${head} ${cycle}${times} ${figure}`
  }
  const start = riff.figureStartsAtBar ?? 1
  const end = start + riff.hook.bars - 1
  const span = start === end ? `bar ${num(start)}` : `bars ${num(start)}\u2013${num(end)}`
  return `${head} The figure is ${span}.`
}

/**
 * §5A/§4.1. **Where the chords come from**, said once under the table.
 *
 * A `harmony` on a riff means the figure is played *over* chords that something else supplies:
 * the entry authors one part, the voice block sets up one sound, and the table above is what
 * that sound is heard against. A reader who has just been handed a chord table on a page about
 * a lead line will otherwise look for the chords in the settings, and they are not there.
 *
 * This is copy rather than a field on the entry. The riff shape already carries the distinction:
 * a figure that *is* the chords has no `harmony` and says so through its polyphony — the notes
 * sharing a step are the voicing (`noteRows`) — and a figure that follows chords carries a
 * `harmony` and no chord in its notes. A `harmonySource` beside `harmony` would be a second
 * place saying what the presence of the first already says, and the two could disagree.
 *
 * *If your rig allows* because a riff names no device (invariant 3), and whether the reader's
 * rig has a second voice free is a question this page does not resolve — the voice block claims
 * one part and one part only.
 */
export const RIFF_CHORDS_SUPPLIED =
  'The figure is played over these chords; supply them separately if your rig allows.'

/**
 * §5A/#554. **The rules, in the reader's words**, where the entry states any.
 *
 * Rendered rather than kept for the build alone: a rule a reader cannot see is a rule they will
 * break the first time they take the figure somewhere else, and the `reason` an author had to
 * write is exactly the sentence that stops them. The build checks the notes; this tells the
 * person holding the box why the notes are what they are.
 *
 * **The line says how far the rule reaches** (§5A.8/#605). An unaltered degree is an avoid-note
 * over the one chord the rule names, and the line opens on that chord. A raised or lowered one is
 * a pitch the key does not have and is forbidden on every chord, which the line says first; the
 * chord the rule names is where the reason is explained, and a reader who saw only *over `i`*
 * would take the ban as scoped to it, which is the mismatch the check no longer has.
 */
export function ruleLines(riff: Riff): readonly string[] {
  const rules = riff.constraints
  if (rules === undefined) return []
  const out: string[] = []
  for (const rule of rules.forbiddenDegrees ?? []) {
    const degree = ordinal(rule.degree)
    if (rule.alter === undefined || rule.alter === 0) {
      out.push(`Over ${rule.chord}, never the ${degree} — ${rule.reason}.`)
    } else {
      const spelling = rule.alter > 0 ? 'raised' : 'lowered'
      out.push(
        `Never the ${spelling} ${degree}, on any chord — over ${rule.chord}, ${rule.reason}.`,
      )
    }
  }
  if (rules.onsetOffset !== undefined) {
    out.push(
      `Enter each chord at least ${count(rules.onsetOffset.minSteps, 'step')} after it lands — ` +
        `${rules.onsetOffset.reason}.`,
    )
  }
  return out
}

/** `3rd`, `6th` — the degree as a musician says it, matching the guide's own `degreeName`. */
function ordinal(degree: number): string {
  const tens = degree % 100
  if (tens >= 11 && tens <= 13) return `${num(degree)}th`
  const ones = degree % 10
  return `${num(degree)}${ones === 1 ? 'st' : ones === 2 ? 'nd' : ones === 3 ? 'rd' : 'th'}`
}

/**
 * §5A.5. **There is no reference line, and its absence is the decision.**
 *
 * A subtitle reading *The technique from Blue Monday. The figure below is ours, not a
 * transcription* was here and is gone. Half of it repeated the title, and the other half was a
 * disclaimer: a sentence defending the page against a charge nobody had made, in the first place
 * a reader's eye lands. Copy that hedges what a page is teaches a reader to doubt it.
 *
 * The reference is in the **title** and in the **slug**, which is where somebody looks for it and
 * is what `RiffSchema` enforces. That is the whole of what the surface says about the record.
 */

// ---------------------------------------------------------------------------
// The notes
// ---------------------------------------------------------------------------

/**
 * §4.1. Notes sharing a step are a chord, so they share a row. Step order, and within a step the
 * order the hook authored — nothing is sorted by pitch, because a voicing is an authored decision
 * and re-ordering it would show a chord the author did not write.
 */
export type NoteRow = {
  step: number
  notes: readonly ResolvedNote[]
  /**
   * #611. The chord this row lands in, where the riff carries harmony. Absent on an entry that
   * carries none, which is most of them.
   */
  chord?: string
  /**
   * #661. What that chord is called in the key the notes are spelt in. Absent where the degree
   * is, and absent where the key cannot spell it — the table on the same page says why, and a
   * note row is not the place to repeat a sentence.
   */
  chordName?: string
}

/**
 * #611. **The chord is on the row, because otherwise the reader computes it.**
 *
 * The chord table gives bars and this list gives steps, and a bar is sixteen steps — so a reader
 * checking which chord a note falls under was dividing by sixteen in their head, for every note.
 * The operator did exactly that, on a figure that was correct, and could not tell whether it was:
 * *"wouldn't C#5 to A4 be over the i chord? yet we have it at step 9 and step 25"*. Both are, and
 * nothing on the page said so.
 *
 * `chordAtStep` already answers it and both renderers already share these rows, so the answer is
 * computed once here rather than twice in ink (#33).
 */
export function noteRows(hook: ResolvedHook, riff?: Riff): readonly NoteRow[] {
  const rows: { step: number; notes: ResolvedNote[]; chord?: string; chordName?: string }[] = []
  for (const note of hook.notes) {
    const last = rows[rows.length - 1]
    if (last !== undefined && last.step === note.step) last.notes.push(note)
    else rows.push({ step: note.step, notes: [note] })
  }
  rows.sort((a, b) => a.step - b.step)
  if (riff === undefined) return rows
  // #661. The names come off the chord table's own rows at the key the notes are spelt in, so the
  // two blocks cannot call one chord two things. Keyed by degree, which is what `chordAtStep`
  // answers with; a degree that appears twice in a cycle is the same chord both times.
  const named = new Map(
    (riff.harmony === undefined ? [] : progressionRows(riff.harmony, hook.key)).map((row) => [
      row.degree,
      row.name,
    ]),
  )
  for (const row of rows) {
    row.chord = chordAtStep(riff, row.step)
    row.chordName = row.chord === undefined ? undefined : named.get(row.chord)
  }
  return rows
}

/**
 * #611/#661. `over VI D` — the chord a note row lands in, by degree and by name, or nothing where
 * the riff carries no harmony. The degree first, because the rows above and below it are in
 * degrees and a reader scanning the column is scanning for those; the name after it, because that
 * is the chord they will reach for.
 */
export function chordLabel(row: NoteRow): string | undefined {
  if (row.chord === undefined) return undefined
  return row.chordName === undefined ? `over ${row.chord}` : `over ${row.chord} ${row.chordName}`
}

/** `2 bars in F minor.` — what the figure is, before the rows under it. */
export function riffNoteSummary(hook: ResolvedHook): string {
  return `${count(hook.bars, 'bar')} in ${hook.key}. Each note is in force across the steps shown.`
}

/**
 * §4.1/invariant 5. A hook that did not resolve is a **content** problem rather than a rig gap,
 * and it says which — a reader whose rig is fine should not go looking at their rig.
 */
export function riffNotesUnresolved(resolution: Pick<RiffResolution, 'notes'>): string | undefined {
  const { notes } = resolution
  return notes.outcome === 'unresolved' ? `These notes do not resolve: ${notes.detail}` : undefined
}

/**
 * §5A.9. **The companion's two headings and its lead**, named for its role so a reader who has
 * just read *The technique* and *The notes* for the host sees at once that this is another part.
 * Both surfaces print these words; each adds its own emphasis.
 */
export function companionHeading(companion: RiffCompanion): string {
  return `The ${companion.request.role} part`
}

export function companionNotesHeading(companion: RiffCompanion): string {
  return `The ${companion.request.role} notes`
}

/** `pad` and `soft`: the companion's own role and character, which the host's lead line is not. */
export function companionLead(companion: RiffCompanion): readonly [string, string] {
  return [companion.request.role, companion.request.character]
}

/**
 * §5A.9/#570. **The companion's notes in a key**, the way the host's are. At the riff's own key
 * they are the resolution's, untouched; in any other the companion's hook is resolved there, so
 * the one key control moves both hooks and the chord table together.
 */
export function companionNotesIn(
  riff: Riff,
  resolution: Pick<RiffResolution, 'companion'>,
  key: string = riff.key,
): HookResolution | undefined {
  const { companion } = riff
  if (companion === undefined) return undefined
  if (key === riff.key && resolution.companion !== undefined) return resolution.companion.notes
  return resolveHook(companion.hook, key)
}

/** `degree 1` / `degrees 1 3 5`, and the MIDI numbers beside them (#32). */
export function degreeLabel(row: NoteRow): string {
  const word = row.notes.length === 1 ? 'degree' : 'degrees'
  return `${word} ${row.notes.map(degreeText).join(' ')}`
}

/**
 * §4.1. `3`, or `#3` where the note is altered away from the mode's own third. The number alone
 * would be one label for two pitches on a line that follows modal mixture — a raised third and a
 * plain third are both `degree 3`, and the reader is looking at `A#4` and `A4`.
 */
function degreeText(note: ResolvedNote): string {
  const alter = note.alter ?? 0
  if (alter === 0) return num(note.degree)
  return `${alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter)}${num(note.degree)}`
}

export function midiLabel(row: NoteRow): string {
  return `MIDI ${row.notes.map((n) => num(n.midi)).join(' ')}`
}

/** The spellings, space-separated: `A4 C5 E5`. Monospace on both surfaces. */
export function spellingLabel(row: NoteRow): string {
  return row.notes.map((n) => n.note).join(' ')
}

/**
 * §4.1/#142/#614. **The span the note is in force, as a range.**
 *
 * `len` is sustain counted from the note's own step, and this read *in force 16 steps* at the end
 * of every row — three words and a unit, thirteen times down a page, long enough that one row
 * wrapped the phrase onto a line of its own. The operator: *"seems silly to repeat in force for
 * every step"*.
 *
 * A range says the same thing in the place the step number already was, and says more: where the
 * note stops. `steps 105–130` shows an entry overrunning its chord, which `in force 26 steps`
 * leaves the reader to add up. The wording it replaces is kept once, in `riffNoteSummary`.
 *
 * **The distinction that phrase protected still holds and still matters**: the grid strikes the
 * note repeatedly *inside* this span, so it is not "how long you hold it", and a reader who held
 * it through the strikes would play a drone. The grid's own lead says that where the grid is.
 *
 * A note of one step is `step 9`, not `steps 9–9`.
 */
export function stepSpanLabel(row: NoteRow): string {
  const len = row.notes[0]?.len ?? 0
  const last = row.step + Math.max(len, 1) - 1
  return last === row.step ? `step ${num(row.step)}` : `steps ${num(row.step)}\u2013${num(last)}`
}

// ---------------------------------------------------------------------------
// The grid
// ---------------------------------------------------------------------------

/*
 * §5A.2/#608/#623. **A riff with no grid has no grid section.** A held riff has none, and so
 * does a through-composed one on a struck role (`reArticulatesHook: false`); every function
 * below asks only whether `riff.pattern` is there, never which of the two declined it, and
 * answers with nothing where it is absent — no rows, no slots, no repeat sentence — and both
 * renderers omit the section rather than heading an empty one. The lead sentence is a sentence
 * about a grid, so it goes with it.
 */

/**
 * §4.3's grid for this riff's pattern, drawn by `stepGridRows` in the marks every step grid in the
 * product uses — the guide's Markdown included.
 *
 * **The export's rows, and no longer the page's** (#528). The page draws boxes, as a guide's page
 * always has; what it shares with this is the hit data underneath, and it carries these very rows
 * visually hidden so the figure still copies as `x` and `·`. The drawing lives in `lib/core`
 * because more than one surface prints it, and this file used to hold a second copy of it,
 * identical to the guide's and connected to it by nothing (#512).
 */
export function gridRows(riff: Riff): readonly string[] {
  return riff.pattern === undefined ? [] : stepGridRows(riff.pattern)
}

/** One entry per `PatternSlot` present, in the order the variant first reaches each. */
export type SlotRow = {
  slot: string
  steps: readonly number[]
  /**
   * #664. The velocity every hit of this slot carries, where they all carry the same one, and
   * absent where they differ or where none is authored. The page has always printed this
   * (`SlotList`); the export dropped it, and on a figure whose subject is the weight of a strike
   * that is the export dropping the figure.
   */
  velocity?: number
}

/**
 * The grouping is `lib/core`'s (#528), for `gridRows`' reason: which hits belong to which slot is
 * shared data, and every surface listing them held its own copy of this loop. What stays here is
 * the export's own row — a bare list of steps, joined by `stepList`.
 *
 * **The steps are the figure's, not the grid's** (#613). Where the grid is shorter than the hook
 * it repeats beneath it (§5A.2), so a mark at grid step 9 under a twelve-bar figure strikes at 9,
 * 73 and 137 — and the page printed `9`, leaving the reader to add 64 twice. The operator read a
 * correct grid as a wrong one for exactly that reason: two marks, six arrivals, and no way to see
 * the six.
 *
 * This expands rather than reduces the grid on purpose. Three of these figures could carry one
 * mark on a shorter grid instead, and two of those marks differ in slot and velocity — the
 * arrivals alternate accent and downbeat — so collapsing them would flatten an emphasis the author
 * wrote to fix a number nobody could read. The numbers were the problem.
 *
 * Only the four multi-pass figures expand; everywhere else the hook is one pass and this is what
 * it always was.
 */
export function slotRows(riff: Riff): readonly SlotRow[] {
  if (riff.pattern === undefined) return []
  const passes = (riff.hook.bars * STEPS_PER_BAR) / riff.pattern.length
  return slotGroups(riff.pattern).map(({ slot, hits }) => {
    const first = hits[0] as { velocity?: number }
    const uniform = first.velocity !== undefined && hits.every((h) => h.velocity === first.velocity)
    return {
      slot,
      steps: hits
        .flatMap((hit) =>
          Array.from({ length: passes }, (_, pass) => hit.step + pass * riff.pattern!.length),
        )
        .sort((a, b) => a - b),
      ...(uniform ? { velocity: first.velocity } : {}),
    }
  })
}

export function stepList(steps: readonly number[]): string {
  return steps.map(num).join(', ')
}

/**
 * #664. One slot's line for the export: the steps, and the velocity hoisted to the end where
 * every hit carries the same one. `render.ts` has printed `(all vel 42)` in a guide since #100
 * and the riff page prints it per hit; this is the third surface saying the same thing rather
 * than a fourth reading of the data.
 */
export function slotLine(row: SlotRow): string {
  const steps = stepList(row.steps)
  return row.velocity === undefined ? steps : `${steps} (all vel ${num(row.velocity)})`
}

/**
 * §4.3/§8/#100. **What the grid is for on a part that also has notes**, said once.
 *
 * Printed rather than left to be inferred: a page showing both a set of notes and a set of steps
 * has already raised the question #100 exists to answer, and the answer is `reArticulatesHook`,
 * which every riff with a grid carries by construction.
 */
export const RIFF_GRID_LEAD =
  'Every step below strikes the note in force at that point. The grid is where the figure is ' +
  'played.'

/**
 * §5A.2/#603. **How many times the grid goes round under the figure**, said where the figure is
 * longer than the grid, and nothing where they are the same length.
 *
 * `The grid is 4 bars and the figure is 12: play it round 3 times.` A twelve-bar line over a
 * 64-step grid is played with the grid repeating beneath it, and a page that printed the grid
 * once under `RIFF_GRID_LEAD` alone left that for the reader to work out. Both renderers print it
 * straight after the lead. Whole numbers only: every riff's hook is a whole number of passes
 * (§5A.2), and `test/riff.test.ts` holds it there, so nothing here rounds. `num` throughout, so
 * no locale is involved (§7.2).
 */
export function gridRepeatSentence(riff: Riff): string | undefined {
  if (riff.pattern === undefined) return undefined
  const gridBars = riff.pattern.length / STEPS_PER_BAR
  if (riff.hook.bars <= gridBars) return undefined
  const passes = riff.hook.bars / gridBars
  return (
    `The grid is ${count(gridBars, 'bar')} and the figure is ${num(riff.hook.bars)}: ` +
    `play it round ${count(passes, 'time')}.`
  )
}

// ---------------------------------------------------------------------------
// The voice
// ---------------------------------------------------------------------------

/**
 * §12.4/#40. The voices carrying the part: one label, or every label of a stack in the order the
 * notes are handed to them. `render.ts`' `voicesLabel` — two joins, no `Intl.ListFormat` and no
 * locale anywhere (§7.2).
 */
export function voicesLabel(assignables: readonly Assignable[]): string {
  const labels = assignables.map((a) => a.label)
  if (labels.length <= 1) return labels[0] ?? ''
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1] as string}`
}

/** `Subsequent 37 · Voice`, or a stack's whole list. The heading both renderings open with. */
export function voiceHeading(voice: RiffVoicing): string {
  return `${voice.device.name} · ${voicesLabel(voice.assignables)}`
}

/**
 * §3.5. **The character the box actually has, said out loud where it is not the one asked for.**
 *
 * A substitution is legal and silent substitution is not: a reader told they are playing a dirty
 * acid line, handed a bright patch and given no sentence about it would conclude the patch is
 * what dirty sounds like on their box.
 */
export function riffSubstitution(
  part: Pick<RiffPart, 'request'>,
  voice: RiffVoicing,
  subject = 'This riff',
): string | undefined {
  if (!voice.substituted) return undefined
  return (
    `${subject} asks for a ${part.request.character} ${part.request.role} and the nearest this ` +
    `box authors is ${voice.character}.`
  )
}

/**
 * §5A.9. **What a companion is called in a sentence about it**, where the host's sentences say
 * *this riff* or *this figure*: `The pad part`. Passed as the subject to the substitution and gap
 * sentences, so a companion's copy names the companion's role and character and never the host's.
 */
export function companionSubject(companion: RiffCompanion): string {
  return `The ${companion.request.role} part`
}

/**
 * §5A.9. **What the host is called in its own substitution and gap sentences.** `undefined` on a
 * riff with one part, so those sentences keep *this riff* / *this figure* and the bytes they had;
 * `The sub part` on a riff with a companion, so the two blocks name their parts the same way.
 */
export function hostSubject(riff: Riff): string | undefined {
  return riff.companion === undefined ? undefined : `The ${riff.request.role} part`
}

/**
 * §5A.9. **The heading over where a part plays.** `Where it plays` on a riff with one part, which
 * is every riff before §5A.9 and the bytes they keep. With a companion each part names its role,
 * so two blocks on one page cannot be read as one: `Where the sub plays`, `Where the pad plays`.
 */
export function whereHeading(riff: Riff, part: Pick<RiffPart, 'request'> = riff): string {
  return riff.companion === undefined ? 'Where it plays' : `Where the ${part.request.role} plays`
}

/**
 * §12.4/#40/§8/#431. **A chord spread one note per voice**, in two sentences that are each a thing
 * a reader got wrong without them.
 *
 * The first is that there is no chord on any one voice and that all of them take the *same*
 * settings — one sound repeated, not three sounds — which is #431's finding arriving here for its
 * own reason: these surfaces name the voices one at a time, which is what makes them look
 * separate. The second is the voicing order, lowest note to lowest voice, which is what keeps the
 * chord's shape stable.
 *
 * Empty for the ordinary one-voice part. A sentence saying a part is *not* stacked, on every page,
 * is noise.
 */
export function riffStack(voice: RiffVoicing): readonly string[] {
  const width = voice.stackWidth
  if (width < 2) return []
  const first = voice.assignables[0]
  const last = voice.assignables[width - 1]
  if (first === undefined || last === undefined) return []
  return [
    `Stacked chord: ${count(width, 'voice')}, one note each. Every voice takes the same settings ` +
      `below, so build the sound once and copy it across all ${num(width)}.`,
    `Lowest note to the lowest voice: ${first.label} takes the bottom of every chord and ` +
      `${last.label} the top. Hold that order and the voicing keeps its shape.`,
  ]
}

/**
 * §3.2/invariant 4. One citation sentence for the block, over the settings this page renders and
 * no others — and no mark or page beside any value. `citationSentence` is §8's own, imported for
 * the reason it is exported: this is one sentence, not two that have to be kept in agreement.
 */
export function riffCitation(voice: RiffVoicing): string | undefined {
  return citationSentence(resolvedClaims(voice.params))
}

// ---------------------------------------------------------------------------
// The gap
// ---------------------------------------------------------------------------

/** How boxes and their voices are named in a gap sentence. `render.ts`' `capableText` shape. */
function voiceNames(assignables: readonly Assignable[], devices: readonly Device[]): string {
  const nameOf = new Map(devices.map((d) => [d.id, d.name]))
  const byDevice = new Map<string, string[]>()
  for (const a of assignables) {
    const labels = byDevice.get(a.deviceId)
    if (labels === undefined) byDevice.set(a.deviceId, [a.label])
    else labels.push(a.label)
  }
  const named = [...byDevice].map(([deviceId, labels]) => {
    const name = nameOf.get(deviceId) ?? deviceId
    return labels.length > 3
      ? `${name} (${count(labels.length, 'voice')})`
      : `${name} ${labels.join('/')}`
  })
  if (named.length <= 1) return named[0] ?? ''
  if (named.length === 2) return `${named[0]} and ${named[1]}`
  return `${named.slice(0, -1).join(', ')}, and ${named[named.length - 1]}`
}

/**
 * §5A/invariant 5. **No rig at all is not a gap in a rig**, so the empty case is an offer of help.
 *
 * Four words, and every one of the longer versions was worse. *No boxes are picked yet* tells a
 * reader what they have failed to do; *tick the ones you own and this will say where the part
 * goes* promises what the page will do next, which a reader finds out by doing it. What is left
 * is the thing they can act on.
 *
 * As soon as one box is ticked the sentence becomes whichever of §7.3's answers is true.
 */
export function riffNoRig(): string {
  return 'Pick the boxes you own.'
}

/**
 * §7.3/invariant 5. **Why this rig cannot play the figure, said as something to act on.**
 *
 * Each of the three answers is a different action, which is why §7.3 keeps them apart: buy a box,
 * spread the chord across the voices you have, or set the patch up by ear. None of them is a
 * statement about what this library has or has not authored — that is our backlog, and a reader
 * standing at a rack has no use for it.
 */
export function riffGap(
  part: Pick<RiffPart, 'request'>,
  gap: RiffGap,
  devices: readonly Device[],
  subject = 'This figure',
): string {
  if (devices.length === 0) return riffNoRig()
  if (gap.reason === 'no-recipe') {
    return `${voiceNames(gap.capable, devices)} could carry it. Set this one up by ear.`
  }
  if (gap.because === 'no-such-role') {
    return `Add a box that plays ${part.request.role}.`
  }
  // §12.4/#645. The part is playable here; what the figure needs is the arpeggiator its chord
  // is held under, and that is a box rather than a setting.
  if (gap.because === 'no-arpeggiator') {
    return (
      `${subject} holds its chord for an arpeggiator to play one note at a time. ` +
      `${voiceNames(gap.roleVoices, devices)} could play ${part.request.role}, but nothing here ` +
      'has an arpeggiator. Add a box with one.'
    )
  }
  const ceiling = gap.roleVoices.reduce((most, a) => Math.max(most, a.polyphony), 0)
  const sounds =
    ceiling <= 1
      ? 'Every voice here that plays it sounds one note'
      : `The most any voice here sounds is ${count(ceiling, 'note')}`
  const voices = gap.roleVoices.length
  const needs = `${subject} needs ${count(gap.notes, 'note')} at once.`
  if (voices < gap.notes) {
    return (
      `${needs} ${sounds}, and there ${voices === 1 ? 'is one of them' : `are ${num(voices)} of them`}. ` +
      'Add a box with more voices, or one whose voices share a pool.'
    )
  }
  const across =
    voices === gap.notes ? `all ${num(voices)}` : `${num(gap.notes)} of the ${num(voices)}`
  return (
    `${needs} ${sounds}, so stack it by hand across ${across} voices here that play it, one ` +
    'note each, and set them alike so the chord blends.'
  )
}

/**
 * §5A.9/§7.3. **Why this rig cannot play a riff's companion.** `riffGap`'s answers in the
 * companion's own words, and one more that only a second part can have: `no-room`, where the rig
 * would play the part on its own and cannot carry it beside the host. That one says so, names the
 * voices that could, and asks for another box, since a setting cannot make room on a voice the
 * host holds.
 */
export function companionGap(riff: Riff, gap: CompanionGap, devices: readonly Device[]): string {
  const { companion } = riff
  if (companion === undefined) return ''
  if (devices.length === 0) return riffNoRig()
  const role = companion.request.role
  if (gap.reason === 'no-room') {
    return (
      `${voiceNames(gap.capable, devices)} could play the ${role} part, but not beside the ` +
      `${riff.request.role} this rig is already playing. Add another box that plays ${role}.`
    )
  }
  return riffGap(companion, gap, devices, companionSubject(companion))
}

import { describe, expect, it } from 'vitest'
import { device } from '../lib/devices/moog-muse/index'
import {
  expand,
  isSustainedPart,
  moodState,
  noteInstruction,
  recipeInertFindings,
  renderGuide,
  resolve,
} from '../lib/core/index'
import type {
  AuthoredEnumParam,
  AuthoredNumericParam,
  AuthoredParam,
  Recipe,
  ResolvedAssignment,
  ResolvedParam,
  Role,
} from '../lib/core/index'
import { resolveRecipe } from '../lib/core/resolver'
import { DEVICES } from '../lib/devices/registry.generated'
import { TEMPLATES, industrialTechno } from '../lib/templates/index'

/**
 * #325, then #324, then #349, then #346. One control's scale, argued four times, and each round
 * left something in this file.
 *
 * **#325: on eight of the 41 controls a blanket claim was false.** PDF p.38 draws both ENVELOPE
 * banks with their four faders crossed by five horizontal lines, and printed p.19 maps a line to a
 * value — *"all set to around 25% (or the second line from the bottom)"*. Those eight go through
 * `fader`; the rest go through `cc`.
 *
 * **#324: the sentence that carried the claim moved off the parameter line** and onto the device's
 * `controlPositions`, where it is rendered once — see `test/control-positions.test.ts`.
 *
 * **#349: the scale under all of it was wrong.** The manifest was authored on Appendix A's
 * `0-127` because the manual prints no other number for these controls. The instrument prints one:
 * a value on the screen as the control is turned. Thirty-nine of the 41 were re-authored on the
 * scale the reader can see, cited `observed`; the two `DELAY · TIME` knobs stayed on the CC scale
 * because under `CLOCK SYNC` they show divisions, which needed a reading nobody had taken.
 *
 * **#346 took it, and the last two controls are not numbers.** A division is a name, not a point
 * on a scale, so they are `enum` params over the nine contiguous divisions the reading covers —
 * which is why the assertions below moved off `range` and onto `options`, and why nothing on this
 * device cites Appendix A any more. The tests that used to pin those two on the CC scale were
 * pinning the defect; two of them passed vacuously the moment the params changed kind, which is
 * the failure this file is otherwise built to avoid.
 *
 * **And the scale is not one scale.** The three bipolar controls were the last read, and none is
 * a percentage: both `FILTER · ENVELOPE AMOUNT` knobs are signed `-100…100`, and `VCA · PAN` is a
 * side and a distance, `100L` through `0` to `100R`, authored as a magnitude from centre.
 *
 * **#381 split the one group this file had spent three rounds calling homogeneous.** The eight
 * ENVELOPE faders are not eight of anything: `ATTACK`, `DECAY` and `RELEASE` read `0-10 s` on both
 * envelopes and `SUSTAIN` reads a percentage on both, so six are times and two are levels. What
 * #349 read as corroboration — p.19's *"around 25% (or the second line from the bottom)"* against
 * a panel drawing with five printed lines — is a sentence about **fader travel**, and the screen
 * shows the value that position produces. Agreement was the trap: `25` is a legitimate percentage
 * of travel and a nonsense count of seconds, and nothing on the page tells them apart.
 *
 * So the split is 28 percent, 6 seconds, 2 signed, 1 sided, 2 Hz, and 2 that are no kind of number
 * at all. **Nothing was converted** — `DECAY 25` was a quarter of a fader's travel and turning it
 * into seconds needs a taper no page prints — so all six time arguments in all eighteen recipes
 * were re-authored from what the part is doing, and the tests below assert the *shape* of that
 * (unit, range, granularity, which control is in which group) rather than blessing a number.
 *
 * **The two envelope amounts were read separately**, at the same session at the box, and share a
 * helper because they share a scale rather than because either was carried across from the other.
 * They sit on one module and the sibling argument would have made the second free, which is
 * exactly why it matters that it was not used: `FILTER 2 · CUTOFF` is the one inference this
 * folder makes, and this file asserts it is still the only one.
 *
 * **Pan is authored only at centre**, which is where every recipe puts it and the only point the
 * reading settles. A side has no representation here yet and the tests say so, so a recipe that
 * wants a hard-left pad has to settle that first rather than find an unexercised branch.
 *
 * **One thing follows and this file pins it.** The resting position of a bipolar control is now a
 * *cited point* — the reading says which number noon is — so the Muse has non-provisional points
 * where it had none, and `verified` on a point is no longer uniform across the file.
 *
 * What this file pins is the shape of that outcome: which controls are on which scale, that the
 * counts are what the reading found, which points the reading settles, and that nothing here
 * asserts a CC *value* any more.
 */

/** The claim that was false on a fader and now lives on the device. It must appear on neither. */
const NO_PRINTED_POSITION = 'no page maps its position to a CC value'

/**
 * #381. The six envelope **time** stages and the CC each is addressed on (p.122). These read
 * `0-10 s` on the instrument, on both envelopes.
 */
const TIME_FADERS: Readonly<Record<string, number>> = {
  'FILTER ENV · ATTACK': 79,
  'FILTER ENV · DECAY': 80,
  'FILTER ENV · RELEASE': 82,
  'VCA ENV · ATTACK': 86,
  'VCA ENV · DECAY': 87,
  'VCA ENV · RELEASE': 89,
}

/**
 * #381. The two envelope **level** stages, which stayed on percent because a sustain is a level.
 * Kept as a separate map rather than as "the rest of the bank", so that moving a control between
 * the two groups has to be written down twice.
 */
const LEVEL_FADERS: Readonly<Record<string, number>> = {
  'FILTER ENV · SUSTAIN': 81,
  'VCA ENV · SUSTAIN': 88,
}

/** All eight, which is still a group the panel draws even though it is no longer one scale. */
const FADERS: Readonly<Record<string, number>> = { ...TIME_FADERS, ...LEVEL_FADERS }

/**
 * The tenth of a second these recipes are authored on. **An authoring granularity, not an
 * observed display precision** — the reading settled the span and nobody recorded how many
 * decimals the readout carries. Asserted so the choice is deliberate and uniform, not so it is
 * cited: no `Cite` anywhere on this device covers it.
 */
const SECOND_STEP = 0.1

/**
 * #349 and #346. The observation this manifest rests on, and the first `observed` cite in the
 * library. Two readings at one box on one firmware, which is one piece of evidence and one cite.
 */
const OBSERVED = { kind: 'observed', source: 'Muse, firmware 1.4.0' }

/**
 * #346, stated here rather than imported. The nine divisions the reading covers, in the duration
 * order `COMBO` sweeps them — a second statement of what somebody saw, so that editing the
 * manifest's list is a failing test rather than a test that agrees with itself.
 */
const DIVISIONS = ['1/16', '1/8 T', '1/16 D', '1/8', '1/4 T', '1/8 D', '1/4', '1/2 T', '1/4 D']

function isNumeric(param: AuthoredParam): param is AuthoredNumericParam {
  return param.kind === 'numeric'
}

function isEnum(param: AuthoredParam): param is AuthoredEnumParam {
  return param.kind === 'enum'
}

function rangeSource(param: AuthoredNumericParam): string {
  const verified = param.range.verified
  return verified === undefined || verified === false ? '' : verified.source
}

/** Every instance across all 18 recipes, not one sample: a recipe could always be the odd one. */
const numerics = device.recipes.flatMap((recipe) => recipe.params).filter(isNumeric)
/**
 * Selected on the **citation**, not on the unit. Four of p.29's `FM MIN/MAX AMT` settings are
 * printed `(0-100)` in the manual and carry `%` honestly, and they are not what #349 re-scaled —
 * matching on `unit` would sweep them in and make the count say something else.
 */
const observedParams = numerics.filter((param) => rangeSource(param) === OBSERVED.source)
const percentParams = observedParams.filter((param) => param.unit === '%')
const hzCutoffs = observedParams.filter((param) => param.unit === 'Hz')
/** #381. The six envelope times, selected on the unit the screen shows rather than by name. */
const secondParams = observedParams.filter((param) => param.unit === 's')
/** Every authored param on the box, all kinds, across all 18 recipes. */
const allAuthored = device.recipes.flatMap((recipe) => recipe.params)
/** #346. The two controls that take a division, across all 18 recipes. */
const divisionParams = device.recipes
  .flatMap((recipe) => recipe.params)
  .filter(isEnum)
  .filter((param) => param.name.startsWith('DELAY · TIME'))
/** The two SUSTAIN faders, which are the whole of what is left on percent inside the bank. */
const faderParams = percentParams.filter((param) => param.name in FADERS)
/**
 * The other 27: 26 CC-numbered controls plus `MIXER · OVERLOAD`, which #329 read onto the same
 * scale and which no CC row names. Not *the rotary controls*: several are the MIXER and WAVE MIX
 * sliders.
 */
const knobParams = percentParams.filter((param) => !(param.name in FADERS))
/** Both signed controls: `-100…100`, `0` at noon, no unit at all. */
const signedParams = observedParams.filter((param) => param.name.endsWith('ENVELOPE AMOUNT'))
/** The sided one: a magnitude from centre, and centre is the only point any recipe uses. */
const panParams = observedParams.filter((param) => param.name === 'VCA · PAN')
/**
 * Every point the reading settles, across all 18 recipes. A bipolar control at rest is where the
 * observation lands and nothing else here is — see the file note.
 */
const citedPoints = numerics.filter((param) => param.verified !== false)

const distinct = (params: readonly { name: string }[]) =>
  [...new Set(params.map((param) => param.name))].sort()

describe('the Muse is authored on the scales its screen shows (#349)', () => {
  it('splits the 41 CC-numbered controls 28 / 6 / 2 / 1 / 2 / 2, which is what the readings found', () => {
    // Counted by distinct control rather than by instance. 28 percent, the six envelope times
    // #381 took off percent, the two signed envelope amounts, the sided pan, the two cutoffs in
    // Hz, and the two DELAY TIME knobs that #346 took off the number line entirely.
    //
    // **29 controls are observed on percent and only 28 of them are CC-numbered.**
    // `MIXER · OVERLOAD` was read at #329 and no CC row names it, so it is on the same scale by
    // the same citation and outside this count. `observedParams` selects on the citation, which
    // is why it appears here at all — and keeping the two numbers apart is the point of the test
    // rather than a nuisance.
    //
    // The pair was 35 / 34 until #381 moved `ATTACK`, `DECAY` and `RELEASE` on both envelopes to
    // seconds; both numbers dropped by exactly those six and nothing else changed hands.
    expect(distinct(percentParams)).toHaveLength(29)
    expect(distinct(percentParams.filter((param) => param.midiCc !== undefined))).toHaveLength(28)
    expect(
      distinct(percentParams.filter((param) => param.midiCc === undefined)),
    ).toEqual(['MIXER · OVERLOAD'])
    expect(distinct(secondParams)).toEqual(Object.keys(TIME_FADERS).sort())
    expect(distinct(signedParams)).toEqual([
      'FILTER 1 · ENVELOPE AMOUNT',
      'FILTER 2 · ENVELOPE AMOUNT',
    ])
    expect(distinct(panParams)).toEqual(['VCA · PAN'])
    expect(distinct(hzCutoffs)).toEqual(['FILTER 1 · CUTOFF', 'FILTER 2 · CUTOFF'])
    expect(distinct(divisionParams)).toEqual(['DELAY · TIME - L', 'DELAY · TIME - R'])
    // And they are disjoint and exhaustive over the 41. `midiCc` reaches 39 of them: the two
    // division knobs still answer to CC 93 and 94, and an `AuthoredEnumParam` has no field to
    // declare it in, so their half of the count comes from the option set instead.
    const withCc = numerics.filter((param) => param.midiCc !== undefined)
    expect(distinct(withCc)).toHaveLength(28 + 6 + 2 + 1 + 2)
    expect(distinct(withCc).length + distinct(divisionParams).length).toBe(41)
  })

  it('cites the observation, with the firmware in the source string', () => {
    for (const param of [
      ...percentParams,
      ...secondParams,
      ...hzCutoffs,
      ...signedParams,
      ...panParams,
    ]) {
      expect(param.range.verified, param.name).toEqual(OBSERVED)
    }
    // §3.1's split, and it now cuts both ways on one device. The range is always a claim somebody
    // checked. The point is taste everywhere except at a bipolar control's rest position, which
    // is the one place the same reading also says what the number is.
    for (const param of [...percentParams, ...secondParams, ...hzCutoffs]) {
      expect(param.verified, param.name).toBe(false)
    }
  })

  /**
   * The controls the bipolar reading moved, and the reason pan is a separate test: it is not the
   * same shape. A sign and a side are different answers to *which way*, and `NumericRange` can
   * express the first and not the second.
   */
  it('puts both signed controls on -100…100 with no unit, and noon at 0', () => {
    // Two controls across 18 recipes.
    expect(signedParams.length).toBe(36)
    const ccs: Readonly<Record<string, number>> = {
      'FILTER 1 · ENVELOPE AMOUNT': 69,
      'FILTER 2 · ENVELOPE AMOUNT': 75,
    }
    for (const param of signedParams) {
      expect(param.range.min, param.name).toBe(-100)
      expect(param.range.max, param.name).toBe(100)
      // No unit: the screen shows a bare signed number, and a `%` here would be the relabelling
      // #349 refused. Not `''` — absent, so the renderer prints nothing rather than a space.
      expect(param.unit, param.name).toBeUndefined()
      expect(param.value, param.name).toBeGreaterThanOrEqual(-100)
      expect(param.value, param.name).toBeLessThanOrEqual(100)
      // The note and the number finally agree. On `0-100 %` the note said noon and the value said
      // `50`, which is the contradiction this range exists to end.
      expect(param.note, param.name).toBe('Bipolar, no modulation at noon')
      // The Appendix A rows never moved, and the two controls keep their own.
      expect(param.midiCc, param.name).toBe(ccs[param.name])
    }
    // Rescaled from travel by `2x-100`, so every point stayed on the five-grid and none went
    // negative — the recipes were all at or above noon already.
    expect(signedParams.every((param) => param.value >= 0)).toBe(true)
    expect(new Set(signedParams.map((param) => param.value)).size).toBeGreaterThan(4)
    // Both controls actually move across the recipes, so neither side of the pair is a column of
    // one repeated number that a wrong rescaling would hide in.
    for (const name of Object.keys(ccs)) {
      const values = signedParams.filter((param) => param.name === name).map((p) => p.value)
      expect(new Set(values).size, name).toBeGreaterThan(3)
    }
  })

  it('authors PAN as a magnitude, because the screen shows a side rather than a sign', () => {
    expect(panParams.length).toBe(18)
    for (const param of panParams) {
      // `0…100`, not `-100…100`. No screen on this box shows `-40`; it shows `40L`, and the two
      // conventions for what a negative pan means disagree, so a signed range would be inventing
      // one of them. The shape the instrument does show is stated in the note.
      expect(param.range.min, param.name).toBe(0)
      expect(param.range.max, param.name).toBe(100)
      expect(param.note).toBe('Bipolar, centred at noon — the screen reads 100L through 0 to 100R')
      expect(param.midiCc).toBe(10)
      // Every recipe centres it, and centre carries no side — `0L` is not a thing the box prints.
      expect(param.value, param.name).toBe(0)
      expect(param.unit, param.name).toBeUndefined()
    }
  })

  /**
   * **The range is exercised at one point, and the helper offers no other.** An earlier pass gave
   * `panParam` an optional `'L' | 'R'` that became the parameter's `unit`. Nothing called it, `L`
   * is not a unit and is in no vocabulary this library shares, and the rendered bounds would have
   * come out side-specific — `40 L (0…100 L)`, a range the instrument does not have. It was
   * deleted rather than tested, because a tested branch nothing uses is still a decision taken in
   * advance of the recipe that needs it.
   *
   * This test is what makes that a commitment instead of a current fact: a future off-centre pan
   * has to settle how a side is represented, and it will arrive here first.
   */
  it('offers no way to author a pan off centre, so the question stays open', () => {
    expect(new Set(panParams.map((param) => param.value))).toEqual(new Set([0]))
    // No `L`/`R` reached a unit anywhere on this device, which is the shape the deleted branch
    // would have produced.
    expect(numerics.filter((param) => param.unit === 'L' || param.unit === 'R')).toEqual([])
    // And the whole unit vocabulary of this device is four real units and the absence of one —
    // `s` joined it at #381. `L` would have been a fifth entry that is not a unit at all, which
    // is the objection.
    expect([...new Set(numerics.map((param) => param.unit))].sort()).toEqual([
      '%',
      'Hz',
      's',
      'st',
      undefined,
    ])
  })

  /**
   * **Both envelope amounts were read; neither was carried across from the other.** They are the
   * same control on the same module, which is exactly the argument that would have made the
   * second one free — and the whole value of naming `FILTER 2 · CUTOFF` as *the* inference in
   * this folder is that it stays the only one. The test states that as a property of the file
   * rather than as a claim in a comment: the two amounts must agree in every respect that comes
   * from the reading, and a recipe at rest must print the same number on both lines.
   */
  it('gives the two envelope amounts one scale, because each was read at the box', () => {
    const byName = (name: string) => numerics.filter((param) => param.name === name)
    const one = byName('FILTER 1 · ENVELOPE AMOUNT')
    const two = byName('FILTER 2 · ENVELOPE AMOUNT')
    expect(one).toHaveLength(18)
    expect(two).toHaveLength(18)
    // Everything the reading decides is identical across the pair; only the CC and the point
    // differ, and the point is taste.
    const shape = (param: AuthoredNumericParam) =>
      `${param.range.min}…${param.range.max} ${param.unit ?? '(none)'} ${param.note ?? ''}`
    expect([...new Set([...one, ...two].map(shape))]).toEqual([
      '-100…100 (none) Bipolar, no modulation at noon',
    ])
    // The recipe that wants no filter envelope at all now prints one number twice, which is what
    // two readings of the same scale should produce.
    const atRest = device.recipes
      .find((recipe) => recipe.id === 'muse-sub-clean')
      ?.params.filter(isNumeric)
      .filter((param) => param.name.endsWith('ENVELOPE AMOUNT'))
      .map((param) => `${param.name}=${param.value}${param.unit ?? ''}`)
    expect(atRest).toEqual([
      'FILTER 1 · ENVELOPE AMOUNT=0',
      'FILTER 2 · ENVELOPE AMOUNT=0',
    ])
  })

  /**
   * §3.1. **The reading settles a point as well as a range, in one place.** `verified` on a point
   * asks whether anybody checked the number, and for the rest position of a bipolar control
   * somebody did — the note says the knob is at noon and the observation says which number that
   * is. It says nothing about where a lead's envelope amount should sit, so every other point on
   * this device is still taste.
   */
  it('cites the resting position of a bipolar control and nothing else', () => {
    // Stated as the rule rather than as a total, because the total is a fact about how many
    // recipes happen to want no envelope and would change with the next recipe added.
    const atNoon = [...signedParams, ...panParams].filter((param) => param.value === 0)
    expect(citedPoints).toHaveLength(atNoon.length)
    for (const param of citedPoints) {
      expect(param.verified, param.name).toEqual(OBSERVED)
      expect(param.value, param.name).toBe(0)
    }
    expect(distinct(citedPoints)).toEqual([
      'FILTER 1 · ENVELOPE AMOUNT',
      'FILTER 2 · ENVELOPE AMOUNT',
      'VCA · PAN',
    ])
    // All 18 pans are centred, so the pan half of that is not a sample.
    expect(citedPoints.filter((param) => param.name === 'VCA · PAN')).toHaveLength(18)
    // Not vacuous in the other direction: a non-zero amount on the same control is still taste.
    const offNoon = signedParams.filter((param) => param.value !== 0)
    expect(offNoon.length).toBeGreaterThan(0)
    for (const param of offNoon) expect(param.verified).toBe(false)
  })

  it('gives every percent control the same range and the unit the screen shows', () => {
    for (const param of percentParams) {
      expect(param.range.min, param.name).toBe(0)
      expect(param.range.max, param.name).toBe(100)
      expect(param.unit, param.name).toBe('%')
      // A point outside its own range would be an authoring slip the renderer would print.
      expect(param.value, param.name).toBeGreaterThanOrEqual(0)
      expect(param.value, param.name).toBeLessThanOrEqual(100)
    }
  })

  /**
   * #381. The group that used to be eight of one thing, asserted as six of another — and the two
   * claims kept apart, because only one of them is somebody's reading.
   *
   * **`0-10 s` is observed.** Somebody turned each of the six faders on firmware 1.4.0 and read
   * the limits off the screen, on both envelopes, which is what closed the issue's open question.
   *
   * **A tenth of a second is not.** Nobody recorded how many decimals the readout carries or how
   * finely the fader resolves; the step is the coarsest grid that still separates a 0.2 s stab
   * tail from a 0.3 s one, and it is a decision about the numbers this folder writes. The test
   * says the values are uniform and on the grid — it does not say the instrument's display is.
   */
  it('gives the six envelope times seconds, the observed span, and a tenth-second grid', () => {
    // Six controls across all 18 recipes.
    expect(secondParams).toHaveLength(6 * 18)
    for (const param of secondParams) {
      expect(param.range.min, param.name).toBe(0)
      expect(param.range.max, param.name).toBe(10)
      expect(param.unit, param.name).toBe('s')
      expect(param.midiCc, param.name).toBe(TIME_FADERS[param.name])
      // The authoring granularity, declared so mood lands a moved value back on it. Without a
      // `step` the resolver's grid defaults to 1 and a 0.3 s tail rounds to nothing.
      expect(param.step, param.name).toBe(SECOND_STEP)
      expect(param.value, param.name).toBeGreaterThanOrEqual(0)
      expect(param.value, param.name).toBeLessThanOrEqual(10)
      // On the grid, checked in tenths rather than with a float remainder.
      expect(Math.round(param.value * 10) / 10, param.name).toBe(param.value)
    }
    // Not vacuous: the span is actually used, from an instant attack to a swell measured in
    // seconds. A conversion of the old percentages would have produced a much narrower band.
    const values = secondParams.map((param) => param.value)
    expect(Math.min(...values)).toBe(0)
    expect(Math.max(...values)).toBeGreaterThanOrEqual(5)
    expect(new Set(values).size).toBeGreaterThan(10)
  })

  /**
   * The re-authoring, seen from the parts rather than from the parameter. Every assertion here is
   * a musical claim about the recipe's own title — which is where these numbers came from — and
   * none of them holds under any monotone map of the old percentages, because the old values had
   * a stab decay at a quarter of a fader and no unit at all.
   */
  it('gives each part a time its own title asks for', () => {
    const time = (id: string, name: string) =>
      device.recipes
        .find((recipe) => recipe.id === id)
        ?.params.filter(isNumeric)
        .find((param) => param.name === name)?.value

    // "Unison stack on a fast envelope" and "both envelopes are over before the key is": every
    // stage under a third of a second, and no attack at all.
    expect(time('muse-stab-hard', 'VCA ENV · ATTACK')).toBe(0)
    expect(time('muse-stab-hard', 'VCA ENV · DECAY')).toBeLessThanOrEqual(0.3)
    expect(time('muse-stab-hard', 'VCA ENV · RELEASE')).toBeLessThanOrEqual(0.3)

    // "Nothing arriving at once" is a swell, so the attack is seconds rather than an instant —
    // and long enough that a reader would notice if it were not.
    expect(time('muse-pad-soft', 'VCA ENV · ATTACK')).toBeGreaterThanOrEqual(2)

    // "Nothing on the tail": the shortest release on the box, and nothing else ties it.
    const releases = secondParams.filter((param) => param.name.endsWith('· RELEASE'))
    const shortest = Math.min(...releases.map((param) => param.value))
    expect(time('muse-arp-clean', 'VCA ENV · RELEASE')).toBe(shortest)
    expect(releases.filter((param) => param.value === shortest)).toHaveLength(1)

    // "Snapping the top off each note" is a filter decay short enough to be a snap, on a part
    // whose neighbours in the same role are not snaps.
    expect(time('muse-bass-mid-hard', 'FILTER ENV · DECAY')).toBeLessThanOrEqual(0.3)
    expect(time('muse-bass-mid-dark', 'FILTER ENV · DECAY')).toBeGreaterThan(0.5)

    // The other end of the box: a texture is still arriving when a stab is finished.
    expect(time('muse-texture-soft', 'VCA ENV · ATTACK')).toBeGreaterThanOrEqual(5)
    expect(time('muse-texture-soft', 'VCA ENV · RELEASE')).toBeGreaterThanOrEqual(5)
  })

  /**
   * #381's other half, and the one that keeps the change from being a sweep. `SUSTAIN` is a
   * **level**, so it did not move, and none of its eighteen values changed either.
   */
  it('leaves both SUSTAIN faders on percent, with every authored level untouched', () => {
    const sustains = percentParams.filter((param) => param.name.endsWith('· SUSTAIN'))
    expect(distinct(sustains)).toEqual(Object.keys(LEVEL_FADERS).sort())
    expect(sustains).toHaveLength(2 * 18)
    for (const param of sustains) {
      expect(param.unit, param.name).toBe('%')
      expect(param.range.max, param.name).toBe(100)
      expect(param.midiCc, param.name).toBe(LEVEL_FADERS[param.name])
      // No time was ever written into a level: a sustain stays on the five-step grid the rest of
      // the percent controls keep.
      expect(param.value % 5, param.name).toBe(0)
    }
    // The values themselves, recipe by recipe, in file order — pinned because "unchanged" is the
    // claim, and a claim about what did *not* move is only worth making as a list.
    const byRecipe = device.recipes.map((recipe) => {
      const values = recipe.params
        .filter(isNumeric)
        .filter((param) => param.name.endsWith('· SUSTAIN'))
        .map((param) => param.value)
      return `${recipe.id} ${values.join('/')}`
    })
    expect(byRecipe).toEqual([
      'muse-pad-soft 60/90',
      'muse-pad-dark 50/90',
      'muse-pad-bright 65/90',
      'muse-stab-hard 0/0',
      'muse-stab-bright 0/0',
      'muse-stab-dirty 10/10',
      'muse-lead-bright 55/90',
      'muse-lead-hard 25/90',
      'muse-lead-dirty 35/85',
      'muse-bass-mid-hard 0/80',
      'muse-bass-mid-dark 30/85',
      'muse-bass-mid-dirty 15/80',
      'muse-sub-dark 50/95',
      'muse-sub-clean 50/95',
      'muse-texture-soft 60/90',
      'muse-texture-dirty 50/85',
      'muse-arp-clean 0/0',
      'muse-arp-bright 5/5',
    ])
  })

  it('gives both cutoffs the full audio range in Hz, and a value inside it', () => {
    for (const param of hzCutoffs) {
      expect(param.range.min, param.name).toBe(20)
      expect(param.range.max, param.name).toBe(20000)
      expect(param.unit, param.name).toBe('Hz')
      expect(param.value, param.name).toBeGreaterThan(20)
      expect(param.value, param.name).toBeLessThan(20000)
    }
  })

  it('honours the positions the manual does anchor, in the manual’s own numbers', () => {
    // p.42: PAN is bipolar and centred at noon, and the screen puts noon at `0`. Every recipe
    // centres it, so this is a stated position rather than taste — and the reading is what makes
    // it a *cited* one, which is the assertion the previous version of this test could not make.
    expect(panParams.length).toBeGreaterThan(0)
    for (const param of panParams) expect(param.value).toBe(0)
    // The same reading on the other two bipolar controls, where it changes the sound rather than
    // the image: a recipe that wants no filter envelope sets both ENVELOPE AMOUNTs to noon, and
    // noon is `0` on the signed scale each of their screens shows.
    for (const id of ['muse-sub-dark', 'muse-sub-clean', 'muse-bass-mid-dark']) {
      const amounts = device.recipes
        .find((recipe) => recipe.id === id)
        ?.params.filter(isNumeric)
        .filter((param) => param.name.endsWith('ENVELOPE AMOUNT'))
      expect(amounts, id).toHaveLength(2)
      expect(amounts?.map((param) => param.value), id).toEqual([0, 0])
    }
    // p.36 says RESONANCE fully clockwise with key tracking makes either filter a sine oscillator,
    // and `muse-sub-clean` used to be built on that: mixer shut, filter 1 at `100`. On the unit
    // at firmware 1.4.0 its corners left it silent, and opened up it rang at a pitch set by a
    // knob rather than the key. A sub's source is an oscillator here, so no sub may shut the
    // mixer or lean on a resonant peak for its note.
    for (const id of ['muse-sub-dark', 'muse-sub-clean']) {
      const nums = device.recipes.find((recipe) => recipe.id === id)?.params.filter(isNumeric)
      const value = (name: string) => nums?.find((param) => param.name === name)?.value
      expect(value('MIXER · OSC 1'), id).toBeGreaterThan(0)
      expect(value('FILTER 1 · RESONANCE'), id).toBe(0)
      // And sounding where the guide plays it: `16'` put D1 at D0, and a tracked corner followed
      // the lowest D down until it shut, both heard on the unit.
      const enums = device.recipes.find((recipe) => recipe.id === id)?.params
      const pick = (name: string) => enums?.find((param) => param.name === name)
      expect(pick('OSC 1 · OCTAVE')?.value, id).toBe("8'")
      expect(pick('FILTER 1 · KB TRACKING')?.value, id).toBe('OFF')
    }
  })

  /**
   * **A legibility rule, and only that.** §8's reader is at the machine with their hands on a knob
   * and their eyes on the screen: *set it to 75* survives that, and `74` is a number they chase
   * past and settle near. So every point on a **hundred-wide** scale is a multiple of five.
   *
   * **It is not evidence about where the values came from**, and an earlier version of this test
   * claimed it was — that a conversion could not land on the grid. A conversion rounded onto the
   * grid lands on it perfectly, so the claim was false and the test would have passed on exactly
   * the thing it said it caught. What rules conversion out is that each point was chosen from the
   * recipe's title and the control's note; that is a property of the authoring and no assertion
   * can stand in for it. The tests that come closest are the anchors above, where a musical reading
   * and an arithmetic one give different answers and the manual says which is right.
   *
   * **#381 scoped the rule rather than deleting it.** Five was never a number, it was *a
   * twentieth of the control*, and that argument does not survive being carried onto a scale
   * ten units wide: five seconds is most of an envelope, and rounding a 0.3 s stab tail onto a
   * multiple of five deletes it. The six envelope times answer the same legibility question with
   * a tenth of a second, asserted in their own test above. So the grid still covers every control
   * it was ever an argument about, and the two Hz cutoffs stay outside it for the reason they
   * always did.
   */
  it('puts every observed point on a five-step grid, so a reader can land on it', () => {
    // Not only the percent ones: the rescaling took both signed controls off percent and
    // `2x-100` maps the grid onto itself, so the rule that made the old values dialable makes
    // the new ones dialable too. A rescaling that had landed on `17` would be caught here.
    const dialable = [...percentParams, ...signedParams, ...panParams]
    const offGrid = dialable.filter((param) => param.value % 5 !== 0)
    expect(offGrid.map((param) => `${param.name}=${param.value}`)).toEqual([])
    // Not vacuous: the grid is used across its width rather than being three round numbers.
    expect(new Set(percentParams.map((param) => param.value)).size).toBeGreaterThan(12)
    // And the exemption is enumerated rather than filtered, so a control that quietly acquires
    // seconds does not inherit it. `TIMBRE A VOICE COUNT` is the one that was always outside the
    // grid: it is a count of voices on an eight-wide range, where five is not a twentieth of
    // anything — see `voice` in the manifest.
    expect(distinct(observedParams.filter((param) => param.value % 5 !== 0))).toEqual(
      [...Object.keys(TIME_FADERS), 'TIMBRE A VOICE COUNT'].sort(),
    )
  })

  /**
   * §3/#101-shaped, and the clearest place the semantic pass is visible. `TRI/SAW` and `WAVE MIX`
   * are two different blends — triangle against sawtooth, then that pair against the pulse — and
   * a recipe's title names which end of each it wants. They do not move together, and nothing but
   * reading the note tells you so.
   */
  it('puts the oscillator blends where each recipe’s title says they are', () => {
    const blend = (id: string, name: string) =>
      device.recipes
        .find((r) => r.id === id)
        ?.params.filter(isNumeric)
        .find((p) => p.name === name)?.value

    // "Two triangles": the triangle end, and no pulse in the mix at all.
    expect(blend('muse-pad-soft', 'OSC 1 · TRI/SAW')).toBe(0)
    expect(blend('muse-pad-soft', 'OSC 1 · WAVE MIX')).toBe(0)
    // "Sawtooth pair": the other end of the same blend, and still no pulse.
    expect(blend('muse-pad-bright', 'OSC 1 · TRI/SAW')).toBe(100)
    expect(blend('muse-pad-bright', 'OSC 1 · WAVE MIX')).toBe(0)
    // "Mono square": the pulse, fully mixed in, at p.19's noon where a square is.
    expect(blend('muse-lead-hard', 'OSC 1 · WAVE MIX')).toBe(100)
    expect(blend('muse-lead-hard', 'OSC 1 · PULSE WIDTH')).toBe(50)
  })

  /**
   * #346, and the assertion this file used to make backwards. The recipe engages `CLOCK SYNC`
   * three lines above these two, and then stated their value on the scale that switch replaces —
   * `48 (0…127)` beside a screen reading `1/8`. The test that pinned it read as a decision not to
   * relabel a number, which it was; what it could not say is that the number was answering a
   * question nobody at the machine is asking.
   *
   * **The nine values are the reading's, and the endpoints are deliberately not among them.**
   * See `DELAY_DIVISIONS` in the manifest: the run is contiguous, so a reader stepping between any
   * two of these passes only through divisions somebody has seen.
   */
  it('authors both DELAY TIME knobs as divisions, cited to the reading that found them', () => {
    // Two controls across 18 recipes, and nothing else on this device takes a division.
    expect(divisionParams).toHaveLength(36)
    expect(distinct(divisionParams)).toEqual(['DELAY · TIME - L', 'DELAY · TIME - R'])
    for (const param of divisionParams) {
      // The option set is the claim somebody checked, in the duration order `COMBO` sweeps.
      expect(param.options.values, param.name).toEqual(DIVISIONS)
      expect(param.options.verified, param.name).toEqual(OBSERVED)
      // §3.2's other half: which division a delay under every part on this box wants is taste,
      // and the reading says nothing about it.
      expect(param.verified, param.name).toBe(false)
      // One processor for the whole patch, so the setting hoists above the parts.
      expect(param.scope, param.name).toBe('song')
    }
    // Neither end of the knob is offered. Both were read — `1/64 T` fully counter-clockwise and
    // `1 D` fully clockwise — and what lies between them and this run was not, so an option set
    // holding them would look complete while hiding two unread gaps.
    expect(DIVISIONS).not.toContain('1/64 T')
    expect(DIVISIONS).not.toContain('1 D')
    // And nothing on this device cites Appendix A any more: no range is stated on the CC scale,
    // which is what leaving those two on it was.
    expect(numerics.filter((param) => rangeSource(param).includes('Appendix A'))).toEqual([])
  })

  /**
   * The pair as a stereo setting rather than two independent choices, and the two controls that
   * carried #414's last piece of MIDI prose.
   *
   * `AuthoredEnumParam` had no `midiCc` field, so these two had the number hand-written into the
   * note. #414 took composed CC prose off every numeric on this box, which would have left these
   * as the only notes in the library naming a controller — one box reading two ways. The field
   * widened instead, so the note here is now what a note is everywhere else: what the number
   * cannot say, which for a stereo pair is how the two sides differ.
   */
  it('states one stereo pair for the whole guide, each with its CC typed (#414)', () => {
    const valuesOf = (name: string) =>
      new Set(divisionParams.filter((param) => param.name === name).map((param) => param.value))
    // Identical in all 18, or `hoistedParams` drops them back into the per-part lists and the
    // conflict `sharedDelay` exists to prevent comes back through the pool.
    expect(valuesOf('DELAY · TIME - L')).toEqual(new Set(['1/8']))
    expect(valuesOf('DELAY · TIME - R')).toEqual(new Set(['1/8 D']))
    for (const param of divisionParams) {
      expect(DIVISIONS, param.name).toContain(param.value)
      const left = param.name.endsWith('- L')
      expect(param.note, param.name).toBe(
        left
          ? 'Straight, against the dotted right'
          : 'Dotted, so its repeat falls between the left one’s',
      )
      // The number, on the field the rest of the box uses. Appendix A: 93 left, 94 right.
      expect(param.midiCc, param.name).toBe(left ? 93 : 94)
      // And no MIDI prose at all, which is the whole of the change here.
      expect(param.note, param.name).not.toContain('MIDI')
      expect(param.note, param.name).not.toContain('·')
      expect(param.note, param.name).not.toContain('=')
    }
  })

  /**
   * The authored side of #414, over the whole device rather than these two: **no `AuthoredParam`
   * anywhere on this box writes a CC number into prose.** Keyed on the string rather than on a
   * helper, because the failure this guards is a device author reaching for the note field again.
   */
  it('writes no CC number into any authored note, on any recipe', () => {
    const noted = allAuthored.filter((param) => param.note !== undefined)
    expect(noted.length).toBeGreaterThan(0)
    expect(noted.filter((param) => /MIDI\s*CC/i.test(param.note as string))).toEqual([])
  })
})

describe('Muse envelope faders carry no false negative claim (#325)', () => {
  it('covers the whole bank and the other 27 controls, so neither side is vacuous', () => {
    // The bank is eight faders and is now two groups. Both are named, so a control that moved
    // between them fails here as well as in the split test above.
    expect(distinct([...secondParams, ...faderParams])).toEqual(Object.keys(FADERS).sort())
    expect(distinct(secondParams)).toEqual(Object.keys(TIME_FADERS).sort())
    expect(distinct(faderParams)).toEqual(Object.keys(LEVEL_FADERS).sort())
    // 27 since #329 put `MIXER · OVERLOAD` on the observed percent scale with the rest. The
    // number did not move at #381: what left percent came out of the fader bank, not out of here.
    expect(distinct(knobParams)).toHaveLength(27)
  })

  it('authors the fader’s CC number and no prose at all', () => {
    for (const param of [...secondParams, ...faderParams]) {
      expect(param.note).toBeUndefined()
      // #324. The number is authored; `resolveParam` writes the sentence. Since #349 that
      // sentence names the controller and no value, but the field is what identifies the row.
      expect(param.midiCc).toBe(FADERS[param.name])
    }
  })

  it('is still the eight ENVELOPE faders and nothing else, with the notice gone (#349)', () => {
    // This used to check that the device-level notice named these eight as its exception. The
    // notice went at #349 — see `test/control-positions.test.ts` — so what is left to hold is the
    // group itself, which #381 split in two without adding to it or taking anything away.
    expect(device.controlPositions).toBeUndefined()
    const bank = distinct([...secondParams, ...faderParams])
    expect(bank.every((name) => name.includes('ENV'))).toBe(true)
    expect(bank).toHaveLength(8)
    expect(distinct(secondParams)).toHaveLength(6)
    expect(distinct(faderParams)).toHaveLength(2)
  })

  /**
   * #381. **The claim this test used to make, corrected.** It said the eight faders were in
   * *p.19's own unit* and that there was therefore nothing left to convert. The first half was
   * wrong for six of them and the second half is the reason the repair is not arithmetic: p.19
   * is about fader travel, so there was never a conversion available, only a re-authoring.
   *
   * What is left to pin is that no page's prose about a **position** ever reaches a value line.
   * That is true of all eight, whichever unit they are on.
   */
  it('keeps p.19’s travel percentages off every value line in the bank', () => {
    for (const param of [...secondParams, ...faderParams]) {
      expect(param.note ?? '', param.name).not.toMatch(/line from the bottom/)
      expect(param.note ?? '', param.name).not.toMatch(/travel/)
    }
    // And the two groups differ in exactly the way the reading found: a unit and a span.
    for (const param of secondParams) {
      expect(param.unit, param.name).toBe('s')
      expect(param.range.max, param.name).toBe(10)
    }
    for (const param of faderParams) {
      expect(param.unit, param.name).toBe('%')
      expect(param.range.max, param.name).toBe(100)
    }
  })

  it('authors a CC number on all but the one control that has none, and no MIDI prose (#324)', () => {
    for (const param of knobParams) {
      expect(param.note ?? '').not.toContain(NO_PRINTED_POSITION)
      // No device folder writes this sentence any more. A note here, where there is one, is
      // something about the control that the instruction cannot say.
      expect(param.note ?? '').not.toContain('Send MIDI CC')
      // `MIXER · OVERLOAD` is the exception and the only one: p.34 prints no scale for the fader
      // *and* no CC row names it, so #329 could give it the screen's scale and still not give it
      // a controller number. Asserted by name rather than skipped, so a second one cannot appear
      // here quietly.
      if (param.name === 'MIXER · OVERLOAD') expect(param.midiCc).toBeUndefined()
      else expect(param.midiCc).toBeGreaterThanOrEqual(0)
    }
  })

  /**
   * #381. The two mood-carrying faders are both times now, and their offsets are shares of the
   * point rather than constants — the argument the Hz cutoffs already make, in the one other
   * place on this box where a fixed distance stops being a musical statement. See
   * `envelopeShare` in the manifest.
   */
  it('keeps the two mood-carrying faders moving, re-derived as a share of the time (#381)', () => {
    // No level fader declares a mood, so the whole of the bank's mood is on the time side.
    expect(faderParams.filter((param) => param.mood !== undefined)).toEqual([])
    const carrying = secondParams.filter((param) => param.mood !== undefined)
    expect(distinct(carrying)).toEqual(['VCA ENV · DECAY', 'VCA ENV · RELEASE'])
    expect(carrying).toHaveLength(2 * 18)
    for (const param of carrying) {
      const offsets = param.mood ?? []
      expect(offsets, param.name).toHaveLength(1)
      const offset = offsets[0]
      expect(offset?.axis, param.name).toBe(
        param.name.endsWith('DECAY') ? 'density' : 'space',
      )
      // A share, not a constant: about a third of the time it moves, and always at least the
      // one tenth that is the smallest move this control has.
      const magnitude = Math.abs(offset?.amount ?? 0)
      expect(magnitude, `${param.name}=${param.value}`).toBe(
        Math.max(1, Math.round(param.value * 3)) / 10,
      )
      expect(magnitude, param.name).toBeGreaterThanOrEqual(SECOND_STEP)
      // Density shortens the decay and space lengthens the release, which is the direction each
      // axis had before the unit changed.
      expect(Math.sign(offset?.amount ?? 0), param.name).toBe(
        param.name.endsWith('DECAY') ? -1 : 1,
      )
      // §6.1 flips the sign below centre, so both ends have to stay inside the range.
      expect(param.value + (offset?.amount ?? 0), param.name).toBeLessThanOrEqual(param.range.max)
      expect(param.value - (offset?.amount ?? 0), param.name).toBeLessThanOrEqual(param.range.max)
      expect(param.value + (offset?.amount ?? 0), param.name).toBeGreaterThanOrEqual(
        param.range.min,
      )
      expect(param.value - (offset?.amount ?? 0), param.name).toBeGreaterThanOrEqual(
        param.range.min,
      )
    }
    // Not one number repeated: the whole point of a share is that it differs per part.
    const amounts = new Set(carrying.map((param) => (param.mood ?? [])[0]?.amount))
    expect(amounts.size).toBeGreaterThan(5)
  })
})

/**
 * §6/#349. **An offset is a fixed distance in the parameter's own units, so re-scaling the units
 * re-scales every offset — and on the two Hz controls it changes the *shape* of one.**
 *
 * On percent a constant is already a musical statement, *a fifth of the travel*, and the five
 * percent offsets were re-derived as judgments in those terms. On a logarithmic Hz cutoff a
 * constant is not: `-30` Hz is most of the filter at 300 and inaudible at 6 k. What is fixed on a
 * logarithmic scale is an interval, so the amount is authored as a share of the point it moves —
 * `-Math.round(cutoff / 2)`, which is one octave down wherever the cutoff sits.
 */
describe('mood on the Muse after the re-scaling (§6/#349)', () => {
  const declared = numerics.flatMap((param) =>
    (param.mood ?? []).map((offset) => `${param.name}:${offset.axis}${offset.amount}`),
  )

  it('declares exactly the three percent offsets and the arpeggiator’s swing', () => {
    const percentDeclared = [...percentParams, ...numerics.filter((p) => p.name === 'ARP · SWING')]
      .flatMap((param) => (param.mood ?? []).map((o) => `${param.name}:${o.axis}${o.amount}`))
    // Two entries left this list at #381 — `VCA ENV · DECAY` and `VCA ENV · RELEASE` are seconds
    // now, and their offsets are shares of the point rather than constants, so they are asserted
    // where the shape can be checked rather than as a string. Nothing else moved.
    expect([...new Set(percentDeclared)].sort()).toEqual([
      'ARP · SWING:swing18',
      'DELAY · MIX:space25',
      'FM AMOUNT:grit20',
      'MIXER · RING MOD:grit25',
    ])
  })

  /**
   * #381. **Every axis this device declares, and where.** Stated once and in one place, so that a
   * mood moving between scales cannot leave both lists still passing.
   */
  it('declares each axis on the controls that carry it and nowhere else', () => {
    const by = (axis: string) =>
      distinct(numerics.filter((param) => (param.mood ?? []).some((o) => o.axis === axis)))
    expect(by('density')).toEqual(['VCA ENV · DECAY'])
    expect(by('space')).toEqual(['DELAY · MIX', 'VCA ENV · RELEASE'])
    expect(by('grit')).toEqual(['FM AMOUNT', 'MIXER · RING MOD'])
    expect(by('swing')).toEqual(['ARP · SWING'])
    expect(by('darkness')).toEqual(['FILTER 1 · CUTOFF', 'FILTER 2 · CUTOFF'])
    // And the whole of it, so an axis added anywhere shows up here.
    expect([...new Set(declared.map((entry) => entry.split(':')[1]?.replace(/-?[\d.]+$/, '')))].sort())
      .toEqual(['darkness', 'density', 'grit', 'space', 'swing'])
  })

  it('moves both cutoffs one octave down at full darkness, at every cutoff', () => {
    expect(hzCutoffs.length).toBeGreaterThan(0)
    for (const param of hzCutoffs) {
      const darkness = (param.mood ?? []).filter((offset) => offset.axis === 'darkness')
      expect(darkness, param.name).toHaveLength(1)
      // The claim, checked as a ratio rather than as a number: adding the amount halves the
      // frequency, which is an octave at 130 Hz and an octave at 8 kHz. A constant that happened
      // to be right for one recipe would fail on the next.
      expect(param.value + (darkness[0]?.amount ?? 0), param.name).toBe(param.value / 2)
    }
    // Every cutoff on the device, not a sample, and they are not all the same number — which is
    // the whole point of authoring the amount from the point.
    const amounts = new Set(hzCutoffs.map((p) => (p.mood ?? [])[0]?.amount))
    expect(amounts.size).toBeGreaterThan(5)
  })

  it('keeps the darkened cutoff inside the range, so nothing clamps silently', () => {
    for (const param of hzCutoffs) {
      const moved = param.value + ((param.mood ?? [])[0]?.amount ?? 0)
      expect(moved, param.name).toBeGreaterThan(param.range.min)
      // The other direction: §6.1 flips the sign below centre, so full brightness adds the same
      // amount. That is a fifth up rather than an octave — an additive engine cannot be
      // symmetrical here — and it must still land inside the range.
      expect(param.value - ((param.mood ?? [])[0]?.amount ?? 0), param.name).toBeLessThan(
        param.range.max,
      )
    }
  })

  it('declares darkness on the cutoffs and nowhere else', () => {
    const carrying = new Set(
      numerics
        .filter((param) => (param.mood ?? []).some((offset) => offset.axis === 'darkness'))
        .map((param) => param.name),
    )
    expect([...carrying].sort()).toEqual(['FILTER 1 · CUTOFF', 'FILTER 2 · CUTOFF'])
  })

  it('leaves every percent offset inside the travel it is a share of', () => {
    for (const param of percentParams) {
      for (const offset of param.mood ?? []) {
        expect(Math.abs(offset.amount), param.name).toBeLessThanOrEqual(50)
      }
    }
  })
})

/**
 * §3.1/#324, narrowed at #349, through the real device rather than a fixture.
 * `test/resolver.test.ts` pins the composition rule; this pins that the Muse actually goes through
 * it — and that what comes out the far side names a controller and never a value.
 */
describe('the Muse’s CC numbers are numbers, not notes (#324/#349/#414)', () => {
  const RIG = ['roland-tr-1000', 'synthstrom-deluge', 'moog-muse', 'moog-subsequent-37']

  function allMuseParams(mood: Parameters<typeof resolve>[0]['mood']): ResolvedParam[] {
    const result = resolve({
      devices: DEVICES.filter((d) => RIG.includes(d.id)),
      template: industrialTechno,
      mood,
      seed: 3,
    })
    return result.assignments
      .filter((a) => a.deviceId === 'moog-muse')
      .flatMap((a) => a.params)
  }

  function museParams(mood: Parameters<typeof resolve>[0]['mood']): ResolvedParam[] {
    return allMuseParams(mood).filter((param) => param.midiCc !== undefined)
  }

  /**
   * #414's defect, stated as a predicate over the box that has every CC in the library. A note
   * that ends in the parameter's own controller number is one the resolver composed, whether or
   * not there is prose in front of it — no device folder writes one, so any hit here is the
   * appended tail come back.
   */
  function composed(params: readonly ResolvedParam[]): ResolvedParam[] {
    return params.filter((param) => param.note?.endsWith(`MIDI CC ${param.midiCc}`))
  }

  it('leaves no composed tail on any CC parameter, at every mood setting', () => {
    for (const mood of [
      moodState(),
      moodState({ density: 0 }),
      moodState({ darkness: 100 }),
      moodState({ space: 100 }),
    ]) {
      const params = museParams(mood)
      expect(params.length).toBeGreaterThan(0)
      expect(composed(params)).toEqual([])
      // The number itself is still on every one of them — #414 moved it off `note`, it did not
      // take it away. Where a reader sees it is the renderer's to decide.
      expect(params.filter((param) => param.midiCc === undefined)).toEqual([])
      // And the two sentences the field has shed over its life, neither of which may return.
      expect(params.filter((param) => param.note?.includes('Send MIDI CC'))).toEqual([])
      expect(params.filter((param) => param.note?.includes('='))).toEqual([])
      // Every parameter line the box renders, not only the ones a CC reaches: since #414 the two
      // `DELAY · TIME` enums carry the number typed too, so nothing anywhere says it in prose.
      const every = allMuseParams(mood)
      expect(every.filter((param) => /MIDI\s*CC/i.test(param.note ?? ''))).toEqual([])
    }
  })

  /**
   * The 372-line half of #414's measurement: a control with a CC and nothing authored to say gets
   * **no note at all**, where before it got a NOTE row whose whole content was a number.
   */
  it('gives a bare-CC control no note, and there are many of them', () => {
    const bare = museParams(moodState()).filter((param) => param.note === undefined)
    expect(bare.length).toBeGreaterThan(0)
    // Nothing is left in the rig whose note is only a CC — the shape the issue counted.
    expect(
      allMuseParams(moodState()).filter((p) => /^MIDI CC \d+$/.test(p.note ?? 'x')),
    ).toEqual([])
  })

  it('drops both cutoffs an octave at full darkness, and says so in Hz', () => {
    // The proportional offset seen from the reader's end: the value on the line is half what the
    // recipe authored and struck through from it. These two author no prose, so no note.
    const dark = museParams(moodState({ darkness: 100 })).filter((p) => p.name.endsWith('· CUTOFF'))
    expect(dark.length).toBeGreaterThan(0)
    for (const param of dark) {
      expect(param.provenance.state).toBe('provisional')
      const from = param.provenance.state === 'provisional' ? param.provenance.from : undefined
      expect(from, param.name).toBeDefined()
      expect(param.value, param.name).toBe((from as number) / 2)
      expect(param.unit).toBe('Hz')
      expect(param.note, param.name).toBeUndefined()
      expect(param.midiCc, param.name).toBeDefined()
    }
  })

  it('follows a fader that density moved — VCA ENV DECAY, one of the eight', () => {
    const dense = museParams(moodState({ density: 0 })).filter((p) => p.name === 'VCA ENV · DECAY')
    expect(dense.length).toBeGreaterThan(0)
    for (const param of dense) {
      // `provisional` rather than `derived`, because the Muse authors these points as taste
      // (§3.2) — moving an unverified point inherits no authority it never had.
      expect(param.provenance.state).toBe('provisional')
      const from = param.provenance.state === 'provisional' ? param.provenance.from : undefined
      expect(from).toBeDefined()
      expect(from).not.toBe(param.value)
      // The value moved; the note is absent rather than restating the CC, which is #414 here.
      expect(param.note).toBeUndefined()
      expect(param.midiCc).toBe(87)
    }
  })

  it('leaves a control that has prose carrying exactly its prose', () => {
    const neutral = museParams(moodState())
    const bipolar = neutral.filter((p) => p.name.endsWith('ENVELOPE AMOUNT'))
    expect(bipolar.length).toBeGreaterThan(0)
    for (const param of bipolar) {
      // Authored in the device folder, and now the whole of the note: nothing appended, and no
      // separator acquired. The CC is beside it on its own field — 69 on FILTER 1, 75 on FILTER 2.
      expect(param.note, param.name).toBe('Bipolar, no modulation at noon')
      expect(param.midiCc, param.name).toBe(param.name.startsWith('FILTER 1') ? 69 : 75)
      // No unit reaches the reader, because the screen shows a bare signed number.
      expect(param.unit).toBeUndefined()
      expect(param.range?.min).toBe(-100)
      expect(param.range?.max).toBe(100)
      // This control declares no mood, so nothing is ever `derived` here. What it *is* now
      // depends on the point: `authored` at noon, where the reading settles it, and
      // `provisional` anywhere else. Both carry no `from`, which is the unmoved shape.
      const expected = param.value === 0
        ? { state: 'authored', cite: OBSERVED }
        : { state: 'provisional' }
      expect(param.provenance, `${param.name}=${param.value}`).toEqual(expected)
    }
  })

  /**
   * #346, from the reader's end. The two lines the CLOCK SYNC above them makes divisions arrive as
   * divisions — no bounds, because an enum's legality gate is its option set and the resolver does
   * not carry it, and no `midiCc`, because the field is numeric-only.
   *
   * **And since #414 they carry a typed `midiCc` like every other control on the box.** The field
   * was numeric-only until then, which is why these two once had the number written into their
   * note by hand; widening it is what stops one box reading two ways.
   */
  it('hands the reader a division on both DELAY TIME lines, not a number', () => {
    const times = allMuseParams(moodState()).filter((p) => p.name.startsWith('DELAY · TIME'))
    expect(times.length).toBeGreaterThan(0)
    for (const param of times) {
      expect(typeof param.value, param.name).toBe('string')
      expect(DIVISIONS, param.name).toContain(param.value as string)
      expect(param.range, param.name).toBeUndefined()
      expect(param.unit, param.name).toBeUndefined()
      // Taste, so provisional — and nothing moved it, because an enum takes no mood.
      expect(param.provenance, param.name).toEqual({ state: 'provisional' })
      // #414. The number is typed and carried through the resolver's non-numeric branch, exactly
      // as it is for a knob; the note beside it is prose and only prose.
      expect(param.midiCc, param.name).toBe(param.name.endsWith('- L') ? 93 : 94)
      expect(param.note ?? '', param.name).not.toContain('MIDI')
      // One processor for the whole patch, which is what lets the renderer hoist these.
      expect(param.scope, param.name).toBe('song')
    }
    expect(new Set(times.map((p) => `${p.name} ${String(p.value)}`))).toEqual(
      new Set(['DELAY · TIME - L 1/8', 'DELAY · TIME - R 1/8 D']),
    )
  })

  /**
   * The pan line as the reader gets it: a cited point, a magnitude range, and the shape of the
   * screen stated in the prose because the range cannot state it — and that prose alone.
   */
  it('renders PAN centred, cited, and with the L/R shape in its own note', () => {
    const pans = museParams(moodState()).filter((p) => p.name === 'VCA · PAN')
    expect(pans.length).toBeGreaterThan(0)
    for (const param of pans) {
      expect(param.value).toBe(0)
      expect(param.unit).toBeUndefined()
      expect(param.range?.min).toBe(0)
      expect(param.range?.max).toBe(100)
      expect(param.provenance).toEqual({ state: 'authored', cite: OBSERVED })
      expect(param.note).toBe(
        'Bipolar, centred at noon — the screen reads 100L through 0 to 100R',
      )
      expect(param.midiCc).toBe(10)
    }
  })
})

/**
 * §2.1/#334. **This box authors no trigger note, and it has no blanks to fix either.**
 *
 * Every grid part it takes is a `sub` and every one of those carries the direction's own pitch, so
 * the sweep's blank count here is zero. This block is the record of *why the field is declined*
 * on a box the sweep barely touches — written before somebody adds a recipe and asks.
 *
 * `TriggerNote` is a loaded sample's original pitch and there is no sample here:
 * `capabilityEvidence.content` already carries p.116's `SOUND ENGINE  Analog` with a module list
 * that has no sample player in it, and pp.117-118 with no audio input to record one through.
 *
 * p.27 says what a note does instead, on the control that would carry one: `FREQUENCY` *"detunes
 * each oscillator from the pitch associated with a keyboard note"*, and at noon *"if a C is
 * pressed, a C will sound based on the OCTAVE setting"*. A pressed C sounds a C — musical pitch,
 * which §4.1 leaves to the direction.
 */
describe('trigger notes: read for, and declined (§2.1/#334)', () => {
  const SEEDS = [1, 2, 3, 4, 5, 6]

  it('authors none on the pool, and none on any recipe either', () => {
    // Both halves, because the field exists in two places and only one of them is the pool.
    expect(device.voices.filter((v) => v.triggerNote !== undefined)).toEqual([])
    const claiming = device.recipes.filter(
      (r) => (r as Recipe & { triggerNote?: unknown }).triggerNote !== undefined,
    )
    expect(claiming.map((r) => r.id)).toEqual([])
  })

  it('stays off the library roster of boxes that author one', () => {
    // `test/tracker-mini.test.ts` pins that roster exactly; this is the same fact asked from the
    // side of the box that declines, so a note added here fails in its own file as well as there.
    const authoring = DEVICES.filter((d) => d.voices.some((v) => v.triggerNote !== undefined))
    expect(authoring.map((d) => d.id)).not.toContain('moog-muse')
  })

  it('expands to two timbres, neither of which carries a note', () => {
    expect(device.voices.length).toBe(1)
    const members = expand(device)
    expect(members.length).toBe(2)
    expect(members.every((m) => m.poolId === 'timbre')).toBe(true)
    expect(members.filter((m) => m.triggerNote !== undefined)).toEqual([])
  })

  /**
   * **The reason, read off the manifest rather than restated.** `content` is `cited-against` on
   * pp.12 and 116-118 — the pages that answer that there is no audio here for a recipe to load —
   * and no recipe carries `sourceAudio`. A sampler arriving on this box is the one change that
   * would make the question worth asking again, and it would fail here.
   */
  it('loads no audio at all, so no part has an original pitch to name', () => {
    const content = device.capabilityEvidence?.['content']
    expect(content === undefined || content === false ? undefined : content.kind).toBe(
      'cited-against',
    )
    const loading = device.recipes.filter(
      (r) => (r as Recipe & { sourceAudio?: unknown }).sourceAudio !== undefined,
    )
    expect(loading.map((r) => r.id)).toEqual([])
  })

  /**
   * A part phase 5 draws a grid for: not owned by a hook (#100), not sustained (§4.2), and with
   * at least one section whose variant resolved (§6.3).
   */
  function drawsGrid(a: ResolvedAssignment): boolean {
    return (
      a.hookAuthority === undefined &&
      !isSustainedPart(a) &&
      a.patterns.some((p) => p.selection.outcome !== 'none')
    )
  }

  /** Every part this box takes, split by what phase 5 actually draws for it. */
  function sweep() {
    const grid: { where: string; role: Role; kind: string }[] = []
    const hooked: string[] = []
    const sustained: string[] = []
    const noPattern: string[] = []
    for (const template of TEMPLATES) {
      for (const seed of SEEDS) {
        const result = resolve({ devices: [device], template, mood: moodState(), seed })
        for (const a of result.assignments) {
          const where = `${template.id}/${a.role}`
          if (drawsGrid(a)) grid.push({ where, role: a.role, kind: noteInstruction(a).kind })
          else if (a.hookAuthority !== undefined) hooked.push(where)
          else if (isSustainedPart(a)) sustained.push(where)
          else noPattern.push(where)
        }
      }
    }
    return { grid, hooked, sustained, noPattern }
  }

  /**
   * **The measurement, and this box's answer is unlike every other in the sweep: no blanks at
   * all.** Two assignables take few parts, and the ones they take are tonal, so the direction has
   * already written a pitch for every grid this box draws.
   *
   * That makes the assertion stronger than the usual one rather than weaker: it says the field is
   * declined *and* that nothing is missing because of it.
   */
  it('leaves no grid part blank, because every one of them is pitched', () => {
    const { grid } = sweep()

    expect(grid.length).toBe(30)
    expect(grid.filter((g) => g.kind === 'none')).toEqual([])
    expect([...new Set(grid.map((g) => g.kind))]).toEqual(['pitch'])
    expect([...new Set(grid.map((g) => g.role))]).toEqual(['sub'])
  })

  it('accounts for every part that draws no grid, by which reason', () => {
    // #100 gives a hooked part's notes to its hook, and that is most of the remainder.
    //
    // **These counts moved at #383 and the move is the point rather than noise.** UNISON caps
    // `muse-stab-hard` and `muse-stab-dirty` at one note, and `hip-hop`'s stab request asks for
    // four (`polyphony: 4`, character `dark`). Only `muse-stab-bright` is uncapped and `dark`
    // does not substitute to `bright`, so the Muse can no longer serve that request at all — six
    // hook-owned stab assignments left the sweep, and the resolver filled the freed capacity with
    // `hip-hop`'s texture, which that direction writes no pattern variant for.
    //
    // So the fourth arm is exercised for the first time on this device: a part that resolves, is
    // not hooked, is not sustained, and draws no grid because no section selected a variant. It
    // is named rather than counted, because *which* part it is is the whole information.
    //
    // 102 until Drum and Bass, whose sub and pad are both hooked and both land here at every
    // seed: twelve more hook-owned parts and nothing else moved.
    const { grid, hooked, sustained, noPattern } = sweep()
    expect(hooked.length).toBe(114)
    expect(sustained).toEqual([])
    expect([...new Set(noPattern)]).toEqual(['hip-hop/texture'])
    expect(noPattern.length).toBe(6)

    // The four arms are exhaustive, so the sweep cannot silently drop a part it could not
    // classify — which is what would make the zero above an artefact rather than a measurement.
    let assignments = 0
    for (const template of TEMPLATES) {
      for (const seed of SEEDS) {
        assignments += resolve({ devices: [device], template, mood: moodState(), seed })
          .assignments.length
      }
    }
    expect(grid.length + hooked.length + sustained.length + noPattern.length).toBe(assignments)
  })

  /**
   * The resolved field itself, across every part rather than only the ones that draw a grid.
   * `noteInstruction` folds the trigger arm in with the pitch arm, so this is the one assertion
   * that a hooked part did not quietly acquire one either.
   */
  it('resolves no trigger note on any assignment, in any direction', () => {
    let seen = 0
    for (const template of TEMPLATES) {
      for (const seed of SEEDS) {
        const result = resolve({ devices: [device], template, mood: moodState(), seed })
        for (const a of result.assignments) {
          seen += 1
          expect(a.triggerNote, `${template.id}/${a.role} seed ${String(seed)}`).toBeUndefined()
        }
      }
    }
    expect(seen).toBeGreaterThan(0)
  })

  /**
   * §8. **The reader-facing half**, checked on the page rather than only on the resolver.
   *
   * The count of parts that actually draw a grid is asserted non-zero first, or an empty render
   * would pass this forever.
   */
  it('never prints a trigger note on a rendered page, across every direction and seed', () => {
    let drawn = 0
    for (const template of TEMPLATES) {
      for (const seed of [1, 7]) {
        const result = resolve({ devices: [device], template, mood: moodState(), seed })
        drawn += result.assignments.filter(drawsGrid).length
        expect(renderGuide(result), `${template.id} seed ${String(seed)}`).not.toContain(
          'Trigger note',
        )
      }
    }
    expect(drawn).toBeGreaterThan(0)
  })
})

/**
 * §12.4/#85, corrected at #383. **UNISON is a mono mode on this box, and the manifest used to
 * argue that it was not.**
 *
 * Observed at the instrument (firmware 1.4.0), one variable at a time, `STACK` off throughout:
 * UNISON off gives one voice to one note in both `DYNAMIC VOICE ALLOCATION` states; UNISON on
 * gives four voices to one note; and **a chord under UNISON is indistinguishable from a single
 * note**.
 *
 * **The first three rows are meter readings and the fourth is a listening test**, which is worth
 * separating because the meter cannot settle it: the timbre is capped at four voices, so it reads
 * `4` whether UNISON holds all four on one note or spreads them across three. What is measured is
 * that UNISON puts every voice on one note; that a chord under it does not sound is what a player
 * heard.
 *
 * p.104 is accurate and the reading of it was not. *"Stack any currently unused voices on top of
 * the active ones"* — when the first note arrives every voice is unused, so it takes all of them
 * and the second finds none. Nothing on the page says they are handed back, and the manifest's
 * old conclusion closed with *"which is what the sentence says"*, which is the clause that was
 * false rather than the sentence it pointed at. **The mechanism is that reading rather than a
 * measurement**, and it agrees with the listening test; neither is a meter.
 *
 * **What this costs is the point rather than a side effect.** Every `stab` request the library
 * ships asks for a chord — `polyphony` 4 on `hip-hop`, 3 on `industrial-techno`, 3 on
 * `lydian-house` — so both capped recipes are now infeasible for all three, where before they
 * were being handed chords they could not sound. `test/patch-polyphony.test.ts` holds the
 * general rule; the pairing lives here, where the recipes are.
 *
 * **The scope of the claim is the four-voice split and only that**, which is the split every
 * recipe here authors and the one the reading covered. Whether UNISON collapses to one note at
 * six or eight voices was not tried, so the field is a flat `1` rather than a function of the
 * count — the precondition is asserted below so that a recipe changing the allocation fails here
 * rather than silently widening a claim nobody tested.
 *
 * **These stay UNISON stabs.** Turning the switch off to make them chordal is a different change
 * with a musical argument behind it, and #383 did not ask for it. What changed is that they say
 * what they do.
 */
describe('UNISON spends every voice on one note (§12.4/#383)', () => {
  const stabs = device.recipes.filter((recipe) => recipe.role === 'stab')

  const unisonOf = (recipe: Recipe) =>
    recipe.params.find((param) => param.name === 'VOICE CONTROL · UNISON')?.value
  const monoOf = (recipe: Recipe) =>
    recipe.params.find((param) => param.name === 'VOICE CONTROL · MONO')?.value

  it('pairs each stab’s UNISON setting with its polyphony claim, both ways', () => {
    expect(stabs.map((recipe) => recipe.id)).toEqual([
      'muse-stab-hard',
      'muse-stab-bright',
      'muse-stab-dirty',
    ])
    const pairing = stabs.map(
      (recipe) =>
        `${recipe.id} UNISON=${String(unisonOf(recipe))} MONO=${String(monoOf(recipe))} poly=${String(recipe.patchPolyphony ?? 'none')}`,
    )
    // Stated as a list rather than as a rule, because both directions matter: a UNISON recipe
    // that loses the cap and a non-UNISON one that gains it are each a defect, and only one of
    // them is the defect #383 fixed.
    expect(pairing).toEqual([
      'muse-stab-hard UNISON=ON MONO=OFF poly=1',
      'muse-stab-bright UNISON=OFF MONO=OFF poly=none',
      'muse-stab-dirty UNISON=ON MONO=OFF poly=1',
    ])
  })

  it('caps every UNISON recipe on the device, and nothing else uncited', () => {
    // The rule behind the list above, over all 18 rather than over the three stabs — so a UNISON
    // recipe added under another role cannot skip the cap.
    for (const recipe of device.recipes) {
      const unison = unisonOf(recipe) === 'ON'
      const mono = monoOf(recipe) === 'ON'
      if (unison || mono) expect(recipe.patchPolyphony, recipe.id).toBe(1)
      else expect(recipe.patchPolyphony, recipe.id).toBeUndefined()
    }
    // Not vacuous in either arm: the device really does have recipes on both sides, and UNISON
    // reaches the cap without `MONO` — which is the whole of #383, since `MONO` was already cited.
    const unisonOnly = device.recipes.filter(
      (recipe) => unisonOf(recipe) === 'ON' && monoOf(recipe) !== 'ON',
    )
    expect(unisonOnly.map((recipe) => recipe.id)).toEqual(['muse-stab-hard', 'muse-stab-dirty'])
    expect(device.recipes.filter((recipe) => recipe.patchPolyphony === undefined).length)
      .toBeGreaterThan(0)
  })

  /**
   * §12.4. **The consequence, asserted rather than described.** A cap is only worth declaring if
   * it actually refuses something, and what it refuses here is every stab this library ships.
   */
  it('refuses both capped recipes the chord every shipped stab asks for', () => {
    const timbre = expand(device)[0]!
    expect(timbre.polyphony).toBe(4)
    // The three requests, read off the directions rather than restated as numbers, so a template
    // that changes its mind fails here instead of leaving this test agreeing with itself.
    const stabRequests = TEMPLATES.flatMap((template) =>
      template.roles
        .filter((request) => request.role === 'stab')
        .map((request) => `${template.id} ${String(request.character)} ${String(request.polyphony)}`),
    )
    expect(stabRequests.sort()).toEqual([
      'hip-hop dark 4',
      'industrial-techno hard 3',
      'lydian-house clean 3',
    ])
    // One note is still fine — a fat mono stab is what these two are — and it is the second note
    // that is refused. Both arms, so the cap is neither vacuous nor total.
    const chosen = (character: string, notes: number) => {
      const outcome = resolveRecipe(device, timbre, 'stab' as Role, character as never, notes)
      return outcome.outcome === 'unvoiced' ? 'unvoiced' : outcome.recipe.id
    }
    expect(chosen('hard', 1)).toBe('muse-stab-hard')
    for (const notes of [2, 3, 4]) {
      // Not `muse-stab-hard` any more: the only stab left that can sound a chord is the one
      // whose UNISON is off.
      expect(chosen('hard', notes), `hard notes=${String(notes)}`).toBe('muse-stab-bright')
      // And `dark` has no substitution path reaching `bright`, so `hip-hop` loses the Muse
      // entirely rather than being served by a patch that cannot play its chord.
      expect(chosen('dark', notes), `dark notes=${String(notes)}`).toBe('unvoiced')
    }
  })

  /**
   * The precondition the observation was taken under. It is asserted rather than assumed because
   * the conclusion is scoped to it: `patchPolyphony: 1` is flat, and it is flat only because
   * every recipe puts the timbre on the four-voice split that was actually played.
   */
  it('authors the four-voice split the reading covered, in every recipe', () => {
    for (const recipe of device.recipes) {
      const count = recipe.params
        .filter(isNumeric)
        .find((param) => param.name === 'TIMBRE A VOICE COUNT')
      expect(count?.value, recipe.id).toBe(4)
      // p.106's sum-to-eight rule makes the other timbre four as well, so the box is on the
      // even split whichever timbre a part lands on.
      expect(expand(device).every((member) => member.polyphony === 4)).toBe(true)
    }
    // And `STACK` is not what produced the reading: no recipe engages it, and under the
    // `MULTI MODE ON` every recipe sets, p.105 says it is ignored anyway.
    const stacking = device.recipes.filter((recipe) =>
      recipe.params.some((param) => param.name.includes('STACK') && param.value === 'ON'),
    )
    expect(stacking.map((recipe) => recipe.id)).toEqual([])
  })

  /**
   * The reader-facing half. The note on this control said the thickness *"varies with how many
   * notes are held"*, which is the old inference written where a reader would act on it — and
   * §8's reader is at the machine, so a note that describes behaviour the box does not have is
   * worse than no note.
   */
  it('tells the reader what the switch actually does', () => {
    const notes = new Set(
      device.recipes
        .flatMap((recipe) => recipe.params)
        .filter((param) => param.name === 'VOICE CONTROL · UNISON')
        .map((param) => param.note ?? ''),
    )
    expect([...notes]).toEqual([
      'Stacks every unused voice onto the first note held, so the timbre plays one note at a time',
    ])
    for (const note of notes) {
      expect(note).not.toContain('varies with how many notes are held')
    }
  })
})

/**
 * #384. **A parameter authored where something else makes it inert**, which is one failure
 * wearing two costumes on the three `stab` recipes.
 *
 * Reported from the box while building a stab: *"the stab makes you set the osc mod settings but
 * then sets the osc mod mixer to 0, plus it lists the LFO 1 settings but don't seem assign a
 * modulation"*. Both halves were real and they are not the same defect.
 *
 * **The MOD OSC one is local to `muse-stab-hard` among the stabs, and nowhere near local on the
 * device.** Nine lines — waveform, frequency, both depths, four routing switches — with every
 * route `OFF`, both amounts `0`, and `MIXER · MOD OSC` at `0`. The other two stabs have active
 * blocks, so within this role it was one recipe; **six other recipes across `lead`, `bass-mid`
 * and `sub` carried the identical inert shape**, of which **four have since been routed** — see
 * the block below — leaving the two `sub` recipes pinned as debt. The repair on the stab is to
 * stop printing it rather than to invent a destination for it.
 *
 * **The LFO one is structural.** LFO 1 has no destination anywhere in this manifest's parameter
 * model, and cannot be given one: the instrument's only mechanism for pointing it somewhere is
 * the MOD MAP, and the `ASSIGN` quick-assign page writes a MOD MAP slot rather than setting a
 * control. This file's *"What is left out, and why"* already rules both out — a 16-slot matrix
 * with 34 sources and 69 destinations is a patch language, not a parameter — so authoring five
 * LFO 1 parameters was the manifest contradicting its own decision.
 *
 * **What is asserted here is the absence and the two effective cases**, because an absence is
 * the one thing a reader of the recipe cannot see. `PITCH LFO` is the control: it carries its own
 * routing switches on the panel, so the `lead` recipes reach a destination without the MOD MAP,
 * and that is why LFO 1 is a gap rather than a rule about modulators.
 */
describe('the stabs print no modulator that reaches nothing (#384)', () => {
  const stab = (id: string) => device.recipes.find((recipe) => recipe.id === id)!
  const named = (id: string, prefix: string) =>
    stab(id).params.filter((param) => param.name.startsWith(prefix))
  const valueOf = (id: string, name: string) =>
    stab(id).params.find((param) => param.name === name)?.value

  it('authors no LFO 1 on any stab, because none of them can say where it goes', () => {
    for (const id of ['muse-stab-hard', 'muse-stab-bright', 'muse-stab-dirty']) {
      expect(named(id, 'LFO 1'), id).toEqual([])
    }
  })

  it('drops the disconnected MOD OSC from hard and keeps both routed ones', () => {
    // Gone entirely on `hard`: every route was off and both depths were zero.
    expect(named('muse-stab-hard', 'MOD OSC')).toEqual([])
    // **And the mixer fader stays**, which is the half that is not a deletion. It comes from
    // `mixer` rather than from the dropped block, and it is what tells a reader the oscillator
    // is deliberately out of the mix rather than forgotten.
    expect(valueOf('muse-stab-hard', 'MIXER · MOD OSC')).toBe(0)

    // The two active blocks are untouched, so within the stabs this is one recipe rather than a
    // sweep. Asserted with the destination and the level, since "still has nine params" would
    // pass on a block as inert as the one just removed. What is checked is that each block is
    // *active*, not that its destination is the right one — no page and no title settles that.
    expect(named('muse-stab-bright', 'MOD OSC')).toHaveLength(9)
    expect(valueOf('muse-stab-bright', 'MOD OSC · FILTER ▸ 2')).toBe('ON')
    expect(valueOf('muse-stab-bright', 'MOD OSC · FILTER AMOUNT')).toBe(20)
    expect(valueOf('muse-stab-bright', 'MIXER · MOD OSC')).toBe(10)

    expect(named('muse-stab-dirty', 'MOD OSC')).toHaveLength(9)
    expect(valueOf('muse-stab-dirty', 'MOD OSC · PITCH ▸ OSC 2')).toBe('ON')
    expect(valueOf('muse-stab-dirty', 'MOD OSC · PITCH AMOUNT')).toBe(20)
    expect(valueOf('muse-stab-dirty', 'MIXER · MOD OSC')).toBe(25)
  })

  /**
   * The general form of what was removed, stated as a rule over the stabs so that re-adding the
   * block in its old shape fails here rather than passing because the names changed.
   *
   * **The condition is all three at once**, and that is not pedantry. A `MIXER · MOD OSC` of `0`
   * is perfectly correct on its own: the fader is the oscillator's *audio* level, and a MOD OSC
   * used purely as a modulator is routed, has depth, and is deliberately not in the mix — which
   * is what all three `pad` recipes and `muse-texture-soft` do. What made `muse-stab-hard`'s
   * block inert was no route on **and** no depth **and** no level.
   */
  const inert = (id: string) => {
    const block = named(id, 'MOD OSC')
    if (block.length === 0) return false
    const routed = block.filter((param) => param.name.includes('▸')).some((p) => p.value === 'ON')
    const deep = block
      .filter((param) => param.name.endsWith('AMOUNT'))
      .some((param) => param.value !== 0)
    const audible = Number(valueOf(id, 'MIXER · MOD OSC')) > 0
    return !routed && !deep && !audible
  }

  it('leaves no stab carrying a MOD OSC that is routed nowhere, at no depth, at no level', () => {
    for (const id of ['muse-stab-hard', 'muse-stab-bright', 'muse-stab-dirty']) {
      expect(inert(id), id).toBe(false)
    }
    // Not vacuous: the predicate really does fire on the shape that was removed. A block with
    // every route off, both amounts zero and the fader down is what `muse-stab-hard` carried.
    expect(named('muse-stab-bright', 'MOD OSC').length).toBeGreaterThan(0)
  })

  /**
   * **Documented debt against #388, and two recipes rather than six.** #384 says the
   * disconnected MOD OSC is *"one recipe, not a device-wide habit"*; it was seven. The stab was
   * repaired by removal, four more by routing (below), and **the two `sub` recipes are what is
   * left** — because on a sub, routing is the wrong repair rather than the unmade one:
   *
   * - `muse-sub-dark` is *"nothing else in the mixer"* with both ENVELOPE AMOUNTs at noon and a
   *   corner at `160`. Its whole statement is a fundamental that does not move.
   * - `muse-sub-clean` is the same triangle with filter 1 tracking the keys, so the part reads as
   *   one even fundamental. Modulating that corner would move the tone the tracking exists to
   *   hold still, and its pitch is the one thing a sub cannot be allowed to move.
   *
   * So both want the `muse-stab-hard` repair — drop the block, keep `MIXER · MOD OSC 0` as the
   * line that says so — and that is a separate judgment from this one. Pinned so the number is a
   * fact somebody meets rather than one they rediscover, and so that **fixing one of them fails
   * this test**: each repair should be a decision somebody took rather than a diff nobody read.
   */
  it('records, as debt against #388, the two subs whose MOD OSC still reaches nothing', () => {
    const still = device.recipes.filter((recipe) => inert(recipe.id)).map((recipe) => recipe.id)
    expect(still).toEqual(['muse-sub-dark', 'muse-sub-clean'])
    // And no stab among them, which is what #384 did.
    expect(still.filter((id) => id.includes('stab'))).toEqual([])
  })

  /**
   * **Why `PITCH LFO` is not swept up with LFO 1**, asserted rather than argued: it states its own
   * destination on the panel. If this ever stops being true, removing LFO 1 stops being a
   * statement about destinations and becomes a statement about LFOs, which is not the finding.
   */
  it('keeps PITCH LFO, which carries the routing LFO 1 has nowhere to put', () => {
    const leads = device.recipes.filter((recipe) => recipe.role === 'lead')
    expect(leads.map((recipe) => recipe.id)).toHaveLength(3)
    for (const lead of leads) {
      const routes = lead.params.filter((param) => param.name.startsWith('PITCH LFO · ▸'))
      expect(routes.map((param) => param.name).sort(), lead.id).toEqual([
        'PITCH LFO · ▸ OSC 1',
        'PITCH LFO · ▸ OSC 2',
      ])
      expect(routes.every((param) => param.value === 'ON'), lead.id).toBe(true)
      expect(lead.params.filter((param) => param.name.startsWith('LFO 1')), lead.id).toEqual([])
    }
  })

  /**
   * The stabs stay without an LFO 1, and #460 is why that has to be re-asserted rather than left
   * to the test above. Six recipes now *do* author one with a destination, so "no LFO 1 on a
   * stab" stopped being a consequence of the block being unroutable and became a judgment about
   * a part that is over in a fifth of a second. Held here so re-adding one is a decision.
   */
  it('still authors no LFO 1 on a stab, now that six other recipes route theirs', () => {
    const carrying = device.recipes.filter((recipe) =>
      recipe.params.some((param) => param.name.startsWith('LFO 1')),
    )
    expect(carrying.length).toBeGreaterThan(0)
    expect(carrying.filter((recipe) => recipe.role === 'stab')).toEqual([])
  })
})

/**
 * The four MOD OSC blocks that #384 left inert and this change routes, one musical judgment each.
 *
 * **What is asserted is the judgment, not that a modulator exists.** "The block has nine
 * parameters and one switch is on" would pass on any of the four with any destination, and the
 * destination is the whole of the decision — the same nine lines pointed somewhere else is a
 * different patch, not a rounding error. So each recipe is checked against the sentence its own
 * title makes:
 *
 * - **`muse-lead-bright`** — *"the filter tracking the keyboard one to one"*. Filter 1 is the
 *   control the title names, so the modulator goes to filter 2, the ladder above it in the SER
 *   chain. The tracked corner is left exactly where the title puts it.
 * - **`muse-lead-hard`** — *"resonance at the edge, envelope thrown at the cutoff"*. Filter 1 is
 *   what the title is about, so that is where it points, and shallowest of the four because the
 *   envelope already moves that corner by `80` and RESONANCE `85` is nearly self-oscillating.
 * - **`muse-bass-mid-hard`** — *"filter envelope snapping the top off each note"*. Filter 1 owns
 *   the snap; a second hand on it would make every note land differently, which is the opposite
 *   of a snap. Filter 2 gets it instead.
 * - **`muse-bass-mid-dark`** — *"both ladders low, nothing above the fundamental"*. The only one
 *   whose filters are stated as still, so the only one where a filter route would contradict the
 *   title. It modulates pitch, which adds no harmonics.
 *
 * **`AUDIO` stays `OFF` and `MIXER · MOD OSC` stays `0` on all four**, so none of this is a third
 * oscillator arriving in the mix — sub-audio, out of the mixer, a modulator and nothing else.
 * That combination is exactly what `inert` above allows and is why it is asserted here rather
 * than assumed: routing a block by turning its fader up would be a different change.
 */
describe('the four inert MOD OSC blocks are routed, one judgment per recipe', () => {
  const recipe = (id: string) => device.recipes.find((r) => r.id === id)!
  const valueOf = (id: string, name: string) =>
    recipe(id).params.find((param) => param.name === name)?.value

  const routed = [
    { id: 'muse-lead-bright', on: 'MOD OSC · FILTER ▸ 2', depth: 'MOD OSC · FILTER AMOUNT', at: 15 },
    { id: 'muse-lead-hard', on: 'MOD OSC · FILTER ▸ 1', depth: 'MOD OSC · FILTER AMOUNT', at: 10 },
    { id: 'muse-bass-mid-hard', on: 'MOD OSC · FILTER ▸ 2', depth: 'MOD OSC · FILTER AMOUNT', at: 10 },
    { id: 'muse-bass-mid-dark', on: 'MOD OSC · PITCH ▸ OSC 2', depth: 'MOD OSC · PITCH AMOUNT', at: 5 },
  ] as const

  it.each(routed)('routes $id to $on at $at', ({ id, on, depth, at }) => {
    expect(valueOf(id, on), id).toBe('ON')
    expect(valueOf(id, depth), id).toBe(at)
    // The block is still nine lines: this routes what was there rather than adding controls.
    expect(recipe(id).params.filter((param) => param.name.startsWith('MOD OSC'))).toHaveLength(9)
  })

  it.each(routed)('keeps $id sub-audio and out of the mixer', ({ id }) => {
    expect(valueOf(id, 'MOD OSC · AUDIO'), id).toBe('OFF')
    expect(valueOf(id, 'MIXER · MOD OSC'), id).toBe(0)
  })

  /**
   * **`PITCH ▸ OSC 1` is off on all four, and that is a rule rather than four coincidences.**
   * On each of these recipes OSC 1 carries the pitch the part is tuned to — the 8' saw on both
   * leads and on `bass-mid-hard`, the 16' fundamental on `bass-mid-dark`. Modulating it detunes
   * the part against everything else in the guide, which is the defect #417 found on a stab and
   * cost a hearing at the instrument to notice.
   *
   * `bass-mid-dark` shows the distinction rather than avoiding it: it *does* modulate pitch, on
   * OSC 2, the 8' partner a whole octave above the fundamental. The pair beats; the note does
   * not move.
   */
  it('modulates no oscillator that carries the note, on any of the four', () => {
    for (const { id } of routed) {
      expect(valueOf(id, 'MOD OSC · PITCH ▸ OSC 1'), id).toBe('OFF')
    }
  })

  /**
   * Conservative, said as a number: every depth here is at or under the shallowest depth the
   * recipes that were already routed use (`muse-pad-dark`'s `10` on pitch, `muse-pad-bright`'s
   * `15` on the filter), so nothing added here is louder than what the device already does.
   */
  it('adds no depth deeper than the routed recipes already carry', () => {
    for (const { id, depth, at } of routed) {
      expect(at, id).toBeLessThanOrEqual(15)
      expect(valueOf(id, depth), id).toBeLessThanOrEqual(15)
    }
  })

  /**
   * The MOD OSC routing left the two `bass-mid` LFO 1 blocks alone, and #460 took them out
   * entirely — both carried `AMPLITUDE 0` into no destination. That is a second decision on the
   * same two recipes, so it is asserted where it happened rather than folded in here: the MOD OSC
   * route below is what this change made, and it survived the removal.
   */
  it('keeps its own MOD OSC routes on the two bass-mid recipes, whose LFO 1 has since gone', () => {
    for (const id of ['muse-bass-mid-hard', 'muse-bass-mid-dark']) {
      expect(recipe(id).params.filter((param) => param.name.startsWith('LFO 1')), id).toEqual([])
    }
    expect(valueOf('muse-bass-mid-hard', 'MOD OSC · FILTER ▸ 2')).toBe('ON')
    expect(valueOf('muse-bass-mid-dark', 'MOD OSC · PITCH ▸ OSC 2')).toBe('ON')
    // And the two leads still carry PITCH LFO rather than LFO 1, which the routing did not move.
    for (const id of ['muse-lead-bright', 'muse-lead-hard']) {
      expect(recipe(id).params.filter((param) => param.name.startsWith('LFO 1')), id).toEqual([])
    }
  })
})

/**
 * #460. **Ten recipes authored an LFO 1 that reached nothing, and this is the ten decisions.**
 *
 * The report was made at the instrument, against #384: *"it lists the LFO 1 settings but don't
 * seem assign a modulation"*. #390 fixed the three stabs; the other ten kept printing fifty rows
 * that said nothing about where any of it went, and `npm run audit` had been raising them since
 * #419 gave the check a parameter-level pass.
 *
 * **Six route and four stop printing, and the split is not a policy.** #460 asks for routing where
 * a recipe has an intention and removal where it does not, so the question was put to each title
 * one at a time. The four that were dropped all carry `AMPLITUDE 0` — the attenuator shut ahead
 * of every destination (p.52), which is zero depth into nowhere and the plainest evidence a block
 * was copied in rather than chosen. The six that route each take their destination off their own
 * title, and `muse-texture-dirty` states it outright: *"held under a random LFO"*.
 *
 * **The routing is one parameter, and that is what stops this coming back.** A destination and a
 * depth authored separately can be half-written, which is the defect in its simplest form. Here
 * the source polarity, the destination and the signed depth are the *name and value of a single
 * numeric* — `LFO 1 · BI ▸ VCA PAN AMOUNT 20` — and `lfo1` will not compile without one. So the
 * assertions below are mostly about the pairing rather than about the values: no recipe can
 * reach a state this issue was filed against.
 *
 * Pages, all footer-checked against `Muse_Manual-1.4.0.pdf` (printed folio equals PDF index
 * throughout this range): `ASSIGN` on the LFO is p.53, the quick assign view is pp.61-62, the MOD
 * MAP begins on p.97 — **the contents entry says 96 and is wrong**, PDF 96 is the PROGRAMMER's
 * PATCH mode — the source list carrying `LFO 1 (UNI)` and `LFO 1 (BI)` is p.98, and the signed
 * destination amount and the destination list are pp.101-102.
 */
describe('every LFO 1 either says where it goes or is not printed (#460)', () => {
  const recipe = (id: string) => device.recipes.find((r) => r.id === id)!
  const lfoParams = (id: string) =>
    recipe(id).params.filter((param) => param.name.startsWith('LFO 1'))
  const valueOf = (id: string, name: string) =>
    recipe(id).params.find((param) => param.name === name)?.value

  /**
   * The six, with the sentence each one's title makes. What is asserted is the *destination*,
   * because the destination is the decision: the same five parameters pointed somewhere else is
   * a different patch, not a rounding error.
   *
   * **`destination` and `control` are two vocabularies and the pair is the point.** The first is
   * spelled as the MOD MAP spells it (pp.101-102) and is what the screen shows while the slot is
   * confirmed; the second is what is written beside the reader's hand. `VCF 2 CUTOFF` on the
   * screen is the `FILTER 2 CUTOFF` knob on the panel. The manifest holds the pairing in one
   * table and derives the instruction from it, so this repeats the pairing rather than reading it
   * back — a mapping asserted against itself would agree with any edit to it.
   */
  const ROUTED = [
    { id: 'muse-pad-soft', polarity: 'BI', destination: 'VCA PAN', control: 'PAN', amount: 20 },
    {
      id: 'muse-pad-dark',
      polarity: 'BI',
      destination: 'VCF 2 CUTOFF',
      control: 'FILTER 2 CUTOFF',
      amount: 15,
    },
    {
      id: 'muse-pad-bright',
      polarity: 'BI',
      destination: 'VCF 2 RES',
      control: 'FILTER 2 RESONANCE',
      amount: 15,
    },
    {
      id: 'muse-bass-mid-dirty',
      polarity: 'UNI',
      destination: 'MIX RING MOD',
      control: 'MIXER RING MOD',
      amount: 15,
    },
    { id: 'muse-texture-soft', polarity: 'BI', destination: 'VCA PAN', control: 'PAN', amount: 30 },
    {
      id: 'muse-texture-dirty',
      polarity: 'UNI',
      destination: 'VCA LEVEL',
      control: 'LEVEL',
      amount: 50,
    },
  ] as const

  /** The four, each with the reason its own recipe comment gives at length. */
  const DROPPED = [
    { id: 'muse-bass-mid-hard', because: 'a per-note snap says nothing about what should move' },
    { id: 'muse-bass-mid-dark', because: 'the title says nothing on the patch moves at all' },
    { id: 'muse-sub-dark', because: 'one fundamental, and every audible destination breaks it' },
    { id: 'muse-sub-clean', because: 'a tracked corner that holds the tone even, and nothing to move' },
  ] as const

  it('answers all ten, and answers each of them once', () => {
    const ids = [...ROUTED.map((r) => r.id), ...DROPPED.map((d) => d.id)]
    expect(new Set(ids).size).toBe(10)
    // And the ten are the whole of it: nothing else on the device carries an LFO 1 block, so a
    // new recipe that authors one arrives here rather than into the audit.
    const carrying = device.recipes
      .filter((r) => r.params.some((param) => param.name.startsWith('LFO 1')))
      .map((r) => r.id)
    expect([...carrying].sort()).toEqual([...ROUTED.map((r) => r.id)].sort())
  })

  it.each(ROUTED)('routes $id to $destination at $amount, as $polarity', (route) => {
    const name = `LFO 1 · ${route.polarity} ▸ ${route.destination} AMOUNT`
    const param = recipe(route.id).params.find((p) => p.name === name)
    expect(param, `${route.id} is missing ${name}`).toBeDefined()
    expect(param?.kind).toBe('numeric')
    expect(param?.value).toBe(route.amount)
  })

  /**
   * **The observable half of a guard `lfo1` runs at load.** A zero depth is a MOD MAP slot with
   * nothing travelling through it (p.62's *"a setting of noon resulting in 0% modulation"*), which
   * renders as a full box a reader sets and does not hear — #384's report, not a near miss of it.
   * The manifest throws on it rather than authoring it, so a regression takes the whole device
   * module down and every test in this file with it. This is what says the guard is *about* the
   * right thing, which a throw nobody can call cannot say on its own.
   */
  it.each(ROUTED)('gives $id a depth that is not zero, on the signed scale p.101 prints', (r) => {
    const param = recipe(r.id).params.find(
      (p) => p.name.startsWith('LFO 1 · ') && p.name.endsWith('AMOUNT'),
    ) as AuthoredNumericParam | undefined
    expect(param?.value, r.id).not.toBe(0)
    expect(param?.range).toEqual({
      min: -100,
      max: 100,
      verified: { kind: 'manual', source: "Muse User's Manual v1.4.0, p.101" },
    })
    expect(param?.unit, r.id).toBe('%')
  })

  /**
   * **The pairing, which is the half of this that has to survive the next edit.** A destination
   * without a depth is a routing nobody hears; a depth without a destination is #384. Neither is
   * expressible while the two are one parameter, and this is what says so: on every routed
   * recipe, every LFO 1 parameter that names a destination *is* the depth, and there is no second
   * parameter on the block holding either half on its own.
   */
  it.each(ROUTED)('keeps $id destination and depth in one parameter, never two', (r) => {
    const block = lfoParams(r.id)
    const pointing = block.filter((p) => p.name.includes('▸'))
    expect(pointing, r.id).toHaveLength(1)
    expect(pointing[0]?.name.endsWith('AMOUNT'), r.id).toBe(true)
    expect(pointing[0]?.kind, r.id).toBe('numeric')
    // No depth anywhere else on the block, so there is nothing for a destination to come apart
    // from. `AMPLITUDE` is the source attenuator and is named as one, not as an amount.
    const depths = block.filter((p) => /AMOUNT|DEPTH/.test(p.name))
    expect(depths.map((p) => p.name), r.id).toEqual([pointing[0]?.name])
    // Six parameters: the five the block always had, plus the assignment.
    expect(block, r.id).toHaveLength(6)
  })

  /**
   * **`AMPLITUDE` is the second way this block can reach nothing**, and it is the one #384 caught:
   * p.52 calls it *"an attenuator placed before any modulation destinations"*, so a route at any
   * depth behind an amplitude of zero is inaudible. The other guard `lfo1` runs at load, and this
   * is the half of it a test can see — the four recipes that carried `AMPLITUDE 0` are the four
   * that stopped printing the block rather than the four that were routed behind a shut
   * attenuator.
   */
  it.each(ROUTED)('opens the attenuator ahead of $id’s destination', (r) => {
    expect(Number(valueOf(r.id, 'LFO 1 · AMPLITUDE')), r.id).toBeGreaterThan(0)
  })

  /**
   * Polarity is a real choice on this box and not decoration: `ASSIGN POLARITY (BI, UNI. DEFAULT:
   * BI)` (p.58) decides which of `LFO 1 (BI)` and `LFO 1 (UNI)` (p.98) the ASSIGN button reaches
   * for, and a `UNI` route needs the `BI-POLAR` soft button on the quick assign view (p.62) to
   * get there. So a reader following a `UNI` line has to be told, and a `BI` one does not.
   */
  it.each(ROUTED)('tells $id’s reader the gesture, and the polarity when it is not the default', (r) => {
    const note = lfoParams(r.id).find((p) => p.name.includes('▸'))?.note ?? ''
    expect(note, r.id).toContain('Press ASSIGN')
    expect(note, r.id).toContain('ENTER')
    expect(note.includes('press BI-POLAR to choose UNI'), r.id).toBe(r.polarity === 'UNI')
  })

  /**
   * **The instruction names the panel control, and the panel control is derived rather than
   * written.** The manifest holds destination and control in one table; if that table ever pairs
   * a screen name with the wrong knob, a reader is sent to a control that assigns something else
   * — silently, because both names are real. So the pairing is repeated here from the manual and
   * from the panel rather than read back out of the manifest.
   *
   * `PAN` and `LEVEL` are the two where the screen and the panel happen to agree; the other three
   * are the cases this exists for.
   */
  it.each(ROUTED)('sends $id’s reader to $control, the knob $destination is on', (r) => {
    const note = lfoParams(r.id).find((p) => p.name.includes('▸'))?.note ?? ''
    expect(note, r.id).toContain(`turn ${r.control} —`)
  })

  it.each(DROPPED)('prints no LFO 1 at all on $id — $because', (d) => {
    expect(lfoParams(d.id), d.id).toEqual([])
  })

  /**
   * The four were not chosen by role. All four carried `AMPLITUDE 0`, and none of the six that
   * route did — which is the evidence #460 asks for and the reason the split reads as ten
   * decisions rather than one rule about subs.
   */
  it('drops exactly the blocks whose attenuator was shut', () => {
    const shut = ['muse-bass-mid-hard', 'muse-bass-mid-dark', 'muse-sub-dark', 'muse-sub-clean']
    expect(DROPPED.map((d) => d.id)).toEqual(shut)
    // The three stabs #390 removed are not in this list and must not be re-added by it.
    expect(DROPPED.map((d) => d.id).filter((id) => id.includes('stab'))).toEqual([])
  })

  /**
   * And the whole point, asked of the shared check rather than of this file's own reading: the
   * audit's INERT block raises nothing about an LFO 1 anywhere in the library. `muse-sub-dark`
   * and `muse-sub-clean` still raise their MOD OSC, which is a different defect with a decision
   * of its own — see the debt test above.
   */
  it('leaves the check with no LFO 1 candidate on any recipe', () => {
    for (const r of device.recipes) {
      const blocks = recipeInertFindings(device, r).map((f) => f.block)
      expect(blocks, r.id).not.toContain('LFO 1')
    }
    const subs = ['muse-sub-dark', 'muse-sub-clean']
    for (const id of subs) {
      expect(recipeInertFindings(device, recipe(id)).map((f) => f.block), id).toEqual(['MOD OSC'])
    }
  })
})


// ---------------------------------------------------------------------------
// §3/#506 — whether the amplitude stage holds a note
// ---------------------------------------------------------------------------

/**
 * §3/#506. **This manifest has been read for sustain**, and the record is pinned so the next
 * declaration is a deliberate one with a page behind it.
 *
 * pp.38-39, rendered and read: the VCA ENVELOPE *"is normalized to control the Voltage-Controlled
 * Amplifier (VCA) level"* (p.38) and SUSTAIN *"Sets the level the ENVELOPE settles to after the
 * DECAY stage and the level the envelope sustains at while a key is held down"* (p.39). Every held
 * recipe sets `VCA ENV · SUSTAIN` at 85 or above.
 */
describe('sustain claims (§3/#506)', () => {
  const heldRoles = (() => {
    const longest = new Map<string, number>()
    for (const t of TEMPLATES) {
      for (const hook of t.hooks) {
        for (const note of hook.notes) {
          if (note.len > (longest.get(hook.forRole) ?? 0)) longest.set(hook.forRole, note.len)
        }
      }
    }
    return new Set([...longest].filter(([, len]) => len >= 16).map(([role]) => role))
  })()

  it("holds on every held-role recipe, on the VCA envelope's sustain", () => {
    const ids = ['muse-pad-soft', 'muse-pad-dark', 'muse-pad-bright', 'muse-sub-dark', 'muse-sub-clean', 'muse-texture-soft', 'muse-texture-dirty']
    for (const id of ids) {
      const r = device.recipes.find((recipe) => recipe.id === id)
      expect(r, id).toBeDefined()
      expect(r?.sustain, id).toEqual({
        kind: 'sustains',
        control: { kind: 'parameters', params: ['VCA ENV · SUSTAIN'] },
        evidence: { kind: 'manual', source: "Muse User's Manual v1.4.0, pp.38-39" },
      })
      for (const name of ['VCA ENV · SUSTAIN']) {
        expect(r?.params.some((p) => p.name === name), `${id} ${name}`).toBe(true)
      }
    }
  })

  it('declares on exactly those, leaves exactly these held-role recipes unestablished, and every unheld one silent', () => {
    expect(device.recipes.filter((r) => r.sustain !== undefined).map((r) => r.id).sort()).toEqual(['muse-pad-soft', 'muse-pad-dark', 'muse-pad-bright', 'muse-sub-dark', 'muse-sub-clean', 'muse-texture-soft', 'muse-texture-dirty'].sort())
    const unclaimed = device.recipes
      .filter((r) => heldRoles.has(r.role) && r.sustain === undefined)
      .map((r) => r.id)
    expect(unclaimed).toEqual([])
    for (const r of device.recipes) {
      if (!heldRoles.has(r.role)) expect(r.sustain, r.id).toBeUndefined()
    }
  })
})

/**
 * §3/#553. **The box ships 224 factory patches and the manual names none**, so a reader who owns
 * one that already sounds like a recipe here has to be told by somebody who has the box.
 *
 * The split these pin is the one that makes the field honest: **the name is evidence and the
 * pairing is judgement.** That a patch exists is a fact off the unit, carried as `observed` with
 * the firmware in it. That it lands near a particular recipe is the library's ear and is uncited,
 * exactly as a recipe's point values are (§3.2).
 */
describe('Moog Muse factory patches (#553)', () => {
  const claimed = device.recipes.filter((r) => r.factoryPatch !== undefined)

  it('names five, and each one on the recipe whose idiom it is', () => {
    expect(claimed.map((r) => [r.id, r.factoryPatch?.name])).toEqual([
      ['muse-pad-soft', 'Moog 55 Strings'],
      ['muse-stab-hard', 'Polyphonic Power'],
      ['muse-stab-bright', 'Detroit Funk'],
      ['muse-lead-bright', 'Muse Runner'],
      ['muse-bass-mid-dirty', '3 Osc Bass Love'],
    ])
  })

  it('cites the unit and its firmware, because no page carries the names', () => {
    // The firmware is load-bearing rather than decoration: a release can rename or renumber the
    // factory bank, and a claim with no version behind it could not be checked afterwards.
    for (const recipe of claimed) {
      expect(recipe.factoryPatch?.evidence.kind, recipe.id).toBe('observed')
      expect(recipe.factoryPatch?.evidence.source, recipe.id).toContain('firmware 1.4.0')
    }
  })

  it('declares no content and no soundSetup, which is what makes this a different field', () => {
    // `content` and `soundSetup` are about audio a recipe loads or a voice a reader picks. This
    // box's own evidence already says its patches are "stored panel settings rather than audio a
    // recipe could load", so neither field applies and the recipes still build the sound in full.
    expect(device.content).toBeUndefined()
    expect(device.recipes.every((r) => r.soundSetup === undefined)).toBe(true)
    for (const recipe of claimed) expect(recipe.params.length, recipe.id).toBeGreaterThan(5)
  })
})

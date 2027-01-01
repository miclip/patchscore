import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  CAPABILITY_FACTS,
  DeviceSchema,
  PATTERN_PLAYBACK_FACT,
  moodState,
  narrowToGroup,
  patternPlaybackNotice,
  renderGuide,
  resolve,
} from '../lib/core/index'
import type { Device, GuideLayout, PatternPlayback, ResolveResult } from '../lib/core/index'
import { Guide } from '../components/guide/guide'
import { DEVICES } from '../lib/devices/registry.generated'
import { ambientDub } from '../lib/templates/index'
import { device as fixtureDevice, recipe, template as fixtureTemplate } from './fixtures'

/**
 * §2.6/§8. **How a box starts its own pattern is a positive claim with a page behind it**, held
 * to the rules `partAddressing` is: plain sentences the renderer punctuates, at least one of the
 * two, and a declaration and its citation each refused without the other.
 *
 * The second half is what a reader gets: the one line that applies to this rig's clock, once per
 * box under its first part, in the same words from both renderers and in both layouts.
 */

const CITE = { kind: 'manual', source: 'A Manual, p.1' } as const
const READ_AND_SILENT = {
  kind: 'unknown',
  reason: 'pp.15-17 describe the steps and no page says what starts them',
} as const

const SYNCED = 'SYNC lit, then start the clock source and hold the first note'
const FREE = 'SYNC off, set the tempo with RATE, then hold the first note'

const evidence = fixtureDevice().capabilityEvidence ?? {}

/** The refusals for a fixture declaring `playback` with `at` as its evidence; `[]` is accepted. */
function issues(playback: unknown, at: unknown, over: Record<string, unknown> = {}) {
  const { capabilityEvidence: more, ...rest } = over
  const parsed = DeviceSchema.safeParse(
    fixtureDevice({
      ...(playback === undefined ? {} : { patternPlayback: playback }),
      ...rest,
      capabilityEvidence: {
        ...evidence,
        ...((more as object | undefined) ?? {}),
        ...(at === undefined ? {} : { [PATTERN_PLAYBACK_FACT]: at }),
      },
    } as never),
  )
  return parsed.success
    ? []
    : parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
}

const AT_EVIDENCE = `capabilityEvidence.${PATTERN_PLAYBACK_FACT}`

describe('patternPlayback is a positive claim, checked in both directions (§2.6)', () => {
  it('is a capability fact on the closed list', () => {
    expect(CAPABILITY_FACTS).toContain(PATTERN_PLAYBACK_FACT)
  })

  it('accepts both lines, or either one alone, behind a citation', () => {
    expect(issues({ synced: SYNCED, free: FREE }, CITE)).toEqual([])
    expect(issues({ synced: SYNCED }, CITE)).toEqual([])
    expect(issues({ free: FREE }, CITE)).toEqual([])
  })

  it('refuses a declaration with neither line, which says nothing', () => {
    expect(issues({}, CITE)).toEqual([
      { path: 'patternPlayback', message: expect.stringContaining('with neither says nothing') },
    ])
  })

  it('refuses a field it does not know', () => {
    expect(issues({ free: FREE, external: 'Press PLAY' }, CITE)).toEqual([
      { path: 'patternPlayback', message: expect.stringContaining('external') },
    ])
  })

  it.each(['synced', 'free'])('holds `%s` to the rules a partAddressing route keeps', (field) => {
    const path = `patternPlayback.${field}`
    expect(issues({ [field]: '' }, CITE)).toEqual([
      { path, message: expect.stringContaining('or is omitted') },
    ])
    for (const stop of ['.', '!', '?']) {
      expect(issues({ [field]: `Press PLAY${stop}` }, CITE)).toEqual([
        { path, message: expect.stringContaining('without a full stop') },
      ])
    }
    for (const mark of ['`', '*', '_']) {
      expect(issues({ [field]: `Press ${mark}PLAY${mark} twice` }, CITE)).toEqual([
        { path, message: expect.stringContaining('plain text') },
      ])
    }
  })

  it('accepts `synced` as a map keyed by transports the box receives clock over', () => {
    expect(issues({ synced: { 'midi-din': SYNCED } }, CITE)).toEqual([])
    expect(issues({ synced: { 'midi-din': SYNCED, usb: SYNCED }, free: FREE }, CITE)).toEqual([])
  })

  it('refuses an empty map, which names no transport', () => {
    expect(issues({ synced: {} }, CITE)).toEqual([
      { path: 'patternPlayback.synced', message: expect.stringContaining('at least one transport') },
    ])
  })

  it('holds a map entry to the rules a single sentence keeps', () => {
    const path = 'patternPlayback.synced.midi-din'
    for (const [text, says] of [
      ['', 'or is omitted'],
      ['Press PLAY.', 'without a full stop'],
      ['Press `PLAY`', 'plain text'],
    ] as const) {
      expect(issues({ synced: { 'midi-din': text } }, CITE)).toEqual([
        { path, message: expect.stringContaining(says) },
      ])
    }
    expect(issues({ synced: { 'midi-din': { text: SYNCED } } }, CITE)).not.toEqual([])
  })

  it('refuses a transport the box does not receive clock over', () => {
    const refused = (transport: string) => [
      {
        path: `patternPlayback.synced.${transport}`,
        message: expect.stringContaining(`'${transport}'`),
      },
    ]
    expect(issues({ synced: { 'midi-din': SYNCED, MIDI: SYNCED } }, CITE)).toEqual(refused('MIDI'))
    // Declared, but only as a way out of the box.
    const split = {
      clock: {
        canSendClock: true,
        canReceiveClock: true,
        transport: ['midi-din', 'usb'],
        sendTransport: ['usb'],
        receiveTransport: ['midi-din'],
      },
    }
    expect(issues({ synced: { usb: SYNCED } }, CITE, split)).toEqual(refused('usb'))
    const deaf = { clock: { canSendClock: true, canReceiveClock: false, transport: ['usb'] } }
    expect(issues({ synced: { usb: SYNCED } }, CITE, deaf)).toEqual(refused('usb'))
  })

  it.each([
    ['nothing', undefined],
    ['an unknown', READ_AND_SILENT],
    ['an unread', { kind: 'unread', reason: 'the manual is not in the library' }],
    ['a cited-against', { kind: 'cited-against', reason: 'p.1 says it has no PLAY', cite: CITE }],
  ])('refuses a declaration behind %s', (_, at) => {
    expect(issues({ free: FREE }, at)).toEqual([
      { path: AT_EVIDENCE, message: expect.stringContaining('with no citation') },
    ])
  })

  it('refuses a citation with no declaration behind it', () => {
    expect(issues(undefined, CITE)).toEqual([
      { path: AT_EVIDENCE, message: expect.stringContaining('no patternPlayback is declared') },
    ])
  })

  it('refuses `false`, which says nothing the omission does not', () => {
    expect(issues(undefined, false)).toEqual([
      { path: AT_EVIDENCE, message: expect.stringContaining("'false'") },
    ])
  })

  it('accepts silence, and a reasoned non-claim with no declaration', () => {
    expect(issues(undefined, undefined)).toEqual([])
    expect(issues(undefined, READ_AND_SILENT)).toEqual([])
  })

  it('refuses the declaration on a box that holds no pattern to start', () => {
    const external = {
      patternEntry: { kind: 'external', reason: 'played from elsewhere' },
      capabilityEvidence: { patternEntry: CITE },
    }
    expect(issues(undefined, undefined, external)).toEqual([])
    expect(issues({ free: FREE }, CITE, external)).toEqual([
      { path: 'patternPlayback', message: expect.stringContaining('holds no pattern') },
    ])
  })
})

const BOTH: PatternPlayback = { synced: SYNCED, free: FREE }

/** A box with a kick and a sub to play, declaring `playback` behind a citation. */
function player(playback: PatternPlayback | undefined, over: Record<string, unknown> = {}): Device {
  const { capabilityEvidence: more, ...rest } = over
  return fixtureDevice({
    recipes: [
      recipe(),
      recipe({ id: 'fx-sub-dark', role: 'sub', character: 'dark', voice: 'lt', title: 'Sub' }),
    ],
    ...(playback === undefined ? {} : { patternPlayback: playback }),
    ...rest,
    capabilityEvidence: {
      ...evidence,
      ...((more as object | undefined) ?? {}),
      ...(playback === undefined ? {} : { [PATTERN_PLAYBACK_FACT]: CITE }),
    },
  } as never)
}

/** A box that leads the rig's clock over `transport` and plays no part in it. */
function leader(transport = 'midi-din'): Device {
  return fixtureDevice({
    id: 'fixture-leader',
    name: 'Fixture Leader',
    kind: 'sequencer',
    clock: {
      canSendClock: true,
      canReceiveClock: true,
      transport: [transport],
      preferredSource: true,
    },
    voices: [],
    comfortableVoices: undefined,
    recipes: [],
  } as never)
}

const KICK = {
  id: 'r-kick',
  role: 'kick',
  priority: 1,
  character: 'hard',
  sustain: 'continuous',
} as const
const SUB = {
  id: 'r-sub',
  role: 'sub',
  priority: 2,
  character: 'dark',
  sustain: 'continuous',
} as const

const TWO_PARTS = fixtureTemplate({ roles: [KICK, SUB] })

/** One part, on a role whose hook resolves, so phase 5 points at Hook and draws no grid. */
const HOOK_ONLY = fixtureTemplate({
  roles: [SUB],
  hooks: [
    {
      id: 'fx-sub-hook',
      forRole: 'sub',
      bars: 2,
      baseOctave: 2,
      notes: [{ step: 1, degree: 1, octave: 0, len: 2 }],
    },
  ],
})

function guideOn(devices: readonly Device[], template = TWO_PARTS): ResolveResult {
  return resolve({ devices: [...devices], template, mood: moodState(), seed: 3 })
}

const LAYOUTS: readonly GuideLayout[] = ['phase', 'sequencer']
const LABEL = 'To play it back'
const SYNCED_LINE = `${LABEL} — ${SYNCED}.`
const FREE_LINE = `${LABEL} — ${FREE}.`

/** Every playback line in one document, as bare text, so the two renderers can be compared. */
function playbackLines(doc: string): string[] {
  return doc.split('\n').filter((line) => line.includes(LABEL))
}

function markdown(result: ResolveResult, layout: GuideLayout): string {
  return renderGuide(result, { layout }).replaceAll('**', '')
}

/** The web guide as text, one line per closed block element. */
function web(result: ResolveResult, layout: GuideLayout): string {
  return renderToStaticMarkup(createElement(Guide, { result, seed: 3, layout }))
    .replace(/<\/(p|li|h[1-6]|div|section)>/g, '\n')
    .replace(/<[^>]+>/g, '')
}

describe('which line applies is the clock plan\'s answer (§7.4)', () => {
  const notice = (devices: readonly Device[]) => {
    const result = guideOn(devices)
    const part = result.assignments[0]
    expect(part?.deviceId).toBe('fixture-drum')
    return patternPlaybackNotice(result, part as NonNullable<typeof part>)
  }

  it('is synced where the box follows the clock source', () => {
    expect(notice([player(BOTH), leader()])).toEqual({
      clock: 'synced',
      text: SYNCED,
      evidence: CITE,
    })
  })

  it('is free where the box is the clock source', () => {
    expect(notice([player(BOTH)])).toEqual({ clock: 'free', text: FREE, evidence: CITE })
  })

  it('is free where the clock cannot reach the box', () => {
    const deaf = { clock: { canSendClock: false, canReceiveClock: false, transport: ['usb'] } }
    expect(notice([player(BOTH, deaf), leader()])?.clock).toBe('free')
    expect(notice([player(BOTH), leader('analog-clock')])?.clock).toBe('free')
  })

  it('is synced where nothing in the rig sends clock and the box waits for one from outside', () => {
    const follower = { clock: { canSendClock: false, canReceiveClock: true, transport: ['usb'] } }
    const rig = [player(BOTH, follower)]
    expect(guideOn(rig).clockSource).toBeUndefined()
    expect(notice(rig)?.clock).toBe('synced')
  })

  it('never offers the other line where the one that applies was not authored', () => {
    expect(notice([player({ free: FREE }), leader()])).toBeUndefined()
    expect(notice([player({ synced: SYNCED })])).toBeUndefined()
  })

  it('takes the entry for the transport the clock plan resolved, and no other', () => {
    const byWire = { synced: { 'midi-din': 'Over MIDI', usb: 'Over USB' }, free: FREE }
    expect(notice([player(byWire), leader('midi-din')])?.text).toBe('Over MIDI')
    expect(notice([player(byWire), leader('usb')])?.text).toBe('Over USB')
    expect(notice([player(byWire)])?.text).toBe(FREE)
    // Followed, over a wire the map says nothing about.
    expect(notice([player({ synced: { usb: 'Over USB' }, free: FREE }), leader()])).toBeUndefined()
  })

  it('takes no entry where no transport is known, though one sentence still stands', () => {
    const follower = { clock: { canSendClock: false, canReceiveClock: true, transport: ['usb'] } }
    expect(notice([player({ synced: { usb: 'Over USB' }, free: FREE }, follower)])).toBeUndefined()
    expect(notice([player({ synced: SYNCED }, follower)])?.text).toBe(SYNCED)
  })

  it('does not read a transport name off the object prototype', () => {
    const odd = {
      clock: { canSendClock: true, canReceiveClock: true, transport: ['usb', 'constructor'] },
    }
    const rig = [player({ synced: { usb: 'Over USB' } }, odd), leader('constructor')]
    expect(guideOn(rig).clockSource?.transport).toBe('constructor')
    expect(notice(rig)).toBeUndefined()
  })

  it('says nothing for a box that declares nothing, or whose evidence is no citation', () => {
    expect(notice([player(undefined)])).toBeUndefined()
    // The schema refuses this one; the notice does not rely on its caller having parsed.
    const uncited = { ...player(BOTH), capabilityEvidence: { ...evidence } }
    expect(notice([uncited])).toBeUndefined()
  })

  it('reads first off the whole guide, so a part narrowed to itself does not become first', () => {
    const result = guideOn([player(BOTH)])
    const [first, second] = result.assignments
    expect(result.assignments).toHaveLength(2)
    expect(patternPlaybackNotice(result, first!)).toBeDefined()
    expect(patternPlaybackNotice(result, second!)).toBeUndefined()
    // What the line would do if a renderer handed over the narrowed result instead.
    expect(patternPlaybackNotice(narrowToGroup(result, [second!]), second!)).toBeDefined()
  })
})

describe.each(LAYOUTS)('the line reaches a reader in the %s layout, both renderers', (layout) => {
  const lines = (result: ResolveResult) => {
    const md = playbackLines(markdown(result, layout))
    expect(playbackLines(web(result, layout))).toEqual(md)
    return md
  }

  it('prints the line that applies, once, on a box carrying two parts', () => {
    expect(guideOn([player(BOTH), leader()]).assignments).toHaveLength(2)
    expect(lines(guideOn([player(BOTH), leader()]))).toEqual([SYNCED_LINE])
    expect(lines(guideOn([player(BOTH)]))).toEqual([FREE_LINE])
  })

  it('puts it under the first part, after the steps', () => {
    const result = guideOn([player(BOTH)])
    expect(result.assignments.map((a) => a.role)).toEqual(['kick', 'sub'])
    for (const doc of [markdown(result, layout), web(result, layout)]) {
      // The kick's own slots are above it, and the sub's hole report is below.
      const at = doc.indexOf(LABEL)
      const steps = doc.indexOf('downbeat')
      const second = doc.search(/no pattern authored for/i)
      expect(steps).toBeGreaterThan(-1)
      expect(at).toBeGreaterThan(steps)
      expect(second).toBeGreaterThan(at)
    }
  })

  it('prints once per box where two boxes each declare one', () => {
    const other = player(
      { synced: 'Press RUN once the clock source starts' },
      {
        id: 'fixture-other',
        name: 'Fixture Other',
        voices: [{ kind: 'fixed', id: 'lt', label: 'LT', roles: ['sub'], polyphony: 1 }],
        recipes: [
          recipe({ id: 'fx-sub-dark', role: 'sub', character: 'dark', voice: 'lt', title: 'Sub' }),
        ],
      },
    )
    const kickOnly = player(BOTH, { recipes: [recipe()] })
    const result = guideOn([kickOnly, other, leader()])
    expect(new Set(result.assignments.map((a) => a.deviceId)).size).toBe(2)
    expect(lines(result)).toEqual([
      SYNCED_LINE,
      `${LABEL} — Press RUN once the clock source starts.`,
    ])
  })

  it('prints under a part whose hook is the pattern', () => {
    const result = guideOn([player(BOTH), leader()], HOOK_ONLY)
    for (const doc of [markdown(result, layout), web(result, layout)]) {
      expect(doc).toContain('Nothing separate to program here.')
      expect(doc.indexOf(LABEL)).toBeGreaterThan(doc.indexOf('Nothing separate to program here.'))
    }
    expect(lines(result)).toEqual([SYNCED_LINE])
  })

  it('prints the entry for the transport in use, and nothing where it has none', () => {
    const byWire = { synced: { 'midi-din': 'Over MIDI', usb: 'Over USB' }, free: FREE }
    expect(lines(guideOn([player(byWire), leader('midi-din')]))).toEqual([`${LABEL} — Over MIDI.`])
    expect(lines(guideOn([player(byWire), leader('usb')]))).toEqual([`${LABEL} — Over USB.`])
    const usbOnly = { synced: { usb: 'Over USB' }, free: FREE }
    expect(lines(guideOn([player(usbOnly), leader('midi-din')]))).toEqual([])
  })

  it('prints nothing where the line that applies is missing, or nothing is declared', () => {
    expect(lines(guideOn([player({ free: FREE }), leader()]))).toEqual([])
    expect(lines(guideOn([player({ synced: SYNCED })]))).toEqual([])
    expect(lines(guideOn([player(undefined)]))).toEqual([])
  })

  it('prints nothing for a box whose notes are entered elsewhere', () => {
    // Refused by the schema above, so this is the renderers' own guard.
    const external = player(BOTH, {
      patternEntry: { kind: 'external', reason: 'played from elsewhere' },
      capabilityEvidence: { patternEntry: CITE },
    })
    const result = guideOn([external, leader()])
    expect(result.assignments.length).toBeGreaterThan(0)
    expect(lines(result)).toEqual([])
  })
})

/**
 * The two shipped declarations, in rigs a reader could own. The clock plan picks the line, so each
 * case states the transport it resolved before it says what printed.
 */
describe('the catalogue', () => {
  const SUB_37 = 'moog-subsequent-37'
  const MUSE = 'moog-muse'

  const SUB_37_SYNCED =
    'To play it back — With PATTERN on SEQ, SYNC lit and ON lit, start the clock source, then ' +
    'hold the first note or tap it with LATCH on.'
  const SUB_37_FREE =
    'To play it back — With PATTERN on SEQ, SYNC off and ON lit, set the tempo with RATE, then ' +
    'hold the first note or tap it with LATCH on.'
  const MUSE_MIDI =
    'To play it back — In CLOCK MORE, set SEQ START/STOP IN to ON, then send MIDI START from ' +
    'the clock source.'
  const MUSE_ANALOG =
    'To play it back — With CLOCK IN MODE on PER-STEP under CLOCK MORE, press PLAY before ' +
    'starting the clock source.'
  const MUSE_FREE = 'To play it back — Press PLAY.'

  const rig = (ids: readonly string[], clockSourceId?: string) =>
    resolve({
      devices: DEVICES.filter((d) => ids.includes(d.id)),
      template: ambientDub,
      mood: moodState(),
      seed: 3,
      ...(clockSourceId === undefined ? {} : { overrides: { clockSourceId } }),
    })

  const partsOn = (result: ResolveResult, id: string) =>
    result.assignments.filter((a) => a.deviceId === id).length

  it('has two boxes declaring how their pattern starts', () => {
    const declaring = DEVICES.filter((d) => d.patternPlayback !== undefined).map((d) => d.id)
    expect(declaring).toEqual([MUSE, SUB_37])
  })

  it.each([
    ['the Sub 37 syncing over MIDI', SUB_37, ['polyend-tracker-mini'], undefined, 'midi-din', [SUB_37_SYNCED]],
    ['the Sub 37 syncing over USB', SUB_37, ['intellijel-metropolix'], undefined, 'usb', [SUB_37_SYNCED]],
    ['the Sub 37 alone', SUB_37, [], undefined, undefined, [SUB_37_FREE]],
    ['the Muse syncing over MIDI', MUSE, ['polyend-tracker-mini'], undefined, 'midi-din', [MUSE_MIDI]],
    ['the Muse syncing to pulses', MUSE, ['moog-dfam'], 'moog-dfam', 'analog-clock', [MUSE_ANALOG]],
    ['the Muse alone', MUSE, [], undefined, undefined, [MUSE_FREE]],
    // No page says a START received over USB runs the sequencer, so the line is absent.
    ['the Muse syncing over USB', MUSE, ['intellijel-metropolix'], undefined, 'usb', []],
  ] as const)('%s', (_, id, others, chosen, transport, expected) => {
    const result = rig([id, ...others], chosen)
    if (transport === undefined) expect(result.clockSource?.deviceId).toBe(id)
    else {
      expect(result.clockSource?.deviceId).toBe(others[0])
      expect(result.clockSource?.transport).toBe(transport)
    }
    // Two parts on the Muse, so its one line is also the once-per-box case on a real device.
    expect(partsOn(result, id)).toBe(id === MUSE ? 2 : 1)
    for (const layout of LAYOUTS) {
      expect(playbackLines(markdown(result, layout)), layout).toEqual(expected)
      expect(playbackLines(web(result, layout)), layout).toEqual(expected)
    }
  })

  it('gives the two boxes their own lines when one of them leads the other', () => {
    const result = rig([MUSE, SUB_37])
    expect(result.clockSource).toMatchObject({ deviceId: MUSE, transport: 'midi-din' })
    for (const layout of LAYOUTS) {
      const printed = playbackLines(markdown(result, layout))
      expect([...printed].sort()).toEqual([SUB_37_SYNCED, MUSE_FREE].sort())
      expect(playbackLines(web(result, layout))).toEqual(printed)
    }
  })
})

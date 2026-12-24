import { describe, expect, it } from 'bun:test'
import { DEFAULT_GLOBAL_CONFIG } from '../utils/config.js'
import {
  type BuiltinStatusData,
  buildBuiltinStatusSegments,
  builtinStatusLineShouldDisplay,
  fitSegments,
  getTurnSpeed,
} from './BuiltinStatusLine.js'
import type { Message } from '../types/message.js'

const fullData: BuiltinStatusData = {
  modelName: 'Opus 4.8',
  contextUsedPercent: 37.4,
  contextInputTokens: 74000,
  contextWindow: 200000,
  costUSD: 1.234,
  rateLimit: { label: '5h', usedPercent: 42 },
  turnSpeed: null,
}

describe('buildBuiltinStatusSegments', () => {
  it('builds all segments when every datum is present', () => {
    const segments = buildBuiltinStatusSegments(fullData)
    expect(segments.map(s => s.key)).toEqual([
      'model',
      'context',
      'cost',
      'rateLimit',
    ])
    expect(segments.map(s => s.text)).toEqual([
      'Opus 4.8',
      'ctx 74K/200K (37%)',
      '$1.23',
      '5h 42%',
    ])
  })

  it('omits context before the first assistant turn', () => {
    const segments = buildBuiltinStatusSegments({
      ...fullData,
      contextUsedPercent: null,
      contextInputTokens: null,
      contextWindow: null,
    })
    expect(segments.find(s => s.key === 'context')).toBeUndefined()
  })

  it('omits cost at $0 and rate limit without utilization data', () => {
    const segments = buildBuiltinStatusSegments({
      ...fullData,
      costUSD: 0,
      rateLimit: null,
    })
    expect(segments.map(s => s.key)).toEqual(['model', 'context'])
  })

  it('colors context by usage thresholds', () => {
    const at = (pct: number) =>
      buildBuiltinStatusSegments({ ...fullData, contextUsedPercent: pct }).find(
        s => s.key === 'context',
      )?.color
    expect(at(50)).toBeUndefined()
    expect(at(70)).toBe('warning')
    expect(at(90)).toBe('error')
  })

  it('shows token counts in context segment', () => {
    const ctx = buildBuiltinStatusSegments({
      ...fullData,
      contextUsedPercent: 37.4,
      contextInputTokens: 74000,
      contextWindow: 200000,
    }).find(s => s.key === 'context')

    expect(ctx?.text).toBe('ctx 74K/200K (37%)')
    expect(ctx?.shortText).toBe('ctx 74K/200K')
  })

  it('shows sub-one-percent context usage as nonzero', () => {
    const ctx = buildBuiltinStatusSegments({
      ...fullData,
      contextUsedPercent: 0.01,
      contextInputTokens: 20,
      contextWindow: 200000,
    }).find(s => s.key === 'context')

    expect(ctx?.text).toBe('ctx 20/200K (<1%)')
  })

  it('colors context by the displayed rounded percentage', () => {
    const at = (pct: number) =>
      buildBuiltinStatusSegments({ ...fullData, contextUsedPercent: pct }).find(
        s => s.key === 'context',
      )

    expect(at(69.6)).toMatchObject({ text: 'ctx 74K/200K (70%)', color: 'warning' })
    expect(at(89.6)).toMatchObject({ text: 'ctx 74K/200K (90%)', color: 'error' })
  })

  it('colors rate limit by usage thresholds', () => {
    const at = (pct: number) =>
      buildBuiltinStatusSegments({
        ...fullData,
        rateLimit: { label: '7d', usedPercent: pct },
      }).find(s => s.key === 'rateLimit')?.color
    expect(at(30)).toBeUndefined()
    expect(at(60)).toBe('warning')
    expect(at(85)).toBe('error')
  })

  it('prefixes estimated tokens with ~ when contextIsEstimated is true', () => {
    const ctx = buildBuiltinStatusSegments({
      ...fullData,
      contextUsedPercent: 37,
      contextInputTokens: 74000,
      contextWindow: 200000,
      contextIsEstimated: true,
    }).find(s => s.key === 'context')

    expect(ctx?.text).toBe('ctx ~74K/200K (37%)')
    expect(ctx?.shortText).toBe('ctx ~74K/200K')
  })

  it('does not show ~ when contextIsEstimated is false or absent', () => {
    const ctxWithFlag = buildBuiltinStatusSegments({
      ...fullData,
      contextIsEstimated: false,
    }).find(s => s.key === 'context')
    const ctxWithoutFlag = buildBuiltinStatusSegments({
      ...fullData,
    }).find(s => s.key === 'context')

    expect(ctxWithFlag?.text).toBe('ctx 74K/200K (37%)')
    expect(ctxWithFlag?.shortText).toBe('ctx 74K/200K')
    expect(ctxWithoutFlag?.text).toBe('ctx 74K/200K (37%)')
    expect(ctxWithoutFlag?.shortText).toBe('ctx 74K/200K')
  })
})

describe('turnSpeed segment', () => {
  it('shows cumulative session duration and tok/s', () => {
    const seg = buildBuiltinStatusSegments({
      ...fullData,
      turnSpeed: { durationMs: 26_900, tokensPerSec: 79.14 },
    }).find(s => s.key === 'speed')

    expect(seg?.text).toBe('26.9s · 79.1 tok/s')
    expect(seg?.shortText).toBe('79.1 tok/s')
  })

  it('formats minute-long durations as m+s', () => {
    const seg = buildBuiltinStatusSegments({
      ...fullData,
      turnSpeed: { durationMs: 125_000, tokensPerSec: 40 },
    }).find(s => s.key === 'speed')
    expect(seg?.text).toBe('2m5s · 40.0 tok/s')
  })

  it('omits the segment when nothing has finished yet', () => {
    const segments = buildBuiltinStatusSegments({
      ...fullData,
      turnSpeed: null,
    })
    expect(segments.find(s => s.key === 'speed')).toBeUndefined()
  })

  it('drops the speed segment first when the terminal narrows', () => {
    const segments = buildBuiltinStatusSegments({
      ...fullData,
      turnSpeed: { durationMs: 26_900, tokensPerSec: 79.14 },
    })
    // Full line is 67 cols; degraded shortText forms total 50. At 52 the
    // degraded line fits and speed survives; at 30 it is dropped first
    // (highest priority number drops before lower ones).
    const fitted = fitSegments(segments, 52)
    expect(fitted.find(s => s.key === 'speed')).toBeDefined()
    const narrower = fitSegments(segments, 30)
    expect(narrower.find(s => s.key === 'speed')).toBeUndefined()
  })
})

describe('fitSegments', () => {
  const segments = buildBuiltinStatusSegments(fullData)
  // 'Opus 4.8 · ctx 74K/200K (37%) · $1.23 · 5h 42%' = 46 cols
  it('keeps everything when the line fits', () => {
    expect(fitSegments(segments, 120)).toHaveLength(4)
  })

  it('degrades segments to short forms before dropping any', () => {
    // Full: 'Opus 4.8 · ctx 74K/200K (37%) · $1.23 · 5h 42%' = 46 cols
    // Degraded shortText: 'Opus 4.8 · ctx 74K/200K · $1 · 5h 42%' = 39 cols
    const fitted = fitSegments(segments, 40)
    expect(fitted.map(s => s.key)).toEqual([
      'model',
      'context',
      'cost',
      'rateLimit',
    ])
    expect(fitted.find(s => s.key === 'context')?.text).toBe('ctx 74K/200K')
    expect(fitted.find(s => s.key === 'cost')?.text).toBe('$1')
  })

  it('marks dropped segments with a trailing ellipsis', () => {
    // Too narrow for all four even degraded; hidden data must be visible as hidden
    // Full is ~46 cols, degraded shortText is ~39 cols — try width 35
    const fitted = fitSegments(segments, 35)
    expect(fitted.at(-1)?.key).toBe('truncated')
    expect(fitted.at(-1)?.text).toBe('…')
  })

  it('keeps only the model at very narrow widths, skipping the marker if it will not fit', () => {
    const fitted = fitSegments(segments, 10)
    expect(fitted.map(s => s.key)).toEqual(['model'])
  })

  it('does not mutate the caller-visible segment text', () => {
    const before = segments.map(s => s.text)
    fitSegments(segments, 22)
    expect(segments.map(s => s.text)).toEqual(before)
  })

  it('returns empty when even the model does not fit', () => {
    expect(fitSegments(segments, 3)).toEqual([])
  })
})

describe('builtinStatusLineShouldDisplay', () => {
  it('yields to a configured custom statusline', () => {
    expect(
      builtinStatusLineShouldDisplay({
        statusLine: { type: 'command', command: 'echo custom' },
      }),
    ).toBe(false)
  })
  it('displays by default when no custom statusline is configured', () => {
    expect(builtinStatusLineShouldDisplay({})).toBe(true)
  })

  it('hides when defaultStatusLineEnabled is false', () => {
    expect(
      builtinStatusLineShouldDisplay(
        {},
        { ...DEFAULT_GLOBAL_CONFIG, defaultStatusLineEnabled: false },
      ),
    ).toBe(false)
  })

  it('config off still yields to nothing — custom statusline wins regardless', () => {
    expect(
      builtinStatusLineShouldDisplay(
        { statusLine: { type: 'command', command: 'echo custom' } },
        { ...DEFAULT_GLOBAL_CONFIG, defaultStatusLineEnabled: false },
      ),
    ).toBe(false)
  })
})

describe('getTurnSpeed', () => {
  const humanPrompt = {
    type: 'user',
    uuid: 'u1',
    timestamp: '2026-12-24T00:00:00.000Z',
    message: { role: 'user', content: 'fix the bug' },
    origin: { kind: 'human' },
  } as unknown as Message
  const toolResultMsg = (uuid: string, ts: string) =>
    ({
      type: 'user',
      uuid,
      timestamp: ts,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }],
      },
    }) as unknown as Message
  const assistantMsg = (uuid: string, ts: string, out: number, stop: string | null = 'end_turn') =>
    ({
      type: 'assistant',
      uuid,
      timestamp: ts,
      message: {
        role: 'assistant',
        id: `a-${uuid}`,
        usage: { input_tokens: 10, output_tokens: out },
        ...(stop !== null ? { stop_reason: stop } : {}),
      },
    }) as unknown as Message

  it('measures only the newest finished turn, not the whole session', () => {
    const prompt2 = {
      ...humanPrompt,
      uuid: 'u2',
      timestamp: '2026-12-24T00:01:00.000Z',
    } as unknown as Message
    const messages = [
      // Turn 1: 0s → 10s, 1000 tok out
      humanPrompt,
      assistantMsg('a1', '2026-12-24T00:00:10.000Z', 1000),
      // Turn 2: 60s → 70s, 500 tok out
      prompt2,
      assistantMsg('a2', '2026-12-24T00:01:10.000Z', 500),
    ]
    const speed = getTurnSpeed(messages)
    expect(speed).toEqual({
      durationMs: 10_000,
      tokensPerSec: 50,
    })
  })

  it('hides the segment while the newest turn is still running', () => {
    const messages = [
      humanPrompt,
      assistantMsg('a1', '2026-12-24T00:00:05.000Z', 100, null),
    ]
    expect(getTurnSpeed(messages)).toBeNull()
  })

  it('measures the newest turn through its tool loop to the final reply', () => {
    const prompt2 = {
      ...humanPrompt,
      uuid: 'u2',
      timestamp: '2026-12-24T00:01:00.000Z',
    } as unknown as Message
    const messages = [
      humanPrompt,
      assistantMsg('a1', '2026-12-24T00:00:10.000Z', 1000, 'tool_use'),
      toolResultMsg('t1', '2026-12-24T00:00:12.000Z'),
      assistantMsg('a2', '2026-12-24T00:00:20.000Z', 500),
      prompt2,
      assistantMsg('a3', '2026-12-24T00:01:10.000Z', 500),
    ]
    const speed = getTurnSpeed(messages)
    // Only turn 2 counts: 60→70s, 500 tok; turn 1 is history.
    expect(speed?.durationMs).toBe(10_000)
    expect(speed?.tokensPerSec).toBe(50)
  })

  it('skips tool results, meta messages and non-human origins when finding the turn start', () => {
    const meta = {
      type: 'user',
      uuid: 'm1',
      timestamp: '2026-12-24T00:00:01.000Z',
      message: { role: 'user', content: 'context note' },
      isMeta: true,
    } as unknown as Message
    const messages = [
      humanPrompt,
      meta,
      toolResultMsg('t9', '2026-12-24T00:00:02.000Z'),
      assistantMsg('a1', '2026-12-24T00:00:03.000Z', 50),
    ]
    const speed = getTurnSpeed(messages)
    expect(speed?.durationMs).toBe(3000)
  })

  it('returns null when there is no human prompt at all', () => {
    expect(getTurnSpeed([toolResultMsg('t1', '2026-12-24T00:00:00.000Z')])).toBeNull()
    expect(getTurnSpeed([])).toBeNull()
  })

  it('returns null instead of a 0 tok/s segment when no usage was reported', () => {
    const noUsage = {
      type: 'assistant',
      uuid: 'a0',
      timestamp: '2026-12-24T00:00:01.000Z',
      message: { role: 'assistant', id: 'a-x' },
    } as unknown as Message
    expect(getTurnSpeed([humanPrompt, noUsage])).toBeNull()
  })
})

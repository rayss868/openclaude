import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test'

const originalEnv = process.env.CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES
const getSettingsForSource = mock(() => null as { toolUseSummariesEnabled?: boolean } | null)
const getSessionId = mock(() => 'test-session' as never)
const checkStatsigFeatureGate = mock(() => false)

mock.module('../utils/settings/settings.js', () => ({ getSettingsForSource }))
mock.module('../bootstrap/state.js', () => ({ getSessionId }))
mock.module('../services/analytics/growthbook.js', () => ({
  checkStatsigFeatureGate_CACHED_MAY_BE_STALE: checkStatsigFeatureGate,
}))

const { buildQueryConfig } = await import('./config.js')

beforeEach(() => {
  getSettingsForSource.mockReset()
  getSessionId.mockReset()
  getSessionId.mockReturnValue('test-session' as never)
  checkStatsigFeatureGate.mockReset()
  checkStatsigFeatureGate.mockReturnValue(false)
})

afterEach(() => {
  if (originalEnv === undefined) {
    delete process.env.CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES
  } else {
    process.env.CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES = originalEnv
  }
})

function configure(settings: { toolUseSummariesEnabled?: boolean } | null, env?: string) {
  if (env === undefined) {
    delete process.env.CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES
  } else {
    process.env.CLAUDE_CODE_EMIT_TOOL_USE_SUMMARIES = env
  }
  getSettingsForSource.mockReturnValue(settings)
}

describe('buildQueryConfig tool-use summaries', () => {
  test('defaults to disabled when the setting and environment variable are unset', () => {
    configure(null)
    expect(buildQueryConfig().gates.emitToolUseSummaries).toBe(false)
  })

  test('uses the legacy environment variable when the setting is unset', () => {
    configure(null, '1')
    expect(buildQueryConfig().gates.emitToolUseSummaries).toBe(true)
  })

  test('explicit false overrides the legacy environment variable', () => {
    configure({ toolUseSummariesEnabled: false }, '1')
    expect(buildQueryConfig().gates.emitToolUseSummaries).toBe(false)
  })

  test('explicit true enables summaries', () => {
    configure({ toolUseSummariesEnabled: true })
    expect(buildQueryConfig().gates.emitToolUseSummaries).toBe(true)
  })
})

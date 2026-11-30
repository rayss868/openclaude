import { describe, expect, it } from 'bun:test'
import { stringWidth } from '../../ink/stringWidth.js'
import {
  getRandomSpinnerPattern,
  getSpinnerPatternByName,
  SPINNER_PATTERNS,
} from './patterns.js'

describe('SPINNER_PATTERNS', () => {
  it('contains at least 20 curated patterns', () => {
    expect(SPINNER_PATTERNS.length).toBeGreaterThanOrEqual(20)
  })

  it('guarantees all frame characters have exact string width of 1', () => {
    for (const pattern of SPINNER_PATTERNS) {
      expect(pattern.frames.length).toBeGreaterThan(0)
      expect(pattern.interval).toBeGreaterThan(0)
      for (const char of pattern.frames) {
        expect(stringWidth(char)).toBe(1)
      }
    }
  })

  it('picks a valid pattern on getRandomSpinnerPattern', () => {
    const pattern = getRandomSpinnerPattern()
    expect(pattern).toBeDefined()
    expect(pattern.frames.length).toBeGreaterThan(0)
    expect(SPINNER_PATTERNS).toContain(pattern)
  })

  it('finds pattern by name', () => {
    expect(getSpinnerPatternByName('starBloom')?.name).toBe('starBloom')
    expect(getSpinnerPatternByName('growVertical')?.name).toBe('growVertical')
    expect(getSpinnerPatternByName('nonExistentPattern')).toBeUndefined()
  })
})

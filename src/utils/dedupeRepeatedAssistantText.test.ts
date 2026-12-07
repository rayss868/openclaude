import { describe, expect, test } from 'bun:test'
import { dedupeMessagesByUuid, dedupeRepeatedAssistantText } from './dedupeRepeatedAssistantText.js'

type M = {
  type?: string
  message?: { content?: unknown }
  isMeta?: boolean
  uuid?: string
}

let seq = 0
const nextUuid = (): string => `uuid-${++seq}`

const assistant = (text: string, uuid = nextUuid()): M => ({
  type: 'assistant',
  uuid,
  message: { content: [{ type: 'text', text }] },
})
const toolTurn = (uuid = nextUuid()): M => ({
  type: 'assistant',
  uuid,
  message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }] },
})
const user = (text: string, uuid = nextUuid()): M => ({
  type: 'user',
  uuid,
  message: { content: [{ type: 'text', text }] },
})
const nudgedBy = (): M => ({
  type: 'user',
  isMeta: true,
  uuid: nextUuid(),
  message: { content: [{ type: 'text', text: 'Continue with the task.' }] },
})

describe('dedupeRepeatedAssistantText', () => {
  test('drops a repeat separated only by an isMeta nudge', () => {
    const out = dedupeRepeatedAssistantText([
      user('push kab'),
      assistant('Pushed to dev'),
      nudgedBy(),
      assistant('Pushed to dev'),
      nudgedBy(),
      assistant('Pushed to dev'),
    ])
    // 1 user turn + 1 surviving assistant + the 2 hidden nudges
    expect(out).toHaveLength(4)
    expect(out.filter(m => m.type === 'assistant')).toHaveLength(1)
  })

  test('keeps repeats when a real user turn intervenes', () => {
    const out = dedupeRepeatedAssistantText([
      assistant('Same words'),
      user('so what now?'),
      assistant('Same words'),
    ])
    expect(out.filter(m => m.type === 'assistant')).toHaveLength(2)
  })

  test('never drops tool-bearing turns', () => {
    const out = dedupeRepeatedAssistantText([
      assistant('working'),
      toolTurn(),
      assistant('working'),
      toolTurn(),
    ])
    // Both tool rows survive; the repeated text row is dropped.
    expect(out.filter(m => m.type === 'assistant' && (m.message!.content as Array<{ type: string }>).some(b => b.type === 'tool_use'))).toHaveLength(2)
  })

  test('drops a restated conclusion after tool work', () => {
    // The real loop: state the conclusion, verify with tools, restate it.
    const out = dedupeRepeatedAssistantText([
      assistant('Branch 43 sudah aktif, working tree bersih.'),
      toolTurn(),
      { type: 'user', uuid: nextUuid(), message: { content: [{ type: 'tool_result', tool_use_id: 't1' }] } },
      assistant('Branch 43 sudah aktif, working tree bersih.'),
    ])
    const textRows = out.filter(
      m => m.type === 'assistant' && (m.message!.content as Array<{ type: string }>).every(b => b.type === 'text'),
    )
    expect(textRows).toHaveLength(1)
  })

  test('drops rows that share a uuid with an earlier row', () => {
    const shared = 'same-uuid'
    const out = dedupeRepeatedAssistantText([
      user('q'),
      assistant('Saat ini sudah berada di branch awal', shared),
      assistant('Saat ini sudah berada di branch awal', shared),
    ])
    expect(out).toHaveLength(2)
  })

  test('drops the repeat separated by stop-hook system rows', () => {
    // Real shape from a resumed transcript: the loop yields a stop-hook
    // summary and a warning between the two identical replies.
    const stopHook = { type: 'system', subtype: 'stop_hook_summary', uuid: nextUuid() }
    const warning = {
      type: 'system',
      subtype: 'informational',
      level: 'warning',
      content: 'OpenClaude noticed the AI stopped after using tools',
      uuid: nextUuid(),
    }
    const out = dedupeRepeatedAssistantText([
      user('sekarang kembalikan ke branch awal'),
      assistant('Saat ini sudah berada di branch awal sesi'),
      stopHook,
      warning,
      assistant('Saat ini sudah berada di branch awal sesi'),
    ])
    expect(out.filter(m => m.type === 'assistant')).toHaveLength(1)
  })

  test('passes through non-assistant message types untouched', () => {
    const sys = { type: 'system', uuid: nextUuid(), message: { content: 'x' } }
    const out = dedupeRepeatedAssistantText([sys, assistant('hi'), sys])
    // The second system row repeats the same uuid, so it is dropped too.
    expect(out).toHaveLength(2)
  })
})

describe('dedupeMessagesByUuid', () => {
  const row = (uuid: string, text = 'x'): M => ({
    type: 'assistant',
    uuid,
    message: { content: [{ type: 'text', text }] },
  })

  test('returns the same array when every uuid is unique', () => {
    const input = [row('a'), row('b')]
    expect(dedupeMessagesByUuid(input)).toBe(input)
  })

  test('collapses repeated uuids, keeping the first position', () => {
    const input = [row('u1'), row('u2'), row('u1'), row('u3')]
    const out = dedupeMessagesByUuid(input)
    expect(out.map(m => m.uuid)).toEqual(['u1', 'u2', 'u3'])
  })

  test('keeps the newest content for a repeated uuid', () => {
    const input = [row('u1', 'old'), row('u2', 'mid'), row('u1', 'new')]
    const out = dedupeMessagesByUuid(input)
    expect(out[0]!.uuid).toBe('u1')
    expect((out[0]!.message!.content as Array<{ text: string }>)[0]!.text).toBe('new')
  })

  test('keeps rows without a uuid', () => {
    const input: M[] = [
      { type: 'system', message: { content: 'boot' } },
      row('u1'),
      { type: 'system', message: { content: 'boot' } },
    ]
    expect(dedupeMessagesByUuid(input)).toHaveLength(3)
  })
})

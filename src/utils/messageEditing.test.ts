import { describe, expect, test } from 'bun:test'
import type { AssistantMessage, Message, UserMessage } from '../types/message.js'
import { createUserMessage } from './messages/factories.js'
import type { UUID } from 'crypto'
import {
  applyEditedContent,
  deletableMessages,
  editableMessages,
  messageEditText,
  rewriteEditedTranscriptLines,
} from './messageEditing.js'
import { collectRepliesUuidsToDrop } from './replyDeletion.js'
import type { BetaContentBlock } from '@anthropic-ai/sdk/resources/beta/messages/messages.mjs'

function makeAssistant(blocks: BetaContentBlock[]): AssistantMessage {
  return {
    type: 'assistant',
    uuid: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    message: {
      id: crypto.randomUUID(),
      container: null,
      model: 'test-model',
      role: 'assistant',
      stop_reason: 'stop_sequence',
      stop_sequence: '',
      type: 'message',
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 },
        service_tier: null,
        cache_creation: {
          ephemeral_1h_input_tokens: 0,
          ephemeral_5m_input_tokens: 0,
        },
        inference_geo: null,
        iterations: null,
        speed: null,
      },
      content: blocks,
      context_management: null,
    },
  }
}

function makeToolResult(
  toolUseId: string,
  sourceUuid: string,
): UserMessage {
  return createUserMessage({
    content: [
      {
        type: 'tool_result',
        content: 'file contents',
        tool_use_id: toolUseId,
      },
    ],
    sourceToolAssistantUUID: sourceUuid as never,
  })
}

describe('deletableMessages', () => {
  test('includes assistant tool_use rows that editableMessages excludes', () => {
    const toolUse = makeAssistant([
      { type: 'tool_use', id: 'tu1', name: 'Read', input: {} } as BetaContentBlock,
    ])
    const messages: Message[] = [
      createUserMessage({ content: 'hi' }),
      toolUse,
      makeToolResult('tu1', toolUse.uuid),
    ]

    expect(editableMessages(messages)).toEqual([messages[0]])
    expect(deletableMessages(messages)).toEqual([messages[0], toolUse])
  })

  test('excludes tool_result user rows and virtual/meta messages', () => {
    const toolUse = makeAssistant([
      { type: 'tool_use', id: 'tu1', name: 'Bash', input: {} } as BetaContentBlock,
    ])
    const messages: Message[] = [
      createUserMessage({ content: 'prompt' }),
      toolUse,
      makeToolResult('tu1', toolUse.uuid),
      createUserMessage({ content: 'hidden', isMeta: true }),
      createUserMessage({ content: 'virtual', isVirtual: true }),
    ]

    const deletable = deletableMessages(messages)
    expect(deletable.map(m => m.uuid)).toEqual([
      messages[0]!.uuid,
      toolUse.uuid,
    ])
  })
})

describe('delete cascade for tool replies', () => {
  test('deleting a tool_use assistant drops its tool_result child', () => {
    const toolUse = makeAssistant([
      { type: 'tool_use', id: 'tu1', name: 'Read', input: {} } as BetaContentBlock,
    ])
    const result = makeToolResult('tu1', toolUse.uuid)
    const messages: Message[] = [
      createUserMessage({ content: 'hi' }),
      toolUse,
      result,
    ]

    const dropped = collectRepliesUuidsToDrop(messages, [toolUse.uuid])
    expect(dropped.has(toolUse.uuid)).toBe(true)
    expect(dropped.has(result.uuid)).toBe(true)
    expect(dropped.has(messages[0]!.uuid)).toBe(false)
  })
})

describe('messageEditText on tool rows', () => {
  test('tool_use-only assistant labels with tool name', () => {
    const toolUse = makeAssistant([
      { type: 'tool_use', id: 'tu1', name: 'WebFetch', input: {} } as BetaContentBlock,
    ])
    expect(messageEditText(toolUse)).toBe('[tool: WebFetch]')
  })

  test('assistant with text keeps text as the primary edit content', () => {
    const withText = makeAssistant([
      { type: 'text', text: 'the answer' } as BetaContentBlock,
      { type: 'tool_use', id: 'tu1', name: 'Read', input: {} } as BetaContentBlock,
    ])
    expect(messageEditText(withText)).toBe('the answer')
  })
})

describe('applyEditedContent keeps tool linkage', () => {
  test('editing a text+tool_use assistant preserves the tool_use block', () => {
    const message = makeAssistant([
      { type: 'text', text: 'before' } as BetaContentBlock,
      { type: 'tool_use', id: 'tu1', name: 'Read', input: {} } as BetaContentBlock,
    ])
    const edited = applyEditedContent(message, 'after')
    const blocks = (edited as AssistantMessage).message.content
    expect(blocks.some(b => b.type === 'tool_use' && (b as { id: string }).id === 'tu1')).toBe(true)
    expect(blocks.some(b => b.type === 'text' && (b as { text: string }).text === 'after')).toBe(true)
  })
})

describe('rewriteEditedTranscriptLines', () => {
  test('rewrites the target entry content and keeps neighbors verbatim', () => {
    const uuid = crypto.randomUUID()
    const line1 = JSON.stringify({ uuid: crypto.randomUUID(), message: { content: 'a' } })
    const line2 = JSON.stringify({ uuid, message: { content: 'b' } })
    const line3 = JSON.stringify({ uuid: crypto.randomUUID(), message: { content: 'c' } })

    const result = rewriteEditedTranscriptLines(
      [line1, line2, line3],
      uuid as never,
      JSON.stringify('new'),
    )
    expect(result).not.toBeNull()
    expect(JSON.parse(result![1]!).message.content).toBe('new')
    expect(result![0]).toBe(line1)
    expect(result![2]).toBe(line3)
  })

  test('returns null when the uuid is absent', () => {
    const result = rewriteEditedTranscriptLines(
      [JSON.stringify({ uuid: crypto.randomUUID(), message: { content: 'a' } })],
      crypto.randomUUID() as never,
      JSON.stringify('new'),
    )
    expect(result).toBeNull()
  })
})

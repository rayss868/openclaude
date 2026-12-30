import type { UUID } from 'crypto'
import type {
  AssistantMessage,
  Message,
  SystemAwaySummaryMessage,
  UserMessage,
} from '../types/message.js'

function selectableMessages(
  messages: readonly Message[],
  includeToolUse: boolean,
): Message[] {
  return messages.filter(message => {
    if (message.isVirtual || message.isMeta) return false
    if (message.type === 'system') {
      return message.subtype === 'away_summary'
    }
    if (message.type === 'user') {
      // Tool_result rows are removed as dependents of the assistant reply
      // that owns them (sourceToolAssistantUUID cascade), never directly.
      const content = (message as UserMessage).message.content
      return typeof content === 'string'
    }
    if (message.type === 'assistant') {
      const blocks = (message as AssistantMessage).message.content
      return Array.isArray(blocks) && blocks.some(block =>
        block.type === 'text' || (includeToolUse && block.type === 'tool_use'),
      )
    }
    return false
  })
}

/**
 * Messages whose text content can be safely rewritten in place via
 * /edit-partial-message: plain user prompts, assistant text replies, and
 * away-summary recap cards. Tool_use / tool_result rows are excluded because
 * editing them would break tool linkage; meta, virtual, and other synthetic
 * messages are excluded because they are not part of the editable
 * conversation.
 */
export function editableMessages(messages: readonly Message[]): Message[] {
  return selectableMessages(messages, false)
}

/**
 * Messages the user can select in /delete-partial-chat. Assistant replies
 * carrying tool_use rows (Read, Bash, MCP calls, ...) are selectable —
 * deleting one also drops its tool_result children through the
 * sourceToolAssistantUUID cascade in collectRepliesUuidsToDrop.
 */
export function deletableMessages(messages: readonly Message[]): Message[] {
  return selectableMessages(messages, true)
}

/** Current editable text of a message, for pre-filling the edit input. */
export function messageEditText(message: Message): string {
  if (message.type === 'system') {
    return (message as SystemAwaySummaryMessage).content
  }
  if (message.type === 'user') {
    return (message as UserMessage).message.content as string
  }
  const blocks = (message as AssistantMessage).message.content
  const textBlock = [...blocks].reverse().find(block => block.type === 'text')
  if (textBlock?.type === 'text') return textBlock.text
  const toolBlock = [...blocks].reverse().find(block => block.type === 'tool_use')
  if (toolBlock?.type === 'tool_use') {
    return `[tool: ${toolBlock.name}]`
  }
  return ''
}

/**
 * Return a copy of `message` with its text content replaced by `newText`.
 * Assistant replies keep their non-text blocks (tool_use etc.) and only the
 * last text block is rewritten, matching what the API round-trips.
 */
export function applyEditedContent(
  message: Message,
  newText: string,
): Message {
  if (message.type === 'system') {
    return {
      ...message,
      content: newText,
    } as SystemAwaySummaryMessage
  }
  if (message.type === 'user') {
    return {
      ...message,
      message: { ...message.message, content: newText },
    } as UserMessage
  }
  const blocks = (message as AssistantMessage).message.content
  let replaced = false
  const nextBlocks = [...blocks]
    .reverse()
    .map(block => {
      if (!replaced && block.type === 'text') {
        replaced = true
        return { ...block, text: newText }
      }
      return block
    })
    .reverse()
  if (!replaced) {
    nextBlocks.push({ type: 'text', text: newText } as (typeof blocks)[number])
  }
  return {
    ...message,
    message: { ...message.message, content: nextBlocks },
  } as AssistantMessage
}

type TranscriptLineEntry = {
  uuid?: UUID
  message?: { content?: unknown; [key: string]: unknown }
  [key: string]: unknown
}

/**
 * Pure half of updateTranscriptMessageContent: take the raw JSONL lines and
 * replace the target entry's content. User/assistant entries carry it under
 * `message.content`; system entries like away_summary carry a top-level
 * `content` string. The uuid/parentUuid chain is untouched, so resume stays
 * intact. Returns null when the target is absent so the caller can skip the
 * rewrite; unparseable lines are preserved verbatim.
 */
export function rewriteEditedTranscriptLines(
  lines: readonly string[],
  targetUuid: UUID,
  newContentJson: string,
): string[] | null {
  let found = false
  const nextLines = lines.map(raw => {
    if (found) return raw
    let entry: TranscriptLineEntry | null = null
    try {
      entry = JSON.parse(raw) as TranscriptLineEntry
    } catch {
      return raw
    }
    if (entry?.uuid !== targetUuid) return raw
    found = true
    const parsedContent = JSON.parse(newContentJson)
    if (entry.type === 'system') {
      return JSON.stringify({ ...entry, content: parsedContent })
    }
    const message =
      entry.message && typeof entry.message === 'object'
        ? entry.message
        : { content: undefined }
    return JSON.stringify({
      ...entry,
      message: { ...message, content: parsedContent },
    })
  })
  return found ? nextLines : null
}

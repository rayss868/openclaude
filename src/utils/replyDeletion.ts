import type { UUID } from 'crypto'
import type { Message } from '../types/message.js'

/**
 * A reply owns any tool_result rows that point back at it via
 * sourceToolAssistantUUID. Deleting the reply without those rows leaves
 * orphaned results, so the caller drops the whole set together.
 */
export function collectReplyUuidsToDrop(
  messages: readonly Message[],
  targetUuid: UUID,
): Set<string> {
  return collectRepliesUuidsToDrop(messages, [targetUuid])
}

export function collectRepliesUuidsToDrop(
  messages: readonly Message[],
  targetUuids: readonly UUID[],
): Set<string> {
  const targets = new Set<string>(targetUuids)
  const dropped = new Set<string>(targetUuids)
  for (const message of messages) {
    if (
      message.type === 'user' &&
      message.sourceToolAssistantUUID &&
      targets.has(message.sourceToolAssistantUUID)
    ) {
      dropped.add(message.uuid)
    }
  }
  return dropped
}

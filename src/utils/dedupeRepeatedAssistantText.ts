type TextCarrier = {
  type?: string
  message?: { content?: unknown }
  isMeta?: boolean
  uuid?: string
}

function isToolResultMessage(msg: TextCarrier): boolean {
  const content: unknown = msg.message?.content
  return Array.isArray(content) && content.some(b => b?.type === 'tool_result')
}

function textOf(msg: TextCarrier): { text: string; hasToolUse: boolean } {
  const content: unknown = msg.message?.content
  if (!Array.isArray(content)) return { text: '', hasToolUse: false }
  let hasToolUse = false
  const parts: string[] = []
  for (const block of content as Array<{ type?: string; text?: unknown }>) {
    if (block?.type === 'tool_use') hasToolUse = true
    if (block?.type === 'text') parts.push(String(block.text ?? ''))
  }
  return { text: parts.join('\n').trim(), hasToolUse }
}

/**
 * Drops assistant messages that repeat the text of the previous assistant
 * message verbatim.
 *
 * A repeated response usually means the model answered a continuation nudge
 * with the same paragraph. The nudge itself is an isMeta user message, so it
 * sits between the two assistant messages in the array — the comparison must
 * skip hidden turns rather than look only at the immediate predecessor.
 *
 * Real user turns reset the comparison (the user replying to a repeated
 * sentence deserves to see the reply again). Tool-bearing assistant turns are
 * always kept: equal text says nothing about equal tool inputs.
 *
 * Runs at render time so it also covers resumed transcripts, where the
 * duplicate was already persisted before any append-time guard could see it.
 */
export function dedupeRepeatedAssistantText<T extends TextCarrier>(
  messages: T[],
): T[] {
  let lastAssistantText: string | null = null
  const seenUuids = new Set<string>()
  const result: T[] = []

  for (const msg of messages) {
    // A resumed transcript can carry the same row twice (duplicate write to the
    // session file). Same uuid means same message: keep the first, drop the rest.
    if (msg.uuid) {
      if (seenUuids.has(msg.uuid)) continue
      seenUuids.add(msg.uuid)
    }

    if (msg.type === 'assistant') {
      const { text, hasToolUse } = textOf(msg)
      if (hasToolUse) {
        // Tool work does NOT reset the run. The observed loop is: state the
        // conclusion, run tools to verify it, then restate the same conclusion.
        // Resetting here let that restatement through — the duplicate users saw.
        result.push(msg)
        continue
      }
      if (text.length === 0) {
        result.push(msg)
        continue
      }
      if (text === lastAssistantText) continue
      lastAssistantText = text
      result.push(msg)
      continue
    }

    // Only a real user turn resets the comparison. Tool results arrive as
    // role:user too, and they sit between a conclusion and its restatement.
    if (msg.type === 'user' && !msg.isMeta && !isToolResultMessage(msg)) {
      lastAssistantText = null
    }
    result.push(msg)
  }

  return result
}

type UuidCarrier = {
  uuid?: string
}

/**
 * Collapses rows that carry the same uuid.
 *
 * The transcript writer already dedupes by uuid, so a repeat inside the live
 * message array is always an accidental double-append (a stream settling twice,
 * or a resumed row replayed into the store). React renders both as sibling
 * rows with the same key, which is the duplicate users see.
 *
 * Position comes from the first occurrence so ordering stays stable, but the
 * surviving row carries the newest content: an in-place update reuses the uuid,
 * and keeping the older copy would resurrect stale text.
 */
export function dedupeMessagesByUuid<T extends UuidCarrier>(messages: T[]): T[] {
  const latestByUuid = new Map<string, T>()
  let duplicates = 0

  for (const msg of messages) {
    const uuid = msg?.uuid
    if (!uuid) continue
    if (latestByUuid.has(uuid)) duplicates++
    latestByUuid.set(uuid, msg)
  }
  if (duplicates === 0) return messages

  const result: T[] = []
  const emitted = new Set<string>()
  for (const msg of messages) {
    const uuid = msg?.uuid
    if (!uuid) {
      result.push(msg)
      continue
    }
    if (emitted.has(uuid)) continue
    emitted.add(uuid)
    result.push(latestByUuid.get(uuid)!)
  }
  return result
}

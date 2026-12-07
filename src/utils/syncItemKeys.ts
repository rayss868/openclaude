/**
 * Keeps a list's key array in step with its messages. Streaming only appends,
 * so the cached prefix is reused unless the list shrank, its first message
 * changed, or the caller says rows can be replaced in place (focus view
 * swaps rows at an unchanged length). Returns the same array when nothing
 * needed rebuilding past the append.
 */
export function syncItemKeys<M>(
  keys: string[],
  prevMessages: readonly M[],
  messages: readonly M[],
  itemKey: (m: M) => string,
  opts: {
    itemKeyChanged: boolean
    rekeyOnChange: boolean
    /** rekeyOnChange on the previous render: the render that turns it off
     *  replaces the rows too, so it must rebuild as well. */
    wasRekeyOnChange?: boolean
  },
): string[] {
  const prevTailIdx = prevMessages.length - 1
  const middleInserted =
    messages.length > prevMessages.length &&
    prevTailIdx >= 0 &&
    messages[prevTailIdx] !== prevMessages[prevTailIdx]
  if (
    opts.itemKeyChanged ||
    messages.length < keys.length ||
    messages[0] !== prevMessages[0] ||
    middleInserted ||
    ((opts.rekeyOnChange || opts.wasRekeyOnChange) && messages !== prevMessages)
  ) {
    return messages.map(m => itemKey(m))
  }
  for (let i = keys.length; i < messages.length; i++) {
    keys.push(itemKey(messages[i]!))
  }
  return keys
}

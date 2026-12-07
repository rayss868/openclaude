import type { BetaContentBlock } from '@anthropic-ai/sdk/resources/beta/messages/messages.mjs'
import * as React from 'react'
import { Select, SelectMulti } from '../../components/CustomSelect/index.js'
import { Dialog } from '../../components/design-system/Dialog.js'
import { Box, Text } from '../../ink.js'
import type {
  LocalJSXCommandCall,
  LocalJSXCommandOnDone,
} from '../../types/command.js'
import type { AssistantMessage, Message } from '../../types/message.js'
import { removeTranscriptMessagesWithRelink } from '../../utils/sessionStorage.js'
import { collectRepliesUuidsToDrop } from '../../utils/replyDeletion.js'

const MAX_VISIBLE_REPLIES = 7

type View =
  | { kind: 'list' }
  | { kind: 'confirm'; replies: AssistantMessage[] }

/** Last text block of an assistant message, trimmed to one line. */
function replyLabel(message: AssistantMessage): string {
  const blocks = message.message.content as BetaContentBlock[]
  const textBlock = [...blocks].reverse().find(block => block.type === 'text')
  if (textBlock?.type === 'text') {
    const flat = textBlock.text.replace(/\s+/g, ' ').trim()
    return flat.length > 100 ? `${flat.slice(0, 100)}…` : flat
  }
  const toolBlock = [...blocks].reverse().find(block => block.type === 'tool_use')
  if (toolBlock?.type === 'tool_use') {
    return `[tool: ${toolBlock.name}]`
  }
  return '[empty reply]'
}

function assistantReplies(messages: Message[]): AssistantMessage[] {
  return messages.filter(
    (message): message is AssistantMessage =>
      message.type === 'assistant' && !message.isVirtual,
  )
}

function DeletePartialChat({
  messages,
  setMessages,
  onDone,
}: {
  messages: Message[]
  setMessages: (updater: (prev: Message[]) => Message[]) => void
  onDone: LocalJSXCommandOnDone
}): React.ReactNode {
  const replies = React.useMemo(() => assistantReplies(messages), [messages])
  const [view, setView] = React.useState<View>({ kind: 'list' })
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)

  const close = React.useCallback(
    (result?: string) => {
      onDone(result, { display: 'skip' })
    },
    [onDone],
  )

  const removeReplies = React.useCallback(
    async (selected: AssistantMessage[]) => {
      setBusy(true)
      const targetUuids = selected.map(r => r.uuid)
      const dropped = collectRepliesUuidsToDrop(messages, targetUuids)
      setMessages(prev => prev.filter(m => !dropped.has(m.uuid)))
      await removeTranscriptMessagesWithRelink(targetUuids, dropped)
      const noun = selected.length === 1 ? 'reply' : 'replies'
      close(`Deleted ${selected.length} AI ${noun} from this session.`)
    },
    [close, messages, setMessages],
  )

  if (replies.length === 0) {
    return (
      <Dialog title="Delete AI replies" onCancel={() => close()}>
        <Text dimColor>No AI replies in this session yet.</Text>
      </Dialog>
    )
  }

  const options: Array<{ label: string; value: string; description: string }> =
    replies.map(reply => ({
      label: replyLabel(reply),
      value: reply.uuid,
      description: new Date(reply.timestamp).toLocaleTimeString(),
    }))

  if (view.kind === 'confirm') {
    const count = view.replies.length
    const title =
      count === 1 ? 'Delete this AI reply?' : `Delete ${count} AI replies?`
    const subtitle =
      count === 1
        ? `${replyLabel(view.replies[0]!)} · This cannot be undone.`
        : `${count} replies selected · This cannot be undone.`
    return (
      <Dialog
        title={title}
        subtitle={subtitle}
        color="error"
        onCancel={() => setView({ kind: 'list' })}
      >
        <Select
          options={[
            { label: 'Cancel', value: 'cancel' },
            { label: 'Delete', value: 'delete', color: 'error' },
          ]}
          isDisabled={busy}
          onChange={value => {
            if (value === 'delete') void removeReplies(view.replies)
            else setView({ kind: 'list' })
          }}
          onCancel={() => setView({ kind: 'list' })}
        />
      </Dialog>
    )
  }

  return (
    <Dialog
      title={`Delete AI replies (${replies.length})`}
      subtitle="↑/↓ navigate · Space select · Enter delete · Esc close"
      onCancel={() => close()}
    >
      <Box flexDirection="column">
        {notice && <Text color="warning">{notice}</Text>}
        <SelectMulti
          options={options}
          visibleOptionCount={MAX_VISIBLE_REPLIES}
          isDisabled={busy}
          onChange={() => {
            if (notice) setNotice(null)
          }}
          onSubmit={(values: string[]) => {
            const selectedSet = new Set(values)
            const selected = replies.filter(r => selectedSet.has(r.uuid))
            if (selected.length === 0) {
              setNotice('Press Space to select at least 1 AI reply.')
              return
            }
            setNotice(null)
            setView({ kind: 'confirm', replies: selected })
          }}
          onCancel={() => close()}
        />
      </Box>
    </Dialog>
  )
}

export const call: LocalJSXCommandCall = async (_onDone, context) => {
  return (
    <DeletePartialChat
      messages={context.messages}
      setMessages={context.setMessages}
      onDone={_onDone}
    />
  )
}

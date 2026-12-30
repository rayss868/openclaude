import * as React from 'react'
import { Select, SelectMulti } from '../../components/CustomSelect/index.js'
import { Dialog } from '../../components/design-system/Dialog.js'
import { Box, Text } from '../../ink.js'
import type {
  LocalJSXCommandCall,
  LocalJSXCommandOnDone,
} from '../../types/command.js'
import type { Message } from '../../types/message.js'
import { removeTranscriptMessagesWithRelink } from '../../utils/sessionStorage.js'
import { collectRepliesUuidsToDrop } from '../../utils/replyDeletion.js'
import { deletableMessages, messageEditText } from '../../utils/messageEditing.js'

const MAX_VISIBLE_MESSAGES = 7

type View =
  | { kind: 'list' }
  | { kind: 'confirm'; targets: Message[] }

function messageLabel(message: Message): string {
  const role =
    message.type === 'user'
      ? 'You'
      : message.type === 'system'
        ? 'Recap'
        : 'AI'
  const flat = messageEditText(message).replace(/\s+/g, ' ').trim()
  const preview = flat.length > 90 ? `${flat.slice(0, 90)}…` : flat
  return `[${role}] ${preview || '(empty)'}`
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
  const selectable = React.useMemo(() => deletableMessages(messages), [messages])
  const [view, setView] = React.useState<View>({ kind: 'list' })
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)

  const close = React.useCallback(
    (result?: string) => {
      onDone(result, { display: 'skip' })
    },
    [onDone],
  )

  const removeSelected = React.useCallback(
    async (selected: Message[]) => {
      setBusy(true)
      const targetUuids = selected.map(m => m.uuid)
      const dropped = collectRepliesUuidsToDrop(messages, targetUuids)
      setMessages(prev => prev.filter(m => !dropped.has(m.uuid)))
      await removeTranscriptMessagesWithRelink(targetUuids, dropped)
      close(`Deleted ${selected.length} messages from this session.`)
    },
    [close, messages, setMessages],
  )

  if (selectable.length === 0) {
    return (
      <Dialog title="Delete messages" onCancel={() => close()}>
        <Text dimColor>No messages in this session yet.</Text>
      </Dialog>
    )
  }

  const options = selectable.map(message => ({
    label: messageLabel(message),
    value: message.uuid,
    description: new Date(message.timestamp).toLocaleTimeString(),
  }))

  if (view.kind === 'confirm') {
    const count = view.targets.length
    const title = count === 1 ? 'Delete this message?' : `Delete ${count} messages?`
    const subtitle =
      count === 1
        ? `${messageLabel(view.targets[0]!)} · This cannot be undone.`
        : `${count} messages selected · This cannot be undone.`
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
            if (value === 'delete') void removeSelected(view.targets)
            else setView({ kind: 'list' })
          }}
          onCancel={() => setView({ kind: 'list' })}
        />
      </Dialog>
    )
  }

  return (
    <Dialog
      title={`Delete messages (${selectable.length})`}
      subtitle="↑/↓ navigate · Space select · Enter delete · Esc close"
      onCancel={() => close()}
    >
      <Box flexDirection="column">
        {notice && <Text color="warning">{notice}</Text>}
        <SelectMulti
          options={options}
          visibleOptionCount={MAX_VISIBLE_MESSAGES}
          isDisabled={busy}
          onChange={() => {
            if (notice) setNotice(null)
          }}
          onSubmit={(values: string[]) => {
            const selectedSet = new Set(values)
            const selected = selectable.filter(m => selectedSet.has(m.uuid))
            if (selected.length === 0) {
              setNotice('Press Space to select at least 1 message.')
              return
            }
            setNotice(null)
            setView({ kind: 'confirm', targets: selected })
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

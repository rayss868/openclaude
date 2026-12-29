import * as React from 'react'
import { randomUUID } from 'crypto'
import { Select } from '../../components/CustomSelect/index.js'
import { Dialog } from '../../components/design-system/Dialog.js'
import { Box, Text } from '../../ink.js'
import type {
  LocalJSXCommandCall,
  LocalJSXCommandOnDone,
} from '../../types/command.js'
import type { UUID } from 'crypto'
import type { Message } from '../../types/message.js'
import { updateTranscriptMessageContent } from '../../utils/sessionStorage.js'
import { editPromptInEditor } from '../../utils/promptEditor.js'
import {
  applyEditedContent,
  editableMessages,
  messageEditText,
} from '../../utils/messageEditing.js'

const MAX_VISIBLE_MESSAGES = 7

type View =
  | { kind: 'list' }
  | { kind: 'edit'; target: Message }
  | { kind: 'confirm'; target: Message; text: string }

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

/**
 * Windows editors save CRLF line endings; editPromptInEditor only trims one
 * trailing \n, so stray \r survives into the message and renders as garbage.
 */
function normalizeEditorText(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '').replace(/\n+$/, '')
}

function EditPartialMessage({
  messages,
  setMessages,
  setConversationId,
  onDone,
}: {
  messages: Message[]
  setMessages: (updater: (prev: Message[]) => Message[]) => void
  setConversationId?: (conversationId: UUID) => void
  onDone: LocalJSXCommandOnDone
}): React.ReactNode {
  const editable = React.useMemo(() => editableMessages(messages), [messages])
  const [view, setView] = React.useState<View>({ kind: 'list' })
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [draft, setDraft] = React.useState('')

  const close = React.useCallback(
    (result?: string) => {
      onDone(result, { display: 'skip' })
    },
    [onDone],
  )

  const applyEdit = React.useCallback(
    async (target: Message, text: string) => {
      setBusy(true)
      const updated = applyEditedContent(target, normalizeEditorText(text))
      setMessages(prev =>
        prev.map(m => (m.uuid === target.uuid ? updated : m)),
      )
      const content =
        updated.type === 'system'
          ? updated.content
          : updated.message.content
      await updateTranscriptMessageContent(target.uuid, content)
      // Message rows are memoized under key `uuid-conversationId`; bump the
      // id so the edited row remounts instead of showing stale content.
      setConversationId?.(randomUUID())
      close('Edited 1 message in this session.')
    },
    [close, setMessages],
  )

  if (editable.length === 0) {
    return (
      <Dialog title="Edit message" onCancel={() => close()}>
        <Text dimColor>No editable messages in this session yet.</Text>
      </Dialog>
    )
  }

  const options = editable.map(message => ({
    label: messageLabel(message),
    value: message.uuid,
    description: new Date(message.timestamp).toLocaleTimeString(),
  }))

  if (view.kind === 'confirm') {
    const original = view.target
    return (
      <Dialog
        title="Apply this edit?"
        subtitle="This rewrites the session transcript. This cannot be undone."
        color="error"
        onCancel={() => setView({ kind: 'edit', target: original })}
      >
        <Box flexDirection="column" marginBottom={1}>
          <Text dimColor>Old:</Text>
          <Text dimColor>
            {messageEditText(original).slice(0, 200).replace(/\s+/g, ' ')}
          </Text>
          <Text>New:</Text>
          <Text>{view.text.slice(0, 200).replace(/\s+/g, ' ')}</Text>
        </Box>
        <Select
          options={[
            { label: 'Cancel', value: 'cancel' },
            { label: 'Save', value: 'save', color: 'error' },
          ]}
          isDisabled={busy}
          onChange={value => {
            if (value === 'save') void applyEdit(original, view.text)
            else setView({ kind: 'edit', target: original })
          }}
          onCancel={() => setView({ kind: 'edit', target: original })}
        />
      </Dialog>
    )
  }

  if (view.kind === 'edit') {
    const original = view.target
    const submitDraft = () => {
      if (draft.trim() === '') {
        setNotice('Message text cannot be empty.')
        return
      }
      // Compare against the raw original: a legacy message with stray \r
      // normalizes to a different draft, and re-saving unchanged must be
      // allowed so opening + Save cleans it.
      if (draft === messageEditText(original)) {
        setNotice('Nothing changed yet.')
        return
      }
      setNotice(null)
      setView({ kind: 'confirm', target: original, text: draft })
    }
    return (
      <Dialog
        title="Edit message"
        subtitle="Edit text · Ctrl+G full editor · Enter submit · Esc back"
        onCancel={() => setView({ kind: 'list' })}
      >
        <Box flexDirection="column">
          {notice && <Text color="warning">{notice}</Text>}
          <Select
            options={[
              {
                type: 'input',
                label: 'New text',
                value: 'text',
                initialValue: normalizeEditorText(messageEditText(original)),
                placeholder: 'message text',
                allowEmptySubmitToCancel: true,
                showLabelWithValue: true,
                labelValueSeparator: ': ',
                onChange: setDraft,
              },
              { label: 'Save changes', value: 'save' },
              { label: 'Cancel', value: 'cancel' },
            ]}
            isDisabled={busy}
            onOpenEditor={async (currentValue, setValue) => {
              const result = await editPromptInEditor(currentValue)
              if (result.content !== null && result.content !== currentValue) {
                const normalized = normalizeEditorText(result.content)
                setValue(normalized)
                setDraft(normalized)
              }
            }}
            onChange={value => {
              if (value === 'cancel') setView({ kind: 'list' })
              else submitDraft()
            }}
            onCancel={() => setView({ kind: 'list' })}
          />
        </Box>
      </Dialog>
    )
  }

  return (
    <Dialog
      title={`Edit message (${editable.length})`}
      subtitle="↑/↓ navigate · Enter edit · Esc close"
      onCancel={() => close()}
    >
      <Box flexDirection="column">
        {notice && <Text color="warning">{notice}</Text>}
        <Select
          options={options}
          visibleOptionCount={MAX_VISIBLE_MESSAGES}
          isDisabled={busy}
          onChange={value => {
            if (notice) setNotice(null)
            const target = editable.find(m => m.uuid === value)
            if (!target) return
            setDraft(normalizeEditorText(messageEditText(target)))
            setView({ kind: 'edit', target })
          }}
          onCancel={() => close()}
        />
      </Box>
    </Dialog>
  )
}

export const call: LocalJSXCommandCall = async (_onDone, context) => {
  return (
    <EditPartialMessage
      messages={context.messages}
      setMessages={context.setMessages}
      setConversationId={context.setConversationId}
      onDone={_onDone}
    />
  )
}

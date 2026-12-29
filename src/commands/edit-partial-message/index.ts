import { getIsNonInteractiveSession } from '../../bootstrap/state.js'
import type { Command } from '../../commands.js'

const editPartialMessage: Command = {
  type: 'local-jsx',
  name: 'edit-partial-message',
  description: 'Edit the text of a selected message in this chat session',
  isEnabled: () => !getIsNonInteractiveSession(),
  load: () => import('./edit-partial-message.js'),
}

export default editPartialMessage

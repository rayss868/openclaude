import { getIsNonInteractiveSession } from '../../bootstrap/state.js'
import type { Command } from '../../commands.js'

const deletePartialChat: Command = {
  type: 'local-jsx',
  name: 'delete-partial-chat',
  description: 'Delete selected user or AI messages from this chat session',
  isEnabled: () => !getIsNonInteractiveSession(),
  load: () => import('./delete-partial-chat.js'),
}

export default deletePartialChat

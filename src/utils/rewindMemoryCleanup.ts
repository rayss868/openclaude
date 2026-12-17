import { rmSync } from 'fs'
import { dirname, join } from 'path'
import { getAutoMemPath } from '../memdir/paths.js'
import { clearIndex } from '../memdir/vectorIndex.js'
import { clearArcArtifacts } from './conversationArc.js'
import { resetMultiTurnState } from './multiTurnContext.js'
import { getSessionMemoryPath } from './permissions/filesystem.js'
import { resetSessionMemoryState } from '../services/SessionMemory/sessionMemoryUtils.js'

/**
 * Drop conversation-derived memory after a rewind: arc state, extracted facts,
 * session summaries, vector index, session memory, and multi-turn tracking.
 *
 * Rewind only truncates the message array. Memory extracted from the discarded
 * turns would otherwise stay on disk and be re-injected into the next prompt.
 */
export function clearConversationDerivedMemory(): void {
  const memDir = getAutoMemPath()
  if (memDir) {
    clearArcArtifacts(memDir)
    const factsDir = join(memDir, '.facts')
    try {
      rmSync(factsDir, { recursive: true, force: true })
    } catch {
      /* non-fatal */
    }
    clearIndex(memDir)
  }

  resetMultiTurnState()
  resetSessionMemoryState()

  const sessionMemoryPath = getSessionMemoryPath()
  try {
    rmSync(sessionMemoryPath, { force: true })
    rmSync(dirname(sessionMemoryPath), { recursive: true, force: true })
  } catch {
    /* non-fatal */
  }
}

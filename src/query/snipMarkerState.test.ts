import { afterEach, beforeEach, expect, test } from 'bun:test'
import { feature } from 'bun:bundle'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { query } from '../query.js'
import { snapshotEnv } from '../test/envSnapshot.js'
import {
  acquireSharedMutationLock,
  releaseSharedMutationLock,
} from '../test/sharedMutationLock.js'
import type { Message } from '../types/message.js'
import { enableConfigs } from '../utils/config.js'
import {
  createAssistantMessage,
  createUserMessage,
  deriveShortMessageId,
  normalizeMessagesForAPI,
} from '../utils/messages.js'
import { asSystemPrompt } from '../utils/systemPromptType.js'
import type { QueryDeps } from './deps.js'

// Runs in `bun run test:context-efficiency`; the default suite has snip off.
const historySnipTest = feature('HISTORY_SNIP') ? test : test.skip

let restoreEnv: () => void
let configDir: string

beforeEach(async () => {
  await acquireSharedMutationLock('query/snipMarkerState.test.ts')
  restoreEnv = snapshotEnv(['NODE_ENV', 'OPENCLAUDE_CONFIG_DIR'])
  configDir = mkdtempSync(join(tmpdir(), 'openclaude-snip-marker-'))
  process.env.OPENCLAUDE_CONFIG_DIR = configDir
  // Snip markers are switched off in test mode.
  process.env.NODE_ENV = 'production'
  enableConfigs()
})

afterEach(() => {
  restoreEnv()
  rmSync(configDir, { recursive: true, force: true })
  releaseSharedMutationLock()
})

historySnipTest('tool results stay unmarked in loop state and marked for the API', async () => {
  const states: Message[][] = []
  const appState = {
    fastMode: false,
    mainLoopModel: 'claude-sonnet-4',
    mcp: { tools: [], clients: [] },
    toolPermissionContext: { mode: 'default' },
  }
  const deps = {
    callModel: async function* ({ messages }: { messages: Message[] }) {
      states.push(messages)
      yield createAssistantMessage({
        content: [
          { type: 'tool_use', id: `use-${states.length}`, name: 'MissingTool', input: {} },
        ] as never,
      })
    },
    microcompact: async (messages: Message[]) => ({ messages }),
    autocompact: async () => ({ wasCompacted: false }),
    uuid: () => 'test-uuid',
  } as unknown as QueryDeps

  const run = query({
    messages: [createUserMessage({ content: 'hello' })],
    systemPrompt: asSystemPrompt([]),
    userContext: {},
    systemContext: {},
    canUseTool: async () => ({ behavior: 'allow' as const }),
    toolUseContext: {
      abortController: new AbortController(),
      options: {
        agentDefinitions: { activeAgents: [] },
        isNonInteractiveSession: false,
        mainLoopModel: 'claude-sonnet-4',
        mcpClients: [],
        tools: [],
      },
      readFileState: {},
      getAppState: () => appState,
      setInProgressToolUseIDs: () => {},
    } as never,
    querySource: 'repl_main_thread',
    maxTurns: 3,
    deps,
  })
  for await (const _message of run) { /* drain */ }

  // Compaction keeps, renders and persists messages from this state.
  const state = states.at(-1)!
  const results = state.filter(
    message =>
      message.type === 'user' &&
      Array.isArray(message.message.content) &&
      message.message.content.some(block => block.type === 'tool_result'),
  )
  expect(results).toHaveLength(2)
  expect(JSON.stringify(state)).not.toContain('snip_id=')

  // The request still carries every id, and the bytes sent for earlier turns
  // do not change as the conversation grows (prompt cache prefix).
  const request = normalizeMessagesForAPI(state)
  for (const result of results) {
    expect(JSON.stringify(request)).toContain(
      `snip_id=${deriveShortMessageId(result.uuid)}`,
    )
  }
  const previous = normalizeMessagesForAPI(states.at(-2)!)
  expect(JSON.stringify(request.slice(0, previous.length))).toBe(
    JSON.stringify(previous),
  )
  expect(JSON.stringify(normalizeMessagesForAPI(request))).toBe(
    JSON.stringify(request),
  )
})

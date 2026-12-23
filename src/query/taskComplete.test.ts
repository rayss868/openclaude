import { expect, test } from 'bun:test'

import { query } from '../query.js'
import { getDefaultAppState } from '../state/AppStateStore.js'
import type { ToolUseContext } from '../Tool.js'
import { TaskCompleteTool } from '../tools/TaskCompleteTool/TaskCompleteTool.js'
import { isDeferredTool } from '../tools/ToolSearchTool/prompt.js'
import type { AssistantMessage, Message } from '../types/message.js'
import { deserializeMessagesWithInterruptDetection } from '../utils/conversationRecovery.js'
import { createFileStateCacheWithSizeLimit } from '../utils/fileStateCache.js'
import {
  createAssistantMessage,
  createUserMessage,
  getLastAssistantMessage,
} from '../utils/messages.js'
import { asSystemPrompt } from '../utils/systemPromptType.js'
import type { QueryDeps } from './deps.js'

type Reply = { text?: string; tool?: string }

/** Runs one user turn against scripted replies, one message per block. */
async function runTurn(
  replies: Reply[],
  options: { maxTurns?: number; blockStopHookOnce?: boolean } = {},
) {
  let modelCalls = 0
  const hookTexts: string[] = []
  const appState = getDefaultAppState()
  const yielded: Message[] = []
  const generator = query({
    messages: [createUserMessage({ content: 'do it' })],
    systemPrompt: asSystemPrompt([]),
    userContext: {},
    systemContext: {},
    canUseTool: async () => ({ behavior: 'allow' as const }),
    toolUseContext: {
      options: {
        commands: [],
        debug: false,
        mainLoopModel: 'sonnet',
        tools: [TaskCompleteTool],
        verbose: false,
        thinkingConfig: { type: 'disabled' },
        mcpClients: [],
        mcpResources: {},
        isNonInteractiveSession: true,
        agentDefinitions: { activeAgents: [], allAgents: [] },
      },
      abortController: new AbortController(),
      readFileState: createFileStateCacheWithSizeLimit(100),
      getAppState: () => appState,
      setAppState: () => {},
      setInProgressToolUseIDs: () => {},
      setResponseLength: () => {},
      updateFileHistoryState: () => {},
      updateAttributionState: () => {},
      messages: [],
    } as unknown as ToolUseContext,
    querySource: 'sdk',
    maxTurns: options.maxTurns,
    deps: {
      uuid: () => `uuid-${modelCalls}`,
      microcompact: async (messages: Message[]) => ({ messages }),
      autocompact: async () => ({ wasCompacted: false }),
      stopHookExecutionDeps: {
        executeStopHooks: async function* (...args: unknown[]) {
          const last = getLastAssistantMessage(args[6] as Message[])
          hookTexts.push(
            (last?.message.content ?? [])
              .map(block => (block.type === 'text' ? block.text : block.type))
              .join(),
          )
          if (options.blockStopHookOnce && hookTexts.length === 1) {
            yield { blockingError: { blockingError: 'tests missing', command: 'x' } }
          }
        },
        isTeammate: () => false,
      },
      callModel: async function* () {
        const reply = replies[modelCalls++]
        if (!reply) throw new Error('unexpected model call')
        if (reply.text) yield createAssistantMessage({ content: reply.text })
        if (reply.tool) {
          yield createAssistantMessage({
            content: [
              {
                type: 'tool_use',
                id: `use-${modelCalls}`,
                name: reply.tool,
                input: {},
              },
            ] as unknown as AssistantMessage['message']['content'],
          })
        }
      },
    } as unknown as QueryDeps,
  })
  let next = await generator.next()
  while (!next.done) {
    yielded.push(next.value as Message)
    next = await generator.next()
  }
  return { reason: next.value.reason, modelCalls, hookTexts, yielded }
}

test('TaskComplete is sent to the model without a ToolSearch round trip', () => {
  expect(isDeferredTool(TaskCompleteTool)).toBe(false)
})

test('a nudged summary followed by TaskComplete needs no second summary', async () => {
  const { reason, modelCalls, hookTexts } = await runTurn([
    { tool: 'MissingTool' },
    { text: 'Fixed the parser.' },
    { tool: 'TaskComplete' },
  ])
  expect(reason).toBe('completed')
  expect(modelCalls).toBe(3)
  expect(hookTexts).toEqual(['Fixed the parser.'])
})

test('TaskComplete without any summary still asks for one', async () => {
  const { reason, modelCalls } = await runTurn([
    { tool: 'MissingTool' },
    { tool: 'TaskComplete' },
    { text: 'Fixed the parser.' },
  ])
  expect(reason).toBe('completed')
  expect(modelCalls).toBe(3)
})

test('stopping mid-task is still nudged back to work', async () => {
  const { reason, modelCalls } = await runTurn([
    { tool: 'MissingTool' },
    { text: 'Fixed the parser.' },
    { tool: 'MissingTool' },
    { text: 'Fixed the lexer too.', tool: 'TaskComplete' },
  ])
  expect(reason).toBe('completed')
  expect(modelCalls).toBe(4)
})

test('Stop hooks see the summary and can send the model back to work', async () => {
  const { reason, modelCalls, hookTexts } = await runTurn(
    [
      { text: 'Fixed the parser.', tool: 'TaskComplete' },
      { text: 'Added tests.', tool: 'TaskComplete' },
    ],
    { blockStopHookOnce: true },
  )
  expect(reason).toBe('completed')
  expect(modelCalls).toBe(2)
  expect(hookTexts).toEqual(['Fixed the parser.', 'Added tests.'])
})

test('finishing on the last allowed turn is not reported as max_turns', async () => {
  const { reason } = await runTurn(
    [{ text: 'Fixed the parser.', tool: 'TaskComplete' }],
    { maxTurns: 1 },
  )
  expect(reason).toBe('completed')
})

test('a transcript ending in TaskComplete resumes as a finished turn', async () => {
  const { yielded } = await runTurn([
    { text: 'Fixed the parser.', tool: 'TaskComplete' },
  ])
  const { turnInterruptionState } = deserializeMessagesWithInterruptDetection([
    createUserMessage({ content: 'do it' }),
    ...yielded.filter(m => m.type === 'assistant' || m.type === 'user'),
  ])
  expect(turnInterruptionState.kind).toBe('none')
})

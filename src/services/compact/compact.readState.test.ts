import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdtemp, rm, utimes, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'

import { snapshotEnv } from '../../test/envSnapshot.js'
import {
  acquireSharedMutationLock,
  releaseSharedMutationLock,
} from '../../test/sharedMutationLock.js'
import { getEmptyToolPermissionContext, type ToolUseContext } from '../../Tool.js'
import { FileEditTool } from '../../tools/FileEditTool/FileEditTool.js'
import { FileReadTool } from '../../tools/FileReadTool/FileReadTool.js'
import type { Message } from '../../types/message.js'
import { createFileStateCacheWithSizeLimit } from '../../utils/fileStateCache.js'
import { createAssistantMessage, createUserMessage } from '../../utils/messages.js'
import * as plans from '../../utils/plans.js'
import * as claudeApi from '../api/claude.js'
import * as tokenEstimation from '../tokenEstimation.js'
import { compactConversation, partialCompactConversation } from './compact.js'

const NOT_READ = 'File has not been read yet'
const MODIFIED = 'File has been modified since read'

let dir: string
let context: ToolUseContext
let spies: { mockRestore(): void }[]
let restoreEnv: () => void

beforeEach(async () => {
  await acquireSharedMutationLock('services/compact/compact.readState.test.ts')
  // A non-Anthropic provider takes the streaming summary path stubbed below.
  restoreEnv = snapshotEnv(['OPENCLAUDE_USE_OPENAI'])
  process.env.OPENCLAUDE_USE_OPENAI = '1'
  dir = await mkdtemp(join(tmpdir(), 'openclaude-compact-read-state-'))
  spies = [
    spyOn(claudeApi, 'queryModelWithStreaming').mockImplementation(
      async function* () {
        yield createAssistantMessage({ content: 'Summary.' })
      } as typeof claudeApi.queryModelWithStreaming,
    ),
    // Null falls back to the local estimate instead of calling a provider.
    spyOn(tokenEstimation, 'countTokensWithAPI').mockResolvedValue(null),
    spyOn(plans, 'getPlan').mockReturnValue(null),
    spyOn(plans, 'getPlanFilePath').mockReturnValue(join(dir, 'plan.md')),
  ]
  const appState = {
    toolPermissionContext: getEmptyToolPermissionContext(),
    tasks: {},
    sessionHooks: new Map(),
    mcp: { tools: [], clients: [] },
  }
  context = {
    abortController: new AbortController(),
    getAppState: () => appState,
    options: {
      mainLoopModel: 'gpt-4o',
      tools: [],
      mcpClients: [],
      agentDefinitions: { activeAgents: [], allAgents: [] },
    },
    readFileState: createFileStateCacheWithSizeLimit(100),
  } as unknown as ToolUseContext
})

afterEach(async () => {
  try {
    for (const spy of spies) spy.mockRestore()
    restoreEnv()
    await rm(dir, { recursive: true, force: true })
  } finally {
    releaseSharedMutationLock()
  }
})

async function createFile(name: string, content: string): Promise<string> {
  const path = join(dir, name)
  await writeFile(path, content)
  return path
}

let nextId = 0
/** Run the real Read tool and return the transcript messages it produces. */
async function read(
  file_path: string,
  range: { offset?: number; limit?: number } = {},
): Promise<Message[]> {
  const id = `toolu_read_${nextId++}`
  const input = { file_path, ...range }
  const { data } = await FileReadTool.call(input, context)
  return [
    createAssistantMessage({
      content: [{ type: 'tool_use', id, name: 'Read', input }] as never,
    }),
    createUserMessage({
      content: [FileReadTool.mapToolResultToToolResultBlockParam(data, id)],
      toolUseResult: data,
    }),
  ]
}

function compact(messages: Message[]) {
  return compactConversation(messages, context, cacheSafe(messages), true)
}

function partialCompact(
  messages: Message[],
  pivot: number,
  direction: 'from' | 'up_to',
) {
  return partialCompactConversation(
    messages,
    pivot,
    context,
    cacheSafe(messages),
    undefined,
    direction,
  )
}

function cacheSafe(messages: Message[]) {
  return {
    systemPrompt: [],
    userContext: {},
    systemContext: {},
    toolUseContext: context,
    forkContextMessages: messages,
  } as never
}

/** The real Edit gate: undefined when the edit would be allowed. */
async function editRejection(
  file_path: string,
  old_string: string,
): Promise<string | undefined> {
  const result = await FileEditTool.validateInput!(
    { file_path, old_string, new_string: 'changed', replace_all: false },
    context,
  )
  return result.result ? undefined : result.message
}

function restoredPaths(result: { attachments: Message[] }): string[] {
  return result.attachments.flatMap(message =>
    message.type === 'attachment' && message.attachment.type === 'file'
      ? [message.attachment.filename]
      : [],
  )
}

/** Move mtime forward so the change is visible regardless of clock resolution. */
async function modifyOnDisk(path: string, content: string): Promise<void> {
  await writeFile(path, content)
  const later = new Date(Date.now() + 5_000)
  await utimes(path, later, later)
}

const prompt = () => createUserMessage({ content: 'continue' })

/** Later turns, so earlier Reads are summarized instead of kept in the tail. */
const laterTurns = () =>
  Array.from({ length: 10 }, () => [
    createAssistantMessage({ content: 'done' }),
    prompt(),
  ]).flat()

describe('read state after full compaction', () => {
  test('a fully restored file can be edited without another Read', async () => {
    const path = await createFile('a.ts', 'const a = 1\n')
    const result = await compact([prompt(), ...(await read(path)), ...laterTurns()])

    expect(restoredPaths(result)).toEqual([path])
    expect(await editRejection(path, 'const a = 1')).toBeUndefined()
  })

  test('a restored file changed on disk afterwards is still rejected', async () => {
    const path = await createFile('a.ts', 'const a = 1\n')
    await compact([prompt(), ...(await read(path)), ...laterTurns()])
    await modifyOnDisk(path, 'const a = 1\nconst b = 2\n')

    expect(await editRejection(path, 'const a = 1')).toContain(MODIFIED)
  })

  test('a file too large to restore must be read again', async () => {
    const path = await createFile('big.ts', 'const big = 1\n'.repeat(4_000))
    context.readFileState.set(path, {
      content: 'const big = 1\n'.repeat(4_000),
      timestamp: Date.now(),
      offset: 1,
      limit: undefined,
    })
    const result = await compact([prompt()])

    expect(restoredPaths(result)).toEqual([])
    expect(await editRejection(path, 'const big = 1')).toContain(NOT_READ)
  })

  test('files beyond the restore limit must be read again', async () => {
    const paths: string[] = []
    const messages: Message[] = [prompt()]
    for (let i = 0; i < 6; i++) {
      const path = await createFile(`f${i}.ts`, `const f = ${i}\n`)
      // Distinct mtimes: restoration picks the most recent files.
      const mtime = new Date(Date.now() - (6 - i) * 60_000)
      await utimes(path, mtime, mtime)
      messages.push(...(await read(path)))
      paths.push(path)
    }
    const result = await compact([...messages, ...laterTurns()])

    expect(restoredPaths(result)).not.toContain(paths[0])
    expect(await editRejection(paths[0]!, 'const f = 0')).toContain(NOT_READ)
    for (let i = 1; i < 6; i++) {
      expect(await editRejection(paths[i]!, `const f = ${i}`)).toBeUndefined()
    }
  })

  test('files dropped by the token budget must be read again', async () => {
    // JSON escapes each control character to six bytes, so the attachments
    // exceed the total budget while each file fits the per-file read limit.
    const content = `${'\u0001'.repeat(10_000)}\n`
    const messages: Message[] = [prompt()]
    const paths: string[] = []
    for (let i = 0; i < 5; i++) {
      const path = await createFile(`q${i}.txt`, content)
      messages.push(...(await read(path)))
      paths.push(path)
    }
    const result = await compact([...messages, ...laterTurns()])
    const restored = restoredPaths(result)

    expect(restored.length).toBeGreaterThan(0)
    expect(restored.length).toBeLessThan(5)
    for (const path of paths) {
      expect(context.readFileState.has(path)).toBe(restored.includes(path))
    }
  })

  test('a file whose Read is in the kept tail stays editable', async () => {
    // Too large to re-attach, but its full Read result survives verbatim.
    const content = 'const big = 1\n'.repeat(2_500)
    const path = await createFile('tail.ts', content)
    const result = await compact([
      prompt(),
      ...laterTurns(),
      ...(await read(path)),
    ])

    expect(result.messagesToKeep?.length).toBeGreaterThan(0)
    expect(restoredPaths(result)).toEqual([])
    expect(context.readFileState.get(path)?.content).toBe(content)
  })

  test('a plan file restored in full can be edited', async () => {
    const path = await createFile('plan.md', '# Plan\n')
    spyOn(plans, 'getPlan').mockReturnValue('# Plan\n')
    await compact([prompt()])

    expect(await editRejection(path, '# Plan')).toBeUndefined()
  })
})

describe('read state after partial compaction', () => {
  test.each(['from', 'up_to'] as const)(
    'a file whose Read is kept stays editable and is not re-attached (%s)',
    async direction => {
      const path = await createFile('kept.ts', 'const kept = 1\n')
      const readMessages = await read(path)
      const messages =
        direction === 'from'
          ? [prompt(), ...readMessages, prompt()]
          : [prompt(), ...readMessages]
      const result = await partialCompact(
        messages,
        direction === 'from' ? 3 : 1,
        direction,
      )

      expect(restoredPaths(result)).toEqual([])
      expect(await editRejection(path, 'const kept = 1')).toBeUndefined()
      await modifyOnDisk(path, 'const kept = 1\nconst more = 2\n')
      expect(await editRejection(path, 'const kept = 1')).toContain(MODIFIED)
    },
  )

  test('a kept ranged, cleared or outdated Read does not count as seen', async () => {
    const ranged = await createFile('ranged.ts', 'const a = 1\nconst b = 2\n')
    const cleared = await createFile('cleared.ts', 'const c = 1\n')
    const outdated = await createFile('outdated.ts', 'const d = 1\n')
    const clearedMessages = await read(cleared)
    const clearedResult = clearedMessages[1]!.message!.content as {
      content: string
    }[]
    clearedResult[0]!.content = '[Old tool result content cleared]'
    const kept = [
      ...(await read(ranged, { offset: 1, limit: 1 })),
      ...clearedMessages,
      ...(await read(outdated)),
    ]
    // An edit in the summarized part moved the live state past the kept Read.
    await modifyOnDisk(outdated, 'const d = 2\n')
    await read(outdated)

    const result = await partialCompact([...kept, prompt()], kept.length, 'from')

    // None is trusted from the kept messages; each is restored in full instead.
    expect(restoredPaths(result).sort()).toEqual(
      [ranged, cleared, outdated].sort(),
    )
    expect(await editRejection(ranged, 'const b = 2')).toBeUndefined()
    expect(await editRejection(outdated, 'const d = 2')).toBeUndefined()
  })

  test('a kept ranged Read of a file too large to restore must be read again', async () => {
    const path = await createFile('big.ts', 'const big = 1\n'.repeat(4_000))
    const kept = await read(path, { offset: 1, limit: 10 })
    await partialCompact([...kept, prompt()], kept.length, 'from')

    expect(await editRejection(path, 'const big = 1')).toContain(NOT_READ)
  })
})

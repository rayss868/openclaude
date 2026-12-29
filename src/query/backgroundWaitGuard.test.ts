import { describe, expect, test } from 'bun:test'
import type { ToolUseBlock } from '@anthropic-ai/sdk/resources/index.mjs'
import { createTaskStateBase } from '../Task.js'
import type { LocalShellTaskState } from '../tasks/LocalShellTask/guards.js'
import type { TaskState } from '../tasks/types.js'
import {
  createBackgroundWaitGuardState,
  hasRunningBackgroundTasks,
  isMonitoringSleepCommand,
  updateBackgroundWaitGuard,
} from './backgroundWaitGuard.js'

function bashToolUse(command: string, id = 'tool-1'): ToolUseBlock {
  return {
    type: 'tool_use',
    id,
    name: 'Bash',
    input: { command },
  } as ToolUseBlock
}

function runningShellTask(command: string): TaskState {
  return {
    ...createTaskStateBase('task-1', 'local_bash', command),
    type: 'local_bash',
    command,
    status: 'running',
    completionStatusSentInAttachment: false,
    shellCommand: null,
    isBackgrounded: true,
    lastReportedTotalLines: 0,
  } as LocalShellTaskState
}

function completedShellTask(command: string): TaskState {
  return {
    ...createTaskStateBase('task-1', 'local_bash', command),
    type: 'local_bash',
    command,
    status: 'completed',
    completionStatusSentInAttachment: false,
    shellCommand: null,
    isBackgrounded: true,
    lastReportedTotalLines: 0,
  } as LocalShellTaskState
}

describe('isMonitoringSleepCommand', () => {
  test('detects leading sleep followed by a check', () => {
    expect(isMonitoringSleepCommand('sleep 480; tail -2 log.txt')).toBe(true)
    expect(isMonitoringSleepCommand('sleep 5 && check')).toBe(true)
    expect(isMonitoringSleepCommand('sleep 2')).toBe(true)
  })

  test('detects PowerShell Start-Sleep', () => {
    expect(isMonitoringSleepCommand('Start-Sleep -Seconds 480; Get-Content log')).toBe(true)
    expect(isMonitoringSleepCommand('start-sleep 10')).toBe(true)
  })

  test('ignores short pacing sleeps and non-waiting commands', () => {
    expect(isMonitoringSleepCommand('sleep 0.5')).toBe(false)
    expect(isMonitoringSleepCommand('sleep 1')).toBe(false)
    expect(isMonitoringSleepCommand('echo sleep 480')).toBe(false)
    expect(isMonitoringSleepCommand('tail -2 log.txt')).toBe(false)
  })
})

describe('hasRunningBackgroundTasks', () => {
  test('returns true only while a background task is running or pending', () => {
    expect(hasRunningBackgroundTasks(undefined)).toBe(false)
    expect(hasRunningBackgroundTasks({})).toBe(false)
    expect(
      hasRunningBackgroundTasks({ t1: runningShellTask('nslookup ...') }),
    ).toBe(true)
    expect(
      hasRunningBackgroundTasks({ t1: completedShellTask('nslookup ...') }),
    ).toBe(false)
  })
})

describe('updateBackgroundWaitGuard', () => {
  test('trips when a monitoring sleep runs while background tasks are running', () => {
    const state = createBackgroundWaitGuardState()
    const decision = updateBackgroundWaitGuard({
      state,
      toolUseBlocks: [bashToolUse('sleep 480; tail -2 out.log')],
      tasks: { t1: runningShellTask('nslookup ...') },
    })
    expect(decision.tripped).toBe(true)
    if (decision.tripped) {
      expect(decision.kind).toBe('background_task_running')
      expect(decision.message).toContain('sleep 480')
    }
  })

  test('trips on the second identical monitoring command even without running tasks', () => {
    const state = createBackgroundWaitGuardState()
    const first = updateBackgroundWaitGuard({
      state,
      toolUseBlocks: [bashToolUse('sleep 480; tail -2 out.log')],
      tasks: {},
    })
    expect(first.tripped).toBe(false)
    const second = updateBackgroundWaitGuard({
      state,
      toolUseBlocks: [bashToolUse('sleep 480; tail -2 out.log', 'tool-2')],
      tasks: {},
    })
    expect(second.tripped).toBe(true)
    if (second.tripped) {
      expect(second.kind).toBe('repeated_monitoring_command')
    }
  })

  test('does not trip on ordinary shell commands', () => {
    const state = createBackgroundWaitGuardState()
    const decision = updateBackgroundWaitGuard({
      state,
      toolUseBlocks: [bashToolUse('wc -l hosts.txt')],
      tasks: { t1: runningShellTask('nslookup ...') },
    })
    expect(decision.tripped).toBe(false)
  })

  test('does not trip on a first monitoring command with no running tasks', () => {
    const state = createBackgroundWaitGuardState()
    const decision = updateBackgroundWaitGuard({
      state,
      toolUseBlocks: [bashToolUse('sleep 480; tail -2 out.log')],
      tasks: {},
    })
    expect(decision.tripped).toBe(false)
  })

  test('ignores non-shell tools', () => {
    const state = createBackgroundWaitGuardState()
    const block = {
      type: 'tool_use',
      id: 'tool-1',
      name: 'Read',
      input: { file_path: '/tmp/x', command: 'sleep 480' },
    } as unknown as ToolUseBlock
    const decision = updateBackgroundWaitGuard({
      state,
      toolUseBlocks: [block],
      tasks: { t1: runningShellTask('nslookup ...') },
    })
    expect(decision.tripped).toBe(false)
  })
})

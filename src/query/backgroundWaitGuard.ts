import type { ToolUseBlock } from '@anthropic-ai/sdk/resources/index.mjs'

import type { TaskState } from '../tasks/types.js'
import { isBackgroundTask } from '../tasks/types.js'

// A monitoring shell command is a foreground `sleep N` command (optionally
// followed by tailing/checking work). These are the "wait for the background
// job" pattern: they block the turn for N seconds and produce no new
// information the model could act on. Re-running them while the very tasks
// they wait for are still running is the monitoring spam loop this guard
// stops: nudge -> sleep 480; tail -> still running -> nudge -> ...
// Covers bash/sh (`sleep 480; tail -2 ...`) and PowerShell (`Start-Sleep
// -Seconds 480; ...`) first subcommands. Sub-2-second sleeps are pacing
// (rate limiting), not waiting polls — mirrors detectBlockedSleepPattern.
const MONITORING_SLEEP_COMMAND =
  /^\s*(?:sleep\s+(\d+(?:\.\d+)?)|start-sleep\s+(?:-seconds\s+)?(\d+(?:\.\d+)?))\s*(?:[;&|]|$)/i

export type BackgroundWaitGuardState = {
  // Normalized monitoring commands already executed during this query.
  seenMonitoringCommands: Map<string, number>
}

export type BackgroundWaitGuardDecision =
  | { tripped: false }
  | {
      tripped: true
      kind: 'background_task_running' | 'repeated_monitoring_command'
      command?: string
      message: string
    }

export function createBackgroundWaitGuardState(): BackgroundWaitGuardState {
  return { seenMonitoringCommands: new Map() }
}

/**
 * True when the command is a foreground monitoring sleep (`sleep 480; tail
 * ...`, `sleep 5 && check ...`). Pure sleeps and sleeps that lead a longer
 * wait-and-check chain both count — the wait itself is the problem, not the
 * trailing command.
 */
export function isMonitoringSleepCommand(command: string): boolean {
  const match = MONITORING_SLEEP_COMMAND.exec(command)
  if (!match) return false
  const seconds = parseFloat(match[1] ?? match[2] ?? '0')
  return seconds >= 2
}

/**
 * Returns true while at least one background shell/agent task is still
 * running or pending. When this is the case the model does not need a nudge:
 * finishing each task enqueues a "Background command completed" notification
 * that wakes the query loop on its own.
 */
export function hasRunningBackgroundTasks(
  tasks: Record<string, TaskState> | undefined,
): boolean {
  if (!tasks) return false
  return Object.values(tasks).some(task => isBackgroundTask(task))
}

function normalizeMonitoringCommand(command: string): string {
  return command.trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * Records a monitoring sleep command that just executed and returns how many
 * times that exact command has run during this query (1 on first run).
 */
export function recordMonitoringCommand(
  state: BackgroundWaitGuardState,
  command: string,
): number {
  const key = normalizeMonitoringCommand(command)
  const next = (state.seenMonitoringCommands.get(key) ?? 0) + 1
  state.seenMonitoringCommands.set(key, next)
  return next
}

/**
 * Decide whether the model's latest shell tool call means it is stuck
 * waiting on background work instead of making progress.
 *
 * Two independent signals, either of which ends the turn:
 * 1. A monitoring sleep command runs while the background tasks it is
 *    waiting for are still running (first occurrence included — one
 *    sleep+tail poll is already one poll too many when the notification
 *    would wake the model by itself).
 * 2. The same monitoring command has already executed before during this
 *    query, regardless of current task state (covers tasks whose state
 *    already flipped but whose completion notification has not been
 *    processed yet).
 */
export function updateBackgroundWaitGuard(params: {
  state: BackgroundWaitGuardState
  toolUseBlocks: ToolUseBlock[]
  tasks: Record<string, TaskState> | undefined
}): BackgroundWaitGuardDecision {
  const monitoringCommands = params.toolUseBlocks
    .filter(block => block.name === 'Bash' || block.name === 'PowerShell')
    .map(block => (block.input as { command?: unknown } | null)?.command)
    .filter((command): command is string => typeof command === 'string')
    .filter(command => isMonitoringSleepCommand(command))

  if (monitoringCommands.length === 0) {
    return { tripped: false }
  }

  const backgroundRunning = hasRunningBackgroundTasks(params.tasks)

  for (const command of monitoringCommands) {
    const runCount = recordMonitoringCommand(params.state, command)
    if (runCount > 1 || backgroundRunning) {
      return {
        tripped: true,
        kind: runCount > 1 ? 'repeated_monitoring_command' : 'background_task_running',
        command,
        message: createTripMessage(command, backgroundRunning),
      }
    }
  }

  return { tripped: false }
}

function createTripMessage(command: string, backgroundRunning: boolean): string {
  const reason = backgroundRunning
    ? 'Background tasks are still running.'
    : 'This monitoring command already ran during this query.'
  return [
    'Stopped: the model is polling background work instead of waiting.',
    '',
    `\`${command}\` is a monitoring sleep command. ${reason} The task completion notification will wake this query automatically. No action is needed until then — do not re-run sleep/tail polling loops.`,
  ].join('\n')
}

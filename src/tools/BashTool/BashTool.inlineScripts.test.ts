import { expect, test } from 'bun:test'

import { getEmptyToolPermissionContext } from '../../Tool.js'
import { BashTool } from './BashTool.js'

async function run(command: string): Promise<string> {
  const toolPermissionContext = getEmptyToolPermissionContext()
  const { data } = await BashTool.call(
    { command, description: 'r' } as never,
    {
      abortController: new AbortController(),
      options: { isNonInteractiveSession: false },
      getAppState: () => ({ toolPermissionContext }) as never,
      setAppState: () => undefined,
      setToolJSX: undefined,
      toolUseId: 'test-inline-scripts',
    } as never,
  )
  return data.stdout.trim()
}

// The command that runs must be the command that was reviewed: inline scripts
// with `!`, backticks or more than 300 characters used to replace everything
// around them.
const cases: [name: string, command: string, expected: string][] = [
  [
    'keeps commands chained around a script with !',
    `echo before && node -e 'console.log(!!1, 1 !== 2)' && echo after`,
    'before\ntrue true\nafter',
  ],
  [
    'keeps the pipe into a script and the pipe out of it',
    `echo hi | node -e 'console.log(require("fs").readFileSync(0, "utf8").trim() + "!")' | tr h H`,
    'Hi!',
  ],
  [
    'keeps template literals in single quotes',
    "echo before; node -e 'console.log(`${1 + 1}`)'; echo after",
    'before\n2\nafter',
  ],
  [
    'keeps shell expansion in double quotes',
    `NAME=world; node -e "console.log('hello $NAME!')"`,
    'hello world!',
  ],
  [
    'keeps commands chained around a script longer than 300 characters',
    `echo before && node -e '${'var x = 1; '.repeat(40)}console.log(x)' && echo after`,
    'before\n1\nafter',
  ],
]

for (const [name, command, expected] of cases) {
  test(name, async () => {
    expect(await run(command)).toBe(expected)
  }, 30_000)
}

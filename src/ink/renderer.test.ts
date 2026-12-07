import { expect, test } from 'bun:test'
import React from 'react'
import { LegacyRoot } from 'react-reconciler/constants.js'

import ScrollBox from './components/ScrollBox.tsx'
import { createNode } from './dom.ts'
import { emptyFrame, type Frame } from './frame.ts'
import { Box, Text } from '../ink.ts'
import reconciler from './reconciler.ts'
import createRenderer, { classifyHighWriteRatioReason } from './renderer.ts'
import {
  CharPool,
  charInCellAt,
  createScreen,
  HyperlinkPool,
  StylePool,
} from './screen.ts'

const stylePool = new StylePool()
const charPool = new CharPool()
const hyperlinkPool = new HyperlinkPool()

function createFrame({
  screenWidth,
  screenHeight,
  viewportWidth = screenWidth,
  viewportHeight = screenHeight,
}: {
  screenWidth: number
  screenHeight: number
  viewportWidth?: number
  viewportHeight?: number
}): Frame {
  return {
    screen: createScreen(
      screenWidth,
      screenHeight,
      stylePool,
      charPool,
      hyperlinkPool,
    ),
    viewport: {
      width: viewportWidth,
      height: viewportHeight,
    },
    cursor: { x: 0, y: 0, visible: true },
  }
}

test('high-write classifier identifies initial empty frame as first render', () => {
  const frontFrame = emptyFrame(24, 80, stylePool, charPool, hyperlinkPool)

  expect(
    classifyHighWriteRatioReason(
      {
        frontFrame,
        backFrame: frontFrame,
        isTTY: true,
        terminalWidth: 80,
        terminalRows: 24,
        altScreen: false,
        prevFrameContaminated: false,
      },
      false,
    ),
  ).toBe('first-render')
})

test('high-write classifier reports debug full redraw when a contaminated empty frame forces repaint', () => {
  const frontFrame = emptyFrame(24, 80, stylePool, charPool, hyperlinkPool)

  expect(
    classifyHighWriteRatioReason(
      {
        frontFrame,
        backFrame: frontFrame,
        isTTY: true,
        terminalWidth: 80,
        terminalRows: 24,
        altScreen: false,
        prevFrameContaminated: true,
      },
      false,
    ),
  ).toBe('debug-full-redraw')
})

function dumpScreenLines(frame: Frame): string[] {
  const out: string[] = []
  for (let y = 0; y < frame.screen.height; y++) {
    let line = ''
    for (let x = 0; x < frame.screen.width; x++) {
      line += charInCellAt(frame.screen, x, y) ?? ' '
    }
    out.push(line.trimEnd())
  }
  return out
}

test('ScrollBox disables blit+shift fast path on middle insertion and child removal', () => {
  const root = createNode('ink-root')
  const container = reconciler.createContainer(
    root,
    LegacyRoot,
    null,
    false,
    null,
    'test',
    () => {},
    null,
  )
  const render = createRenderer(root, stylePool)

  const Row = React.memo(({ t }: { t: string }) =>
    React.createElement(
      Box,
      { flexShrink: 0 },
      React.createElement(Text, null, t),
    ),
  )

  function App({ items }: { items: Array<{ k: string; t: string }> }) {
    return React.createElement(
      Box,
      { width: 40, height: 10, flexDirection: 'column' },
      React.createElement(
        ScrollBox,
        { height: 10, flexDirection: 'column', stickyScroll: true },
        items.map(item => React.createElement(Row, { key: item.k, t: item.t })),
      ),
    )
  }

  const items1 = Array.from({ length: 12 }, (_, i) => ({
    k: `L${i + 1}`,
    t: `Line ${i + 1}`,
  }))
  reconciler.updateContainerSync(
    React.createElement(App, { items: items1 }),
    container,
    null,
    () => {},
  )
  reconciler.flushSyncWork()
  root.yogaNode!.calculateLayout(40, 10)
  let front = createFrame({ screenWidth: 40, screenHeight: 10 })
  front = render({
    frontFrame: front,
    backFrame: createFrame({ screenWidth: 40, screenHeight: 10 }),
    isTTY: true,
    terminalWidth: 40,
    terminalRows: 10,
    altScreen: true,
    prevFrameContaminated: false,
  })

  // Middle insertion before Line 11: must fall back to full path (scrollHint === null)
  const items2 = [
    ...items1.slice(0, 10),
    { k: 'IA', t: 'Inserted A' },
    { k: 'IB', t: 'Inserted B' },
    ...items1.slice(10),
  ]
  reconciler.updateContainerSync(
    React.createElement(App, { items: items2 }),
    container,
    null,
    () => {},
  )
  reconciler.flushSyncWork()
  root.yogaNode!.calculateLayout(40, 10)
  front = render({
    frontFrame: front,
    backFrame: createFrame({ screenWidth: 40, screenHeight: 10 }),
    isTTY: true,
    terminalWidth: 40,
    terminalRows: 10,
    altScreen: true,
    prevFrameContaminated: false,
  })
  expect(front.scrollHint).toBeNull()
  const lines2 = dumpScreenLines(front)
  expect(lines2.filter(l => l === 'Inserted A')).toHaveLength(1)
  expect(lines2.filter(l => l === 'Line 11')).toHaveLength(1)

  // Pure bottom append: fast path (scrollHint) remains active
  const items3 = [...items2, { k: 'L13', t: 'Line 13' }]
  reconciler.updateContainerSync(
    React.createElement(App, { items: items3 }),
    container,
    null,
    () => {},
  )
  reconciler.flushSyncWork()
  root.yogaNode!.calculateLayout(40, 10)
  front = render({
    frontFrame: front,
    backFrame: createFrame({ screenWidth: 40, screenHeight: 10 }),
    isTTY: true,
    terminalWidth: 40,
    terminalRows: 10,
    altScreen: true,
    prevFrameContaminated: false,
  })
  expect(front.scrollHint?.delta).toBe(1)
  expect(dumpScreenLines(front).filter(l => l === 'Line 13')).toHaveLength(1)
})

test('high-write classifier does not treat steady alt-screen viewport offset as resize', () => {
  const frontFrame = createFrame({
    screenWidth: 120,
    screenHeight: 24,
    viewportWidth: 120,
    viewportHeight: 25,
  })

  expect(
    classifyHighWriteRatioReason(
      {
        frontFrame,
        backFrame: frontFrame,
        isTTY: true,
        terminalWidth: 120,
        terminalRows: 24,
        altScreen: true,
        prevFrameContaminated: true,
      },
      false,
    ),
  ).toBe('remount')
})

test('high-write classifier keeps real resize reason ahead of contamination', () => {
  const frontFrame = createFrame({
    screenWidth: 120,
    screenHeight: 24,
    viewportWidth: 120,
    viewportHeight: 24,
  })

  expect(
    classifyHighWriteRatioReason(
      {
        frontFrame,
        backFrame: frontFrame,
        isTTY: true,
        terminalWidth: 120,
        terminalRows: 24,
        altScreen: true,
        prevFrameContaminated: true,
      },
      false,
    ),
  ).toBe('resize')
})

test('high-write classifier reports absolute removals as remount redraws', () => {
  const frontFrame = createFrame({
    screenWidth: 80,
    screenHeight: 24,
    viewportWidth: 80,
    viewportHeight: 24,
  })

  expect(
    classifyHighWriteRatioReason(
      {
        frontFrame,
        backFrame: frontFrame,
        isTTY: true,
        terminalWidth: 80,
        terminalRows: 24,
        altScreen: false,
        prevFrameContaminated: false,
      },
      true,
    ),
  ).toBe('remount')
})

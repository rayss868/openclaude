export type SpinnerPattern = {
  name: string
  frames: string[]
  interval: number
}

export const SPINNER_PATTERNS: SpinnerPattern[] = [
  // 1. Star / Bloom (Classic Claude bloom & starburst)
  {
    name: 'starBloom',
    frames: ['·', '✢', '✦', '✶', '✻', '✧', '✻', '✶', '✦', '✢'],
    interval: 100,
  },
  {
    name: 'star',
    frames: ['✶', '✸', '✹', '✺', '✹', '✷'],
    interval: 80,
  },
  // 2. Dots & Braille (Modern CLI & smooth orbital)
  {
    name: 'dots',
    frames: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'],
    interval: 80,
  },
  {
    name: 'dots2',
    frames: ['⣾', '⣽', '⣻', '⢿', '⡿', '⣟', '⣯', '⣷'],
    interval: 80,
  },
  {
    name: 'dots3',
    frames: ['⠋', '⠙', '⠚', '⠞', '⠖', '⠦', '⠴', '⠲', '⠳', '⠓'],
    interval: 80,
  },
  {
    name: 'dots4',
    frames: ['⠄', '⠆', '⠇', '⠋', '⠙', '⠸', '⠰', '⠠', '⠰', '⠸', '⠙', '⠋', '⠇', '⠆'],
    interval: 80,
  },
  {
    name: 'dots9',
    frames: ['⢹', '⢺', '⢼', '⣸', '⣇', '⡧', '⡗', '⡏'],
    interval: 80,
  },
  {
    name: 'dots11',
    frames: ['⠁', '⠂', '⠄', '⡀', '⢀', '⠠', '⠐', '⠈'],
    interval: 90,
  },
  {
    name: 'dots13',
    frames: ['⣼', '⣹', '⢻', '⠿', '⡟', '⣏', '⣧', '⣶'],
    interval: 80,
  },
  // 3. Frequency & Equalizer
  {
    name: 'growVertical',
    frames: [' ', '▃', '▄', '▅', '▆', '▇', '▆', '▅', '▄', '▃'],
    interval: 90,
  },
  {
    name: 'growHorizontal',
    frames: ['▏', '▎', '▍', '▌', '▋', '▊', '▉', '▊', '▋', '▌', '▍', '▎'],
    interval: 90,
  },
  // 4. Geometry & Radar
  {
    name: 'arc',
    frames: ['◜', '◠', '◝', '◞', '◡', '◟'],
    interval: 90,
  },
  {
    name: 'circleHalves',
    frames: ['◐', '◓', '◑', '◒'],
    interval: 80,
  },
  {
    name: 'circleQuarters',
    frames: ['◴', '◷', '◶', '◵'],
    interval: 100,
  },
  {
    name: 'squareCorners',
    frames: ['◰', '◳', '◲', '◱'],
    interval: 140,
  },
  {
    name: 'triangle',
    frames: ['◢', '◣', '◤', '◥'],
    interval: 80,
  },
  {
    name: 'boxBounce',
    frames: ['▖', '▘', '▝', '▗'],
    interval: 100,
  },
  {
    name: 'boxBounce2',
    frames: ['▌', '▀', '▐', '▄'],
    interval: 90,
  },
  // 5. Pulses & Circles
  {
    name: 'dotPulse',
    frames: ['·', '∘', '○', '◎', '◉', '●', '◉', '◎', '○', '∘'],
    interval: 90,
  },
  {
    name: 'toggle7',
    frames: ['⦾', '⦿'],
    interval: 120,
  },
  {
    name: 'toggle8',
    frames: ['◍', '◌'],
    interval: 120,
  },
  {
    name: 'toggle9',
    frames: ['◉', '◎'],
    interval: 120,
  },
  // 6. Retro & Cyber
  {
    name: 'noise',
    frames: ['▓', '▒', '░', '▒'],
    interval: 90,
  },
  {
    name: 'toggle4',
    frames: ['■', '□', '▪', '▫'],
    interval: 100,
  },
  {
    name: 'arrow',
    frames: ['←', '↖', '↑', '↗', '→', '↘', '↓', '↙'],
    interval: 90,
  },
  {
    name: 'pipe',
    frames: ['┤', '┘', '┴', '└', '├', '┌', '┬', '┐'],
    interval: 90,
  },
  {
    name: 'line',
    frames: ['-', '\\', '|', '/'],
    interval: 100,
  },
  {
    name: 'layer',
    frames: ['-', '=', '≡', '='],
    interval: 120,
  },
  {
    name: 'hamburger',
    frames: ['☱', '☲', '☴', '☲'],
    interval: 100,
  },
  {
    name: 'balloon2',
    frames: ['.', 'o', 'O', '°', 'O', 'o'],
    interval: 100,
  },
]

export function getRandomSpinnerPattern(): SpinnerPattern {
  const index = Math.floor(Math.random() * SPINNER_PATTERNS.length)
  return SPINNER_PATTERNS[index]!
}

export function getSpinnerPatternByName(name: string): SpinnerPattern | undefined {
  return SPINNER_PATTERNS.find(p => p.name === name)
}

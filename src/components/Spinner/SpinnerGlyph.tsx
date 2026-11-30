import * as React from 'react';
import { useRef, useState } from 'react';
import { Box, Text, useTheme } from '../../ink.js';
import { getTheme, type Theme } from '../../utils/theme.js';
import { interpolateColor, parseRGB, toRGBColor } from './utils.js';
import { getRandomSpinnerPattern, SPINNER_PATTERNS, type SpinnerPattern } from './patterns.js';

const REDUCED_MOTION_DOT = '●';
const REDUCED_MOTION_CYCLE_MS = 2000; // 2-second cycle: 1s visible, 1s dim
const ERROR_RED = {
  r: 171,
  g: 43,
  b: 63
};

type Props = {
  frame: number;
  messageColor: keyof Theme;
  stalledIntensity?: number;
  reducedMotion?: boolean;
  time?: number;
  pattern?: SpinnerPattern;
  message?: string;
};

export function SpinnerGlyph({
  frame,
  messageColor,
  stalledIntensity = 0,
  reducedMotion = false,
  time = 0,
  pattern: patternProp,
  message,
}: Props): React.ReactNode {
  const [localPattern, setLocalPattern] = useState(() => getRandomSpinnerPattern());
  const lastMessageRef = useRef(message);

  if (message !== undefined && message !== lastMessageRef.current) {
    lastMessageRef.current = message;
    let next = getRandomSpinnerPattern();
    while (SPINNER_PATTERNS.length > 1 && next.name === localPattern.name) {
      next = getRandomSpinnerPattern();
    }
    setLocalPattern(next);
  }

  const pattern = patternProp ?? localPattern;
  const [themeName] = useTheme();
  const theme = getTheme(themeName);

  if (reducedMotion) {
    const isDim = Math.floor(time / (REDUCED_MOTION_CYCLE_MS / 2)) % 2 === 1;
    return (
      <Box flexWrap="wrap" height={1} width={2}>
        <Text color={messageColor} dimColor={isDim}>
          {REDUCED_MOTION_DOT}
        </Text>
      </Box>
    );
  }

  const interval = pattern.interval || 100;
  const frameIndex = time > 0
    ? Math.floor(time / interval) % pattern.frames.length
    : frame % pattern.frames.length;
  const spinnerChar = pattern.frames[frameIndex] ?? '●';

  if (stalledIntensity > 0) {
    const baseColorStr = theme[messageColor];
    const baseRGB = baseColorStr ? parseRGB(baseColorStr) : null;
    if (baseRGB) {
      const interpolated = interpolateColor(baseRGB, ERROR_RED, stalledIntensity);
      return (
        <Box flexWrap="wrap" height={1} width={2}>
          <Text color={toRGBColor(interpolated)}>{spinnerChar}</Text>
        </Box>
      );
    }
    const color = stalledIntensity > 0.5 ? 'error' : messageColor;
    return (
      <Box flexWrap="wrap" height={1} width={2}>
        <Text color={color}>{spinnerChar}</Text>
      </Box>
    );
  }

  return (
    <Box flexWrap="wrap" height={1} width={2}>
      <Text color={messageColor}>{spinnerChar}</Text>
    </Box>
  );
}

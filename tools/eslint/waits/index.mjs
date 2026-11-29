import { answersInfrastructure } from './answers-infrastructure.mjs';
import { noBareCanvas } from './no-bare-canvas.mjs';
import { noDisable } from './no-disable.mjs';
import { noFixedWait } from './no-fixed-wait.mjs';
import { noPollingLoop } from './no-polling-loop.mjs';
import { noRealTimer } from './no-real-timer.mjs';
import { noSkippedTest } from './no-skipped-test.mjs';
import { noSleep } from './no-sleep.mjs';
import { noTimeoutLiteral } from './no-timeout-literal.mjs';

export const waits = {
  rules: {
    'answers-infrastructure': answersInfrastructure,
    'no-bare-canvas': noBareCanvas,
    'no-disable': noDisable,
    'no-fixed-wait': noFixedWait,
    'no-polling-loop': noPollingLoop,
    'no-real-timer': noRealTimer,
    'no-skipped-test': noSkippedTest,
    'no-sleep': noSleep,
    'no-timeout-literal': noTimeoutLiteral,
  },
};

const SCRIPTS = ['.claude/skills/*/scripts/**/*.mjs'];
const TIMEOUTS = '.claude/skills/my-home-environments/scripts/timeouts.mjs';

const TESTS = [
  'apps/**/*.test.{ts,tsx}',
  'packages/shared/**/*.test.{ts,tsx}',
  'apps/web/src/test/**/*.{ts,tsx}',
];
const VITEST_CONFIGS = ['**/vitest.config.ts', 'apps/web/vite.config.ts'];

const block = (files, ignores, rules) => ({
  files,
  ignores,
  plugins: { waits },
  rules: Object.fromEntries(rules.map((rule) => [`waits/${rule}`, 'error'])),
});

export const WAITS_BLOCKS = [
  block(
    SCRIPTS,
    [],
    [
      'answers-infrastructure',
      'no-bare-canvas',
      'no-disable',
      'no-fixed-wait',
      'no-polling-loop',
      'no-sleep',
    ],
  ),
  block(SCRIPTS, [TIMEOUTS], ['no-timeout-literal']),
  block(TESTS, [], ['no-disable', 'no-real-timer', 'no-skipped-test']),
  block(VITEST_CONFIGS, [], ['no-disable', 'no-skipped-test']),
];

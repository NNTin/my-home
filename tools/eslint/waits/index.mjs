import { answersInfrastructure } from './answers-infrastructure.mjs';
import { noBareCanvas } from './no-bare-canvas.mjs';
import { noDisable } from './no-disable.mjs';
import { noFixedWait } from './no-fixed-wait.mjs';
import { noPollingLoop } from './no-polling-loop.mjs';
import { noSleep } from './no-sleep.mjs';
import { noTimeoutLiteral } from './no-timeout-literal.mjs';

export const waits = {
  rules: {
    'answers-infrastructure': answersInfrastructure,
    'no-bare-canvas': noBareCanvas,
    'no-disable': noDisable,
    'no-fixed-wait': noFixedWait,
    'no-polling-loop': noPollingLoop,
    'no-sleep': noSleep,
    'no-timeout-literal': noTimeoutLiteral,
  },
};

const SCRIPTS = ['.claude/skills/*/scripts/**/*.mjs'];
const TIMEOUTS = '.claude/skills/my-home-environments/scripts/timeouts.mjs';

const block = (ignores, rules) => ({
  files: SCRIPTS,
  ignores,
  plugins: { waits },
  rules: Object.fromEntries(rules.map((rule) => [`waits/${rule}`, 'error'])),
});

export const WAITS_BLOCKS = [
  block(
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
  block([TIMEOUTS], ['no-timeout-literal']),
];

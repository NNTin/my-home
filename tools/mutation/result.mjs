import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const USAGE = `result.mjs

The one result of a CI run's mutation jobs (the job \`mutation-result\` of .github/workflows/ci.yml), from the results
of the jobs before it, in the environment:
  EVENT     the event of the run (pull_request, push, merge_group, …)
  SCOPE     light for a pull request below the top of its stack (ci.yml's job changes), full otherwise
  PLAN      the result of the job mutation-plan      TARGETS  its output: the JSON list of the targets it planned
  MUTATION  the result of the mutation (<target>) jobs together
Prints the verdict, and appends it to GITHUB_STEP_SUMMARY when set. Exit 0 when every planned target passed, or
when nothing was planned (no pull request, a pull request below the top of its stack, or one that changes no
target: said so, never as "passed"); 1 when a target failed, was cancelled or did not finish, when the plan did,
or when its list cannot be read.`;

const named = (targets) => targets.map((target) => `\`${target}\``).join(', ');

function plannedOf(text) {
  if (text === '') return [];
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(list)) return undefined;
  const targets = list.map((entry) => entry?.target);
  return targets.every((target) => typeof target === 'string' && target) ? targets : undefined;
}

export function result({ event = '', scope = '', plan = '', targets = '', mutation = '' }) {
  const verdict = (passed, text, detail) => ({ passed, text, detail });
  if (plan === 'skipped') {
    if (event !== 'pull_request')
      return verdict(
        true,
        'nothing planned',
        `A run on ${event || 'no event'} plans no target: a pull request runs the targets it changes, the nightly all of them.`,
      );
    if (scope === 'light')
      return verdict(
        true,
        'nothing planned',
        'A pull request below the top of its stack plans no target: the top pull request runs them over the whole stack.',
      );
    return verdict(
      false,
      'FAILED, the plan did not run',
      'The job mutation-plan was skipped on a pull request that runs every check: nothing says which targets it changes.',
    );
  }
  if (plan !== 'success')
    return verdict(
      false,
      `FAILED, the plan ${plan === 'cancelled' ? 'was cancelled' : 'failed'}`,
      `mutation-plan: ${plan || 'none'}. Nothing says which targets this pull request changes.`,
    );
  const planned = plannedOf(targets);
  if (!planned)
    return verdict(
      false,
      'FAILED, the plan cannot be read',
      `mutation-plan's targets are no list of targets: ${targets.slice(0, 200)}`,
    );
  if (!planned.length)
    return verdict(true, 'nothing planned', 'This pull request changes no mutation target.');
  if (mutation === 'success')
    return verdict(true, 'passed', `Every planned target reached its floor: ${named(planned)}.`);
  const why =
    mutation === 'failure'
      ? 'a target failed'
      : mutation === 'cancelled'
        ? 'a target was cancelled'
        : 'the targets did not run to their end';
  return verdict(
    false,
    `FAILED, ${why}`,
    `mutation: ${mutation || 'none'}, of ${named(planned)}. See the job mutation (<target>) that is not green and its summary.`,
  );
}

export function main(args, env, out) {
  if (args[0] === '--help') {
    out(USAGE);
    return 0;
  }
  if (args.length) {
    out(USAGE);
    return 2;
  }
  const verdict = result({
    event: env.EVENT,
    scope: env.SCOPE,
    plan: env.PLAN,
    targets: env.TARGETS,
    mutation: env.MUTATION,
  });
  const summary = `### Mutation: ${verdict.text}\n\n${verdict.detail}\n`;
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  out(summary);
  if (!verdict.passed) out(`::error::mutation: ${verdict.text}`);
  return verdict.passed ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2), process.env, (line) => console.log(line));

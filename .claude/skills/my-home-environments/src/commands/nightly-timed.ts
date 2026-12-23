import { existsSync } from 'node:fs';
import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { all, last, parseOptions } from '../args';
import { jsonOf } from '../client/json';
import {
  failedLane,
  judge,
  NightlyBudgets,
  NightRecord,
  timedOf,
  verdictTable,
} from '../checks/nightly';
import { CheckError, type Command, UsageError } from '../exit';
import { SCRIPTS } from './screenshot';

const USAGE = `nightly-timed.sh --log FILE... [--history DIR] [--record FILE] [--commit SHA] [--lane NAME --out FILE]

The timed budgets of the nightly checks. Reads the "timed" lines a check printed (each a median of its samples)
and judges each by scripts/nightly-budgets.json: an absolute one (not bound to the GPU) must stay within its
milliseconds; a relative one (bound to the GPU) is divided by the reference scene timed in the same log (each
shard of the perf check times its own, on its own runner), and must stay within the tolerance times its median over the last green nights, the records in --history
DIR (*.json). Before the budgets' recordNights green nights are there, a relative value is only recorded. A
timed value in neither list fails. --record FILE writes this night's relative values for the nights after.
--lane NAME --out FILE writes, when a value failed, the lane of the night's summary (night.sh summary) with the
failed values as its parts, so that one in burn-in (scripts/night-burn-in.json) is reported and fails no night.
Prints the table, and appends it to GITHUB_STEP_SUMMARY when set. Exit 0 when nothing failed, 5 when a value
is beyond its budget, 1 on an error, 2 on usage errors.`;

async function history(dir: string | undefined): Promise<NightRecord[]> {
  if (!dir || !existsSync(dir)) return [];
  const files: string[] = [];
  const walk = async (at: string) => {
    for (const entry of await readdir(at, { withFileTypes: true })) {
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith('.json')) files.push(full);
    }
  };
  await walk(dir);
  const records = await Promise.all(
    files.map(async (file) => jsonOf(NightRecord, await readFile(file, 'utf8'))),
  );
  return records.filter((record): record is NightRecord => record !== null);
}

export function nightlyTimed(scripts = SCRIPTS, env = process.env): Command {
  return {
    name: 'nightly-timed.sh',
    usage: USAGE,
    async main(args, io) {
      const options = parseOptions(args, {
        log: 'value',
        history: 'value',
        record: 'value',
        commit: 'value',
        lane: 'value',
        out: 'value',
      });
      if (options.positionals.length)
        throw new UsageError(`unexpected '${options.positionals[0]}'`);
      const logs = all(options, 'log');
      if (!logs.length) throw new UsageError('at least one --log FILE');
      const lane = last(options, 'lane');
      const out = last(options, 'out');
      if (Boolean(lane) !== Boolean(out)) throw new UsageError('--lane and --out go together');
      const budgets = jsonOf(
        NightlyBudgets,
        await readFile(path.join(scripts, 'nightly-budgets.json'), 'utf8'),
      );
      if (!budgets) throw new CheckError('scripts/nightly-budgets.json is not a budgets file');
      const nights = await history(last(options, 'history'));
      const judged = (await Promise.all(logs.map((log) => readFile(log, 'utf8')))).map((text) =>
        judge(timedOf(text), budgets, nights),
      );
      const verdicts = judged.flatMap((one) => one.verdicts);
      const relative = Object.assign({}, ...judged.map((one) => one.relative)) as Record<
        string,
        number
      >;
      const reference = judged.find((one) => one.reference !== null)?.reference ?? null;
      const table = `### Timed budgets of the night\n\n${verdictTable(verdicts)}\n`;
      io.out(table);
      if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, table);
      const record = last(options, 'record');
      if (record && reference !== null) {
        const night: NightRecord = {
          night: new Date().toISOString(),
          commit: last(options, 'commit') ?? '',
          reference,
          relative,
        };
        await writeFile(record, `${JSON.stringify(night, null, 2)}\n`);
      }
      const failed = verdicts.filter(({ result }) => result === 'FAIL');
      if (lane && out && failed.length)
        await writeFile(out, `${JSON.stringify(failedLane(lane, failed))}\n`);
      return failed.length ? 'differs' : 'ok';
    },
  };
}

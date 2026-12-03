import { UsageError } from './exit';

export type OptionKind = 'value' | 'flag';

export type OptionSpec = Readonly<Record<string, OptionKind>>;

export interface Given {
  readonly name: string;
  readonly value: string | null;
}

export interface Parsed {
  readonly given: readonly Given[];
  readonly positionals: readonly string[];
}

export function parseOptions(args: readonly string[], spec: OptionSpec): Parsed {
  const given: Given[] = [];
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (!arg.startsWith('--') || arg === '--') {
      if (arg.startsWith('-') && arg !== '-' && arg !== '--') {
        throw new UsageError(`unknown option ${arg}`);
      }
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2);
    const kind = spec[name];
    if (!kind) throw new UsageError(`unknown option ${arg}`);
    if (kind === 'flag') {
      given.push({ name, value: null });
      continue;
    }
    const value = args[i + 1];
    if (value === undefined) throw new UsageError(`${arg} needs a value`);
    given.push({ name, value });
    i++;
  }
  return { given, positionals };
}

export function last(parsed: Parsed, name: string): string | undefined {
  const values = all(parsed, name);
  return values[values.length - 1];
}

export function all(parsed: Parsed, name: string): string[] {
  return parsed.given.filter((option) => option.name === name).map((option) => option.value ?? '');
}

export function has(parsed: Parsed, name: string): boolean {
  return parsed.given.some((option) => option.name === name);
}

import type { Scope } from '../../scope/scope';

export interface Ending {
  endedBy(): string;
  stop(why: string): Promise<void>;
  detach(): void;
}

export function sessionEnding(
  session: Pick<XRSession, 'end'>,
  button: HTMLElement,
  parent: Scope,
  initial = 'the browser',
): Ending {
  let endedBy = initial;
  const own = parent.child();
  const stop = async (why: string) => {
    if (own.ended) return;
    endedBy = why;
    own.end();
    try {
      await session.end();
    } catch {
      return;
    }
  };
  own.listen(button, 'click', () => void stop('the End button'));
  return { endedBy: () => endedBy, stop, detach: () => own.end() };
}

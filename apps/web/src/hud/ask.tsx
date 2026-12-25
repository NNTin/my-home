import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SkButton } from './SkButton';
import { SkPanel } from './SkPanel';

export interface Question {
  title: string;
  detail?: string;
  confirm: string;
  cancel?: string;
}

function Ask({ question, answer }: { question: Question; answer(yes: boolean): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const shown = dialog.current;
    if (shown && !shown.open) shown.showModal();
    stay.current?.querySelector<HTMLElement>('sakuga-button, button')?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="ask-dialog"
      role="alertdialog"
      aria-labelledby="ask-title"
      aria-describedby={question.detail ? 'ask-detail' : undefined}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        answer(false);
      }}
    >
      <SkPanel className="ask-panel" label={question.title} kind="dialog">
        <h2 id="ask-title">{question.title}</h2>
        {question.detail && <p id="ask-detail">{question.detail}</p>}
        <div className="buttons">
          <span ref={stay}>
            <SkButton variant="secondary" onClick={() => answer(false)}>
              {question.cancel ?? 'Cancel'}
            </SkButton>
          </span>
          <SkButton onClick={() => answer(true)}>{question.confirm}</SkButton>
        </div>
      </SkPanel>
    </dialog>
  );
}

export function ask(question: Question): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    let answered = false;
    const answer = (yes: boolean) => {
      if (answered) return;
      answered = true;
      root.unmount();
      host.remove();
      resolve(yes);
    };
    flushSync(() => root.render(<Ask question={question} answer={answer} />));
  });
}

export const NO_UNDO = 'This cannot be undone.';

async function decide(question: Question, act: () => unknown) {
  if (await ask(question)) await act();
}

export function onYes(question: Question, act: () => unknown): void {
  void decide(question, act);
}

export function forGood(what: string, purge: () => unknown): void {
  onYes({ title: `Delete ${what} for good?`, detail: NO_UNDO, confirm: 'Delete for good' }, purge);
}

import { SavingTag } from '../hud/SavingTag';
import { MAX_NOTE_LENGTH, type Note, type Subject, subjectOf } from '@my-home/shared';
import { useEffect, useId, useState } from 'react';
import { inScope } from '../scope/scope';
import { notesApi } from '../api';
import { attempt, type Outcome } from '../save';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { failed, problem, type Problem } from '../problem/problem';
import { ProblemNote } from '../problem/ProblemNote';
import { useEditMode } from '../editMode/editMode';

const BY = { owner: 'you', agent: 'an agent', system: 'the system' } as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function NoteItem({
  note,
  editing,
  onChanged,
}: {
  note: Note;
  editing: boolean;
  onChanged(): void;
}) {
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState<Problem>();
  const run = async (saving: Promise<Outcome<unknown>>) => {
    const { failure } = await saving;
    if (failure) return setError(failed('The note could not be saved.', failure));
    setDraft(undefined);
    setError(undefined);
    onChanged();
  };
  return (
    <li className="note-item">
      {draft === undefined || !editing ? (
        <p className="note-body">{note.body}</p>
      ) : (
        <SkField size="compact">
          <textarea
            aria-label="Edit the note"
            value={draft}
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
          />
        </SkField>
      )}
      <p className="piece-note">
        By {BY[note.createdBy]}, {when(note.createdAt)}
        {note.updatedAt !== note.createdAt && ` · edited by ${BY[note.updatedBy]}`}
      </p>
      {error && <ProblemNote problem={error} className="error" />}
      {editing && (
        <div className="buttons">
          {draft === undefined ? (
            <SkButton size="compact" variant="secondary" onClick={() => setDraft(note.body)}>
              Edit note
            </SkButton>
          ) : (
            <>
              <SkButton
                size="compact"
                variant="secondary"
                disabled={draft.trim() === '' || draft.trim() === note.body}
                onClick={() => void run(attempt(() => notesApi.update(note.id, draft.trim())))}
              >
                Save note
              </SkButton>
              <SkButton size="compact" variant="secondary" onClick={() => setDraft(undefined)}>
                Cancel
              </SkButton>
            </>
          )}
          <SkButton
            size="compact"
            variant="secondary"
            onClick={() => void run(attempt(() => notesApi.remove(note.id)))}
          >
            Delete note
          </SkButton>
        </div>
      )}
    </li>
  );
}

export function Notes({ subject, homeId }: { subject: Subject; homeId?: string }) {
  const id = useId();
  const [notes, setNotes] = useState<Note[]>();
  const [error, setError] = useState<Problem>();
  const [text, setText] = useState('');
  const [turn, setTurn] = useState(0);
  const [editing] = useEditMode();
  const { kind, id: subjectId } = subject;

  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const { items } = await notesApi.list(subjectOf(kind, subjectId), homeId, scope.signal);
          if (!scope.ended) setNotes(items);
        } catch (err) {
          if (!scope.ended) setError(failed('The notes could not be loaded.', err));
        }
      }),
    [kind, subjectId, homeId, turn],
  );

  const reload = () => setTurn((t) => t + 1);
  const add = async () => {
    const body = text.trim();
    const created =
      subject.kind === 'type'
        ? { subject, body }
        : homeId === undefined
          ? undefined
          : { subject, homeId, body };
    if (!created)
      return setError(problem('A note on a use is kept in its home, and this page names none.'));
    const { failure } = await attempt(() => notesApi.create(created));
    if (failure) return setError(failed('The note could not be added.', failure));
    setText('');
    setError(undefined);
    reload();
  };

  return (
    <div className="notes" role="group" aria-labelledby={id}>
      <h4 id={id}>Notes</h4>
      {editing && <SavingTag way="once" />}
      {notes?.length === 0 && <p className="piece-note">No notes yet.</p>}
      {notes && notes.length > 0 && (
        <ul className="note-list">
          {notes.map((note) => (
            <NoteItem key={note.id} note={note} editing={editing} onChanged={reload} />
          ))}
        </ul>
      )}
      {error && <ProblemNote problem={error} className="error" />}
      {!editing ? (
        <p className="piece-note">Press Edit to add a note.</p>
      ) : (
        <form
          className="note-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() !== '') void add();
          }}
        >
          <SkField size="compact">
            <textarea
              aria-label="New note"
              placeholder="Add a note…"
              value={text}
              rows={2}
              maxLength={MAX_NOTE_LENGTH}
              onChange={(e) => setText(e.target.value)}
            />
          </SkField>
          <SkButton size="compact" variant="secondary" type="submit" disabled={text.trim() === ''}>
            Add note
          </SkButton>
        </form>
      )}
    </div>
  );
}

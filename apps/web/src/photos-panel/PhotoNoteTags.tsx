import type { Photo } from '@my-home/shared';
import { useState } from 'react';
import { useEditMode } from '../editMode/editMode';
import { SavingTag } from '../hud/SavingTag';
import { SkButton } from '../hud/SkButton';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkField } from '../hud/SkField';
import { PHOTO_TAGS } from '../photos/tags';
import type { Photos } from '../photos/usePhotos';

export function PhotoNoteTags({
  photo,
  photos,
}: {
  photo: Photo;
  photos: Pick<Photos, 'update' | 'savingTags'>;
}) {
  const [editing] = useEditMode();
  const [note, setNote] = useState(photo.note);
  const [newTag, setNewTag] = useState('');
  const savingTags = photos.savingTags.has(photo.id);
  const tags = [...new Set([...PHOTO_TAGS, ...photo.tags])];
  const setTags = (next: string[]) => void photos.update(photo.id, { tags: next });

  return (
    <>
      {!editing ? (
        <>
          <p className="note" aria-label="Note">
            {photo.note || 'No note.'}
          </p>
          {photo.tags.length > 0 ? (
            <ul className="chips" aria-label="Tags">
              {photo.tags.map((tag) => (
                <li key={tag} className="chip">
                  {tag}
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">No tags.</p>
          )}
          <p className="note">Press Edit to change the note or the tags.</p>
        </>
      ) : (
        <>
          <SavingTag way="once" />
          <label className="field">
            Note
            <SkField size="compact">
              <textarea
                value={note}
                rows={2}
                maxLength={2000}
                onChange={(e) => setNote(e.target.value)}
              />
            </SkField>
          </label>
          {note !== photo.note && (
            <div className="buttons">
              <SkButton size="compact" onClick={() => void photos.update(photo.id, { note })}>
                Save note
              </SkButton>
            </div>
          )}
          <div className="chips" role="group" aria-label="Tags">
            {tags.map((tag) => (
              <SkCheckbox
                key={tag}
                className="chip"
                size="compact"
                checked={photo.tags.includes(tag)}
                disabled={savingTags}
                onChange={() =>
                  setTags(
                    photo.tags.includes(tag)
                      ? photo.tags.filter((t) => t !== tag)
                      : [...photo.tags, tag],
                  )
                }
              >
                {tag}
              </SkCheckbox>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (savingTags) return;
                const tag = newTag.trim().toLowerCase();
                if (tag && !photo.tags.includes(tag)) setTags([...photo.tags, tag]);
                setNewTag('');
              }}
            >
              <SkField size="compact">
                <input
                  type="text"
                  className="new-tag"
                  value={newTag}
                  maxLength={40}
                  placeholder="add tag"
                  aria-label="New tag"
                  disabled={savingTags}
                  onChange={(e) => setNewTag(e.target.value)}
                />
              </SkField>
            </form>
          </div>
        </>
      )}
      {savingTags && <p role="status">Saving tags...</p>}
    </>
  );
}

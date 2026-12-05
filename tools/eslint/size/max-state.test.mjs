import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('max-state');

const VIEWER_BEFORE = `
import { useRef, useState } from 'react';
export function Viewer() {
  const [chosenVisibility, setChosenVisibility] = useState(null);
  const [restored] = useState(() => readWalk());
  const [walkView, setWalkView] = useState(restored !== null);
  const [views, setViews] = useState([]);
  const [view, setView] = useState(null);
  const [saving, setSaving] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const canvas = useRef(null);
  return null;
}
`;

const VIEWER_AFTER = `
import { useRef } from 'react';
import { useWalk } from './walk/useWalk';
import { useViews } from './views/useViews';
import { usePhotos } from './photos/usePhotos';
import { useShown } from './overlay/useShown';
export function Viewer() {
  const walk = useWalk();
  const views = useViews();
  const photos = usePhotos();
  const shown = useShown();
  const canvas = useRef(null);
  return null;
}
`;

describe('size/max-state', () => {
  it('fails the viewer that kept the walk it restored apart from the walk, beside eight other states', () => {
    const messages = lint(VIEWER_BEFORE);
    assert.equal(messages.length, 2);
    assert.match(messages[0], /^`Viewer` holds 9 pieces of state/);
    assert.match(messages[0], /move this state to its owner module/);
    assert.match(messages[1], /^`Viewer` holds 10 pieces of state/);
  });

  it('passes the viewer that composes owner hooks', () => {
    assert.deepEqual(lint(VIEWER_AFTER), []);
  });

  it('counts useReducer, useRef and React.useState, and a hook too', () => {
    const code = `export const useThing = () => {
${Array.from({ length: 3 }, (_, i) => `  const a${i} = useReducer(r, 0);\n  const b${i} = useRef(0);\n  const c${i} = React.useState(0);`).join('\n')}
};`;
    const messages = lint(code, 'a.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^`useThing` holds 9 pieces/);
  });

  it('counts a memo component, and leaves a plain function alone', () => {
    const states = Array.from({ length: 9 }, (_, i) => `const s${i} = useState(0);`).join(' ');
    assert.equal(lint(`const Panel = memo(() => { ${states} return null; });`).length, 1);
    assert.deepEqual(lint(`function helper() { ${states} }`), []);
  });
});

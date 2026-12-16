import { useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { forgetCat, knownCats } from './locate/objects/known-cats';

export function KnownCats({ busy }: { busy: boolean }) {
  const [cats, setCats] = useState(knownCats);
  return cats.map((cat) => (
    <p key={`${cat.homeId} ${cat.actorId}`} data-testid="known-cat">
      This phone knows {cat.name} by {cat.vectors.length}{' '}
      {cat.vectors.length === 1 ? 'look' : 'looks'} (numbers, no pictures).{' '}
      <SkButton
        disabled={busy}
        onClick={() => {
          forgetCat(cat);
          setCats(knownCats());
        }}
      >
        Forget {cat.name}
      </SkButton>
    </p>
  ));
}

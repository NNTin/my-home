import type { HomeModel } from '@my-home/shared';
import { useEffect, useEffectEvent, useState } from 'react';
import { actorStore } from '../actors/store';
import { href } from '../routing';

export function useSelectedPet(model: HomeModel, walking: boolean, open: () => void) {
  const [selected, setSelected] = useState(actorStore.selected);
  const onSelect = useEffectEvent((id: string | undefined) => {
    setSelected(id);
    if (id !== undefined && !walking) open();
  });
  useEffect(() => {
    let previous = actorStore.selected();
    return actorStore.subscribe(() => {
      const next = actorStore.selected();
      if (previous === next) return;
      previous = next;
      onSelect(next);
    });
  }, []);
  const actor = model.actors?.find(({ id }) => id === selected);
  if (!actor || walking) return undefined;
  return {
    name: actor.name,
    typeName: 'Pet',
    href: href({ page: 'pet', model: actor.model }, { home: model.id }),
    dismiss: () => actorStore.select(undefined),
  };
}

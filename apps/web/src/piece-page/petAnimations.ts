import type { ModelRow } from '../models/assets';
import type { ModelInstance } from '../models/instance';

export interface AnimationChoice {
  id: string;
  label: string;
  seconds: number;
  loop: boolean;
}

const labels: Record<string, string> = {
  idle: 'Idle',
  walk: 'Walk',
  turn: 'Turn',
  'jump-up': 'Jump up',
  'jump-down': 'Jump down',
  sit: 'Sit down',
  lie: 'Lie down',
  fold: 'Fold into loaf',
  lounge: 'Lounge',
  groom: 'Groom',
  'sit-down': 'Sit down',
  'sit-idle': 'Sit',
  'stand-up': 'Stand up',
  type: 'Type',
  read: 'Read',
  nod: 'Nod',
  meet: 'Meet',
  wave: 'Wave',
  'lie-down': 'Lie down',
};

export function animationsFor(row: ModelRow): AnimationChoice[] {
  const order = Object.keys(labels);
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const choices = Object.entries(row.clips)
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([id, { seconds, loop }]) => ({ id, label: labels[id] ?? id, seconds, loop }));
  if (row.clips.sit) choices.push({ id: 'pet', label: 'Petting', seconds: 2.4, loop: false });
  return choices;
}

export function previewFrame(actor: ModelInstance, id: string, phase: number) {
  if (id === 'pet') {
    const lean = Math.sin(Math.PI * phase) ** 2;
    actor.seek('sit', 1, { lean, ear: Math.sqrt(lean), side: Math.cos(Math.PI * phase) });
  } else actor.seek(id, phase);
  actor.advance(0);
}

export function nextPhase(choice: AnimationChoice, phase: number, seconds: number) {
  const next = phase + seconds / choice.seconds;
  return choice.loop ? next % 1 : Math.min(next, 1);
}

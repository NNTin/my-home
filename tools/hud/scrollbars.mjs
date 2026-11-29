import { cssDeclarations } from './colour.mjs';

const theme = [
  [':root', '--hud-scroll-thumb', 'var(--sk-dim)'],
  [':root', '--hud-scroll-track', 'var(--sk-card)'],
  [':root', 'scrollbar-color', 'var(--hud-scroll-thumb) var(--hud-scroll-track)'],
  [':where(*)', 'scrollbar-width', 'thin'],
  ['::-webkit-scrollbar', 'width', '0.5rem'],
  ['::-webkit-scrollbar', 'height', '0.5rem'],
  ['::-webkit-scrollbar-thumb', 'background', 'var(--hud-scroll-thumb)'],
  ['::-webkit-scrollbar-thumb', 'border-radius', 'var(--hud-r-compact)'],
  ['::-webkit-scrollbar-track', 'background', 'var(--hud-scroll-track)'],
];

const key = (rule, property) => `${rule} ${property}`;
const properties = new Set([
  'scrollbar-color',
  'scrollbar-width',
  '--hud-scroll-thumb',
  '--hud-scroll-track',
]);

export function scrollbarFindings(css, shared = false) {
  const required = new Map(
    shared ? theme.map(([rule, property, value]) => [key(rule, property), value]) : [],
  );
  const problems = [];
  for (const { line, rules, property, value } of cssDeclarations(css)) {
    if (!properties.has(property) && !rules.some((rule) => rule.includes('::-webkit-scrollbar')))
      continue;
    const declaration = key(rules[0], property);
    if (rules.length === 1 && required.get(declaration) === value) {
      required.delete(declaration);
      continue;
    }
    problems.push(`${line}  ${property}: use the shared HUD scrollbar theme`);
  }
  for (const [declaration, value] of required)
    problems.push(`missing shared scrollbar style ${declaration}: ${value}`);
  return problems;
}

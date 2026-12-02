const NAMED = [
  'aqua',
  'beige',
  'black',
  'blue',
  'brown',
  'crimson',
  'cyan',
  'fuchsia',
  'gold',
  'gray',
  'green',
  'grey',
  'indigo',
  'ivory',
  'khaki',
  'lavender',
  'lime',
  'magenta',
  'maroon',
  'navy',
  'olive',
  'orange',
  'orchid',
  'pink',
  'plum',
  'purple',
  'red',
  'salmon',
  'silver',
  'tan',
  'teal',
  'tomato',
  'turquoise',
  'violet',
  'wheat',
  'white',
  'yellow',
];
const COLOUR = new RegExp(
  String.raw`#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:${NAMED.join('|')})(?![\w-])`,
  'i',
);

export const colourIn = (value) => value.match(COLOUR)?.[0];

export const MESSAGE =
  'a colour of its own: name a --sk-* or --hud-* value from the :root of apps/web/src/hud/tokens.css, or add one there';

const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '));

export function* cssDeclarations(css) {
  const text = strip(css);
  const stack = [];
  let start = 0;
  const lineAt = (index) => text.slice(0, index).split('\n').length;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '{') {
      stack.push(text.slice(start, index).trim());
      start = index + 1;
    } else if (char === '}' || char === ';') {
      const declaration = text.slice(start, index);
      const colon = declaration.indexOf(':');
      if (colon > 0) {
        const property = declaration.slice(0, colon).trim();
        const value = declaration.slice(colon + 1);
        yield {
          line: lineAt(start + colon + 1 + value.search(/\S/)),
          rules: [...stack],
          property,
          value: value.trim(),
        };
      }
      if (char === '}') stack.pop();
      start = index + 1;
    }
  }
}

export const cssFindings = (css) =>
  [...cssDeclarations(css)].flatMap(({ line, rules, property, value }) => {
    const token = rules.length === 1 && rules[0] === ':root' && property.startsWith('--');
    const colour = colourIn(value);
    return colour && !token ? [{ line, property, colour }] : [];
  });

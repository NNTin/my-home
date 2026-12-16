import sharp from 'sharp';

const base = process.env.MASKS_URL ?? 'http://127.0.0.1:3200';
const CALLS = Number(process.env.CALLS ?? 12);
const WIDTH = 220;
const HEIGHT = 160;
const fail = (why) => {
  throw new Error(`masks smoke: ${why}`);
};

async function crop(colour) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
    <rect width="100%" height="100%" fill="#5d6a73"/>
    <ellipse cx="110" cy="80" rx="80" ry="55" fill="${colour}"/></svg>`;
  return (await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer()).toString('base64');
}

const ask = (body) => fetch(`${base}/appearance`, { method: 'POST', body: JSON.stringify(body) });

const box = [0.1, 0.1, 0.8, 0.8];
const jpeg = await crop('#e8a04c');
const times = [];
let first = null;
for (let n = 0; n < CALLS; n++) {
  const from = performance.now();
  const response = await ask({ category: 'pet', box, jpeg });
  if (response.status !== 200)
    fail(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  const answer = await response.json();
  times.push(performance.now() - from);
  first ??= answer;
}
const { mask, vector } = first;
const inside = await sharp(Buffer.from(mask.png, 'base64')).greyscale().raw().toBuffer();
let right = 0;
for (let y = 0; y < mask.height; y++)
  for (let x = 0; x < mask.width; x++) {
    const dx = (((x + 0.5) / mask.width) * WIDTH - 110) / 80;
    const dy = (((y + 0.5) / mask.height) * HEIGHT - 80) / 55;
    if (dx * dx + dy * dy <= 1 === inside[y * mask.width + x] > 127) right++;
  }
const agrees = right / (mask.width * mask.height);
if (agrees < 0.95) fail(`the mask of an ellipse is right in ${(agrees * 100).toFixed(1)} %`);
const length = Math.hypot(...vector.values);
if (vector.values.length !== 384 || Math.abs(length - 1) > 0.001)
  fail(`a vector of ${vector.values.length} numbers and length ${length}`);
const refused = await ask({ category: 'person', box, jpeg });
if (refused.status !== 400) fail(`a person's crop: HTTP ${refused.status}`);

const sorted = [...times].sort((a, b) => a - b);
const at = (share) =>
  Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]);
console.log(
  `${at(0.5)} ms median, ${at(0.95)} ms p95 (${CALLS} crops); the mask of an ellipse is right in ${(agrees * 100).toFixed(1)} % of its pixels`,
);

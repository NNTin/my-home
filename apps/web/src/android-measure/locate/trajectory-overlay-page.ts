export const OVERLAY_STYLE = `
  :root { color-scheme: light dark; font: 1rem system-ui; }
  body { max-width: 70rem; margin: 1.5rem auto; padding: 0 1rem; }
  svg { width: 100%; max-height: 72vh; background: #f7f8fa; border: 1px solid #9199a3; }
  line { vector-effect: non-scaling-stroke; stroke-width: 1.5; }
  .model { stroke: #39414f; }
  .room { opacity: .1; }
  .room-name { font-size: .28px; fill: #39414f; text-anchor: middle; }
  .walked { stroke-width: 3; stroke-linecap: round; }
  .walked.carried { stroke-dasharray: 2 5; opacity: .7; }
  .walked.blind { stroke-width: 7; opacity: .35; }
  .arrow { stroke-width: 1.5; }
  .mark circle { stroke: #fff; stroke-width: .03; }
  .mark.start circle, .start-key { fill: #0b7285; background: #0b7285; }
  .start-heading { stroke: #0b7285; stroke-width: 2.5; }
  .mark.fix circle, .fix-key { fill: #146645; background: #146645; }
  .mark.lost circle, .lost-key { fill: #b94318; background: #b94318; }
  .mark.reset circle, .reset-key { fill: #8a6d00; background: #8a6d00; }
  #now circle { fill: none; stroke: #111; stroke-width: .05; }
  #now line { stroke: #111; stroke-width: 3; }
  #candidates circle { fill: #6752a2; }
  #candidates line { stroke: #6752a2; }
  #candidates text { font-size: .22px; fill: #6752a2; }
  label { display: flex; gap: .6rem; align-items: center; margin: .8rem 0; }
  input[type=range] { flex: 1; }
  .legend { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: .3rem 1.4rem; }
  .key { display: inline-block; width: 1.4rem; height: .5rem; margin-right: .4rem; vertical-align: middle; border-radius: .25rem; }
  .walked-key { background: #1d5bc5; }
  .carried-key { background: repeating-linear-gradient(90deg, #39414f 0 3px, transparent 3px 8px); }
  .blind-key { background: #39414f; opacity: .35; height: .8rem; }
  table { border-collapse: collapse; }
  th, td { padding: .15rem .7rem; text-align: right; border-bottom: 1px solid #9199a3; }
`;

export const OVERLAY_SCRIPT = `
  const { placed, searches, gaps, end } = JSON.parse(document.getElementById('data').textContent);
  const NS = 'http://www.w3.org/2000/svg';
  const slider = document.getElementById('time');
  const now = document.getElementById('now');
  const candidates = document.getElementById('candidates');
  const rows = document.querySelector('#search tbody');
  const deg = (yaw) => (yaw === null ? '–' : Math.round((yaw * 180) / Math.PI));
  const tipOf = (p, length) =>
    p.yaw === null ? p : { x: p.x - length * Math.sin(p.yaw), z: p.z - length * Math.cos(p.yaw) };
  const latest = (list, t) => list.reduce((best, item) => (item.t <= t ? item : best), null);
  function draw(parent, tag, attributes) {
    const node = document.createElementNS(NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    parent.appendChild(node);
    return node;
  }
  function show() {
    const t = Number(slider.value);
    document.getElementById('clock').textContent = (t / 1000).toFixed(1) + ' s of ' + (end / 1000).toFixed(1);
    const at = latest(placed, t) ?? placed[0];
    if (at) {
      const head = tipOf(at, 0.5);
      now.firstElementChild.setAttribute('cx', at.x);
      now.firstElementChild.setAttribute('cy', at.z);
      for (const [name, value] of [['x1', at.x], ['y1', at.z], ['x2', head.x], ['y2', head.z]])
        now.lastElementChild.setAttribute(name, value);
    }
    const gap = gaps.find((g) => t >= g.from && t <= g.to);
    const search = latest(searches, t);
    document.getElementById('state').textContent = [
      at ? (at.carried ? 'no position published' : at.status + ' · ' + (at.room ?? 'room uncertain')) : 'no pose',
      at ? 'heading ' + deg(at.yaw) + '°' : '',
      gap ? 'no depth: ' + gap.why : 'depth available',
      search
        ? 'last search at ' + (search.t / 1000).toFixed(1) + ' s, ' + (search.floor ? 'whole floor' : 'nearby') +
          ', ' + search.views + ' views: ' + search.status + (search.verification ? ' (' + search.verification + ')' : '')
        : 'no search yet',
    ].filter(Boolean).join(' · ');
    candidates.replaceChildren();
    rows.replaceChildren();
    (search?.candidates ?? []).forEach((candidate, i) => {
      const head = tipOf(candidate, 0.3);
      draw(candidates, 'circle', { cx: candidate.x, cy: candidate.z, r: 0.07, opacity: i === 0 ? 1 : 0.5 });
      draw(candidates, 'line', { x1: candidate.x, y1: candidate.z, x2: head.x, y2: head.z });
      draw(candidates, 'text', { x: candidate.x + 0.1, y: candidate.z - 0.1 }).textContent = String(i + 1);
      const row = rows.insertRow();
      for (const value of [i + 1, candidate.x.toFixed(2), candidate.z.toFixed(2), deg(candidate.yaw), candidate.score.toFixed(2)])
        row.insertCell().textContent = String(value);
    });
  }
  slider.addEventListener('input', show);
  show();
`;

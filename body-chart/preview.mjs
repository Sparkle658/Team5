// bodyChartData.js 를 그대로 읽어 SVG 미리보기를 만든다 (앱과 같은 데이터 사용)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(dir, '_data.mjs');
fs.copyFileSync(path.join(dir, 'bodyChartData.js'), tmp);
const D = await import(pathToFileURL(tmp).href);
fs.unlinkSync(tmp);

const selected = (process.argv[2] ?? '').split(',').filter(Boolean);
const attrs = (o) => Object.entries(o).map(([k, v]) => `${k === 'rx' || k === 'ry' || k === 'cx' || k === 'cy' ? k : k}="${v}"`).join(' ');
const el = (s, style) => `<${s.type} ${attrs(s.props)} ${style}/>`;

function view(name, dx, showLabels) {
  const regions = D.REGIONS.filter((r) => r.view === name);
  let out = `<g transform="translate(${dx},30)">`;
  out += D.SILHOUETTE.map((s) => el(s, 'fill="#E9EEF3" stroke="#C5CED8" stroke-width="1.5"')).join('');
  out += D.DECOR[name].map((s) => el(s, 'fill="none" stroke="#B8C2CD" stroke-width="1.2"')).join('');
  out += regions.map((r) => {
    const on = selected.includes(r.id);
    return el(r.shape, `fill="${on ? '#F97316' : '#94A3B8'}" fill-opacity="${on ? 0.85 : 0.18}" stroke="${on ? '#F97316' : '#94A3B8'}" stroke-width="1.2"`);
  }).join('');
  if (showLabels) {
    out += regions.map((r) => {
      const p = r.shape.props;
      const [x, y] = r.shape.type === 'rect' ? [p.x + p.width / 2, p.y + p.height / 2]
        : r.shape.type === 'path' ? (() => { const n = p.d.match(/-?\d+(\.\d+)?/g).map(Number); return [n[0], n[1]]; })()
        : [p.cx, p.cy];
      return `<text x="${x}" y="${y + 3}" font-size="6" text-anchor="middle" fill="#0F172A">${r.id.replace('shoulder_', 'sh_').replace('upper_arm', 'arm')}</text>`;
    }).join('');
  }
  out += `<text x="10" y="-10" font-size="11" fill="#64748B">${D.SIDE_LABELS[name].left}</text>`;
  out += `<text x="230" y="-10" font-size="11" fill="#64748B" text-anchor="end">${D.SIDE_LABELS[name].right}</text>`;
  out += `<text x="120" y="${D.VIEW_H + 18}" font-size="13" font-weight="bold" fill="#334155" text-anchor="middle">${name === 'front' ? '앞면' : '뒷면'}</text>`;
  return out + '</g>';
}

const labels = process.argv[3] === 'labels';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="${D.VIEW_H + 60}" viewBox="0 0 520 ${D.VIEW_H + 60}">
<rect width="100%" height="100%" fill="#FFFFFF"/>${view('front', 10, labels)}${view('back', 270, labels)}</svg>`;
fs.writeFileSync(process.argv[4] ?? path.join(dir, 'preview.svg'), svg);
console.log('regions:', D.REGIONS.length, 'selected:', selected);

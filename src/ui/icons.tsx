import { useMemo } from 'react';

/** Spell icons are painted once on a small canvas: layered additive strokes give them a hand-painted glow. */
type X = CanvasRenderingContext2D;
const S = 176, TAU = Math.PI * 2;
const rng = (s: number) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;

function back(x: X, inner: string, outer: string, cx = 88, cy = 92) {
  const g = x.createRadialGradient(cx, cy, 6, cx, cy, 128);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  x.fillStyle = g; x.fillRect(0, 0, S, S);
}
function blob(x: X, px: number, py: number, r: number, c: string, a = 1) {
  const g = x.createRadialGradient(px, py, 0, px, py, r);
  g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.45, `rgba(${c},${a * 0.45})`); g.addColorStop(1, `rgba(${c},0)`);
  x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
}
/** tongues of flame streaming from a point toward the upper right */
function flames(x: X, r: () => number, px: number, py: number, w: number, len: number, curl: number) {
  x.lineCap = 'round';
  for (const [n, c, k, a] of [[46, '210,34,4', 1, 0.5], [44, '255,104,14', 0.86, 0.62], [34, '255,190,60', 0.6, 0.7]] as const)
    for (let i = 0; i < n; i++) {
      const o = (r() - 0.5) * 2 * w * k, l = len * (0.45 + 0.6 * r()) * k * (1 - Math.abs(o) / w * 0.45), b = (r() - 0.5) * curl;
      const sx = px + o * 0.72, sy = py + o * 0.72, ex = px + l * 0.72 + o * 0.3 + b, ey = py - l * 0.8 + o * 0.3 + b * 0.4;
      const qx = px + l * 0.42 + o + b, qy = py - l * 0.3 + o - b;
      for (let s = 0; s < 14; s++) { // tapering dabs along the curve
        const t = s / 14, u = 1 - t, X0 = u * u * sx + 2 * u * t * qx + t * t * ex, Y0 = u * u * sy + 2 * u * t * qy + t * t * ey;
        blob(x, X0, Y0, (w * 0.42 * k + 2) * (1 - t * 0.86), c, a * (0.25 + u * 0.75) * 0.5);
      }
    }
  for (let i = 0; i < 16; i++) blob(x, px + r() * len * 0.9 - 10, py - r() * len + 14, 1.6 + r() * 2.2, '255,190,90', 0.95);
}
function zap(x: X, r: () => number, pts: [number, number][], w: number, rough: number) {
  let p = pts;
  for (let k = 0; k < 4; k++, rough *= 0.52) { const q: [number, number][] = []; p.forEach((a, i) => { q.push(a); const b = p[i + 1]; if (b) q.push([(a[0] + b[0]) / 2 + (r() - 0.5) * rough, (a[1] + b[1]) / 2 + (r() - 0.5) * rough]); }); p = q; }
  x.lineJoin = x.lineCap = 'round';
  for (const [k, c] of [[4.2, 'rgba(60,130,255,.22)'], [2, 'rgba(130,195,255,.6)'], [0.85, '#fff']] as const) { x.strokeStyle = c; x.lineWidth = w * k; x.beginPath(); p.forEach(([a, b]) => x.lineTo(a, b)); x.stroke(); }
}
const circle = (x: X, r: number, w: number, c: string) => { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.arc(88, 88, r, 0, TAU); x.stroke(); };

const PAINT: ((x: X, r: () => number) => void)[] = [
  (x, r) => { back(x, '#5a1c08', '#140604', 70, 112); x.globalCompositeOperation = 'lighter'; blob(x, 70, 116, 74, '220,70,8', 0.6); flames(x, r, 68, 116, 34, 106, 34); blob(x, 66, 118, 40, '255,150,40', 0.9); blob(x, 64, 119, 27, '255,236,170', 1); },
  (x, r) => {
    back(x, '#2c62a8', '#081428', 92, 70); x.globalCompositeOperation = 'lighter'; blob(x, 96, 40, 90, '70,140,240', 0.5); blob(x, 88, 160, 60, '90,160,255', 0.55);
    zap(x, r, [[106, -4], [76, 56], [108, 84], [84, 128], [92, 180]], 6.4, 22); zap(x, r, [[106, 82], [138, 62], [160, 26]], 2.6, 18); zap(x, r, [[84, 60], [46, 74], [32, 116], [16, 140]], 2.8, 20); zap(x, r, [[92, 116], [126, 122], [140, 168]], 2.6, 18); zap(x, r, [[46, 76], [22, 60]], 1.8, 12); zap(x, r, [[84, 128], [56, 150], [50, 178]], 2, 14);
  },
  (x, r) => {
    back(x, '#3c1480', '#12041f', 88, 88); x.globalCompositeOperation = 'lighter'; blob(x, 88, 88, 84, '150,40,230', 0.55); blob(x, 88, 88, 44, '60,60,220', 0.8);
    for (let i = 0; i < 26; i++) { const a = r() * TAU, q = 42 + r() * 12; x.strokeStyle = `rgba(${r() < 0.5 ? '255,70,220' : '150,90,255'},.55)`; x.lineWidth = 1 + r() * 4; x.beginPath(); x.arc(88 + (r() - 0.5) * 9, 88 + (r() - 0.5) * 9, q, a, a + 0.6 + r() * 1.6); x.stroke(); }
    circle(x, 46, 13, 'rgba(235,60,235,.35)'); circle(x, 46, 6, 'rgba(255,170,255,.85)'); circle(x, 46, 2.4, '#fff');
    for (let i = 0; i < 9; i++) { const a = i * 0.7 + r() * 0.4, c = Math.cos(a), s = Math.sin(a); x.strokeStyle = 'rgba(214,120,255,.6)'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(88 + c * 54, 88 + s * 54); x.quadraticCurveTo(88 + c * 72 - s * 14, 88 + s * 72 + c * 14, 88 + c * 92, 88 + s * 92); x.stroke(); }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, l = i % 2 ? 13 : 30; x.strokeStyle = 'rgba(200,180,255,.8)'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(88, 88); x.lineTo(88 + Math.cos(a) * l, 88 + Math.sin(a) * l); x.stroke(); }
    blob(x, 88, 88, 17, '235,225,255', 1);
  },
  (x) => {
    back(x, '#6a4a10', '#1d1204'); x.globalCompositeOperation = 'lighter'; blob(x, 88, 88, 100, '230,150,30', 0.5);
    for (const [k, c] of [[3.4, 'rgba(255,170,40,.2)'], [1, '#ffe9a0']] as const) {
      for (const [r, w] of [[74, 3.4], [63, 1.8], [48, 2.6], [37, 1.6], [25, 2.6], [15, 2]]) circle(x, r, w * k, c);
      x.lineWidth = 1.5 * k; for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; x.beginPath(); x.moveTo(88 + Math.cos(a) * (i % 2 ? 65 : 38), 88 + Math.sin(a) * (i % 2 ? 65 : 38)); x.lineTo(88 + Math.cos(a) * (i % 2 ? 73 : 47), 88 + Math.sin(a) * (i % 2 ? 73 : 47)); x.stroke(); }
      for (let t = 0; t < 2; t++) { x.beginPath(); for (let i = 0; i < 4; i++) { const a = (i / 3 + t / 6) * TAU - Math.PI / 2; x.lineTo(88 + Math.cos(a) * 62, 88 + Math.sin(a) * 62); } x.stroke(); }
      x.lineWidth = 2.2 * k; for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; x.beginPath(); x.arc(88 + Math.cos(a) * 68, 88 + Math.sin(a) * 68, 8, 0, TAU); x.stroke(); }
    }
    blob(x, 88, 88, 18, '255,246,205', 1);
  },
  (x, r) => {
    back(x, '#e0281c', '#250304'); x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 40; i++) { const a = r() * TAU, l = 50 + r() * 70; x.strokeStyle = `rgba(255,${60 + r() * 70},50,.14)`; x.lineWidth = 2 + r() * 9; x.beginPath(); x.moveTo(88 + Math.cos(a) * 14, 88 + Math.sin(a) * 14); x.lineTo(88 + Math.cos(a) * l, 88 + Math.sin(a) * l); x.stroke(); }
    blob(x, 88, 84, 50, '255,120,80', 0.7); x.globalCompositeOperation = 'source-over'; x.lineCap = 'butt';
    for (const f of [1, -1]) {
      x.save(); x.translate(88, 88); x.scale(f, 1); x.rotate(-0.79); // blade along +x, grip at the lower end
      const blade = () => { x.beginPath(); x.moveTo(-38, -4); x.quadraticCurveTo(30, -13, 88, 5); x.quadraticCurveTo(28, -1, -38, 6); x.closePath(); };
      x.strokeStyle = '#ffd9c8'; x.lineWidth = 5; blade(); x.stroke(); x.fillStyle = '#1c1013'; x.fill();
      x.strokeStyle = '#fff2e6'; x.lineWidth = 2; x.beginPath(); x.moveTo(-36, 4); x.quadraticCurveTo(28, -2, 84, 5); x.stroke();
      x.fillStyle = '#f0b26a'; x.fillRect(-43, -10, 6, 22); x.fillStyle = '#1c1013'; x.strokeStyle = '#ffd9c8'; x.lineWidth = 1.6; x.fillRect(-80, -4, 38, 11); x.strokeRect(-80, -4, 38, 11);
      x.beginPath(); for (let i = 0; i < 5; i++) { x.moveTo(-77 + i * 7, -4); x.lineTo(-72 + i * 7, 7); } x.stroke(); x.restore();
    }
  },
  (x, r) => {
    back(x, '#5c2208', '#150806', 80, 120); x.globalCompositeOperation = 'lighter'; blob(x, 76, 150, 80, '230,80,10', 0.6); flames(x, r, 78, 108, 32, 118, 8);
    for (let i = 0; i < 26; i++) { const a = -Math.PI * r(), l = 30 + r() * 46; x.strokeStyle = `rgba(255,${120 + r() * 90},40,.55)`; x.lineWidth = 1 + r() * 4; x.beginPath(); x.moveTo(76 + Math.cos(a) * 26, 152 + Math.sin(a) * 6); x.lineTo(76 + Math.cos(a) * (26 + l), 156 + Math.sin(a) * l * 0.5); x.stroke(); }
    blob(x, 74, 120, 46, '255,150,40', 0.7); x.globalCompositeOperation = 'source-over';
    const g = x.createRadialGradient(86, 100, 4, 74, 114, 34); g.addColorStop(0, '#c98a63'); g.addColorStop(0.5, '#6e4032'); g.addColorStop(1, '#2a1614'); x.fillStyle = g; x.beginPath(); x.arc(74, 114, 30, 0, TAU); x.fill();
    for (const [a, b, q] of [[64, 104, 7], [82, 122, 8], [62, 126, 5], [86, 102, 4]]) { x.fillStyle = 'rgba(30,14,14,.6)'; x.beginPath(); x.arc(a, b, q, 0, TAU); x.fill(); x.strokeStyle = 'rgba(240,170,120,.5)'; x.lineWidth = 1.4; x.beginPath(); x.arc(a, b, q, 0.3, 2.4); x.stroke(); }
    x.strokeStyle = 'rgba(255,190,90,.9)'; x.lineWidth = 3; x.beginPath(); x.arc(74, 114, 30, 0.7, 3.3); x.stroke();
  },
];

export function SpellIcon({ i }: { i: number }) {
  const src = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d')!;
    PAINT[i](x, rng(97 + i * 53));
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    const v = x.createRadialGradient(88, 88, 62, 88, 88, 128); v.addColorStop(0, 'rgba(8,4,4,0)'); v.addColorStop(1, 'rgba(8,4,4,.62)'); x.fillStyle = v; x.fillRect(0, 0, S, S);
    return c.toDataURL('image/png');
  }, [i]);
  return <img src={src} alt="" draggable={false} />;
}

/** Bronze scrollwork that closes the spell panel at each end. */
export function PanelEnd({ flip }: { flip?: boolean }) {
  return (
    <svg className={'end' + (flip ? ' flip' : '')} viewBox="0 0 96 170" aria-hidden="true">
      <defs><linearGradient id={'br' + (flip ? 1 : 0)} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#efdcae" /><stop offset=".45" stopColor="#a8885a" /><stop offset="1" stopColor="#5e4a30" /></linearGradient></defs>
      <g fill={`url(#br${flip ? 1 : 0})`} stroke="#241a10" strokeWidth="1.2" strokeLinejoin="round">
        <path d="M96 3H70L58 0l5 15c-3 8-3 14 0 24 5 18 5 34-3 51-9 19-29 38-60 62v8c37-22 60-42 70-65 8-19 7-36 2-54-3-10-2-18 3-25l5-6h16z" />
        <path d="M58 48c-7 14-12 24-7 40-14 7-20 20-20 34 9-13 19-22 28-31-6-14-4-27-1-43z" />
        <path d="M44 110c-12 6-19 14-22 25-8 3-14 8-22 18 16-5 28-10 36-18 1-9 3-16 8-25z" />
        <path d="M75 95c3 22-4 38-22 56l-6 19h10l5-14c17-18 21-37 13-61z" />
      </g>
      <path d="M64 42c5 17 5 34-2 50-9 20-30 40-58 60" fill="none" stroke="#fff0c6" strokeWidth="1.1" opacity=".75" />
    </svg>
  );
}

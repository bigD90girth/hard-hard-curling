// Rendering: a bright noon arena drawn entirely with canvas 2D.
// The arena backdrop and the pebbled ice are pre-rendered once per rink into
// offscreen canvases (thousands of pebble dots, crowd heads, pine layers);
// stones, figures, brush trails and the HUD draw live every frame so the
// four cameras are just transforms over the same sheet.

import { SHEET, cloneStones, simulate, throwVelocity, mulberry32 } from './physics.js';
import { CALLS } from './ai.js';

export const W = 1280;
export const H = 480;

const SCALE_X = 26.3;
const SCALE_Y = 36;
export const sx = (x) => 56 + (x + 1) * SCALE_X;
export const sy = (y) => 258 + y * SCALE_Y;
export const worldFromScreen = (px, py) => ({
  x: (px - 56) / SCALE_X - 1,
  y: (py - 258) / SCALE_Y,
});

export const TEAM_COLORS = [
  { main: '#d8232a', dark: '#8f1218', light: '#ff6b5e', jacket: '#c1272d', name: 'RED' },
  { main: '#0e9aa7', dark: '#06616b', light: '#4fe3d0', jacket: '#0b7d8c', name: 'TEAL' },
];

const INK = '#10233b';
const PAPER = '#f4f8ff';

let bgCanvas = null;
let iceCanvas = null;
let bgKey = '';
const stoneSprites = [null, null];

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// ---------------------------------------------------------------- backdrop
function buildBackdrop(rink) {
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rng = mulberry32(1234 + rink.seed);

  // Noon sky wash behind the stands.
  const sky = g.createLinearGradient(0, 0, 0, 170);
  sky.addColorStop(0, '#7ec8f7');
  sky.addColorStop(0.55, '#cdeffb');
  sky.addColorStop(1, '#eef9ff');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);

  // Distant pine ridge.
  for (let layer = 0; layer < 2; layer++) {
    const baseY = 96 + layer * 22;
    g.fillStyle = layer ? '#1d5c3a' : '#2e7d4f';
    for (let x = -20; x < W + 20; x += 26 + rng() * 18) {
      const h = 44 + rng() * 42 - layer * 8;
      pine(g, x, baseY, h, layer ? '#17492d' : '#256b42');
    }
  }

  // Lodge silhouettes in both top corners, windows lit.
  lodge(g, 6, 44, 150, 74, rng);
  lodge(g, W - 156, 44, 150, 74, rng);

  // Crowd stand: stepped rows of heads and shoulders.
  const standY = 58;
  g.fillStyle = '#274b73';
  g.fillRect(150, standY, W - 300, 62);
  const skins = ['#f2c79b', '#d99e6a', '#a96b3f', '#7c4a28', '#ffd9b3'];
  const coats = ['#c1272d', '#1450c8', '#f2a007', '#0e9aa7', '#5b3a8c', '#e8e3d8', '#22384f', '#d86a92'];
  for (let row = 0; row < 4; row++) {
    const y = standY + 12 + row * 14;
    g.fillStyle = row % 2 ? '#1f4066' : '#2b5482';
    g.fillRect(150, y + 5, W - 300, 9);
    for (let x = 158; x < W - 158; x += 15) {
      if (rng() < 0.08) continue;
      const jx = x + (rng() - 0.5) * 4;
      g.fillStyle = coats[(rng() * coats.length) | 0];
      g.beginPath(); g.arc(jx, y + 7, 5.4, Math.PI, 0); g.fill();
      g.fillStyle = skins[(rng() * skins.length) | 0];
      g.beginPath(); g.arc(jx, y, 3.6, 0, Math.PI * 2); g.fill();
      if (rng() < 0.4) { // winter hats
        g.fillStyle = coats[(rng() * coats.length) | 0];
        g.beginPath(); g.arc(jx, y - 1.4, 3.8, Math.PI, 0); g.fill();
      }
    }
  }

  // Banner boards above and below the sheet.
  bannerRow(g, 0, 122, W, 26, rink, rng, ['HARD! HARD!', rink.name.toUpperCase(), 'SWEEP LEFT · BEND LEFT', 'NORTHERN ICE', 'BUTTON CLUB']);
  bannerRow(g, 0, 368, W, 26, rink, rng, ['GRANITE & GRIT', '8 ENDS', 'HAMMER LAST', rink.skip.toUpperCase() + ' SKIPS HERE', 'PEBBLE FRESH']);

  // Apron around the ice: painted concrete with skate scuffs.
  g.fillStyle = '#b9d4e8';
  g.fillRect(0, 148, W, 220);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 260; i++) {
    g.fillRect(rng() * W, 148 + rng() * 220, 8 + rng() * 30, 1.4);
  }
  // Side walkways with waiting players' benches and stone racks.
  for (const yy of [156, 352]) {
    g.fillStyle = '#8fb6d4';
    g.fillRect(0, yy, W, 8);
  }
  return c;
}

function pine(g, x, baseY, h, color) {
  g.fillStyle = '#4a3220';
  g.fillRect(x - 2, baseY - 6, 4, 8);
  g.fillStyle = color;
  for (let i = 0; i < 3; i++) {
    const w = h * (0.52 - i * 0.13);
    const y = baseY - 4 - i * h * 0.27;
    g.beginPath();
    g.moveTo(x - w / 2, y);
    g.lineTo(x + w / 2, y);
    g.lineTo(x, y - h * 0.42);
    g.closePath(); g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.beginPath();
  g.moveTo(x - h * 0.10, baseY - h * 0.80);
  g.lineTo(x + h * 0.10, baseY - h * 0.80);
  g.lineTo(x, baseY - h * 1.02);
  g.closePath(); g.fill();
}

function lodge(g, x, y, w, h, rng) {
  g.fillStyle = '#5a3d26';
  g.fillRect(x, y + h * 0.34, w, h * 0.66);
  g.fillStyle = '#6e4c30';
  for (let i = 0; i < 5; i++) g.fillRect(x, y + h * 0.34 + i * h * 0.14, w, 2);
  g.fillStyle = '#3d2817';
  g.beginPath();
  g.moveTo(x - 8, y + h * 0.38);
  g.lineTo(x + w / 2, y - 6);
  g.lineTo(x + w + 8, y + h * 0.38);
  g.closePath(); g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(x - 8, y + h * 0.38);
  g.lineTo(x + w / 2, y - 6);
  g.lineTo(x + w * 0.30, y + h * 0.38);
  g.closePath(); g.fill();
  for (let i = 0; i < 4; i++) {
    g.fillStyle = rng() < 0.8 ? '#ffd873' : '#2c3e50';
    g.fillRect(x + 12 + i * (w / 4), y + h * 0.52, 16, 18);
    g.strokeStyle = '#3d2817'; g.lineWidth = 2;
    g.strokeRect(x + 12 + i * (w / 4), y + h * 0.52, 16, 18);
  }
}

function bannerRow(g, x, y, w, h, rink, rng, texts) {
  const palette = ['#10233b', '#c1272d', '#1450c8', '#0b7d8c', '#f2a007', '#274b73'];
  const seg = w / texts.length;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < texts.length; i++) {
    g.fillStyle = palette[(i + rink.seed) % palette.length];
    g.fillRect(x + i * seg, y, seg, h);
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.fillRect(x + i * seg, y, seg, 4);
    g.fillStyle = '#ffffff';
    g.font = '900 15px "Arial Black", Arial, sans-serif';
    g.fillText(texts[i], x + i * seg + seg / 2, y + h / 2 + 1, seg - 14);
    g.strokeStyle = 'rgba(16,35,59,0.55)'; g.lineWidth = 2;
    g.strokeRect(x + i * seg + 1, y + 1, seg - 2, h - 2);
  }
  void rng;
}

// ---------------------------------------------------------------- ice sheet
function buildIce(rink) {
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rng = mulberry32(777 + rink.seed);
  const x0 = sx(-1.2), x1 = sx(43.2);
  const y0 = sy(-SHEET.halfWidth - 0.55), y1 = sy(SHEET.halfWidth + 0.55);

  // Ice body: bright blue-white with a noon sheen diagonal.
  const ice = g.createLinearGradient(x0, y0, x1, y1);
  ice.addColorStop(0, '#eaf6ff');
  ice.addColorStop(0.35, '#d7edfd');
  ice.addColorStop(0.62, '#c4e4fb');
  ice.addColorStop(1, '#e2f2fe');
  g.fillStyle = ice;
  rr(g, x0, y0, x1 - x0, y1 - y0, 14); g.fill();
  g.save();
  rr(g, x0, y0, x1 - x0, y1 - y0, 14); g.clip();

  // Alternating mow bands down the sheet so the middle never reads empty.
  for (let i = 0; i < 12; i++) {
    if (i % 2) continue;
    g.fillStyle = 'rgba(90,160,220,0.10)';
    g.fillRect(sx(i * 3.7 - 1), y0, 3.7 * SCALE_X, y1 - y0);
  }
  // Centre-ice logo ring and frozen-in sponsor paint under the surface.
  g.strokeStyle = 'rgba(20,80,200,0.32)';
  g.lineWidth = 7;
  g.beginPath(); g.ellipse(sx(17), sy(0), 150, 74, 0, 0, 6.29); g.stroke();
  g.strokeStyle = 'rgba(216,35,42,0.16)';
  g.lineWidth = 4;
  g.beginPath(); g.ellipse(sx(17), sy(0), 132, 63, 0, 0, 6.29); g.stroke();
  g.fillStyle = 'rgba(20,80,200,0.34)';
  g.font = '900 46px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center';
  g.fillText('HARD! HARD!', sx(17), sy(0) + 6);
  g.fillStyle = 'rgba(200,30,40,0.28)';
  g.font = '900 24px "Arial Black", Arial, sans-serif';
  g.fillText(rink.name.toUpperCase(), sx(17), sy(0) + 40);

  // Pebble: thousands of frozen droplets catching the light.
  for (let i = 0; i < 15000; i++) {
    const px = x0 + rng() * (x1 - x0);
    const py = y0 + rng() * (y1 - y0);
    const r = 0.8 + rng() * 1.9;
    g.fillStyle = rng() < 0.55 ? 'rgba(255,255,255,0.7)' : 'rgba(95,155,215,0.45)';
    g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
  }
  // Skate scratches and old sweep arcs.
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 130; i++) {
    g.lineWidth = 0.8 + rng();
    g.beginPath();
    const px = x0 + rng() * (x1 - x0), py = y0 + rng() * (y1 - y0);
    g.arc(px, py, 14 + rng() * 60, rng() * 6.28, rng() * 1.4 + 0.3);
    g.stroke();
  }
  // Sun sheen band.
  const sheen = g.createLinearGradient(x0, y0, x1, y0 + 190);
  sheen.addColorStop(0.42, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.52, 'rgba(255,255,255,0.30)');
  sheen.addColorStop(0.62, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(x0, y0, x1 - x0, y1 - y0);

  // Painted lines.
  const line = (wx, color, width, dash) => {
    g.strokeStyle = color; g.lineWidth = width;
    g.setLineDash(dash || []);
    g.beginPath(); g.moveTo(sx(wx), y0 + 4); g.lineTo(sx(wx), y1 - 4); g.stroke();
    g.setLineDash([]);
  };
  // House rings first (lines paint over them, as on real ice).
  const hx = sx(SHEET.teeX), hy = sy(0);
  const ring = (r, color) => {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(hx, hy, r * SCALE_X, r * SCALE_Y * 0.9, 0, 0, Math.PI * 2);
    g.fill();
  };
  ring(1.83, '#1450c8');
  ring(1.22, '#f7fbff');
  ring(0.61, '#d8232a');
  ring(0.20, '#f7fbff');
  // Ring shading + speckle so the paint reads as frozen, not flat vector.
  g.save();
  g.beginPath(); g.ellipse(hx, hy, 1.83 * SCALE_X, 1.83 * SCALE_Y, 0, 0, Math.PI * 2); g.clip();
  const shade = g.createLinearGradient(hx - 50, hy - 70, hx + 50, hy + 70);
  shade.addColorStop(0, 'rgba(255,255,255,0.28)');
  shade.addColorStop(0.55, 'rgba(255,255,255,0)');
  shade.addColorStop(1, 'rgba(10,40,90,0.20)');
  g.fillStyle = shade;
  g.fillRect(hx - 60, hy - 80, 120, 160);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(90,140,200,0.35)';
    g.beginPath();
    g.arc(hx + (rng() - 0.5) * 96, hy + (rng() - 0.5) * 132, 0.8 + rng() * 1.2, 0, 6.29);
    g.fill();
  }
  g.restore();

  line(SHEET.hogX, '#d8232a', 7);                    // far hog line
  line(8.4, '#d8232a', 7);                           // near hog line
  line(SHEET.teeX, 'rgba(16,35,59,0.65)', 3);
  line(SHEET.backX, 'rgba(16,35,59,0.65)', 3);
  // Centre line the length of the sheet.
  g.strokeStyle = 'rgba(16,35,59,0.5)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(x0 + 6, hy); g.lineTo(x1 - 6, hy); g.stroke();
  // Side lines.
  g.strokeStyle = '#1450c8'; g.lineWidth = 4;
  for (const sgn of [-1, 1]) {
    g.beginPath();
    g.moveTo(x0 + 4, sy(sgn * SHEET.halfWidth));
    g.lineTo(x1 - 4, sy(sgn * SHEET.halfWidth));
    g.stroke();
  }
  // Free guard zone tint between hog and tee, outside the house.
  g.fillStyle = 'rgba(242,160,7,0.17)';
  g.fillRect(sx(SHEET.hogX), sy(-SHEET.halfWidth),
    sx(SHEET.teeX) - sx(SHEET.hogX), SHEET.halfWidth * 2 * SCALE_Y);
  g.strokeStyle = 'rgba(190,120,0,0.65)';
  g.lineWidth = 2.5;
  g.setLineDash([9, 7]);
  g.strokeRect(sx(SHEET.hogX), sy(-SHEET.halfWidth),
    sx(SHEET.teeX) - sx(SHEET.hogX), SHEET.halfWidth * 2 * SCALE_Y);
  g.setLineDash([]);
  g.fillStyle = 'rgba(146,96,0,0.75)';
  g.font = '900 12px Arial, sans-serif';
  g.textAlign = 'left';
  g.fillText('FREE GUARD ZONE', sx(SHEET.hogX) + 6, sy(-SHEET.halfWidth) + 15);

  // Hacks: two rubber footholds at the delivery end.
  for (const sgn of [-1, 1]) {
    g.fillStyle = '#22384f';
    rr(g, sx(SHEET.hackX) - 16, sy(sgn * 0.28) - 5, 30, 10, 4); g.fill();
    g.fillStyle = '#f2a007';
    g.fillRect(sx(SHEET.hackX) - 16, sy(sgn * 0.28) - 5, 6, 10);
  }
  g.restore();

  // Ice edge: bevel + drop shadow onto the apron.
  g.strokeStyle = 'rgba(70,130,180,0.8)'; g.lineWidth = 3;
  rr(g, x0, y0, x1 - x0, y1 - y0, 14); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.5;
  rr(g, x0 + 2, y0 + 2, x1 - x0 - 4, y1 - y0 - 4, 12); g.stroke();
  return c;
}

// ---------------------------------------------------------------- stones
function stoneSprite(team) {
  if (stoneSprites[team]) return stoneSprites[team];
  const S = 96;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rng = mulberry32(42 + team * 17);
  const cx = S / 2, cy = S / 2, r = 44;

  // Granite body with a lit top-left and a dark running band.
  const body = g.createRadialGradient(cx - 14, cy - 16, 6, cx, cy, r);
  body.addColorStop(0, '#9fb2c4');
  body.addColorStop(0.45, '#64788c');
  body.addColorStop(0.82, '#3d4f61');
  body.addColorStop(1, '#26343f');
  g.fillStyle = body;
  g.beginPath(); g.arc(cx, cy, r, 0, 6.29); g.fill();
  // Speckle: quartz and mica flecks in the granite.
  for (let i = 0; i < 650; i++) {
    const a = rng() * 6.283, d = Math.sqrt(rng()) * (r - 3);
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.55)'
      : rng() < 0.5 ? 'rgba(20,30,40,0.55)' : 'rgba(190,215,235,0.5)';
    g.beginPath();
    g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0.7 + rng() * 1.5, 0, 6.29);
    g.fill();
  }
  // Bevel rings.
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 3;
  g.beginPath(); g.arc(cx, cy, r - 4, 0, 6.29); g.stroke();
  g.strokeStyle = 'rgba(10,20,30,0.55)'; g.lineWidth = 5;
  g.beginPath(); g.arc(cx, cy, r - 10, 0, 6.29); g.stroke();
  const top = g.createRadialGradient(cx - 10, cy - 12, 4, cx, cy, r - 14);
  top.addColorStop(0, '#b8c9d9');
  top.addColorStop(1, '#70869c');
  g.fillStyle = top;
  g.beginPath(); g.arc(cx, cy, r - 14, 0, 6.29); g.fill();
  for (let i = 0; i < 320; i++) {
    const a = rng() * 6.283, d = Math.sqrt(rng()) * (r - 17);
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.45)' : 'rgba(30,45,60,0.4)';
    g.beginPath();
    g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0.6 + rng() * 1.2, 0, 6.29);
    g.fill();
  }

  // Handle: two posts and a coloured grip, the team's identity.
  const col = TEAM_COLORS[team];
  g.fillStyle = '#1c2833';
  g.beginPath(); g.arc(cx, cy, 11, 0, 6.29); g.fill();
  g.fillStyle = col.dark;
  rr(g, cx - 26, cy - 8, 10, 16, 4); g.fill();
  rr(g, cx + 16, cy - 8, 10, 16, 4); g.fill();
  const grip = g.createLinearGradient(cx, cy - 10, cx, cy + 10);
  grip.addColorStop(0, col.light);
  grip.addColorStop(0.45, col.main);
  grip.addColorStop(1, col.dark);
  g.fillStyle = grip;
  rr(g, cx - 27, cy - 9, 54, 18, 9); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.55)';
  rr(g, cx - 22, cy - 7, 44, 5, 3); g.fill();
  stoneSprites[team] = c;
  return c;
}

const STONE_PX = 15;

function drawStone(g, s, highlight) {
  const px = sx(s.x), py = sy(s.y);
  // Soft contact shadow, offset away from the noon sun.
  g.fillStyle = 'rgba(20,50,90,0.30)';
  g.beginPath();
  g.ellipse(px + 4, py + 6, STONE_PX * 1.02, STONE_PX * 0.72, 0, 0, 6.29);
  g.fill();
  if (highlight) {
    g.strokeStyle = 'rgba(255,210,63,0.95)';
    g.lineWidth = 3;
    g.setLineDash([6, 5]);
    g.beginPath(); g.arc(px, py, STONE_PX + 6, 0, 6.29); g.stroke();
    g.setLineDash([]);
  }
  g.save();
  g.translate(px, py);
  g.rotate(s.angle || 0);
  const img = stoneSprite(s.team);
  g.drawImage(img, -STONE_PX, -STONE_PX, STONE_PX * 2, STONE_PX * 2);
  g.restore();
}

// ---------------------------------------------------------------- people
function drawPerson(g, px, py, scale, team, pose, t) {
  const col = TEAM_COLORS[team];
  const s = scale;
  const stride = pose === 'sweep' ? Math.sin(t * 11 + px) : 0;
  const lean = pose === 'sweep' ? 0.34 : pose === 'throw' ? 0.5 : 0.06;

  g.fillStyle = 'rgba(20,50,90,0.28)';
  g.beginPath(); g.ellipse(px + 3 * s, py + 2 * s, 13 * s, 5 * s, 0, 0, 6.29); g.fill();

  // Legs in black curling pants, one slider shoe pale.
  g.strokeStyle = '#1b2634';
  g.lineWidth = 5.5 * s;
  g.lineCap = 'round';
  const hipY = py - 17 * s;
  g.beginPath();
  g.moveTo(px, hipY);
  g.lineTo(px - 7 * s + stride * 5 * s, py - 1 * s);
  g.moveTo(px, hipY);
  g.lineTo(px + 8 * s - stride * 5 * s, py - 1 * s);
  g.stroke();
  g.fillStyle = '#e8eef4';
  g.beginPath(); g.ellipse(px + 9 * s - stride * 5 * s, py, 5 * s, 2.4 * s, 0, 0, 6.29); g.fill();
  g.fillStyle = '#11181f';
  g.beginPath(); g.ellipse(px - 8 * s + stride * 5 * s, py, 5 * s, 2.4 * s, 0, 0, 6.29); g.fill();

  // Torso: team jacket leaning into the work, white chest stripe.
  const shoulderX = px + Math.sin(lean) * 16 * s;
  const shoulderY = hipY - Math.cos(lean) * 16 * s;
  g.strokeStyle = col.jacket;
  g.lineWidth = 11 * s;
  g.beginPath(); g.moveTo(px, hipY); g.lineTo(shoulderX, shoulderY); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 3 * s;
  const midX = px + Math.sin(lean) * 9 * s, midY = hipY - Math.cos(lean) * 9 * s;
  g.beginPath();
  g.moveTo(midX - 5 * s, midY + 2 * s);
  g.lineTo(midX + 5 * s, midY - 2 * s);
  g.stroke();

  // Head with team cap.
  const headX = shoulderX + Math.sin(lean) * 7 * s;
  const headY = shoulderY - Math.cos(lean) * 7 * s;
  g.fillStyle = '#f0c297';
  g.beginPath(); g.arc(headX, headY, 5.6 * s, 0, 6.29); g.fill();
  g.fillStyle = col.dark;
  g.beginPath(); g.arc(headX, headY - 1.2 * s, 5.8 * s, Math.PI * 1.02, Math.PI * 2.02); g.fill();
  g.fillRect(headX + 2 * s, headY - 2.6 * s, 7 * s, 2.2 * s);

  return { shoulderX, shoulderY, headX, headY };
}

function drawBroom(g, handX, handY, brushX, brushY, team, wobble) {
  const col = TEAM_COLORS[team];
  g.strokeStyle = '#7a5a34';
  g.lineWidth = 3.2;
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(handX, handY); g.lineTo(brushX, brushY); g.stroke();
  // Brush head scrubbing the ice, angled by the sweep stroke.
  g.save();
  g.translate(brushX, brushY);
  g.rotate(wobble);
  g.fillStyle = col.main;
  rr(g, -11, -4, 22, 8, 3); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = -8; i <= 8; i += 4) g.fillRect(i, 3, 2, 4);
  g.restore();
}

// ---------------------------------------------------------------- cameras
function cameraTransform(state) {
  const run = state.stones.find((s) => s.id === state.runningId && !s.dead);
  switch (state.camera) {
    case 'broadcast': {
      const fx = run ? Math.max(430, Math.min(1010, sx(run.x))) : 720;
      return { z: 1.5, fx, fy: 262 };
    }
    case 'house':
      return { z: 2.25, fx: sx(SHEET.teeX) - 30, fy: 258 };
    case 'chase': {
      const fx = run ? sx(run.x) : sx(SHEET.teeX) - 120;
      const fy = run ? sy(run.y) : 258;
      return { z: 2.0, fx, fy };
    }
    default:
      return { z: 1, fx: W / 2, fy: 252 };
  }
}

// ---------------------------------------------------------------- HUD bits
function hammerIcon(g, x, y, s) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.6);
  g.fillStyle = '#8a5a2b';
  g.fillRect(-2 * s, -2 * s, 4 * s, 17 * s);
  g.fillStyle = '#d7dee6';
  rr(g, -9 * s, -10 * s, 18 * s, 9 * s, 2 * s); g.fill();
  g.fillStyle = '#93a5b5';
  g.fillRect(-9 * s, -4 * s, 18 * s, 3 * s);
  g.restore();
}

function text(g, str, x, y, font, color, align = 'left') {
  g.font = font;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(str, x, y);
}

const FONT_BLACK = (n) => `900 ${n}px "Arial Black", Arial, sans-serif`;
const FONT_BOLD = (n) => `700 ${n}px Arial, sans-serif`;

function drawScorebug(g, st) {
  // Top broadcast bar.
  const grad = g.createLinearGradient(0, 0, 0, 52);
  grad.addColorStop(0, '#16283f');
  grad.addColorStop(1, '#0b1728');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, 52);
  g.fillStyle = '#f2a007';
  g.fillRect(0, 52, W, 3);

  text(g, 'HARD! HARD!', 16, 20, FONT_BLACK(21), '#ffffff');
  text(g, 'directional-sweeping curling', 17, 40, FONT_BOLD(11), '#9fc6e8');

  // End + hammer.
  rr(g, 252, 7, 118, 38, 6);
  g.fillStyle = '#1e3a5c'; g.fill();
  text(g, `END ${st.end} / 8`, 311, 20, FONT_BLACK(17), '#ffffff', 'center');
  text(g, st.phase === 'over' ? 'FINAL' : `stone ${Math.min(16, st.delivered + 1)} of 16`,
    311, 38, FONT_BOLD(11), '#9fc6e8', 'center');

  // Teams, scores, hammer, stones remaining.
  for (let team = 0; team < 2; team++) {
    const x = 386 + team * 300;
    const col = TEAM_COLORS[team];
    rr(g, x, 7, 286, 38, 6);
    g.fillStyle = st.turn === team && st.mode !== 'menu' ? '#274b73' : '#16283f';
    g.fill();
    g.strokeStyle = col.main; g.lineWidth = 2.5;
    rr(g, x, 7, 286, 38, 6); g.stroke();
    g.fillStyle = col.main;
    g.beginPath(); g.arc(x + 20, 26, 11, 0, 6.29); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    rr(g, x + 12, 23, 16, 5, 2.5); g.fill();
    text(g, st.names[team].toUpperCase(), x + 40, 19, FONT_BLACK(14), '#ffffff');
    text(g, team === 0 ? (st.twoPlayer ? 'PLAYER 1' : 'YOU') : (st.twoPlayer ? 'PLAYER 2' : st.rink.skip.toUpperCase()),
      x + 40, 37, FONT_BOLD(10), '#9fc6e8');
    text(g, String(st.scores[team]), x + 196, 26, FONT_BLACK(28), '#ffffff', 'center');
    if (st.hammer === team) {
      hammerIcon(g, x + 228, 24, 1.05);
      text(g, 'HAMMER', x + 228, 42, FONT_BOLD(8.5), '#ffd23f', 'center');
    }
    // Stones remaining pips.
    const left = 8 - st.thrown[team];
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i < left ? col.light : 'rgba(255,255,255,0.18)';
      g.beginPath(); g.arc(x + 246 + (i % 4) * 10, 17 + Math.floor(i / 4) * 13, 3.6, 0, 6.29); g.fill();
    }
  }

  // Rink / ice / AI / camera readout.
  text(g, st.rink.name.toUpperCase(), 1264, 16, FONT_BLACK(13), '#ffffff', 'right');
  text(g, `ICE ${st.rink.iceLabel} · AI ${st.rink.aiLabel} · CAM ${st.camera.toUpperCase()} [C]`,
    1264, 33, FONT_BOLD(11), '#9fc6e8', 'right');
  text(g, st.muted ? 'SOUND OFF [M]' : 'SOUND ON [M]', 1264, 46, FONT_BOLD(9.5), '#6f93b5', 'right');
}

function drawBottomBar(g, st) {
  const y = 396;
  const grad = g.createLinearGradient(0, y, 0, H);
  grad.addColorStop(0, '#16283f');
  grad.addColorStop(1, '#0b1728');
  g.fillStyle = grad;
  g.fillRect(0, y, W, H - y);
  g.fillStyle = '#f2a007';
  g.fillRect(0, y, W, 3);
  st.uiButtons = [];

  if (st.mode === 'menu') {
    text(g, 'Pick a rink, then play. Sweep beside the stone to bend it — that is the whole game, and it is enough.',
      640, y + 42, FONT_BOLD(15), '#d7e9f8', 'center');
    return;
  }

  // Shot-call buttons.
  CALLS.forEach((call, i) => {
    const bx = 14 + i * 118, by = y + 12, bw = 110, bh = 40;
    const active = st.aim.call === call.id;
    const enabled = st.phase === 'aim' && st.humanTurn;
    rr(g, bx, by, bw, bh, 7);
    g.fillStyle = active ? '#f2a007' : enabled ? '#1e3a5c' : '#14253c';
    g.fill();
    g.strokeStyle = active ? '#ffd23f' : '#3d648f';
    g.lineWidth = active ? 3 : 1.5;
    rr(g, bx, by, bw, bh, 7); g.stroke();
    text(g, `${call.key} ${call.label}`, bx + bw / 2, by + 14, FONT_BLACK(14),
      active ? '#10233b' : '#ffffff', 'center');
    text(g, call.hint, bx + bw / 2, by + 30, FONT_BOLD(9.5),
      active ? '#5c4300' : '#9fc6e8', 'center');
    st.uiButtons.push({ id: 'call:' + call.id, x: bx, y: by, w: bw, h: bh });
  });

  // Weight meter with curling zones.
  const mx = 620, mw = 300, my = y + 16;
  text(g, 'WEIGHT', mx, my - 2, FONT_BLACK(11), '#9fc6e8');
  const zones = [
    [0.00, 0.30, '#3d648f', 'GUARD'],
    [0.30, 0.58, '#0e9aa7', 'DRAW'],
    [0.58, 0.78, '#f2a007', 'HIT'],
    [0.78, 1.00, '#d8232a', 'PEEL'],
  ];
  for (const [a, b, color, label] of zones) {
    g.fillStyle = color;
    g.fillRect(mx + a * mw, my + 6, (b - a) * mw - 2, 15);
    text(g, label, mx + ((a + b) / 2) * mw, my + 14, FONT_BOLD(9), '#ffffff', 'center');
  }
  const wNorm = Math.max(0, Math.min(1, (st.aim.carry + 4.5) / 13));
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(mx + wNorm * mw, my + 2);
  g.lineTo(mx + wNorm * mw - 6, my - 7);
  g.lineTo(mx + wNorm * mw + 6, my - 7);
  g.closePath(); g.fill();
  g.fillRect(mx + wNorm * mw - 1.5, my + 4, 3, 19);
  text(g, 'UP/DN weight · mouse aim · Q/E turn', mx, my + 34, FONT_BOLD(10.5), '#9fc6e8');

  // Turn indicator.
  const tx = 952, ty = y + 32;
  g.strokeStyle = '#ffd23f'; g.lineWidth = 3.5;
  g.beginPath();
  const dir = st.aim.spin >= 0 ? 1 : -1;
  g.arc(tx, ty, 15, dir > 0 ? 0.4 : Math.PI - 0.4, dir > 0 ? Math.PI * 1.55 : Math.PI * 0.45, dir < 0);
  g.stroke();
  const ah = dir > 0 ? Math.PI * 1.55 : Math.PI * 0.45;
  g.fillStyle = '#ffd23f';
  g.beginPath();
  g.arc(tx + Math.cos(ah) * 15, ty + Math.sin(ah) * 15, 4.5, 0, 6.29);
  g.fill();
  text(g, st.aim.spin >= 0 ? 'CURLS DOWN' : 'CURLS UP', tx, ty + 28, FONT_BOLD(9.5), '#ffd23f', 'center');

  // Sweeper stamina.
  const stamina = st.stamina[st.turn] / 100;
  text(g, 'SWEEPERS', 1006, y + 14, FONT_BLACK(11), '#9fc6e8');
  rr(g, 1006, y + 22, 150, 13, 6);
  g.fillStyle = '#14253c'; g.fill();
  rr(g, 1006, y + 22, Math.max(10, 150 * stamina), 13, 6);
  g.fillStyle = stamina > 0.45 ? '#37d67a' : stamina > 0.2 ? '#f2a007' : '#d8232a';
  g.fill();
  text(g, st.phase === 'running'
    ? (st.sweeping ? `BENDING ${st.sweepSide < 0 ? 'UP' : 'DOWN'} — HARD! HARD!` : 'hold mouse beside the stone to bend it')
    : `pebble wear ${Math.round(st.wear * 100)}% — late stones curl more`,
  1006, y + 50, FONT_BOLD(10.5), st.sweeping ? '#ffd23f' : '#9fc6e8');

  // Message line.
  if (st.message) {
    text(g, st.message, 14, y + 68, FONT_BOLD(13.5), '#ffffff');
  }
  text(g, 'H help · P pause · R restart', 1266, y + 68, FONT_BOLD(10.5), '#6f93b5', 'right');
}

// ---------------------------------------------------------------- overlays
function panel(g, x, y, w, h) {
  g.fillStyle = 'rgba(8,20,36,0.88)';
  rr(g, x, y, w, h, 14); g.fill();
  g.strokeStyle = '#f2a007'; g.lineWidth = 2.5;
  rr(g, x, y, w, h, 14); g.stroke();
}

function drawMenu(g, st) {
  g.fillStyle = 'rgba(10,28,48,0.42)';
  g.fillRect(0, 55, W, 341);
  panel(g, 44, 74, 520, 304);
  text(g, 'HARD! HARD!', 72, 116, FONT_BLACK(46), '#ffffff');
  text(g, 'Brush left of the stone, it bends left.', 74, 150, FONT_BOLD(17), '#ffd23f');
  text(g, 'Brush right, it bends right. Your mouse is the steering', 74, 174, FONT_BOLD(14.5), '#d7e9f8');
  text(g, 'wheel — the sweepers just pay for it in stamina.', 74, 194, FONT_BOLD(14.5), '#d7e9f8');
  text(g, '8 ends · 8 stones a side · hammer · free guard zone', 74, 224, FONT_BOLD(13), '#9fc6e8');
  text(g, '5 shot calls · 4 cameras · 6 rinks · 12 practice shots', 74, 244, FONT_BOLD(13), '#9fc6e8');

  const buttons = [
    ['play', st.twoPlayer ? 'PLAY 2P MATCH' : 'PLAY MATCH', '#d8232a'],
    ['practice', 'PRACTICE · 12 CALLED SHOTS', '#1450c8'],
    ['twoplayer', st.twoPlayer ? '2P LOCAL: ON' : '2P LOCAL: OFF', '#274b73'],
  ];
  buttons.forEach(([id, label, color], i) => {
    const bx = 72, by = 262 + i * 0 + (i === 2 ? 0 : 0);
    const x = i === 2 ? 330 : 72 + i * 0;
    void bx; void by;
    const px = i < 2 ? 72 : 356;
    const py = i < 2 ? 262 + i * 48 : 310;
    const pw = i < 2 ? 270 : 180;
    rr(g, px, py, pw, 40, 8);
    g.fillStyle = color; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.65)'; g.lineWidth = 1.5;
    rr(g, px, py, pw, 40, 8); g.stroke();
    text(g, label, px + pw / 2, py + 21, FONT_BLACK(14.5), '#ffffff', 'center');
    st.uiButtons.push({ id, x: px, y: py, w: pw, h: 40 });
    void x;
  });

  // Ladder of rinks.
  panel(g, 600, 74, 636, 304);
  text(g, 'THE LADDER — beat a skip, take their ice', 626, 98, FONT_BLACK(16), '#ffffff');
  st.rinks.forEach((rink, i) => {
    const ry = 116 + i * 42;
    const locked = i > st.unlocked;
    const selected = i === st.rinkIdx;
    rr(g, 622, ry, 592, 36, 7);
    g.fillStyle = selected ? '#f2a007' : locked ? 'rgba(30,58,92,0.45)' : '#1e3a5c';
    g.fill();
    if (selected) { g.strokeStyle = '#ffd23f'; g.lineWidth = 2.5; rr(g, 622, ry, 592, 36, 7); g.stroke(); }
    const ink = selected ? '#10233b' : locked ? '#6f93b5' : '#ffffff';
    const sub = selected ? '#5c4300' : '#9fc6e8';
    text(g, `${i + 1}`, 642, ry + 19, FONT_BLACK(17), ink, 'center');
    text(g, rink.name, 668, ry + 14, FONT_BLACK(14.5), ink);
    text(g, `skip ${rink.skip}`, 668, ry + 28, FONT_BOLD(10.5), sub);
    text(g, `ICE ${rink.iceLabel}`, 920, ry + 19, FONT_BOLD(12), ink, 'center');
    text(g, `AI ${rink.aiLabel}`, 1030, ry + 19, FONT_BOLD(12), ink, 'center');
    text(g, locked ? 'LOCKED' : st.cleared[i] ? 'BEATEN ✓' : 'OPEN', 1148, ry + 19, FONT_BLACK(12), ink, 'center');
    if (!locked) st.uiButtons.push({ id: 'rink:' + i, x: 622, y: ry, w: 592, h: 36 });
  });
}

function drawHelp(g, st) {
  panel(g, 300, 70, 680, 316);
  text(g, 'HOW TO PLAY', 640, 100, FONT_BLACK(24), '#ffffff', 'center');
  const lines = [
    ['Aim', 'Mouse sets the line. UP / DN set weight. Q / E flip the turn.'],
    ['Throw', 'Hold SPACE or mouse: the delivery needle sweeps. Release in'],
    ['', 'the green to throw it clean — early is light, late is heavy.'],
    ['Sweep', 'While the stone runs, hold the mouse beside it. Brush above'],
    ['', 'the stone bends it up, below bends it down. Distance = effort.'],
    ['', 'Sweeping also carries the stone farther. Watch the stamina.'],
    ['Calls', '1 Draw · 2 Guard · 3 Takeout · 4 Freeze · 5 Raise.'],
    ['Rules', '8 ends, hammer to the team that did not score, blank keeps it.'],
    ['', 'First 5 stones: opponent guards in the free guard zone are safe.'],
    ['Keys', 'C camera · P pause · M mute · R restart · H this help.'],
  ];
  lines.forEach(([k, v], i) => {
    text(g, k, 340, 136 + i * 23, FONT_BLACK(13), '#ffd23f');
    text(g, v, 420, 136 + i * 23, FONT_BOLD(13.5), '#eaf3fc');
  });
  text(g, 'press H or click to close', 640, 368, FONT_BOLD(12), '#9fc6e8', 'center');
  void st;
}

function drawBanner(g, st) {
  if (!st.banner) return;
  g.fillStyle = 'rgba(8,20,36,0.55)';
  g.fillRect(0, 150, W, 150);
  text(g, st.banner.title, 640, 205, FONT_BLACK(44), '#ffffff', 'center');
  text(g, st.banner.sub, 640, 248, FONT_BOLD(18), '#ffd23f', 'center');
  if (st.banner.hint) text(g, st.banner.hint, 640, 280, FONT_BOLD(13), '#d7e9f8', 'center');
}

// ---------------------------------------------------------------- main draw
export function draw(g, st) {
  const key = st.rink.name;
  if (key !== bgKey) {
    bgCanvas = buildBackdrop(st.rink);
    iceCanvas = buildIce(st.rink);
    bgKey = key;
  }
  g.drawImage(bgCanvas, 0, 0);

  const cam = cameraTransform(st);
  g.save();
  g.translate(W / 2, 252);
  g.scale(cam.z, cam.z);
  g.translate(-cam.fx, -cam.fy);

  g.drawImage(iceCanvas, 0, 0);

  // Brush trail: glossy streaks where the brooms have been, fading out.
  for (const t of st.trail) {
    // Melted brush streaks: saturated wet-ice blue with a white core, so the
    // steering path reads even at duel scale.
    const a = Math.max(0, t.life);
    g.fillStyle = `rgba(30,130,220,${a * 0.42})`;
    g.beginPath();
    g.ellipse(sx(t.x), sy(t.y), 21, 8.5, t.ang, 0, 6.29);
    g.fill();
    g.fillStyle = `rgba(140,220,255,${a * 0.65})`;
    g.beginPath();
    g.ellipse(sx(t.x), sy(t.y), 15, 5, t.ang, 0, 6.29);
    g.fill();
    g.fillStyle = `rgba(255,255,255,${a * 0.85})`;
    g.beginPath();
    g.ellipse(sx(t.x), sy(t.y), 9, 2.6, t.ang, 0, 6.29);
    g.fill();
  }

  // Aim preview: dashed line plus a simulated curl path and ghost stone.
  if (st.phase === 'aim' && st.humanTurn && st.mode !== 'menu') {
    const aim = st.aim;
    g.strokeStyle = 'rgba(16,35,59,0.55)';
    g.lineWidth = 2;
    g.setLineDash([7, 7]);
    g.beginPath();
    g.moveTo(sx(SHEET.hackX), sy(0));
    g.lineTo(sx(aim.x), sy(aim.y));
    g.stroke();
    g.setLineDash([]);
    // Skip's broom target.
    g.strokeStyle = '#f2a007'; g.lineWidth = 3;
    g.beginPath(); g.arc(sx(aim.x), sy(aim.y), 13, 0, 6.29); g.stroke();
    g.beginPath();
    g.moveTo(sx(aim.x) - 18, sy(aim.y)); g.lineTo(sx(aim.x) + 18, sy(aim.y));
    g.moveTo(sx(aim.x), sy(aim.y) - 18); g.lineTo(sx(aim.x), sy(aim.y) + 18);
    g.stroke();

    const ghost = cloneStones(st.stones.filter((s) => !s.dead));
    const probe = {
      team: st.turn, x: SHEET.hackX, y: 0, vx: 0, vy: 0, spin: aim.spin,
      angle: 0, moving: true, dead: false, thrown: true, touched: false, id: 998,
    };
    const v = throwVelocity(SHEET.hackX, 0, aim.x, aim.y, aim.carry, st.rink.friction);
    probe.vx = v.vx; probe.vy = v.vy;
    ghost.push(probe);
    const path = [];
    for (let i = 0; i < 26; i++) {
      simulate(ghost, { friction: st.rink.friction, wear: st.wear }, 0.42);
      path.push({ x: probe.x, y: probe.y });
      if (!probe.moving || probe.dead) break;
    }
    g.fillStyle = 'rgba(242,160,7,0.85)';
    path.forEach((p, i) => {
      g.beginPath();
      g.arc(sx(p.x), sy(p.y), 2.6 + i * 0.08, 0, 6.29);
      g.fill();
    });
    if (!probe.dead) {
      g.globalAlpha = 0.45;
      drawStone(g, { ...probe, angle: 1.2 }, false);
      g.globalAlpha = 1;
    }
  }

  // Idle teammates along the boards, both ends, for a lived-in sheet.
  const idleSpots = [
    { team: 0, x: -0.55, y: -1.75 }, { team: 1, x: -0.55, y: 1.75 },
    { team: 1, x: 42.75, y: -1.6 }, { team: 0, x: 42.75, y: 1.6 },
  ];
  for (const p of idleSpots) {
    drawPerson(g, sx(p.x), sy(p.y) + 14, 0.92, p.team, 'stand', st.time);
  }

  // Skip at the house holding the target broom (aim) or watching (running).
  const skipTeam = st.turn;
  const skipY = st.phase === 'aim' ? st.aim.y : 0;
  const skip = drawPerson(g, sx(SHEET.teeX + 2.35), sy(skipY) + 16, 1.0, skipTeam, 'stand', st.time);
  drawBroom(g, skip.shoulderX, skip.shoulderY + 4,
    sx(SHEET.teeX + 2.0), sy(skipY) + 14, skipTeam, 0.15);

  // Thrower crouched in the hack while aiming / charging.
  if ((st.phase === 'aim' || st.phase === 'charge') && st.mode !== 'menu') {
    const slide = st.phase === 'charge' ? Math.min(1, st.charge.t * 1.6) * 46 : 0;
    const thrower = drawPerson(g, sx(SHEET.hackX) - 20 + slide, sy(0) + 16, 1.0, st.turn, 'throw', st.time);
    g.strokeStyle = TEAM_COLORS[st.turn].jacket;
    g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(thrower.shoulderX, thrower.shoulderY + 3);
    g.lineTo(sx(SHEET.hackX) + slide, sy(0) + 4);
    g.stroke();
    drawStone(g, {
      team: st.turn, x: SHEET.hackX + slide / SCALE_X, y: 0, angle: st.aim.spin * 0.7,
    }, false);
  }

  // Spare stones racked along the near side, the way a real sheet keeps them.
  for (let i = 0; i < 8; i++) {
    drawStone(g, { team: i % 2, x: 4.2 + i * 1.05, y: 2.02, angle: i * 0.8 }, false);
  }

  // Stones in play, counting stones ringed.
  const counting = new Set(st.counting || []);
  const sorted = [...st.stones].filter((s) => !s.dead)
    .sort((a, b) => a.y - b.y);
  for (const s of sorted) drawStone(g, s, counting.has(s.id));

  // Sweepers flanking the running stone, brushes on the bend side.
  const run = st.stones.find((s) => s.id === st.runningId && !s.dead);
  if (run && (st.phase === 'running' || st.staged)) {
    const sp = Math.hypot(run.vx, run.vy) || 1;
    const ux = run.vx / sp, uy = run.vy / sp;
    const side = st.sweepSide || 1;
    for (let i = 0; i < 2; i++) {
      const back = 0.95 + i * 0.85;
      const lat = side * (0.72 + i * 0.16);
      const px = sx(run.x - ux * back - uy * lat * 0.4);
      const py = sy(run.y - uy * back + lat) + 15;
      const person = drawPerson(g, px, py, 1.18, run.team, 'sweep', st.time + i * 0.7);
      const wobble = Math.sin(st.time * 17 + i * 2.1) * 0.5;
      const brushX = sx(run.x + ux * 0.42) + wobble * 7;
      const brushY = sy(run.y + side * 0.34) + 9;
      drawBroom(g, person.shoulderX + 6, person.shoulderY + 6, brushX, brushY, run.team, wobble * 0.6);
      if (st.sweeping) {
        // Ice spray off the brush.
        g.fillStyle = 'rgba(255,255,255,0.8)';
        for (let k = 0; k < 5; k++) {
          const a = (st.time * 13 + k * 1.7 + i) % 6.28;
          g.beginPath();
          g.arc(brushX + Math.cos(a) * 13, brushY - 3 + Math.abs(Math.sin(a)) * -7, 1.8, 0, 6.29);
          g.fill();
        }
      }
    }
    // Bend direction arrow over the stone: the mechanic, readable at a glance.
    if (st.sweeping || st.staged) {
      // Curved bend arrow ahead of the stone, with a labelled chip.
      const ax = sx(run.x) + 26, ay = sy(run.y);
      g.strokeStyle = '#f2a007';
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo(ax + 34, ay + side * 6, ax + 52, ay + side * 34);
      g.stroke();
      g.strokeStyle = '#10233b';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo(ax + 34, ay + side * 6, ax + 52, ay + side * 34);
      g.stroke();
      g.fillStyle = '#f2a007';
      g.beginPath();
      g.moveTo(ax + 52, ay + side * 48);
      g.lineTo(ax + 38, ay + side * 30);
      g.lineTo(ax + 64, ay + side * 28);
      g.closePath(); g.fill();
      g.strokeStyle = '#10233b'; g.lineWidth = 1.6; g.stroke();
      const label = side < 0 ? 'BEND UP' : 'BEND DOWN';
      rr(g, ax + 66, ay + side * 34 - 13, 104, 26, 6);
      g.fillStyle = '#10233b'; g.fill();
      text(g, label, ax + 118, ay + side * 34 + 1, FONT_BLACK(13), '#ffd23f', 'center');
    }
  }

  // Ice spray particles from collisions.
  for (const p of st.particles) {
    g.fillStyle = `rgba(255,255,255,${Math.max(0, p.life)})`;
    g.beginPath(); g.arc(sx(p.x), sy(p.y), p.r, 0, 6.29); g.fill();
  }

  g.restore();

  // Charge / release timing needle.
  if (st.phase === 'charge') {
    const bx = 440, bw = 400, by = 356;
    panel(g, bx - 16, by - 34, bw + 32, 62);
    text(g, 'RELEASE IN THE GREEN', 640, by - 16, FONT_BLACK(14), '#ffffff', 'center');
    g.fillStyle = '#d8232a'; g.fillRect(bx, by, bw, 16);
    g.fillStyle = '#f2a007'; g.fillRect(bx + bw * 0.34, by, bw * 0.32, 16);
    g.fillStyle = '#37d67a'; g.fillRect(bx + bw * 0.44, by, bw * 0.12, 16);
    const nx = bx + Math.min(1, st.charge.t) * bw;
    g.fillStyle = '#ffffff';
    g.fillRect(nx - 2.5, by - 6, 5, 28);
  }

  drawScorebug(g, st);
  drawBottomBar(g, st);
  if (st.mode === 'menu') drawMenu(g, st);
  if (st.mode === 'practice' && st.practice) {
    rr(g, 14, 62, 470, 40, 8);
    g.fillStyle = 'rgba(8,20,36,0.88)'; g.fill();
    g.strokeStyle = '#f2a007'; g.lineWidth = 2;
    rr(g, 14, 62, 470, 40, 8); g.stroke();
    text(g, `SHOT ${st.practice.index + 1}/12 · ${st.practice.title}`, 28, 76, FONT_BLACK(14), '#ffffff');
    text(g, `${st.practice.goal}   ·   made ${st.practice.made}`, 28, 93, FONT_BOLD(11.5), '#ffd23f');
  }
  drawBanner(g, st);
  if (st.help) drawHelp(g, st);
  if (st.paused && !st.help) {
    panel(g, 490, 180, 300, 110);
    text(g, 'PAUSED', 640, 220, FONT_BLACK(30), '#ffffff', 'center');
    text(g, 'P to resume · R to restart', 640, 256, FONT_BOLD(13), '#9fc6e8', 'center');
  }
  void PAPER; void INK;
}

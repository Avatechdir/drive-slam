// Рисунок раскрасок: только цвет, свет и тени добавляет bake.ts. Координаты — единицы физики, y вверх.
import type { Livery } from '../shopCatalog';

const INK = '#17151c', CREAM = '#ece6d6';

// box: [x0, x1, y0, y1] — видимая часть борта; view — границы картинки кузова; disc — место номера.
export function drawLivery(g: CanvasRenderingContext2D, id: Livery, box: number[], view: number[], ppu: number, num: number, mirrored: boolean, disc: number[]) {
  const [x0, x1, y0, y1] = box, W = x1 - x0, H = y1 - y0, yc = (y0 + y1) / 2;
  g.save();
  g.scale(ppu, -ppu);
  g.translate(-view[0], -view[3]);
  const poly = (pts: number[][], c: string | CanvasGradient) => {
    g.fillStyle = c;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  // Стартовый номер на скошенной табличке: у отражённой машинки цифра отражается заранее, чтобы читалась.
  const plate = (x: number, y: number, r: number) => {
    const k = r * 0.28, box = (e: number) => [[x - r * 1.05 - k - e, y - r - e], [x + r * 1.05 - k + e, y - r - e], [x + r * 1.05 + k + e, y + r + e], [x - r * 1.05 + k - e, y + r + e]];
    poly(box(r * 0.13), INK);
    poly(box(0), CREAM);
    g.save();
    g.translate(x, y);
    g.scale(mirrored ? -0.01 : 0.01, -0.01);
    g.fillStyle = INK;
    g.font = `italic 900 ${r * 190}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(num), 0, r * 9);
    g.restore();
  };
  // Место для крупной фигуры: между номером и носом (fore) и между кормой и номером (aft).
  const edge = disc[2] * 1.4, fore = disc[0] + edge + (x1 - disc[0] - edge) * 0.42, aft = disc[0] - edge - H * 0.42, roomy = aft - x0 > H * 0.9;
  const circle = (x: number, y: number, r: number, c: string | CanvasGradient) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  // Поле рисунка: от кормы (dir 1) или от носа (dir -1), скошенный край на доле u борта, дальше открытый цвет кузова.
  const field = (u: number, dir: number, c: string) => { const x = x0 + W * u, e = dir > 0 ? x0 - 1 : x1 + 1; poly([[e, y0 - 0.5], [x - 0.14, y0 - 0.5], [x + 0.14, y1 + 0.5], [e, y1 + 0.5]], c); };
  if (id === 'stripes') {
    // Две гоночные полосы, сужаются к носу, тонкая линия рядом.
    const band = (a: number, b: number, c: string) => poly([[x0 - 0.5, yc + H * a], [x1 + 0.5, yc + H * (a * 0.7 + 0.06)], [x1 + 0.5, yc + H * (b * 0.7 + 0.06)], [x0 - 0.5, yc + H * b]], c);
    band(0.30, 0.10, CREAM); band(0.04, -0.04, CREAM); band(-0.10, -0.13, INK);
  } else if (id === 'check') {
    // Шахматка от кормы, клетки мельчают и тают к носу.
    const q = H * 0.2;
    for (let i = 0; i * q < W * 0.86; i++) for (let j = -2; j < 6; j++) {
      const k = 1 - Math.max(0, (i * q) / (W * 0.86) - 0.25) / 0.75;
      const s = q * Math.max(0, k) * 1.01, cx = x0 - 0.12 + (i + 0.5) * q, cy = y0 + (j + 0.5) * q - 0.05;
      if (s < 0.012) continue;
      g.fillStyle = (i + j) % 2 ? INK : CREAM;
      g.fillRect(cx - s / 2, cy - s / 2, s, s);
    }
  } else if (id === 'bolt') {
    // Ломаные осколки и жёлтый росчерк через весь борт.
    poly([[x0 - 0.5, y0 - 0.3], [x0 + W * 0.34, y0 - 0.3], [x0 + W * 0.46, y1 + 0.3], [x0 + W * 0.2, y1 + 0.3], [x0 + W * 0.12, yc], [x0 - 0.5, yc + H * 0.2]], INK);
    const z = [[-0.05, 0.02], [0.30, 0.34], [0.27, 0.06], [0.58, 0.30], [0.55, 0.04], [1.08, 0.22]], lo = [[1.08, 0.16], [0.50, -0.26], [0.53, 0.02], [0.22, -0.26], [0.25, 0.04], [-0.05, -0.14]];
    const at = (p: number[], e = 0) => [x0 + W * p[0], yc + H * (p[1] + e)];
    g.lineJoin = 'miter';
    const pts = [...z.map((p) => at(p)), ...lo.map((p) => at(p))];
    g.lineWidth = 0.05; g.strokeStyle = CREAM;
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
    poly(pts, '#f0b818');
  } else if (id === 'retro') {
    // Ралли семидесятых: три тёплые ленты идут вдоль борта и загибаются вверх к корме.
    g.lineCap = 'butt'; g.lineJoin = 'round';
    ['#7a1f16', '#e2571e', '#f4a522', CREAM].forEach((c, i) => {
      const o = H * (0.21 - i * 0.15), r = H * (0.95 - i * 0.15), bx = x0 + W * 0.30;
      g.strokeStyle = c; g.lineWidth = H * 0.155;
      g.beginPath();
      g.moveTo(x1 + 0.5, yc + o - H * 0.12);
      g.lineTo(bx, yc + o - H * 0.12);
      g.arc(bx, yc + o - H * 0.12 + r, r, -Math.PI / 2, -Math.PI, true);
      g.stroke();
    });
  } else if (id === 'hex') {
    // Соты: крупные шестигранники от носа, к корме мельчают и гаснут.
    const q = H * 0.17, dx = q * Math.sqrt(3), n = Math.ceil((W + 1) / dx);
    for (let i = 0; i < n; i++) for (let j = -3; j < 4; j++) {
      const cx = x1 + 0.3 - (i + (j & 1) / 2) * dx, cy = yc + j * q * 1.5, k = Math.min(1, Math.max(0, 1.12 - (x1 - cx) / (W * 0.95))), r = q * 0.93 * k;
      if (r < 0.014) continue;
      const seed = Math.abs(Math.sin(i * 12.99 + j * 78.23) * 43758.5) % 1;
      poly(Array.from({ length: 6 }, (_, a) => [cx + r * Math.sin((a * Math.PI) / 3), cy + r * Math.cos((a * Math.PI) / 3)]), seed < 0.16 ? '#f0b818' : seed < 0.32 ? CREAM : INK);
    }
  } else if (id === 'splash') {
    // Брызги краски от носа: клякса, струи назад и капли.
    const rnd = (n: number) => Math.abs(Math.sin(n * 127.1) * 43758.5) % 1;
    const blot = (c: string, s: number, reach: number) => {
      g.fillStyle = c;
      g.beginPath(); g.rect(x1 - W * reach * 0.42, y0 - 0.4, W, H + 0.8); g.fill();
      for (let i = 0; i < 9; i++) {
        const y = y0 + (H * (i + 0.5)) / 9, l = W * reach * (0.5 + 0.55 * rnd(s + i)), w = H * (0.05 + 0.05 * rnd(s + i + 40)), tip = x1 - l;
        g.beginPath(); g.moveTo(x1 - W * reach * 0.36, y + w * 2.1);
        g.quadraticCurveTo(x1 - W * reach * 0.5, y + w * 0.5, tip, y + w * 0.6);
        g.arc(tip, y, w, Math.PI / 2, -Math.PI / 2, false);
        g.quadraticCurveTo(x1 - W * reach * 0.5, y - w * 0.5, x1 - W * reach * 0.36, y - w * 2.1);
        g.fill();
        if (rnd(s + i + 80) > 0.35) { g.beginPath(); g.arc(tip - W * (0.05 + 0.08 * rnd(s + i + 60)), y + H * 0.05 * (rnd(s + i + 20) - 0.5), w * 0.75, 0, 7); g.fill(); }
      }
    };
    blot(INK, 3, 0.98); blot('#17b8a6', 11, 0.76); blot('#f7d034', 23, 0.5);
  } else if (id === 'shards') {
    // Осколки: борт разбит на грани трёх тонов с тонкими светлыми швами.
    const cols = Math.round(W / 0.27), rnd = (n: number) => Math.abs(Math.sin(n * 91.7) * 43758.5) % 1;
    const node = (i: number, j: number) => [x0 - 0.3 + ((W + 0.6) * (i + (rnd(i * 7 + j * 31) - 0.5) * 0.75)) / cols, y0 - 0.12 + ((H + 0.24) * (j + (j % 3 ? (rnd(i * 13 + j * 17) - 0.5) * 0.7 : 0))) / 3];
    const tone = ['#17151c', '#3b3550', '#7a4fe0', '#23c4d8', CREAM];
    g.lineWidth = 0.014; g.strokeStyle = CREAM; g.lineJoin = 'round';
    for (let i = 0; i < cols; i++) for (let j = 0; j < 3; j++) {
      const [a, b, c, d] = [node(i, j), node(i + 1, j), node(i + 1, j + 1), node(i, j + 1)];
      [[a, b, c], [a, c, d]].forEach((t, k) => {
        const v = rnd(i * 5 + j * 11 + k * 3 + 2);
        if (v > 0.80) return; // просвет — цвет кузова
        poly(t, tone[Math.floor((v / 0.80) * tone.length)]);
        g.stroke();
      });
    }
  } else if (id === 'champion') {
    // Чемпион: чёрный лак, золотые канты и лавровая ветвь от номера к корме и носу.
    const gold = g.createLinearGradient(0, y1, 0, y0);
    gold.addColorStop(0, '#fbe6a0'); gold.addColorStop(0.45, '#dca52c'); gold.addColorStop(1, '#9a6512');
    g.fillStyle = '#121118'; g.fillRect(x0 - 1, y0 - 1, W + 2, H + 2);
    g.strokeStyle = gold;
    for (const [o, w] of [[0.33, 0.034], [0.41, 0.014]]) for (const s of [1, -1]) {
      g.lineWidth = w;
      g.beginPath(); g.moveTo(x0 - 0.5, yc + s * H * o); g.lineTo(x1 - W * 0.3, yc + s * H * o); g.lineTo(x1 + 0.5, yc + s * H * o * 0.45); g.stroke();
    }
    for (const s of [1, -1]) {
      const sx = disc[0] + s * disc[2] * 1.55, L = Math.min(0.62, (s > 0 ? x1 - sx : sx - x0) * 0.8), n = Math.floor(L / 0.095);
      if (n < 3) continue; // на короткой корме ветви нет места
      g.lineWidth = 0.014; g.beginPath(); g.moveTo(sx, disc[1]); g.lineTo(sx + s * L, disc[1]); g.stroke();
      for (let i = 0; i < n; i++) for (const u of [1, -1]) {
        g.save();
        g.translate(sx + (s * L * (i + 0.5)) / n, disc[1]); g.rotate(s > 0 ? u * 0.75 : Math.PI - u * 0.75);
        g.fillStyle = gold; g.beginPath(); g.ellipse(0.058, 0, 0.062, 0.024, 0, 0, 7); g.fill();
        g.restore();
      }
    }
  } else if (id === 'wave') {
    // Волна: вал поднимается от носа и закручивается гребнем к корме.
    const r = H * 0.52, cx = Math.max(x0 + r * 1.15, disc[0] - disc[2] * 1.3 - r * 0.55), top = yc + H * 0.42;
    const swell = (k: number) => {
      const d = H * 0.13 * k, t = top - d;
      g.beginPath();
      g.moveTo(x1 + 0.5, y0 - 0.5); g.lineTo(x1 + 0.5, yc - H * 0.12 - d);
      g.bezierCurveTo(x1 - W * 0.22, yc - H * 0.05 - d, cx + r * 1.9, t, cx, t);
      g.bezierCurveTo(cx - r * 0.95, t, cx - r * 1.35 + d, yc + H * 0.02, cx - r * 0.95 + d, yc - H * 0.2);
      g.bezierCurveTo(cx - r * 0.75, yc + H * 0.02, cx - r * 0.3, yc + H * 0.08, cx - r * 0.12 + d, yc - H * 0.06 - d);
      g.bezierCurveTo(cx + r * 0.1 + d, yc - H * 0.3, cx - r * 0.7, y0 - 0.02 - d, x0 - 0.5, y0 - 0.02 - d);
      g.lineTo(x0 - 0.5, y0 - 0.5); g.closePath();
    };
    g.lineJoin = 'round';
    g.fillStyle = '#a5e9ea'; g.beginPath(); g.arc(cx - r * 0.5, yc - H * 0.12, r * 0.55, 0, 7); g.fill();
    swell(0); g.strokeStyle = '#f6fbfb'; g.lineWidth = 0.13; g.stroke(); g.fillStyle = '#1fb5c4'; g.fill();
    swell(1.5); g.fillStyle = '#12305f'; g.fill();
  } else if (id === 'lava') {
    // Лава: чёрная порода с рваным краем, через весь борт раскалённая трещина.
    poly([[x0 - 0.5, y0 - 0.5], [x0 - 0.5, y1 + 0.5], [x0 + W * 0.66, y1 + 0.5], [x0 + W * 0.72, yc + H * 0.24], [x0 + W * 0.80, yc + H * 0.1], [x0 + W * 0.78, yc - H * 0.12], [x0 + W * 0.9, yc - H * 0.24], [x0 + W * 0.94, y0 - 0.5]], '#1a1618');
    const main = [[-0.1, 0.12], [0.1, 0.2], [0.2, -0.1], [0.34, 0.1], [0.46, -0.24], [0.6, 0.12], [0.7, -0.06], [0.82, -0.02]], arms = [[[0.2, -0.1], [0.13, -0.5]], [[0.34, 0.1], [0.40, 0.6]], [[0.6, 0.12], [0.64, 0.6]], [[0.7, -0.06], [0.74, -0.5]]];
    g.lineCap = 'round'; g.lineJoin = 'miter';
    const crack = (w: number, c: string) => {
      g.strokeStyle = c;
      for (const [l, k] of [...arms.map((a) => [a, 0.5] as const), [main, 1] as const]) { g.lineWidth = w * k; g.beginPath(); l.forEach(([u, v], i) => (i ? g.lineTo(x0 + W * u, yc + H * v) : g.moveTo(x0 + W * u, yc + H * v))); g.stroke(); }
    };
    crack(H * 0.36, '#8f1f0c'); crack(H * 0.25, '#f2600f'); crack(H * 0.11, '#ffd23a');
  } else if (id === 'toucan') {
    // Тукан: огромный клюв от носа до середины борта, за ним чёрная голова с лаймовым горлом.
    const b = x0 + W * 0.52, X = x1 + 0.12, ex = disc[0] - disc[2] * 1.45 - H * 0.16, h = ex - H * 0.34;
    g.fillStyle = INK; g.beginPath(); g.moveTo(b + 0.1, y1 + 0.5); g.lineTo(h + H * 0.3, y1 + 0.5); g.bezierCurveTo(h - H * 0.1, yc + H * 0.3, h - H * 0.1, yc - H * 0.2, h + H * 0.3, y0 - 0.5); g.lineTo(b + 0.1, y0 - 0.5); g.fill();
    for (const [q, c] of [[0.17, '#a6e22e'], [0.11, '#fff'], [0.065, INK]] as const) { g.fillStyle = c; g.beginPath(); g.arc(ex, yc + H * 0.08, H * q, 0, 7); g.fill(); }
    const beak = () => { g.beginPath(); g.moveTo(b, y1 + 0.16); g.bezierCurveTo(b + (X - b) * 0.6, y1 + 0.14, X, yc + H * 0.3, X, yc - H * 0.42); g.bezierCurveTo(X - W * 0.1, yc - H * 0.2, b + (X - b) * 0.4, y0 - 0.02, b, y0 - 0.1); g.bezierCurveTo(b - H * 0.18, yc - H * 0.2, b - H * 0.18, yc + H * 0.2, b, y1 + 0.16); g.closePath(); };
    g.save(); beak(); g.lineWidth = 0.11; g.strokeStyle = '#a6e22e'; g.stroke(); g.fillStyle = '#f56a00'; g.fill(); g.clip();
    g.fillStyle = '#ffbe1f'; g.beginPath(); g.moveTo(b - 0.3, yc + H * 0.34); g.quadraticCurveTo(b + (X - b) * 0.6, yc + H * 0.34, X, yc - H * 0.1); g.lineTo(X, y1 + 1); g.lineTo(b - 0.3, y1 + 1); g.fill();
    g.fillStyle = INK; g.beginPath(); g.moveTo(X - W * 0.26, y1 + 0.5); g.quadraticCurveTo(X - W * 0.16, yc, X - W * 0.3, y0 - 0.5); g.lineTo(X + 1, y0 - 0.5); g.lineTo(X + 1, y1 + 0.5); g.fill();
    g.strokeStyle = INK; g.lineWidth = 0.03; g.beginPath(); g.moveTo(b - 0.2, yc - H * 0.12); g.quadraticCurveTo(b + (X - b) * 0.5, yc - H * 0.02, X, yc - H * 0.34); g.stroke();
    g.restore();
  } else if (id === 'reef') {
    // Риф: бирюзовая вода от кормы, нос открыт; снизу поднимаются толстые ветви коралла.
    g.fillStyle = '#12a5ae'; g.beginPath(); g.moveTo(x0 - 0.5, y0 - 0.5); g.lineTo(x0 - 0.5, y1 + 0.5); g.lineTo(x0 + W * 0.7, y1 + 0.5);
    g.bezierCurveTo(x0 + W * 0.86, yc + H * 0.3, x0 + W * 0.64, yc, x0 + W * 0.84, y0 - 0.5); g.fill();
    const arms = [[[0, -0.8], [0.02, 0.36]], [[0, -0.3], [-0.36, -0.16], [-0.4, 0.2]], [[0, -0.06], [0.34, 0.04], [0.38, 0.3]]];
    g.lineCap = 'round'; g.lineJoin = 'round';
    const fore = disc[0] + disc[2] * 1.3 + H * 0.45, aft = disc[0] - disc[2] * 1.3 - H * 0.4;
    for (const [w, c] of [[0.27, '#fff3e2'], [0.18, '#ff5647']] as const) for (const [x, f] of [[aft, 1], [fore, -1], ...(aft - x0 > H * 1.5 ? [[aft - H * 1.15, -1]] : [])]) for (const a of arms) {
      g.strokeStyle = c; g.lineWidth = H * w; g.beginPath(); a.forEach(([u, v], i) => (i ? g.lineTo(x + u * H * f, yc + v * H) : g.moveTo(x + u * H * f, yc + v * H))); g.stroke();
    }
  } else if (id === 'stadium') {
    // Стадион: ночное небо, два луча прожекторов крест-накрест, красная полоса по низу.
    const a = x0 + W * 0.24;
    poly([[a - 0.12, y0 - 0.5], [a + 0.12, y1 + 0.5], [x1 + 0.5, y1 + 0.5], [x1 + 0.5, y0 - 0.5]], '#13214d');
    g.save(); g.beginPath(); g.moveTo(a - 0.12, y0 - 0.5); g.lineTo(a + 0.12, y1 + 0.5); g.lineTo(x1 + 0.5, y1 + 0.5); g.lineTo(x1 + 0.5, y0 - 0.5); g.clip();
    const L = x0 + W * 0.52, R = x0 + W * 0.96, m = (L + R) / 2, t = (R - L) * 0.5;
    const beam = (fx: number, s: number) => poly([[fx - 0.03, y0 - 0.02], [fx + 0.03, y0 - 0.02], [m + s * t * 1.45, y1 + 0.12], [m + s * t * 0.4, y1 + 0.12]], '#ffe066');
    beam(L, 1); beam(R - W * 0.04, -1);
    g.fillStyle = '#d8321f'; g.fillRect(x0 - 1, y0 - 0.5, W + 2, 0.5 + H * 0.2); g.fillStyle = CREAM; g.fillRect(x0 - 1, y0 + H * 0.2, W + 2, 0.03);
    g.restore();
  } else if (id === 'debut') {
    // Дебют: номер приклеен крест-накрест малярным скотчем, концы оторваны руками.
    const l = Math.min(W * 0.55, 1.1), w = H * 0.125;
    for (const s of [1, -1]) {
      g.save(); g.translate(disc[0], disc[1]); g.rotate(s * 0.42);
      const end = (x: number) => [-1, -0.5, 0, 0.5, 1].map((v, i) => [x + (i % 2 ? 0.07 : 0), w * v]);
      const tape = [...end(l), ...end(-l).reverse()];
      g.lineJoin = 'round'; g.lineWidth = 0.05; poly(tape, '#f3e2b4'); g.strokeStyle = INK; g.stroke(); poly(tape, '#f3e2b4');
      g.restore();
    }
  } else if (id === 'predator') {
    // Хищник: раскрытая пасть от носа, два ряда зубов, злой глаз позади номера.
    const ex = disc[0] - edge - H * 0.2, ey = yc + H * 0.12;
    poly([[ex - H * 0.24, ey + H * 0.24], [ex + H * 0.26, ey + H * 0.02], [ex + H * 0.12, ey - H * 0.18], [ex - H * 0.16, ey - H * 0.14]], INK); poly([[ex - H * 0.16, ey + H * 0.13], [ex + H * 0.18, ey - H * 0.01], [ex + H * 0.08, ey - H * 0.12], [ex - H * 0.11, ey - H * 0.08]], '#fff'); circle(ex + H * 0.03, ey - H * 0.01, H * 0.055, INK);
    const c = x0 + W * 0.42, X = x1 + 0.3, up = (t: number) => [c + (X - c) * t, yc - H * 0.08 + H * 0.66 * Math.sqrt(t) * (1 - 0.25 * t)], dn = (t: number) => [c + (X - c) * t, yc - H * 0.12 - H * 0.42 * Math.sqrt(t)];
    const T = Array.from({ length: 21 }, (_, i) => i / 20), mouth = [...T.map(up), ...T.slice().reverse().map(dn)];
    g.lineJoin = 'round'; poly(mouth, INK); g.strokeStyle = CREAM; g.lineWidth = 0.17; g.stroke(); g.strokeStyle = '#c81d1d'; g.lineWidth = 0.1; g.stroke(); poly(mouth, INK);
    const n = Math.max(3, Math.round((X - c) / 0.33));
    for (let i = 0; i < n; i++) for (const [f, s] of [[up, -1], [dn, 1]] as const) { const p = f((i + 0.35) / n), q = f((i + 1.15) / n), k = H * (0.19 + 0.12 * Math.sqrt(i / n)); poly([p, q, [(p[0] + q[0]) / 2 - 0.02, (p[1] + q[1]) / 2 + s * k]], '#fbf7ec'); }
  } else if (id === 'neon') {
    // Неон: чёрная лента и одна светящаяся ломаная, цвет переходит от розового к бирюзовому.
    poly([[x0 + W * 0.02, y0 - 0.5], [x0 + W * 0.14, y1 + 0.5], [x0 + W * 0.95, y1 + 0.5], [x0 + W * 0.83, y0 - 0.5]], '#0e0c16');
    const z = [[-0.1, -0.2], [0.14, -0.2], [0.24, 0.26], [0.36, -0.28], [0.5, 0.26], [0.62, -0.24], [0.72, 0.16], [1.1, 0.16]].map(([u, v]) => [x0 + W * u, yc + H * v]);
    const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0.1, '#ff2fa0'); gr.addColorStop(0.5, '#d24bff'); gr.addColorStop(0.75, '#19e6e0');
    g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); z.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    for (const [w, a, c] of [[0.42, 0.22, gr], [0.3, 0.35, gr], [0.17, 1, gr], [0.06, 1, '#fff']] as const) { g.globalAlpha = a; g.strokeStyle = c; g.lineWidth = H * w; g.stroke(); }
  } else if (id === 'frost') {
    // Мороз: широкие перья инея растут от кормы и от номера к носу.
    field(0.76, 1, '#2a7cc7');
    g.lineCap = 'round';
    const fern = (ox: number, oy: number, a: number, l: number, b0: number) => {
      for (const [w, c] of [[2, '#15498c'], [1, '#f4fbff']] as const) {
        g.strokeStyle = c;
        for (let i = 0; i < 7; i++) for (const u of [1, -1]) {
          const t = 0.08 + i * 0.125, b = b0 * (1 - t * 0.72), px = ox + Math.cos(a) * l * t, py = oy + Math.sin(a) * l * t, d = a + u * 0.95;
          g.lineWidth = 0.034 * w + 0.012; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + b * 0.6 * Math.cos(d), py + b * 0.6 * Math.sin(d), px + b * Math.cos(a + u * 0.6), py + b * Math.sin(a + u * 0.6)); g.stroke();
        }
        g.lineWidth = 0.045 * w; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(a) * l, oy + Math.sin(a) * l); g.stroke();
      }
    };
    const back = disc[0] - edge - x0;
    fern(disc[0] + edge * 0.6, yc - H * 0.06, 0.05, Math.min(1.3, W * 0.36), H * 0.56); fern(x0 - 0.12, yc - H * 0.1, 0.12, back + 0.3, H * 0.56);
  } else if (id === 'deco') {
    // Ар-деко: веер крупных лучей от заднего колеса, края лучей ступенями.
    const ox = x0 + W * 0.06, oy = y0 - H * 0.35, n = 9;
    for (let i = 0; i < n; i++) {
      const a = (Math.PI / 2 + 0.5) * (i / n) ** 1.35, b = (Math.PI / 2 + 0.5) * ((i + 1) / n) ** 1.35, R = W * (i % 2 ? 0.70 : 0.78);
      g.fillStyle = i % 2 ? '#efe4c6' : '#0d6b52'; g.beginPath(); g.moveTo(ox, oy); g.arc(ox, oy, R, a, b); g.fill();
      g.strokeStyle = '#d9a63a'; g.lineWidth = 0.035; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(b) * R, oy + Math.sin(b) * R); g.stroke();
      g.lineWidth = 0.06; g.beginPath(); g.arc(ox, oy, R, a, b); g.stroke();
    }
  } else if (id === 'tulip') {
    // Тюльпан: цветок лежит вдоль борта, бутон к носу.
    field(0.16, -1, '#f3ead2');
    const b = disc[0] + edge - 0.02, L = Math.min(x1 - b, H * 2.1) * 0.86, leaf = (a: number, l: number) => { g.save(); g.translate(b - L * 0.2, yc - H * 0.1); g.rotate(a); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-l * 0.5, H * 0.34, -l, H * 0.02); g.quadraticCurveTo(-l * 0.5, -H * 0.02, 0, 0); g.fill(); g.restore(); };
    g.fillStyle = '#2f8f3e'; leaf(-0.12, Math.min(W * 0.5, 1.3)); g.fillStyle = '#1f6d33'; leaf(0.3, Math.min(W * 0.4, 1));
    g.fillStyle = '#2f8f3e'; g.fillRect(x0 + W * 0.2, yc - H * 0.15, b - x0 - W * 0.2 + 0.1, H * 0.12);
    const petal = (y: number, tip: number, w: number, c: string) => { g.fillStyle = c; g.beginPath(); g.moveTo(b, yc - H * 0.08); g.bezierCurveTo(b + L * 0.1, yc + y + w, b + L * 0.6, yc + y + w, b + L * tip, yc + y * 1.35); g.bezierCurveTo(b + L * 0.6, yc + y - w, b + L * 0.1, yc + y - w, b, yc - H * 0.08); g.fill(); };
    petal(H * 0.2, 0.95, H * 0.3, '#d94a08'); petal(-H * 0.3, 0.92, H * 0.26, '#d94a08'); petal(-H * 0.04, 1.05, H * 0.27, '#ff8a1c');
  } else if (id === 'sweater') {
    // Свитер: вязаная звезда из восьми ромбов и кайма по низу.
    field(0.76, 1, '#f4efe4');
    const RED = '#b81d2b', star = (x: number, y: number, q: number) => { for (let i = 0; i < 8; i++) { g.save(); g.translate(x, y); g.rotate((Math.floor(i / 2) * Math.PI) / 2); if (i % 2) g.scale(1, -1); poly([[q * 0.08, q * 0.06], [q * 0.55, q * 0.06], [q, q * 0.52], [q * 0.53, q * 0.52]], RED); g.restore(); } };
    g.save(); g.beginPath(); g.rect(x0 - 1, y0 - 1, W * 0.74 + 1, H + 2); g.clip();
    const q = H * 0.13; for (let x = x0 - 0.3; x < x1; x += q * 2) { poly([[x, y0 - 0.2], [x + q, y0 + H * 0.17], [x + q * 2, y0 - 0.2]], RED); poly([[x, y1 + 0.2], [x + q, y1 - H * 0.12], [x + q * 2, y1 + 0.2]], RED); }
    star(fore - H * 0.12, yc + H * 0.08, H * 0.36); star(aft, yc + H * 0.08, H * 0.36); if (aft - x0 > H * 1.3) star(aft - H, yc + H * 0.08, H * 0.36);
    g.restore();
  } else if (id === 'dunes') {
    // Дюны: три песчаные волны, у каждой освещённый скат и тёмный склон к носу.
    [[0.92, 0.10, '#f3c987', '#8a4a20'], [0.62, 0.34, '#d97a2a', '#5a2412'], [0.24, 0.42, '#b04a1e', '#3f180e']].forEach(([u, v, c, d]) => {
      const cx = x0 + W * (u as number), top = yc + H * (v as number), l = W * 0.4;
      g.fillStyle = d as string; g.beginPath(); g.moveTo(cx - 0.01, top); g.quadraticCurveTo(cx + W * 0.09, yc, cx + W * 0.2, y0 - 0.4); g.lineTo(cx - W * 0.2, y0 - 0.4); g.fill();
      g.fillStyle = c as string; g.beginPath(); g.moveTo(cx, top); g.bezierCurveTo(cx - l * 0.3, top - H * 0.04, cx - l * 0.6, yc - H * 0.1, cx - l, yc - H * 0.22); g.lineTo(cx - l, y0 - 0.4); g.lineTo(cx + W * 0.03, y0 - 0.4); g.bezierCurveTo(cx - W * 0.05, yc - H * 0.2, cx + W * 0.04, yc + H * 0.1, cx, top); g.fill();
    });
  } else if (id === 'lotus') {
    // Лотос: раскрытый цветок с жёлтой каймой, по бокам листья.
    field(0.80, 1, '#f6c531');
    const bloom = (x: number, R: number) => {
      const y = y0 + H * 0.06, petal = (a: number, l: number, w: number, c: string) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-w, l * 0.35, -w * 0.8, l * 0.7, 0, l); g.bezierCurveTo(w * 0.8, l * 0.7, w, l * 0.35, 0, 0); g.strokeStyle = '#fff1c4'; g.lineWidth = 0.05; g.stroke(); g.fillStyle = c; g.fill(); g.restore(); };
      for (const s of [1, -1]) petal(s * 1.45, R * 1.15, R * 0.24, '#1d8a4e');
      for (const s of [1, -1]) { petal(s * 1.05, R * 1.0, R * 0.26, '#c2185b'); petal(s * 0.55, R * 1.0, R * 0.27, '#e33b7d'); }
      petal(0, R * 0.98, R * 0.28, '#ff7fae');
    };
    g.lineJoin = 'round'; if (roomy) bloom(aft - H * 0.12, H * 0.86); else bloom(aft + H * 0.05, H * 0.7); bloom(fore - H * 0.1, H * 0.86);
  } else if (id === 'tile') {
    // Изразец: восьмиконечные звёзды, крайние уходят за борт.
    field(0.80, 1, '#1a46a8');
    const sq = (x: number, y: number, R: number, c: string) => { for (const o of [0, Math.PI / 4]) poly([0, 1, 2, 3].map((i) => [x + R * Math.cos(o + (i * Math.PI) / 2), y + R * Math.sin(o + (i * Math.PI) / 2)]), c); };
    g.save(); g.beginPath(); g.rect(x0 - 1, y0 - 1, W * 0.8 + 1, H + 2); g.clip();
    const pitch = Math.max(H * 1.12, (fore - disc[0]) * 0.92);
    for (let k = -4; k <= 3; k++) { const x = disc[0] + k * pitch; sq(x, yc, H * 0.52, '#f5f2ea'); sq(x, yc, H * 0.36, '#d3271f'); sq(x, yc, H * 0.2, '#f5f2ea'); for (const s of [1, -1]) sq(x + pitch / 2, yc + s * H * 0.56, H * 0.2, '#45b5d9'); }
    g.restore();
  } else if (id === 'zero') {
    // Ноль: толстое кольцо вокруг номера.
    for (const [w, c] of [[0.25, INK], [0.16, '#ff8412']] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.ellipse(disc[0], disc[1] + H * 0.06, disc[2] * 2.5, H * 0.52, 0, 0, 7); g.stroke(); }
  } else if (id === 'veteran') {
    // Ветеран: три длинных следа когтей на чёрном.
    field(0.2, -1, INK);
    const L = Math.min(W * 0.34, 0.95);
    for (const [e, c] of [[0.022, CREAM], [0, '#d0142f']] as const) for (const [u, v, k] of [[0.60, 0.30, 0.85], [0.58, 0.02, 1], [0.64, -0.26, 0.8]]) {
      g.save(); g.translate(x0 + W * u, yc + H * v); g.rotate(-0.2); g.fillStyle = c; g.beginPath(); const l = L * k + e * 3, w = H * 0.085 + e;
      g.moveTo(-l, w * 0.2); g.quadraticCurveTo(-l * 0.1, w * 1.9, l, 0); g.quadraticCurveTo(0, -w * 1.3, -l, w * 0.2); g.fill(); g.restore();
    }
  } else if (id === 'oldschool') {
    // Старая школа: кожаный ремень с латунной пряжкой стянут через борт.
    const LEATHER = '#7a4522', DARK = '#3a1d0d', x = fore - H * 0.1, w = H * 0.24, y = (q: number) => yc + H * 0.02 - (q - x) * 0.04;
    const belt = (h: number, c: string) => poly([[x0 - 0.5, y(x0 - 0.5) - h], [x0 - 0.5, y(x0 - 0.5) + h], [x1 + 0.5, y(x1 + 0.5) + h], [x1 + 0.5, y(x1 + 0.5) - h]], c);
    belt(w + 0.03, DARK); belt(w, LEATHER);
    g.strokeStyle = '#f0d9a8'; g.lineWidth = 0.022; g.setLineDash([0.07, 0.05]); for (const s of [1, -1]) { g.beginPath(); g.moveTo(x0 - 0.5, y(x0 - 0.5) + s * w * 0.74); g.lineTo(x1 + 0.5, y(x1 + 0.5) + s * w * 0.74); g.stroke(); } g.setLineDash([]);
    for (let i = 1; i < 6; i++) circle(x + H * (0.42 + i * 0.27), y(x), 0.03, DARK);
    const q = H * 0.36; g.lineJoin = 'round';
    for (const [l, c] of [[0.17, DARK], [0.115, '#e2ad3b'], [0.035, '#fbe7a6']] as const) { g.strokeStyle = c; g.lineWidth = l; g.strokeRect(x - q * 0.95, y(x) - q, q * 1.9, q * 2); }
    g.lineCap = 'round'; for (const [l, c] of [[0.12, DARK], [0.07, '#e2ad3b']] as const) { g.strokeStyle = c; g.lineWidth = l; g.beginPath(); g.moveTo(x - q * 0.9, y(x)); g.lineTo(x + q * 1.05, y(x)); g.stroke(); }
  } else if (id === 'passport') {
    // Паспорт: три круглых штампа внахлёст.
    field(0.80, 1, '#f1e6cb');
    const stamp = (x: number, y: number, R: number, c: string, a: number) => {
      g.save(); g.translate(x, y); g.rotate(a); g.strokeStyle = c; g.lineWidth = R * 0.22; g.beginPath(); g.arc(0, 0, R * 0.88, 0, 7); g.stroke();
      g.lineWidth = R * 0.07; g.beginPath(); g.arc(0, 0, R * 0.62, 0, 7); g.stroke(); g.fillStyle = c; g.fillRect(-R * 0.98, -R * 0.17, R * 1.96, R * 0.34); g.restore();
    };
    const q = H * 0.42; stamp(aft - (roomy ? q * 0.5 : -q * 0.3), yc + H * 0.06, q, '#1f4fb0', 0.3); if (aft - x0 > H * 1.2) stamp(aft - q * 2, yc - H * 0.06, q, '#cf2a22', -0.2);
    stamp(fore - q * 0.75, yc - H * 0.08, q, '#cf2a22', -0.3); stamp(fore + q * 0.55, yc + H * 0.1, q, '#1f4fb0', 0.35);
  } else if (id === 'pennant') {
    // Вымпел: длинный треугольный флажок, остриё к носу.
    const a = x0 + W * 0.14, t = x1 - W * 0.06, y = yc + H * 0.02;
    poly([[a - 0.1, y + H * 0.62], [t + 0.24, y - H * 0.04], [a - 0.1, y - H * 0.62]], '#fbfaf5'); poly([[a, y + H * 0.46], [t, y - H * 0.03], [a, y - H * 0.46]], '#1b3f94');
    poly([[a + W * 0.1, y + H * 0.6], [a + W * 0.17, y + H * 0.6], [a + W * 0.17, y - H * 0.6], [a + W * 0.1, y - H * 0.6]], '#fbfaf5');
    poly([[a + W * 0.2, y + H * 0.10], [t - W * 0.05, y - H * 0.02], [a + W * 0.2, y - H * 0.10]], '#fbfaf5');
  } else if (id === 'comet') {
    // Комета: яркая голова у носа, хвост расширяется к корме.
    const hx = fore, hy = yc + H * 0.02;
    ([[0.70, 0.36, '#10307a'], [0.46, 0.26, '#2a78dc'], [0.26, 0.17, '#6fd3f7'], [0.09, 0.08, '#ffffff']] as const).forEach(([sp, r, c]) => {
      g.fillStyle = c; g.beginPath(); g.moveTo(x0 - 0.5, hy + H * sp); g.quadraticCurveTo(hx - W * 0.2, hy + H * r * 0.9, hx, hy + H * r); g.lineTo(hx, hy - H * r); g.quadraticCurveTo(hx - W * 0.2, hy - H * r * 0.9, x0 - 0.5, hy - H * sp); g.fill();
    });
    ([[0.46, '#10307a'], [0.38, '#6fd3f7'], [0.27, '#ffffff']] as const).forEach(([r, c]) => circle(hx, hy, H * r, c));
  } else if (id === 'aurora') {
    // Сияние: две ленты поднимаются занавесом над тёмным небом.
    field(0.86, 1, '#17123a');
    g.save(); g.beginPath(); g.rect(x0 - 1, y0 - 1, W * 0.84 + 1, H + 2); g.clip();
    for (const [v, ph, c] of [[0.02, 0.6, '#9a45ff'], [-0.38, 2.4, '#35f08a']] as const) {
      const f = (x: number) => yc + H * (v + 0.14 * Math.sin((x - x0) * 3.4 + ph)), n = 18, h = (H * 0.6) / n;
      const line = (dy: number) => { g.beginPath(); for (let x = x0 - 0.2; x <= x0 + W * 0.95; x += 0.05) g.lineTo(x, f(x) + dy); g.stroke(); };
      g.strokeStyle = c; g.lineWidth = h * 1.15; for (let k = 0; k < n; k++) { g.globalAlpha = (1 - k / n) ** 0.8; line(h * k); }
      g.globalAlpha = 1; g.strokeStyle = '#eafff2'; g.lineWidth = 0.03; line(0);
    }
    g.restore();
  } else if (id === 'graffiti') {
    // Граффити: объёмная стрела из баллончика с подтёками.
    const a = x0 + W * 0.1, t = x0 + W * 0.86, n = t - Math.min(H * 0.8, W * 0.3), y = yc - H * 0.05;
    const arrow = [[a, y + H * 0.08], [a + H * 0.3, y + H * 0.17], [n, y + H * 0.13], [n - H * 0.06, y + H * 0.36], [t, y - H * 0.03], [n - H * 0.02, y - H * 0.42], [n, y - H * 0.17], [a + H * 0.2, y - H * 0.15]];
    const trace = (dx: number, dy: number) => { g.beginPath(); arrow.forEach(([x, q], i) => (i ? g.lineTo(x + dx, q + dy) : g.moveTo(x + dx, q + dy))); g.closePath(); };
    g.lineJoin = 'round'; trace(0, 0); g.strokeStyle = '#b8f02c'; g.lineWidth = 0.17; g.stroke();
    for (let i = 0; i <= 6; i++) { trace(-0.012 * i, -0.012 * i); g.strokeStyle = '#2a0f4a'; g.lineWidth = 0.06; g.stroke(); g.fillStyle = '#2a0f4a'; g.fill(); }
    trace(0, 0); const gr = g.createLinearGradient(0, y + H * 0.4, 0, y - H * 0.4); gr.addColorStop(0, '#c07bff'); gr.addColorStop(1, '#6a1fd0'); g.fillStyle = gr; g.fill();
    g.strokeStyle = '#b8f02c'; g.lineCap = 'round'; g.lineWidth = 0.045; for (const [u, l] of [[0.3, 0.2], [0.62, 0.3], [0.7, 0.16]]) { g.beginPath(); g.moveTo(a + (t - a) * u, y - H * 0.3); g.lineTo(a + (t - a) * u, y - H * 0.3 - l); g.stroke(); }
  } else if (id === 'jackpot') {
    // Куш: огромная монета, край уходит за борт.
    field(0.15, -1, '#0f4a33');
    const R = H * 0.74, x = fore - H * 0.02, y = yc + H * 0.02, gr = g.createLinearGradient(x - R, y + R, x + R, y - R);
    gr.addColorStop(0, '#fff0a8'); gr.addColorStop(0.45, '#f2b824'); gr.addColorStop(1, '#a86a0c');
    circle(x, y, R + 0.04, '#3a2404'); circle(x, y, R, gr); circle(x, y, R * 0.76, '#b87a10'); circle(x + 0.012, y - 0.012, R * 0.72, '#f5c338');
    poly(Array.from({ length: 10 }, (_, i) => { const q = i % 2 ? R * 0.24 : R * 0.56, a = (i * Math.PI) / 5; return [x + q * Math.sin(a), y + q * Math.cos(a)]; }), '#9a5f08');
    if (roomy) { circle(aft - H * 0.1, yc - H * 0.1, H * 0.29, '#3a2404'); circle(aft - H * 0.1, yc - H * 0.1, H * 0.25, '#f2b824'); circle(aft - H * 0.1, yc - H * 0.1, H * 0.14, '#b87a10'); }
  } else {
    // Языки пламени от носа: четыре слоя и тонкий светлый контур, как на хот-родах.
    const tongues = [[0.52, 0.36], [0.80, 0.18], [0.60, -0.02], [0.92, -0.20], [0.55, -0.38]];
    const flame = (k: number, t: number) => {
      const X = x1 + 0.5, p = new Path2D();
      p.moveTo(X, yc + H * 0.62);
      tongues.forEach(([l, y], i) => {
        const tip = x1 - W * l * k, ty = yc + H * y * t, up = yc + H * (y + 0.09) * t, root = x1 - W * (0.16 + 0.05 * (i % 2)) * k, nx = i < tongues.length - 1 ? yc + H * ((y + tongues[i + 1][1]) / 2) * t : yc - H * 0.7;
        p.bezierCurveTo(x1 - W * 0.1 * k, up + H * 0.03, x1 - W * l * 0.55 * k, up + H * 0.05, tip, ty + H * 0.05 * (i % 2 ? 1 : -1));
        p.bezierCurveTo(x1 - W * l * 0.6 * k, ty - H * 0.07, x1 - W * l * 0.4 * k, ty - H * 0.1, root, nx);
      });
      p.lineTo(X, yc - H * 0.7);
      p.closePath();
      return p;
    };
    g.lineJoin = 'round';
    g.lineWidth = 0.055; g.strokeStyle = CREAM; g.stroke(flame(1, 1));
    const gr = g.createLinearGradient(x1, 0, x1 - W * 0.9, 0);
    gr.addColorStop(0, '#ffc02e'); gr.addColorStop(0.3, '#f78a14'); gr.addColorStop(0.65, '#d23a0c'); gr.addColorStop(1, '#7d1408');
    g.fillStyle = gr; g.fill(flame(1, 1));
    g.globalAlpha = 0.5; g.fillStyle = '#ffdf80'; g.fill(flame(0.5, 0.72));
  }
  g.globalAlpha = 1;
  plate(disc[0], disc[1], disc[2]);
  g.restore();
}

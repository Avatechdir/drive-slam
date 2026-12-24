// Одинаковые во всех браузерах sin, cos, atan, atan2 и exp.
// Встроенные Math.sin/cos/atan2/exp в Chrome, Safari и Node дают разные последние биты, и физика двух игроков
// в сети расходится за 1–3 секунды. Здесь только + − × ÷: по IEEE 754 они везде дают один и тот же результат.
// Модуль подменяет функции в глобальном Math. Он должен выполниться раньше planck: planck запоминает Math.sin
// при загрузке. Поэтому его импортируют первой строкой точки входа и каждого файла, который импортирует planck.
// Точность — до последних 1–2 битов, на поведение физики не влияет.

const PI = 3.141592653589793, HALF_PI = 1.5707963267948966, TWO_PI = 6.283185307179586;
const TWO_PI_LO = 2.4492935982947064e-16; // 2π − TWO_PI
const LN2 = 0.6931471805599453;

// Приведение к [-π, π].
function reduce(x: number): number {
  const k = Math.round(x / TWO_PI);
  return x - k * TWO_PI - k * TWO_PI_LO;
}

// Ряды Тейлора на [-π/2, π/2]: последний отброшенный член меньше 3e-16.
function sinPoly(x: number): number {
  const x2 = x * x;
  let s = 0, t = x;
  for (let n = 1; n < 22; n += 2) {
    s += t;
    t *= -x2 / ((n + 1) * (n + 2));
  }
  return s;
}
function cosPoly(x: number): number {
  const x2 = x * x;
  let s = 0, t = 1;
  for (let n = 0; n < 22; n += 2) {
    s += t;
    t *= -x2 / ((n + 1) * (n + 2));
  }
  return s;
}

function dsin(x: number): number {
  if (!isFinite(x)) return NaN;
  let r = reduce(x);
  if (r > HALF_PI) r = PI - r;
  else if (r < -HALF_PI) r = -PI - r;
  return sinPoly(r);
}

function dcos(x: number): number {
  if (!isFinite(x)) return NaN;
  const r = reduce(x);
  if (r > HALF_PI) return -cosPoly(PI - r);
  if (r < -HALF_PI) return -cosPoly(-PI - r);
  return cosPoly(r);
}

// atan на [0, 1]: сдвиг на π/6 сводит к |z| ≤ tan(π/12), дальше ряд.
const TAN_PI_12 = 0.2679491924311227, TAN_PI_6 = 0.5773502691896257, PI_6 = 0.5235987755982988;
function atanUnit(z: number): number {
  let off = 0;
  if (z > TAN_PI_12) {
    z = (z - TAN_PI_6) / (1 + TAN_PI_6 * z);
    off = PI_6;
  }
  const z2 = z * z;
  let s = 0, t = z;
  for (let n = 0; n < 16; n++) {
    s += t / (2 * n + 1);
    t *= -z2;
  }
  return off + s;
}

function datan(x: number): number {
  if (x !== x) return NaN;
  const a = x < 0 ? -x : x;
  const r = a > 1 ? (a === Infinity ? HALF_PI : HALF_PI - atanUnit(1 / a)) : atanUnit(a);
  return x < 0 ? -r : r;
}

function datan2(y: number, x: number): number {
  if (x > 0) return datan(y / x);
  if (x < 0) return y >= 0 ? datan(y / x) + PI : datan(y / x) - PI;
  return y > 0 ? HALF_PI : y < 0 ? -HALF_PI : 0;
}

function dexp(x: number): number {
  if (x !== x) return NaN;
  if (x > 709) return Infinity;
  if (x < -745) return 0;
  const k = Math.round(x / LN2);
  const r = x - k * LN2; // |r| ≤ 0.35
  let s = 1, t = 1;
  for (let n = 1; n < 20; n++) {
    t = (t * r) / n;
    s += t;
  }
  // 2^k без Math.pow: умножение на степени двойки точное.
  let p = 1, b = 2, e = k < 0 ? -k : k;
  while (e) {
    if (e & 1) p *= b;
    b *= b;
    e >>= 1;
  }
  return k < 0 ? s / p : s * p;
}

Math.sin = dsin;
Math.cos = dcos;
Math.atan = datan;
Math.atan2 = datan2;
Math.exp = dexp;

export const DETERMINISTIC_MATH = true;

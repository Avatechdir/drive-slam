// Прогон партий с заданными нажатиями: контрольная сумма каждые 50 тиков. Одинаковые суммы в разных движках
// значат, что сетевая игра у двух игроков пойдёт одинаково. Запуск: scripts/determinism/check.sh
import { Match } from '../../src/sim/match';
import { buildArenas } from '../../src/sim/arenas';
import { CAR_IDS } from '../../src/sim/cars';

const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
function mix(h: number, x: number) {
  f64[0] = x;
  h = Math.imul(h ^ u32[0], 16777619);
  return Math.imul(h ^ u32[1], 16777619) >>> 0;
}
function lcg(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

// rollback: каждые 7 тиков партия копируется, 5 тиков считается с неверными нажатиями и возвращается к копии —
// как при откате в сетевой игре. Итог обязан совпасть с прогоном без отката.
export function run(ticks = 3000) {
  const out: Record<string, string> = {};
  const names: (string | null)[] = [...buildArenas().map((a) => a.name), null]; // null — все арены по очереди с зерном
  for (const rollback of [false, true]) names.forEach((name, n) => {
    const cars = [CAR_IDS[n % CAR_IDS.length], CAR_IDS[(n + 2) % CAR_IDS.length]] as [typeof CAR_IDS[number], typeof CAR_IDS[number]];
    let m = new Match('pvp', 'medium', name, cars, {}, 1234 + n);
    const r = lcg(99 + n), inp = [0, 0], marks: string[] = [];
    let h = 2166136261;
    for (let i = 0; i < ticks; i++) {
      for (let p = 0; p < 2; p++) if (r() < 0.06) inp[p] = Math.floor(r() * 3) - 1;
      if (rollback && i % 7 === 0) {
        const saved = m.clone();
        for (let k = 0; k < 5; k++) m.tick([-inp[1] || 1, -inp[0] || -1]);
        m = saved;
      }
      m.tick(inp);
      for (const c of m.cars) for (const b of [c.body, c.head, ...c.wheels]) {
        const q = b.getPosition();
        h = mix(mix(mix(h, q.x), q.y), b.getAngle());
      }
      h = mix(h, m.waterY);
      if (i % 50 === 49) marks.push((h & 0xffff).toString(16));
    }
    out[(rollback ? 'откат: ' : '') + (name ?? 'все арены')] = `${m.score.join(':')} ${m.arena.name} ${h.toString(16)} ${marks.join('.')}`;
  });
  return out;
}
(globalThis as { __run?: typeof run }).__run = run;

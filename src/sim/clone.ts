// Точная копия партии для отката в сетевой игре: глубокая копия всего графа объектов (мир planck, тела,
// контакты, дерево поиска столкновений) с сохранением прототипов и циклических ссылок.
// planck хранит два замыкания в BroadPhase (query, queryCallback), привязанные к своему объекту; у копии они
// создаются заново конструктором BroadPhase. Проверено: копия, продолженная с теми же нажатиями, совпадает с
// оригиналом бит в бит (scripts/determinism). Функции, кроме этих двух, копируются по ссылке — их перепривязку
// делает владелец (Match.clone).
import './detmath';
import { BroadPhase } from 'planck';

export function deepClone<T>(root: T): T {
  const memo = new Map<unknown, unknown>();
  const copy = (o: unknown): unknown => {
    if (o === null || typeof o !== 'object') return o;
    const seen = memo.get(o);
    if (seen !== undefined) return seen;
    if (ArrayBuffer.isView(o)) {
      const r = (o as unknown as { slice(): unknown }).slice();
      memo.set(o, r);
      return r;
    }
    if (o instanceof Map || o instanceof Set) throw new Error('deepClone: Map/Set не поддерживаются');
    const proto = Object.getPrototypeOf(o);
    const r: Record<string, unknown> = Array.isArray(o) ? new Array(o.length) as unknown as Record<string, unknown> : Object.create(proto);
    // Класс узнаём по прототипу: имена классов в собранной игре сжаты.
    const rebind = proto === BroadPhase.prototype;
    if (rebind) (BroadPhase as unknown as (this: unknown) => void).call(r);
    memo.set(o, r);
    for (const k of Object.keys(o)) {
      const v = (o as Record<string, unknown>)[k];
      if (rebind && typeof v === 'function') continue;
      r[k] = copy(v);
    }
    return r;
  };
  return copy(root) as T;
}

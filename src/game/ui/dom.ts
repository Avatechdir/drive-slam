// Кирпичики интерфейса: создание элементов, значки, картинки машинок и арен. Вид — в ui.css.
import { coinsText } from '../../sim/money';
import type { Arena } from '../../sim/arenas';
import type { CarId } from '../../sim/cars';
import { arenaThumb } from '../gfx/arenaArt';
import { flagSvg, hasFlag } from '../gfx/flags';
import { bakeCar, bakePart, loadCarImages } from '../gfx/bake';
import { loadArenaImages } from '../gfx/themes';
import type { Look } from '../shopCatalog';
import { sound } from '../audio';

type Child = Node | string | null | undefined | false;
type Props = { class?: string; onclick?: () => void; disabled?: boolean; style?: string; [attr: `data-${string}` | `aria-${string}`]: string; role?: string; type?: string; lang?: string };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'onclick') el.onclick = () => { sound.unlock(); sound.click(); (v as () => void)(); };
    else if (k === 'disabled') (el as HTMLButtonElement).disabled = v as boolean;
    else el.setAttribute(k, v as string);
  }
  el.append(...kids.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}

// Телефон или планшет: клавиатуры нет, подсказки о клавишах не нужны.
export const touch = () => matchMedia('(pointer: coarse)').matches;

// Стопка пачек купюр с бумажной лентой, снизу вверх. Рисунок свой, на настоящие деньги не похож.
function pile(n: number): string {
  const pack = (y: number) => `<path class="bill" d="M2 ${y}h14v4.4H2zM16 ${y}l6-4v4.4l-6 4z"/><path class="band" d="M7 ${y}h4v4.4H7z"/>`;
  const top = 18.2 - 4.4 * (n - 1);
  return Array.from({ length: n }, (_, i) => pack(18.2 - 4.4 * i)).join('') + `<path class="bill top" d="M2 ${top}l6-4h14l-6 4z"/><path class="band" d="M7 ${top}l6-4h4l-6 4z"/>`;
}
// Значки: одна сетка 24×24, одна толщина линии.
const ICONS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  shop: '<path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  loud: '<path d="M4 9.5v5h4l5 4v-13l-5 4zM16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5v5h4l5 4v-13l-5 4zM17 10l4 4M21 10l-4 4"/>',
  drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12"/>',
  turn: '<rect x="2.5" y="8" width="19" height="10" rx="1.8"/><path d="M8 4.5a9 9 0 0 1 8 0M16.5 2v3h-3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 2.6 4.3 5.6 4.3 9s-1.1 6.4-4.3 9c-3.2-2.6-4.3-5.6-4.3-9S8.8 5.6 12 3z"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  cup: '<path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H3.5c0 3 1.2 5 4 5.5M17 6h3.5c0 3-1.2 5-4 5.5M12 15v5M8 20h8"/>',
  install: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14"/>',
  paint: '<path d="M4 4h12v6H4zM16 7h4v5h-9v3M9.5 15h3v6h-3z"/>',
  cash: pile(2), cash1: pile(1), cash2: pile(2), cash3: pile(3),
};
export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', `ic ${name}`);
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name];
  return s;
}

// Флаг страны; название страны всегда рядом текстом или в подписи.
export function flag(code: string): HTMLElement {
  const f = h('i', { class: 'flag' });
  // Флаги стран карьеры нарисованы здесь же; остальные (соперники в сетевой игре) — картинки из public/flags.
  if (hasFlag(code)) f.innerHTML = flagSvg(code);
  else {
    const img = h('img', { style: 'width:100%;height:100%;object-fit:cover;display:block' });
    img.src = `flags/${code.toLowerCase()}.svg`;
    img.alt = '';
    f.append(img);
  }
  return f;
}

// Сумма с пачкой купюр: кошелёк, приз, выигрыш. На кнопках и ценниках — только текст coinsText.
export const coins = (n: number) => h('span', { class: 'sum' }, icon('cash'), coinsText(n));

export function iconButton(name: keyof typeof ICONS, label: string, onclick: () => void, cls = ''): HTMLButtonElement {
  return h('button', { class: `btn icon ${cls}`, 'aria-label': label, 'data-k': name, onclick }, icon(name));
}

// Заменить содержимое, не теряя прокрутку и фокус: у таких элементов есть data-k.
export function swap(root: HTMLElement, ...kids: Node[]) {
  const key = (document.activeElement as HTMLElement | null)?.dataset?.k;
  const tops = [...root.querySelectorAll<HTMLElement>('.scroll[data-k]')].map((e) => [e.dataset.k!, e.scrollTop] as const);
  root.replaceChildren(...kids);
  const find = (k: string) => root.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`);
  for (const [k, y] of tops) find(k)?.scrollTo(0, y);
  if (key) find(key)?.focus({ preventScroll: true });
}

// Картинки готовятся по одной между кадрами, чтобы экран открывался сразу.
let queue: Promise<unknown> = Promise.resolve();
const later = (c: HTMLCanvasElement, ready: () => Promise<void>, draw: () => HTMLCanvasElement) => {
  queue = queue.then(ready).then(() => new Promise((r) => setTimeout(r))).then(() => {
    if (!c.isConnected) return; // экран уже сменился
    const src = draw();
    c.width = src.width; c.height = src.height;
    c.getContext('2d')!.drawImage(src, 0, 0);
  }).catch(() => {}); // нет картинки — карточка остаётся с подписью
};

// Машинка; flip — смотрит влево (номер при этом читается правильно).
// Уже нарисованная появляется сразу: в магазине больше тридцати картинок, и по нажатию они не должны мигать.
const drawn = new Map<string, HTMLCanvasElement>();
export function carPic(id: CarId, look: Look, player = 0, flip = false, px = 320): HTMLCanvasElement {
  const c = h('canvas', { class: flip ? 'flip' : '', 'aria-hidden': 'true' }), key = [id, look.color, look.paint, look.helmet, player, flip, px].join(), old = drawn.get(key);
  c.width = old?.width ?? 1; c.height = old?.height ?? 1;
  if (old) c.getContext('2d')!.drawImage(old, 0, 0);
  else later(c, loadCarImages, () => {
    const pic = bakeCar(id, { player, look, mirrored: flip }, px);
    if (drawn.size > 120) drawn.clear();
    drawn.set(key, pic);
    return pic;
  });
  return c;
}

// Один шлем, без машинки: для карточек магазина.
export function helmetPic(look: Look): HTMLCanvasElement {
  const c = h('canvas', { 'aria-hidden': 'true' });
  c.width = c.height = 1;
  later(c, loadCarImages, () => bakePart('zhuk', 'head', { player: 0, look }));
  return c;
}

// Арена в миниатюре: та же отрисовка, что в матче.
export function arenaPic(a: Arena, w = 320, hh = 180): HTMLCanvasElement {
  const c = h('canvas', { 'aria-hidden': 'true' });
  c.width = w; c.height = hh;
  later(c, loadArenaImages, () => arenaThumb(a, w, hh));
  return c;
}

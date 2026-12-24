// Карта мирового тура: десять этапов и маршрут. Данные — gfx/worldMap.ts, вид — ui.css (.map, .stop).
import { RACERS } from '../../sim/racers';
import { UNDER_SPOTS } from '../../sim/underground';
import { TROPHY_IDS } from '../account';
import { leg, MAP, NIGHT_STOPS, STOPS, WORLD } from '../gfx/worldMap';
import { colorById } from '../shopCatalog';
import { flag, h, icon } from './dom';

// Этап, от которого к ночной точке идёт пунктир.
const SIDE = [2, 4, 6];
export interface NightPins { open: number[]; shown: number | null; wait: number[]; pick: (spot: number) => void } // wait — банк ждёт решения или точка новая

// passed — сколько этапов пройдено (null — ещё неизвестно, карта без точек), shown — выбранный этап (его карточка рядом с картой).
export function tourMap(passed: number | null, shown: number, pick: (stage: number) => void, night: NightPins = { open: [], shown: null, wait: [], pick: () => {} }): HTMLElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${MAP.w} ${MAP.h}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<path class="land" d="${WORLD}"/>`
    + (passed === null ? '' : [...STOPS, ...night.open.map((n) => NIGHT_STOPS[n])].map((s) => `<path class="stem" d="M${s.at}L${s.pin}"/>`).join('')
    + STOPS.slice(1).map((_, i) => `<path class="route ${i < passed ? '' : 'far'}" d="${leg(i)}"/>`).join('')
    + night.open.map((n) => `<path class="side-way" d="M${STOPS[SIDE[n]].pin}L${NIGHT_STOPS[n].pin}"/>`).join(''));
  const box = h('div', { class: 'mapbox scroll', 'data-k': 'map' }, h('div', { class: 'map' }, svg, ...(passed === null ? [] : STOPS).map((s, i) => {
    const r = RACERS[i], hex = colorById(TROPHY_IDS[i])!.hex, state = i < passed! ? 'done' : i === passed ? 'now' : '';
    return h('button', { class: `stop ${state} ${i === shown && night.shown === null ? 'on' : ''}`, 'data-k': `stop-${i}`, onclick: () => pick(i),
      style: `left:${(s.pin[0] / MAP.w) * 100}%;top:${(s.pin[1] / MAP.h) * 100}%;--c:${hex};--mark:var(${mark(hex)})`,
      'aria-label': `Этап ${i + 1}, ${r.country}: ${state === 'done' ? 'пройден' : state === 'now' ? 'текущий' : 'закрыт'}` },
    state === 'done' ? icon('check') : !state && i === STOPS.length - 1 ? icon('cup') : String(i + 1), state === 'now' && flag(i === STOPS.length - 1 ? 'US' : r.flag)); // финал в США, а соперник француз
  }), ...night.open.map((n) => h('button', { class: `stop moon ${n === night.shown ? 'on' : ''} ${night.wait.includes(n) ? 'wait' : ''}`, 'data-k': `night-${n}`, onclick: () => night.pick(n),
    style: `left:${(NIGHT_STOPS[n].pin[0] / MAP.w) * 100}%;top:${(NIGHT_STOPS[n].pin[1] / MAP.h) * 100}%`, 'aria-label': `Подполье: ${UNDER_SPOTS[n].name}, ${UNDER_SPOTS[n].country}` }, icon('moon')))));
  // Узкий экран: середина между крайними точками по центру, так видны все десять.
  const xs = STOPS.map((s) => s.pin[0]), mid = (Math.min(...xs) + Math.max(...xs)) / 2 / MAP.w;
  requestAnimationFrame(() => {
    box.scrollLeft = box.scrollWidth * mid - box.clientWidth / 2;
    box.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  return box;
}

// На тёмном трофее галочка светлая.
const mark = (hex: string) => (parseInt(hex.slice(1, 3), 16) * 0.3 + parseInt(hex.slice(3, 5), 16) * 0.59 + parseInt(hex.slice(5, 7), 16) * 0.11 < 110 ? '--bone' : '--ink');

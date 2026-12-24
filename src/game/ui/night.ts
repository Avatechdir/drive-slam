// Подполье (docs/events.md): ступени банка и карточка ночной точки. Экран карты, итоги дуэли и витрина берут их отсюда.
import { CARS } from '../../sim/cars';
import { UNDER_SPOTS, UNDER_WATER, underBank, underRacer } from '../../sim/underground';
import { carPic, flag, h, icon } from './dom';
import { coinsText } from '../../sim/money';
import { country, T } from '../../i18n';

// Три дуэли точки: банк за победу, соперник, вода. wins — уже выиграно; что со следующей: ждёт, проиграна или не будет (банк забран).
export function steps(spot: number, wins: number, next: 'next' | 'lost' | '' = 'next'): HTMLElement {
  const p = UNDER_SPOTS[spot];
  return h('ol', { class: 'steps', 'aria-label': T.under.steps }, ...p.rivals.map((f, i) => {
    const state = i < wins ? 'past' : i > wins ? '' : next;
    return h('li', { class: state }, h('b', {}, icon(state === 'past' ? 'check' : state === 'lost' ? 'close' : (['cash1', 'cash2', 'cash3'] as const)[i]), coinsText(underBank(p.stake, i + 1))),
      h('span', { class: 'nm' }, f.nick), h('span', { class: 'st' }, icon('drop'), T.under.sec(UNDER_WATER[i])));
  }));
}

export interface NightCard {
  spot: number; // номер точки в UNDER_SPOTS
  wins: number; // больше нуля — банк ждёт решения
  coins: number;
  offline: boolean;
  locked: boolean; // точка ещё не открыта туром
  busy?: string; // на другой точке ждёт решения банк: её название
  play: () => void; // к выбору машинки
  take: () => void;
}
export function nightCard(c: NightCard): Node[] {
  const { spot, wins } = c, p = UNDER_SPOTS[spot], foe = underRacer(spot, wins), bank = underBank(p.stake, wins);
  const shut = (title: string, note = '') => h('button', { class: 'btn', disabled: true }, icon('lock'), h('span', {}, title, note && h('small', {}, note)));
  return [
    h('div', { class: `stage night ${p.id}` }, h('h2', { class: 'who' }, `${T.places[p.id]} · ${country(p.flag)}`), carPic(foe.car, { color: null, paint: foe.livery }, 1, true, 640),
      h('div', { class: 'cap' }, h('b', {}, flag(foe.flag), foe.name), h('span', {}, CARS[foe.car].name))),
    steps(spot, wins),
    c.locked ? shut(T.under.opensAfter(p.unlockAfter)) : c.offline ? shut(T.under.offline, wins ? T.under.waits(coinsText(bank)) : T.under.noBets)
      : wins ? h('div', { class: 'pair' }, h('button', { class: 'btn', 'data-k': 'risk', onclick: c.play }, h('span', {}, T.under.risk, h('small', {}, T.under.riskFor(coinsText(bank * 2))))),
        h('button', { class: 'btn go', 'data-k': 'take', onclick: c.take }, T.under.take(coinsText(bank))))
      : c.busy ? shut(T.under.busy, T.under.busyAt(c.busy))
      : c.coins < p.stake ? shut(T.under.need(coinsText(p.stake)), T.under.earn)
      : h('button', { class: 'btn go', 'data-k': 'go', onclick: c.play }, h('span', {}, T.under.toDuel, h('small', {}, T.under.stake(coinsText(p.stake))))),
  ];
}

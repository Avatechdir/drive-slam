// Магазин: машинки, цвета кузова, раскраски. Экран HTML поверх меню (вид — ui/ui.css).
// Нажатие на вещь сразу примеряет её на машинку в превью; купить или надеть — кнопкой под превью.
import { lockedCar, unlockStage } from '../sim/career';
import { CAR_IDS, CARS, type CarId } from '../sim/cars';
import { MONEY_NOTE } from '../sim/underground';
import { account, coinsText, skinLock } from './account';
import { closeAccount, openOverlay } from './account-ui';
import { COLORS, PAINTS, TROPHIES, colorById, priceOf, type Livery, type Paint } from './shopCatalog';
import { RACERS } from '../sim/racers';
import { carPic, coins, h, icon, iconButton, swap } from './ui/dom';

type Tab = 'car' | 'color' | 'paint';
interface Choice { car: CarId; color: string | null; paint: Livery | null }
const TABS: [Tab, string][] = [['car', 'Машинки'], ['color', 'Цвет'], ['paint', 'Скины']];

const GROUPS: [string, Paint['group']][] = [['Классика', 'classic'], ['Мировой тур', 'tour'], ['Подполье', 'night'], ['За заслуги', 'merit']];
// Закрытый скин: подпись на карточке и две строки на кнопке — что сделать и подробности.
function locked(p: Paint): { short: string; title: string; note: string } | null {
  const l = skinLock(p.id, account.state);
  return l && { short: l.short, title: l.of ? `Сделано ${l.have} из ${l.of}` : l.long, note: !p.earned ? `Цена ${coinsText(p.price)}` : `${l.of ? 'Нужно' : 'Награда'}: ${p.earned}` };
}

let tab: Tab = 'car';
let pick: Choice;
let focus: string; // вещь, на которую нажали последней: её и покупаем
let root: HTMLElement;

export function openShop(startTab: Tab = 'car', item?: string) {
  root = openOverlay();
  root.className = 'ui screen shop';
  root.style.zIndex = '10';
  const s = account.state;
  pick = { car: s.car as CarId, color: s.color, paint: s.paint as Livery | null };
  tab = startTab;
  focus = startTab === 'color' ? s.color ?? 'team' : s.car;
  if (item) choose(item);
  render();
}

const owned = (item: string | null) => item === null || account.state.owned.includes(item);

// Примерить вещь. Непокупленными в превью остаётся только она: остальное возвращается к надетому.
function choose(item: string) {
  const s = account.state;
  const next: Choice = { car: owned(pick.car) ? pick.car : (s.car as CarId), color: owned(pick.color) ? pick.color : s.color, paint: owned(pick.paint) ? pick.paint : (s.paint as Livery | null) };
  if (tab === 'car') next.car = item as CarId;
  if (tab === 'color') next.color = item === 'team' ? null : item;
  if (tab === 'paint') next.paint = item === 'native' ? null : (item as Livery);
  pick = next;
  focus = item;
}

function itemName(item: string): string {
  return (CARS as Record<string, { name: string }>)[item]?.name ?? colorById(item)?.name ?? PAINTS.find((p) => p.id === item)?.name ?? item;
}

function render(problem = '') {
  if (!root.isConnected) return;
  const s = account.state;

  // Кнопка под превью: купить примеряемое, надеть его или «уже надето».
  const trophyAt = TROPHIES.findIndex((t) => t.id === focus);
  const buyable = focus !== 'team' && focus !== 'native' && !owned(focus);
  const worn = pick.car === s.car && pick.color === s.color && pick.paint === s.paint;
  const act = (label: (Node | string)[], cls: string, run?: () => Promise<string | null>): HTMLButtonElement => {
    const b = h('button', { class: `btn ${cls}`, 'data-k': 'act', disabled: !run, onclick: async () => { b.disabled = true; render((await run!()) ?? ''); } }, ...label);
    return b;
  };
  const price = priceOf(focus), paint = PAINTS.find((p) => p.id === focus), shut = paint && locked(paint);
  const action = shut ? act([icon('lock'), h('span', {}, shut.title, h('small', {}, shut.note))], '') : buyable && focus in CARS ? act([icon('lock'), `О${lockedCar(focus as CarId).slice(1)}`], '') // машинки открываются в карьере
    : buyable && trophyAt >= 0
    ? act([icon('lock'), `Победите: ${RACERS[trophyAt].name}`], '') // цвет-трофей не продаётся, его даёт первая победа над гонщиком лестницы
    : buyable && s.coins < price ? act([`Не хватает ${coinsText(price - s.coins)}`], '')
    : buyable ? act([`Купить за ${coinsText(price)}`], 'go', async () => (await account.buy(focus)) ?? account.equip(pick.car, pick.color, pick.paint))
    : worn ? act([icon('check'), 'Надето'], '') : act(['Надеть'], 'go', () => account.equip(pick.car, pick.color, pick.paint));

  // Вещи вкладки: картинка, название и цена / «есть» / «надето».
  const cell = (item: string, pic: Node, price: number, on: boolean, lock?: string) => h('button', { class: `tile ${item === focus ? 'on' : ''}`, 'data-k': item, onclick: () => { choose(item); render(); } },
    h('span', { class: 'pic' }, pic),
    h('span', { class: 'nm' }, item === 'team' ? 'Командный' : item === 'native' ? 'Родная' : itemName(item)),
    lock ? h('span', { class: 'st' }, icon('lock'), lock) : on ? h('span', { class: 'st got' }, icon('check'), 'надето') : owned(item) || price === 0 ? h('span', { class: 'st' }, 'есть')
      : item in CARS ? h('span', { class: 'st' }, icon('lock'), `этап ${unlockStage(item as CarId) + 1}`) : price === Infinity ? h('span', { class: 'st' }, icon('lock'), 'трофей') : h('span', { class: 'st' }, coinsText(price)));
  const dot = (bg: string) => h('i', { class: 'sw', style: `background:${bg}` });
  const preview = carPic(pick.car, pick, 0, false, 900); // первой в очереди на отрисовку
  const goods = tab === 'car' ? CAR_IDS.map((id) => cell(id, carPic(id, { color: null, paint: null }), 1, s.car === id))
    : tab === 'color' ? [cell('team', dot('linear-gradient(90deg, var(--red) 50%, var(--blue) 50%)'), 0, s.color === null),
      ...COLORS.map((c) => cell(c.id, dot(c.hex), priceOf(c.id), s.color === c.id)), ...TROPHIES.map((c) => cell(c.id, dot(c.hex), Infinity, s.color === c.id))]
    : GROUPS.flatMap(([name, group], i) => {
      const list = PAINTS.filter((p) => p.group === group);
      return [h('h2', {}, name, h('span', {}, `${list.filter((p) => owned(p.id)).length} из ${list.length}`)),
        ...(i ? [] : [cell('native', carPic(pick.car, { ...pick, paint: null }), 0, s.paint === null)]),
        ...list.map((p) => cell(p.id, carPic(pick.car, { ...pick, paint: p.id }), p.price, s.paint === p.id, locked(p)?.short))];
    });

  swap(root,
    h('header', { class: 'top' }, iconButton('back', 'Закрыть магазин', closeAccount), h('h1', {}, 'Магазин'), h('span', { style: 'font-size: var(--t-l)', 'aria-label': coinsText(s.coins) }, coins(s.coins))),
    h('main', { class: 'split rev fill' },
      h('section', { class: 'panel' },
        h('div', { class: 'stage' }, preview,
          h('div', { class: 'cap' }, h('b', {}, CARS[pick.car].name), h('span', {}, [pick.color, pick.paint].filter((x) => x !== null).map(itemName).join(', ').toLowerCase() || 'цвет команды'))),
        action, problem && h('div', { class: 'err', role: 'alert' }, problem)),
      h('section', { class: 'panel' },
        h('div', { class: 'tabs' }, ...TABS.map(([t, label]) => h('button', { class: t === tab ? 'on' : '', 'data-k': t, 'aria-pressed': String(t === tab), onclick: () => { tab = t; render(); } }, label))),
        h('div', { class: 'goods scroll fill', 'data-k': `goods-${tab}` }, ...goods, tab !== 'car' && h('p', { class: 'dim' }, MONEY_NOTE)))));
}

// Магазин: машинки, цвета кузова, раскраски. Экран HTML поверх меню (вид — ui/ui.css).
// Нажатие на вещь сразу примеряет её на машинку в превью; купить или надеть — кнопкой под превью.
import { CAR_IDS, CARS, type CarId } from '../sim/cars';
import { CAR_SHOP, HELMETS, type HelmetItem } from '../sim/economy';
import { country, itemName as thingName, T } from '../i18n';
import { account, coinsText, skinLock } from './account';
import { closeAccount, openOverlay } from './account-ui';
import { COLORS, PAINTS, TROPHIES, priceOf, type Helmet, type Livery, type Paint } from './shopCatalog';
import { RACERS } from '../sim/racers';
import { carPic, coins, h, helmetPic, icon, iconButton, swap } from './ui/dom';

type Tab = 'car' | 'color' | 'paint' | 'helmet';
interface Choice { car: CarId; color: string | null; paint: Livery | null; helmet: Helmet | null }
const TABS: Tab[] = ['car', 'color', 'paint', 'helmet'];

const GROUPS: Paint['group'][] = ['classic', 'tour', 'night', 'merit'];
const FREE = ['team', 'native', 'plain']; // то, что есть у каждого: цвет команды, родная раскраска, гладкий шлем

// Прогресс шлема за заслуги: сделано и нужно (условия — helmetEarned в account.ts).
function goal(x: HelmetItem): [number, number] {
  const { hits: n, stats } = account.state;
  return x.hits ? [n.total, x.hits] : x.above ? [n.above, x.above] : x.stages ? [n.stages.length, x.stages] : x.water ? [n.water, x.water]
    : x.sweeps ? [n.sweeps.length, x.sweeps] : x.wins ? [stats.wins, x.wins] : x.rookieTour ? [n.stageCars.filter((c) => c === 'zhuk').length, RACERS.length]
    : x.nightRun ? [n.night.length, 3] : [0, 1];
}

// Закрытая вещь: подпись на карточке и две строки на кнопке — что сделать и подробности. null — можно купить или уже есть.
interface Lock { short: string; title: string; note: string }
function locked(item: string): Lock | null {
  const s = account.state;
  if (FREE.includes(item) || owned(item)) return null;
  const earn = (have: number, of: number): Lock => ({ short: T.of(Math.min(have, of), of), title: T.store.done(Math.min(have, of), of), note: T.store.need(T.earned[item as keyof typeof T.earned]) });
  const helmet = HELMETS.find((x) => x.id === item), stage = CAR_SHOP[item as CarId]?.stage ?? helmet?.stage ?? COLORS.find((x) => x.id === item)?.stage;
  if (helmet && helmet.stage === undefined) return earn(...goal(helmet));
  if (stage !== undefined) return s.ladder > stage ? null
    : { short: item in CARS ? coinsText(priceOf(item)) : T.stageShort(stage + 1), title: T.store.passStage(stage + 1, country(RACERS[stage].country)), note: T.store.price(coinsText(priceOf(item))) };
  const trophy = TROPHIES.findIndex((t) => t.id === item);
  if (trophy >= 0) return { short: T.store.trophy, title: T.store.beat(RACERS[trophy].name), note: '' }; // цвет-трофей даёт первая победа на этапе
  const l = skinLock(item, s), p = PAINTS.find((x) => x.id === item);
  return l && { short: l.short, title: l.of ? T.store.done(l.have!, l.of) : l.long, note: !p?.earned ? T.store.price(coinsText(priceOf(item))) : (l.of ? T.store.need : T.store.award)(T.earned[item as keyof typeof T.earned]) };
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
  pick = { car: s.car as CarId, color: s.color, paint: s.paint as Livery | null, helmet: s.helmet as Helmet | null };
  tab = startTab;
  focus = startTab === 'color' ? s.color ?? 'team' : s.car;
  if (item) choose(item);
  render();
}

const owned = (item: string | null) => item === null || account.state.owned.includes(item);

// Примерить вещь. Непокупленными в превью остаётся только она: остальное возвращается к надетому.
function choose(item: string) {
  const s = account.state;
  const next: Choice = { car: owned(pick.car) ? pick.car : (s.car as CarId), color: owned(pick.color) ? pick.color : s.color, paint: owned(pick.paint) ? pick.paint : (s.paint as Livery | null), helmet: owned(pick.helmet) ? pick.helmet : (s.helmet as Helmet | null) };
  if (tab === 'car') next.car = item as CarId;
  if (tab === 'color') next.color = item === 'team' ? null : item;
  if (tab === 'paint') next.paint = item === 'native' ? null : (item as Livery);
  if (tab === 'helmet') next.helmet = item === 'plain' ? null : (item as Helmet);
  pick = next;
  focus = item;
}

function itemName(item: string): string {
  return (CARS as Record<string, { name: string }>)[item]?.name ?? thingName(item);
}

function render(problem = '') {
  if (!root.isConnected) return;
  const s = account.state;

  // Кнопка под превью: купить примеряемое, надеть его или «уже надето».
  const buyable = !FREE.includes(focus) && !owned(focus);
  const worn = pick.car === s.car && pick.color === s.color && pick.paint === s.paint && pick.helmet === s.helmet;
  const act = (label: (Node | string)[], cls: string, run?: () => Promise<string | null>): HTMLButtonElement => {
    const b = h('button', { class: `btn ${cls}`, 'data-k': 'act', disabled: !run, onclick: async () => { b.disabled = true; render((await run!()) ?? ''); } }, ...label);
    return b;
  };
  const price = priceOf(focus), shut = locked(focus), wear = () => account.equip(pick.car, pick.color, pick.paint, pick.helmet);
  const action = shut ? act([icon('lock'), h('span', {}, shut.title, shut.note && h('small', {}, shut.note))], '')
    : buyable && s.coins < price ? act([h('span', {}, T.store.short(coinsText(price - s.coins)), h('small', {}, T.store.price(coinsText(price))))], '')
    : buyable ? act([T.store.buy(coinsText(price))], 'go', async () => (await account.buy(focus)) ?? wear())
    : worn ? act([icon('check'), T.store.worn], '') : act([T.store.wear], 'go', wear);

  // Вещи вкладки: картинка, название и цена / «есть» / «надето».
  const cell = (item: string, pic: Node, on: boolean) => {
    const lock = locked(item);
    return h('button', { class: `tile ${item === focus ? 'on' : ''}`, 'data-k': item, onclick: () => { choose(item); render(); } },
      h('span', { class: 'pic' }, pic),
      h('span', { class: 'nm' }, item === 'team' ? T.store.team : item === 'native' ? T.store.native : item === 'plain' ? T.store.plain : itemName(item)),
      lock ? h('span', { class: 'st' }, icon('lock'), lock.short) : on ? h('span', { class: 'st got' }, icon('check'), T.store.wornTag)
        : h('span', { class: 'st' }, FREE.includes(item) || owned(item) ? T.store.have : coinsText(priceOf(item))));
  };
  const dot = (bg: string) => h('i', { class: 'sw', style: `background:${bg}` });
  const preview = carPic(pick.car, pick, 0, false, 900); // первой в очереди на отрисовку
  const group = (name: string, ids: string[], cells: Node[]) => [h('h2', {}, name, h('span', {}, T.of(ids.filter(owned).length, ids.length))), ...cells];
  const helmets = (list: typeof HELMETS) => list.map((x) => cell(x.id, helmetPic({ ...pick, helmet: x.id }), s.helmet === x.id));
  const sold = HELMETS.filter((x) => x.stage !== undefined), hit = HELMETS.filter((x) => x.hits || x.above || x.stages), form = HELMETS.filter((x) => !sold.includes(x) && !hit.includes(x));
  const goods = tab === 'car' ? [...CAR_IDS].sort((a, b) => priceOf(a) - priceOf(b)).map((id) => cell(id, carPic(id, { color: null, paint: null }), s.car === id))
    : tab === 'color' ? [cell('team', dot('linear-gradient(90deg, var(--red) 50%, var(--blue) 50%)'), s.color === null), ...[...COLORS, ...TROPHIES].map((c) => cell(c.id, dot(c.hex), s.color === c.id))]
    : tab === 'helmet' ? [...group(T.store.groups.classic, sold.map((x) => x.id), [cell('plain', helmetPic({ ...pick, helmet: null }), s.helmet === null), ...helmets(sold)]), ...group(T.store.groups.hits, hit.map((x) => x.id), helmets(hit)), ...group(T.store.groups.form, form.map((x) => x.id), helmets(form))]
    : GROUPS.flatMap((g, i) => {
      const list = PAINTS.filter((p) => p.group === g);
      return group(T.store.groups[g], list.map((p) => p.id), [...(i ? [] : [cell('native', carPic(pick.car, { ...pick, paint: null }), s.paint === null)]), ...list.map((p) => cell(p.id, carPic(pick.car, { ...pick, paint: p.id }), s.paint === p.id))]);
    });

  swap(root,
    h('header', { class: 'top' }, iconButton('back', T.store.close, closeAccount), h('h1', {}, T.shop), h('span', { style: 'font-size: var(--t-l)', 'aria-label': coinsText(s.coins) }, coins(s.coins))),
    h('main', { class: 'split rev fill' },
      h('section', { class: 'panel' },
        h('div', { class: `stage ${tab === 'helmet' ? 'close' : ''}` }, preview,
          h('div', { class: 'cap' }, h('b', {}, CARS[pick.car].name), h('span', {}, [pick.color, pick.paint, pick.helmet].filter((x) => x !== null).map(itemName).join(', ').toLowerCase() || T.teamColor))),
        action, problem && h('div', { class: 'err', role: 'alert' }, problem)),
      h('section', { class: 'panel' },
        h('div', { class: 'tabs' }, ...TABS.map((t) => h('button', { class: t === tab ? 'on' : '', 'data-k': t, 'aria-pressed': String(t === tab), onclick: () => { tab = t; render(); } }, T.store.tabs[t]))),
        h('div', { class: 'goods scroll fill', 'data-k': `goods-${tab}` }, ...goods, tab !== 'car' && h('p', { class: 'dim' }, T.under.money)))));
}

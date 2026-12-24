// Экраны меню: главный, карьера (карта тура), выбор машинки, выбор арены. Обычный HTML поверх холста (вид — ui.css).
import { buildArenas } from '../../sim/arenas';
import { unlockStage } from '../../sim/career';
import { CAR_IDS, CARS, type CarId } from '../../sim/cars';
import { UNDER_SPOTS, UNDER_WATER, underBank, underRacer } from '../../sim/underground';
import { CAR_SHOP } from '../../sim/economy';
import { arenaName, country, itemName, lockedCar, lang, onLang, T } from '../../i18n';
import { account, coinsText, ladderPrize, TROPHY_IDS } from '../account';
import { openAccount, toast } from '../account-ui';
import type { MatchStart } from '../GameScene';
import { ladderHooks, RACERS } from '../ladder';
import { openShop } from '../shop-ui';
import { storeKey } from '../storage';
import { colorById, TEAM_LOOK, type Helmet, type Livery, type Look } from '../shopCatalog';
import { arenaPic, carPic, coins, flag, h, icon, iconButton, swap, touch } from './dom';
import { tourMap } from './map';
import { nightCard } from './night';
import { openLanguage, openSettings } from './settings';
import { codeFromLink, openOnline } from '../online-ui';

// Событие Chrome «можно установить»: сохраняем и показываем свою кнопку в меню.
interface InstallPrompt extends Event { prompt(): Promise<void> }
let installPrompt: InstallPrompt | null = null;
let redraw: (() => void) | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e as InstallPrompt;
  redraw?.();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  redraw?.();
});

type Screen = { at: 'home' } | { at: 'intro'; line: number } | { at: 'career' } | { at: 'cars'; racer: number | null; spot?: number } | { at: 'arena'; back: Screen };

// Арена выбирается перед матчем, null — все по очереди. Машинка второго игрока помнится до перезагрузки.
let chosenArena: string | null = null;
let secondCar: CarId = 'zhuk';
let afterCareer = false; // после матча карьеры меню открывается на карте
let spot: number | null = null; // выбранная ночная точка подполья; null — выбран этап тура
const INTRO_KEY = storeKey('intro'), NOTE_KEY = storeKey('money-note');

const own = (id: string) => account.state.owned.includes(id);
const night = (n: number) => { const u = account.state.under; return u.spot === n && !u.live ? u.wins : 0; }; // побед в незакрытом банке точки
const myLook = (): Look => ({ color: account.state.color, paint: account.state.paint as Livery | null, helmet: account.state.helmet as Helmet | null });

export function mountMenu(start: (m: MatchStart) => void): () => void {
  let screen: Screen = afterCareer ? { at: 'career' } : { at: 'home' };
  afterCareer = false;
  let stage = Math.min(account.state.ladder, RACERS.length - 1); // этап, чья карточка открыта
  let betting = false; // ждём ответа о ставке
  const root = h('div', { class: 'ui' });
  const go = (s: Screen) => { screen = s; draw(); };
  // Сетевая игра: окно «Игра по сети»; по ссылке-приглашению (?room=КОД) сразу входим в игру друга.
  const online = (code?: string) => openOnline(chosenArena, (net) => start({ mode: 'pvp', net }), code);
  const linkCode = codeFromLink();
  if (linkCode) setTimeout(() => online(linkCode));

  const user = () => h('button', { class: 'btn chip', 'data-k': 'user', 'aria-label': T.home.account(account.state.username ?? T.guest), onclick: openAccount },
    icon('user'), h('span', { class: 'nm' }, account.state.username ?? T.guest));
  const shop = () => h('button', { class: 'btn chip', 'data-k': 'shop', 'aria-label': T.home.wallet(coinsText(account.state.coins)), onclick: () => openShop() },
    icon('shop'), h('span', { class: 'lab' }, T.shop), coins(account.state.coins));
  const top = (title: string, back: Screen) => h('header', { class: 'top' },
    iconButton('back', T.back, () => go(back)), h('h1', {}, title), shop());

  function home(): Node[] {
    const n = account.state.ladder, next = RACERS[n];
    const waiting = UNDER_SPOTS.findIndex((_, i) => night(i) > 0), opened = UNDER_SPOTS.filter((x) => n >= x.unlockAfter).length;
    const place = waiting >= 0 ? waiting : Math.max(0, opened - 1); // ночная точка, которую откроет кнопка «Подполье»
    return [
      h('header', { class: 'top' }, shop(), h('span', { class: 'gap' }),
        installPrompt && h('button', { class: 'btn chip', 'data-k': 'install', 'aria-label': T.home.installApp, onclick: () => {
          void installPrompt?.prompt();
          installPrompt = null;
          draw();
        } }, icon('install'), h('span', { class: 'lab' }, T.home.install)),
        user(), h('button', { class: 'btn chip', 'data-k': 'lang', 'aria-label': `${T.sets.language}: ${T.name}`, onclick: openLanguage }, icon('globe'), lang.toUpperCase()), iconButton('gear', T.settings, openSettings)),
      h('nav', { class: 'modes' },
        h('button', { class: 'btn go', 'data-k': 'career', onclick: () => { stage = Math.min(n, RACERS.length - 1); spot = UNDER_SPOTS.findIndex((_, i) => night(i) > 0); if (spot < 0) spot = null; go(n || account.state.loading || localStorage.getItem(INTRO_KEY) ? { at: 'career' } : { at: 'intro', line: 0 }); } },
          h('span', {}, T.career, h('small', {}, account.state.loading ? T.home.loading : next ? T.home.stage(n + 1, RACERS.length, country(next.country)) : T.home.champion))),
        h('button', { class: 'btn', 'data-k': 'online', onclick: () => online() },
          h('span', {}, T.online.title, h('small', {}, T.online.homeNote))),
        h('button', { class: 'btn', 'data-k': 'pvp', onclick: () => go({ at: 'cars', racer: null }) },
          h('span', {}, T.home.two, h('small', {}, T.home.twoNote))),
        h('button', { class: 'btn', 'data-k': 'under', disabled: account.state.loading, onclick: () => { stage = Math.min(n, RACERS.length - 1); spot = place; go({ at: 'career' }); } },
          icon(opened ? 'moon' : 'lock'), h('span', {}, T.store.groups.night, h('small', {}, waiting >= 0 ? T.under.pot(coinsText(underBank(UNDER_SPOTS[waiting].stake, night(waiting)))) : opened ? T.under.bet(coinsText(UNDER_SPOTS[place].stake)) : T.under.opensAfter(UNDER_SPOTS[0].unlockAfter))))),
    ];
  }

  function career(): Node[] {
    const { ladder: n, loading, offline } = account.state, r = RACERS[stage], open = ladderHooks().isUnlocked(stage), done = stage < n;
    const arena = buildArenas().find((a) => a.name === r.arena);
    const nights = UNDER_SPOTS.flatMap((x, i) => (n >= x.unlockAfter ? [i] : []));
    const pins = { open: nights, shown: spot, wait: nights.filter((i) => night(i) > 0 || !account.state.under.won.includes(UNDER_SPOTS[i].id)), pick: (i: number) => {
      spot = i; draw();
      if (nights.includes(i) && !localStorage.getItem(NOTE_KEY)) { localStorage.setItem(NOTE_KEY, '1'); toast(T.under.money); }
    } };
    const take = () => void account.underTake().then((sum) => toast(sum ? T.under.took(coinsText(sum)) : T.under.takeFailed));
    return [
      h('header', { class: 'top' }, iconButton('back', T.back, () => go({ at: 'home' })), h('h1', {}, T.tour),
        !loading && h('p', { class: 'dim' }, ...(n < RACERS.length ? [h('span', { class: 'lab' }, T.tourMap.passed), T.of(n, RACERS.length)] : [T.tourMap.champion, h('span', { class: 'lab' }, T.tourMap.championTail)])), shop()),
      loading ? h('main', { class: 'loading fill' }, tourMap(null, 0, () => {}), h('p', { role: 'status' }, T.tourMap.loading)) : h('main', { class: 'split tour fill' },
        h('section', { class: 'panel' }, tourMap(n, stage, (i) => { stage = i; spot = null; draw(); }, pins), h('p', { class: 'about say' }, spot !== null && !nights.includes(spot) ? T.under.about : T.quote(spot === null ? T.stages[stage].before : night(spot) || account.state.under.won.includes(UNDER_SPOTS[spot].id) ? T.nights[spot].rivals[night(spot)].before : T.nights[spot].opened))),
        spot !== null ? h('section', { class: 'panel' }, ...nightCard({ spot, locked: !nights.includes(spot), wins: night(spot), coins: account.state.coins, offline: offline && !!account.state.username,
          busy: UNDER_SPOTS.filter((_, i) => i !== spot && night(i) > 0).map((s) => T.places[s.id])[0], play: () => go({ at: 'cars', racer: null, spot: spot! }), take })) :
        h('section', { class: 'panel' },
          h('div', { class: 'stage' }, h('h2', { class: 'who' }, T.tourMap.stage(stage + 1, country(r.country))), carPic(r.car, { color: null, paint: r.livery }, 1, true, 640),
            h('div', { class: 'cap' }, h('b', {}, flag(r.flag), r.name), h('span', {}, CARS[r.car].name))),
          h('div', { class: 'facts venue' }, arena && h('span', { class: 'thumb' }, arenaPic(arena)),
            h('div', {}, h('p', {}, T.tourMap.card(arenaName(r.arena))),
              done ? h('p', { class: 'dim' }, T.tourMap.prizeTaken)
                : h('p', {}, T.tourMap.prize, coins(ladderPrize(stage)), T.tourMap.color, swatch(TROPHY_IDS[stage]), ` ${T.quote(itemName(TROPHY_IDS[stage]))}`, r.unlocks && T.tourMap.car(CARS[r.unlocks].name)))),
          open ? h('button', { class: 'btn go', 'data-k': 'go', onclick: () => go({ at: 'cars', racer: stage }) }, h('span', {}, done ? T.tourMap.more : T.tourMap.go, offline && h('small', {}, T.tourMap.offline)))
            : h('button', { class: 'btn', disabled: true }, icon('lock'), T.tourMap.first(n + 1, country(RACERS[n]?.country))))),
    ];
  }

  // Вступление перед первым этапом: по строке на экран.
  function intro(line: number): Node[] {
    const last = line === T.intro.length - 1, done = () => { localStorage.setItem(INTRO_KEY, '1'); go({ at: 'career' }); };
    return [
      h('main', { class: 'intro fill' }, h('p', { role: 'status' }, T.intro[line])),
      h('footer', { class: 'bar' }, !last && h('button', { class: 'btn', 'data-k': 'skip', onclick: done }, T.skip),
        h('button', { class: 'btn go', 'data-k': 'next', onclick: () => (last ? done() : go({ at: 'intro', line: line + 1 })) }, last ? T.tourMap.toMap : T.next)),
    ];
  }

  // Ряд из пяти машинок: своя выбирается, под чужой цена (нажатие ведёт в магазин) или этап, после которого её продадут.
  const forSale = (id: CarId) => account.state.ladder > CAR_SHOP[id].stage;
  const shut = (id: CarId) => lockedCar(unlockStage(id), RACERS[unlockStage(id)].country);
  const strip = (player: 0 | 1, picked: CarId, pick: (id: CarId) => void) => h('div', { class: 'strip' }, ...[...CAR_IDS].sort((a, b) => CAR_SHOP[a].price - CAR_SHOP[b].price).map((id) =>
    h('button', { class: `tile ${id === picked ? 'on' : ''} ${own(id) ? '' : 'off'}`, 'data-k': `${player}-${id}`,
      'aria-label': own(id) ? CARS[id].name : `${CARS[id].name}, ${forSale(id) ? coinsText(CAR_SHOP[id].price) : shut(id)}`,
      onclick: () => (own(id) ? pick(id) : forSale(id) ? openShop('car', id) : toast(`${CARS[id].name}: ${shut(id)}`)) },
      h('span', { class: 'pic' }, carPic(id, TEAM_LOOK, player, player === 1)),
      h('span', { class: 'nm' }, CARS[id].name),
      !own(id) && (forSale(id) ? h('span', { class: 'st' }, coinsText(CAR_SHOP[id].price)) : h('span', { class: 'st' }, icon('lock'), T.stageShort(unlockStage(id) + 1))))));

  function cars(racer: number | null, dark?: number): Node[] {
    const duel = dark === undefined ? 0 : night(dark), s = account.state, r = dark !== undefined ? underRacer(dark, duel) : racer === null ? null : RACERS[racer], mine = s.car as CarId, look = myLook();
    if (!own(secondCar)) secondCar = 'zhuk';
    const second = secondCar;
    const color = look.color ? itemName(look.color).toLowerCase() : T.teamColor;
    const paint = look.paint && itemName(look.paint).toLowerCase();
    const side = (p: 0 | 1, who: Node | string, pic: Node, name: string, note: string, foot: Node) => h('section', { class: `side p${p + 1}` },
      h('div', { class: `stage ${dark === undefined ? '' : `night ${UNDER_SPOTS[dark].id}`}` }, h('h2', { class: 'who' }, who), pic, h('div', { class: 'cap' }, h('b', {}, name), h('span', {}, note))), foot);
    return [
      top(r ? T.garage.one : T.garage.two, r ? { at: 'career' } : { at: 'home' }),
      h('main', { class: 'duel fill' },
        side(0, r ? s.username ?? T.you : T.teams[0], carPic(mine, look, 0, false, 640), CARS[mine].name, paint ? `${color}, ${paint}` : color,
          strip(0, mine, (id) => void account.equip(id, s.color, s.paint))),
        r ? side(1, h('span', {}, flag(r.flag), r.name), carPic(r.car, { color: null, paint: r.livery }, 1, true, 640), CARS[r.car].name, '',
          h('div', { class: 'about' }, dark !== undefined && h('p', { class: 'dim' }, T.garage.duel(duel + 1, UNDER_WATER[duel])), h('p', {}, T.quote(dark === undefined ? T.stages[racer!].before : T.nights[dark].rivals[duel].before))))
          : side(1, T.teams[1], carPic(second, TEAM_LOOK, 1, true, 640), CARS[second].name, T.teamColor, strip(1, second, (id) => { secondCar = id; draw(); }))),
      h('footer', { class: 'bar' },
        !r && h('button', { class: 'btn', 'data-k': 'arena', onclick: () => go({ at: 'arena', back: screen }) }, h('span', {}, h('small', {}, T.arena), chosenArena ? arenaName(chosenArena) : T.garage.any)),
        h('button', { class: 'btn', 'data-k': 'look', onclick: () => openShop('color') }, icon('paint'), h('span', {}, T.paint)),
        !touch() && h('p', { class: 'hint' }, r ? T.garage.keys : T.garage.keysTwo),
        h('button', { class: 'btn go', 'data-k': 'go', onclick: () => {
          afterCareer = !!r;
          if (dark !== undefined) {
            // Ставка списывается или банк снова идёт в игру до старта; без ответа дуэль не начинается.
            if (betting) return;
            betting = true;
            void (duel ? account.underNext() : account.underEnter(dark)).then((err) => {
              betting = false;
              if (err) toast(err);
              else if (root.isConnected) start({ mode: 'bot', level: r!.level, arena: r!.arena, under: { spot: dark, duel }, cars: [mine, r!.car], looks: [look, TEAM_LOOK] });
            });
            return;
          }
          const bot = CAR_IDS[Math.floor(Math.random() * CAR_IDS.length)];
          // Купленный цвет и раскраска — у машинки владельца (красной); у второго игрока и бота — цвет команды.
          start({ mode: r ? 'bot' : 'pvp', level: r?.level, arena: chosenArena, racer: r?.id, cars: [mine, r ? bot : second], looks: [look, TEAM_LOOK] });
        } }, ...(dark === undefined ? [T.start] : duel ? [h('span', {}, T.under.risk, h('small', {}, T.under.bank(coinsText(UNDER_SPOTS[dark].stake * 2 ** duel))))] : [T.under.bet(coinsText(UNDER_SPOTS[dark].stake))]))),
    ];
  }

  function arena(back: Screen): Node[] {
    const cell = (name: string | null, label: string, pic: Node) => h('button', { class: `tile ${name === chosenArena ? 'on' : ''}`, 'data-k': name ?? 'any', onclick: () => { chosenArena = name; go(back); } },
      h('span', { class: 'thumb' }, pic), h('span', { class: 'nm' }, label));
    return [
      top(T.arena, back),
      h('main', { class: 'arenas scroll fill', 'data-k': 'arenas' },
        cell(null, T.garage.any, icon('turn')), ...buildArenas().map((a) => cell(a.name, (a.tag ? '★ ' : '') + arenaName(a.name), arenaPic(a)))),
    ];
  }

  function draw() {
    const kids = screen.at === 'home' ? home() : screen.at === 'career' ? career() : screen.at === 'intro' ? intro(screen.line) : screen.at === 'cars' ? cars(screen.racer, screen.spot) : arena(screen.back);
    root.className = `ui screen ${screen.at === 'home' ? 'home' : ''}`;
    swap(root, ...kids);
  }

  // Клавиши меню не уходят в игру: Phaser забирает себе пробел и стрелки.
  root.addEventListener('keydown', (e) => e.stopPropagation());
  const esc = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !document.getElementById('acc')) root.querySelector<HTMLButtonElement>('[data-k="back"]')?.click();
  };
  document.addEventListener('keydown', esc, true);
  document.body.append(root);
  draw();
  redraw = draw;
  let waiting = account.state.loading;
  const off = account.onChange(() => {
    if (waiting && !account.state.loading) stage = Math.min(account.state.ladder, RACERS.length - 1); // карьера загрузилась
    waiting = account.state.loading;
    draw();
  });
  const offLang = onLang(draw);
  return () => {
    off();
    offLang();
    document.removeEventListener('keydown', esc, true);
    redraw = null;
    root.remove();
  };
}

const swatch = (id: string) => h('i', { class: 'sw', style: `background:${colorById(id)?.hex}` });

import { storeKey } from '../storage';
// Экраны меню: главный, карьера (карта тура), выбор машинки, выбор арены. Обычный HTML поверх холста (вид — ui.css).
import { buildArenas } from '../../sim/arenas';
import { INTRO, lockedCar, unlockStage } from '../../sim/career';
import { CAR_IDS, CARS, type CarId } from '../../sim/cars';
import { MONEY_NOTE, UNDER_SPOTS, UNDER_WATER, underRacer } from '../../sim/underground';
import { account, coinsText, ladderPrize, TROPHY_IDS } from '../account';
import { openAccount, toast } from '../account-ui';
import type { MatchStart } from '../GameScene';
import { ladderHooks, RACERS } from '../ladder';
import { openShop } from '../shop-ui';
import { colorById, COLORS, PAINTS, TEAM_LOOK, TROPHIES, type Livery, type Look } from '../shopCatalog';
import { arenaPic, carPic, coins, flag, h, icon, iconButton, swap, touch } from './dom';
import { tourMap } from './map';
import { nightCard } from './night';
import { openSettings } from './settings';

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
const INTRO_KEY = storeKey('intro');

const own = (id: string) => account.state.owned.includes(id);
const night = (n: number) => { const u = account.state.under; return u.spot === n && !u.live ? u.wins : 0; }; // побед в незакрытом банке точки
const myLook = (): Look => ({ color: account.state.color, paint: account.state.paint as Livery | null });

export function mountMenu(start: (m: MatchStart) => void): () => void {
  let screen: Screen = afterCareer ? { at: 'career' } : { at: 'home' };
  afterCareer = false;
  let stage = Math.min(account.state.ladder, RACERS.length - 1); // этап, чья карточка открыта
  let betting = false; // ждём ответа о ставке
  const root = h('div', { class: 'ui' });
  const go = (s: Screen) => { screen = s; draw(); };

  const user = () => h('button', { class: 'btn chip', 'data-k': 'user', 'aria-label': `Аккаунт: ${account.state.username ?? 'гость'}`, onclick: openAccount },
    icon('user'), h('span', { class: 'nm' }, account.state.username ?? 'Гость'));
  const shop = () => h('button', { class: 'btn chip', 'data-k': 'shop', 'aria-label': `Магазин, у вас ${coinsText(account.state.coins)}`, onclick: () => openShop() },
    icon('shop'), h('span', { class: 'lab' }, 'Магазин'), coins(account.state.coins));
  const top = (title: string, back: Screen) => h('header', { class: 'top' },
    iconButton('back', 'Назад', () => go(back)), h('h1', {}, title), shop());

  function home(): Node[] {
    const n = account.state.ladder, next = RACERS[n];
    return [
      h('header', { class: 'top' }, shop(), h('span', { class: 'gap' }),
        installPrompt && h('button', { class: 'btn chip', 'data-k': 'install', 'aria-label': 'Установить приложение', onclick: () => {
          void installPrompt?.prompt();
          installPrompt = null;
          draw();
        } }, icon('install'), h('span', { class: 'lab' }, 'Установить')),
        user(), iconButton('gear', 'Настройки', openSettings)),
      h('nav', { class: 'modes' },
        h('button', { class: 'btn go', 'data-k': 'career', onclick: () => { stage = Math.min(n, RACERS.length - 1); spot = UNDER_SPOTS.findIndex((_, i) => night(i) > 0); if (spot < 0) spot = null; go(n || account.state.loading || localStorage.getItem(INTRO_KEY) ? { at: 'career' } : { at: 'intro', line: 0 }); } },
          h('span', {}, 'Карьера', h('small', {}, account.state.loading ? 'Загружаем…' : next ? `Этап ${n + 1} из ${RACERS.length}: ${next.country}` : 'Вы чемпион тура'))),
        h('button', { class: 'btn', 'data-k': 'pvp', onclick: () => go({ at: 'cars', racer: null }) },
          h('span', {}, 'Вдвоём', h('small', {}, 'на одном экране')))),
    ];
  }

  function career(): Node[] {
    const { ladder: n, loading, offline } = account.state, r = RACERS[stage], open = ladderHooks().isUnlocked(stage), done = stage < n;
    const arena = buildArenas().find((a) => a.name === r.arena);
    const nights = UNDER_SPOTS.flatMap((x, i) => (n >= x.unlockAfter ? [i] : []));
    const pins = { open: nights, shown: spot, wait: nights.filter((i) => night(i) > 0 || !account.state.under.won.includes(UNDER_SPOTS[i].id)), pick: (i: number) => {
      spot = i; draw();
      if (!localStorage.getItem(storeKey('money-note'))) { localStorage.setItem(storeKey('money-note'), '1'); toast(MONEY_NOTE); }
    } };
    const take = () => void account.underTake().then((sum) => toast(sum ? `В кошельке плюс ${coinsText(sum)}` : 'Не получилось: нет связи с сервером. Банк подождёт'));
    return [
      h('header', { class: 'top' }, iconButton('back', 'Назад', () => go({ at: 'home' })), h('h1', {}, 'Мировой тур'),
        !loading && h('p', { class: 'dim' }, ...(n < RACERS.length ? [h('span', { class: 'lab' }, 'Пройдено '), `${n} из ${RACERS.length}`] : ['Вы чемпион', h('span', { class: 'lab' }, ' тура')])), shop()),
      loading ? h('main', { class: 'loading fill' }, tourMap(null, 0, () => {}), h('p', { role: 'status' }, 'Загружаем карьеру…')) : h('main', { class: 'split tour fill' },
        h('section', { class: 'panel' }, tourMap(n, stage, (i) => { stage = i; spot = null; draw(); }, pins), h('p', { class: 'about say' }, `«${spot === null ? r.phrase : night(spot) || account.state.under.won.includes(UNDER_SPOTS[spot].id) ? underRacer(spot, night(spot)).phrase : UNDER_SPOTS[spot].opened}»`)),
        spot !== null ? h('section', { class: 'panel' }, ...nightCard({ spot, wins: night(spot), coins: account.state.coins, offline: offline && !!account.state.username,
          busy: UNDER_SPOTS.find((_, i) => i !== spot && night(i) > 0)?.name, play: () => go({ at: 'cars', racer: null, spot: spot! }), take })) :
        h('section', { class: 'panel' },
          h('div', { class: 'stage' }, h('h2', { class: 'who' }, `Этап ${stage + 1} · ${r.country}`), carPic(r.car, { color: null, paint: r.livery }, 1, true, 640),
            h('div', { class: 'cap' }, h('b', {}, flag(r.flag), r.name), h('span', {}, CARS[r.car].name))),
          h('div', { class: 'facts venue' }, arena && h('span', { class: 'thumb' }, arenaPic(arena)),
            h('div', {}, h('p', {}, `Карта «${r.arena}»`),
              done ? h('p', { class: 'dim' }, 'Приз получен')
                : h('p', {}, 'Приз: ', coins(ladderPrize(stage)), ', цвет ', swatch(TROPHY_IDS[stage]), ` «${colorById(TROPHY_IDS[stage])?.name}»`, r.unlocks && `, машинка ${CARS[r.unlocks].name}`))),
          open ? h('button', { class: 'btn go', 'data-k': 'go', onclick: () => go({ at: 'cars', racer: stage }) }, h('span', {}, done ? 'Сыграть ещё' : 'На старт', offline && h('small', {}, 'Нет связи: победа не засчитается')))
            : h('button', { class: 'btn', disabled: true }, icon('lock'), `Сначала пройдите этап ${n + 1}: ${RACERS[n]?.country}`))),
    ];
  }

  // Вступление перед первым этапом: по строке на экран.
  function intro(line: number): Node[] {
    const last = line === INTRO.length - 1, done = () => { localStorage.setItem(INTRO_KEY, '1'); go({ at: 'career' }); };
    return [
      h('main', { class: 'intro fill' }, h('p', { role: 'status' }, INTRO[line])),
      h('footer', { class: 'bar' }, !last && h('button', { class: 'btn', 'data-k': 'skip', onclick: done }, 'Пропустить'),
        h('button', { class: 'btn go', 'data-k': 'next', onclick: () => (last ? done() : go({ at: 'intro', line: line + 1 })) }, last ? 'К карте' : 'Дальше')),
    ];
  }

  // Ряд из пяти машинок: открытая выбирается, под закрытой подпись, где её получить.
  const strip = (player: 0 | 1, picked: CarId, pick: (id: CarId) => void) => h('div', { class: 'strip' }, ...CAR_IDS.map((id) =>
    h('button', { class: `tile ${id === picked ? 'on' : ''} ${own(id) ? '' : 'off'}`, 'data-k': `${player}-${id}`,
      'aria-label': own(id) ? CARS[id].name : `${CARS[id].name}, ${lockedCar(id)}`, onclick: () => (own(id) ? pick(id) : toast(`${CARS[id].name}: ${lockedCar(id)}`)) },
      h('span', { class: 'pic' }, carPic(id, TEAM_LOOK, player, player === 1)),
      h('span', { class: 'nm' }, CARS[id].name),
      !own(id) && h('span', { class: 'st' }, icon('lock'), `этап ${unlockStage(id) + 1}`))));

  function cars(racer: number | null, dark?: number): Node[] {
    const duel = dark === undefined ? 0 : night(dark), s = account.state, r = dark !== undefined ? underRacer(dark, duel) : racer === null ? null : RACERS[racer], mine = s.car as CarId, look = myLook();
    if (!own(secondCar)) secondCar = 'zhuk';
    const second = secondCar;
    const color = [...COLORS, ...TROPHIES].find((c) => c.id === look.color)?.name.toLowerCase() ?? 'цвет команды';
    const paint = PAINTS.find((p) => p.id === look.paint)?.name.toLowerCase();
    const side = (p: 0 | 1, who: Node | string, pic: Node, name: string, note: string, foot: Node) => h('section', { class: `side p${p + 1}` },
      h('div', { class: `stage ${dark === undefined ? '' : `night ${UNDER_SPOTS[dark].id}`}` }, h('h2', { class: 'who' }, who), pic, h('div', { class: 'cap' }, h('b', {}, name), h('span', {}, note))), foot);
    return [
      top(r ? 'Машинка' : 'Машинки', r ? { at: 'career' } : { at: 'home' }),
      h('main', { class: 'duel fill' },
        side(0, r ? s.username ?? 'Вы' : 'Красный', carPic(mine, look, 0, false, 640), CARS[mine].name, paint ? `${color}, ${paint}` : color,
          strip(0, mine, (id) => void account.equip(id, s.color, s.paint))),
        r ? side(1, h('span', {}, flag(r.flag), r.name), carPic(r.car, { color: null, paint: r.livery }, 1, true, 640), CARS[r.car].name, '',
          h('div', { class: 'about' }, dark !== undefined && h('p', { class: 'dim' }, `Дуэль ${duel + 1} из 3, вода через ${UNDER_WATER[duel]} с`), h('p', {}, `«${r.phrase}»`)))
          : side(1, 'Синий', carPic(second, TEAM_LOOK, 1, true, 640), CARS[second].name, 'цвет команды', strip(1, second, (id) => { secondCar = id; draw(); }))),
      h('footer', { class: 'bar' },
        !r && h('button', { class: 'btn', 'data-k': 'arena', onclick: () => go({ at: 'arena', back: screen }) }, h('span', {}, h('small', {}, 'Арена'), chosenArena ?? 'Все по очереди')),
        h('button', { class: 'btn', 'data-k': 'look', onclick: () => openShop('color') }, icon('paint'), h('span', {}, 'Раскрасить')),
        !touch() && h('p', { class: 'hint' }, r ? 'Газ: A и D или стрелки' : 'Красный: A и D. Синий: стрелки'),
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
        } }, ...(dark === undefined ? ['Старт'] : duel ? [h('span', {}, 'Рискнуть', h('small', {}, `Банк ${coinsText(UNDER_SPOTS[dark].stake * 2 ** duel)}`))] : [`Поставить ${coinsText(UNDER_SPOTS[dark].stake)}`]))),
    ];
  }

  function arena(back: Screen): Node[] {
    const cell = (name: string | null, label: string, pic: Node) => h('button', { class: `tile ${name === chosenArena ? 'on' : ''}`, 'data-k': label, onclick: () => { chosenArena = name; go(back); } },
      h('span', { class: 'thumb' }, pic), h('span', { class: 'nm' }, label));
    return [
      top('Арена', back),
      h('main', { class: 'arenas scroll fill', 'data-k': 'arenas' },
        cell(null, 'Все по очереди', icon('turn')), ...buildArenas().map((a) => cell(a.name, (a.tag ? '★ ' : '') + a.name, arenaPic(a)))),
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
    if (e.key === 'Escape' && !document.getElementById('acc')) root.querySelector<HTMLButtonElement>('[data-k="Назад"]')?.click();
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
  return () => {
    off();
    document.removeEventListener('keydown', esc, true);
    redraw = null;
    root.remove();
  };
}

const swatch = (id: string) => h('i', { class: 'sw', style: `background:${colorById(id)?.hex}` });

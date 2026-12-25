// Сетевая игра: связь с комнатой на сервере (server/) и синхронизация с откатом.
// Оба игрока считают одну и ту же партию (физика одинакова во всех браузерах, см. src/sim/detmath.ts),
// по сети ходят только нажатия. Две копии партии:
//   «подтверждённая» идёт только по точно известным нажатиям обоих;
//   «показываемая» идёт вперёд сразу, а за соперника считает, что он держит последнюю известную кнопку.
// Если догадка не сбылась, показываемая партия заново копируется с подтверждённой и досчитывается до текущего
// кадра (откат). Своё нажатие применяется через delay кадров (по пингу между игроками, 2–6): откаты короче и реже.
import type { CarId } from '../sim/cars';
import { WORLD } from '../sim/config';
import type { Match } from '../sim/match';
import type { Look } from './shopCatalog';
import { country, lang, T } from '../i18n';
import { storeKey } from './storage';

// Адрес сервера. Локально — wrangler dev на том же компьютере (порт 8787). Сборка с VITE_NET_URL=same
// (тестовая выкладка игры вместе с сервером) обращается к своему же адресу.
const PROD_URL = 'https://car-duel-net.avatechdir.workers.dev'; // уточнить после первой выкладки
const env = import.meta.env.VITE_NET_URL as string | undefined;
// Версия правил игры (src/sim): сервер не сводит игроков с разными правилами. Менять вместе с сервером.
const RULES_VERSION = 2;

export const NET_URL: string = env === 'same' ? location.origin
  : env ?? (import.meta.env.DEV ? `http://${location.hostname}:8787` : PROD_URL);

export interface NetProfile {
  nick: string;
  country: string; // код страны ('' — неизвестна)
  rating?: number;
}

export interface NetResult {
  coins: number | null; // монет после матча
  coinsDelta: number;
  rating: number;
  delta: number;
}

export interface StartInfo {
  profiles: [NetProfile, NetProfile];
  h2h?: [number, number] | null; // личный счёт с этим соперником до матча (свои победы, поражения); null — номера нет
  stake?: number; // ставка матча (0 — без ставки)
  rated?: boolean; // матч идёт в рейтинг
  goal?: number; // до скольких побед (матч быстрого турнира; иначе обычные правила)
  cup?: boolean; // матч быстрого турнира: реванша нет, итог уходит в сетку
  seed: number;
  you: number; // 0 — красный (создал игру), 1 — синий
  cars: [CarId, CarId];
  looks: [Look, Look];
  arena: string | null;
  delay: number;
}

const MAX_AHEAD = 30; // дальше этого (600 мс) показываемая партия не уходит от подтверждённой — ждём соперника

export type NetStatus = 'connecting' | 'waiting' | 'playing' | 'reconnecting' | 'left' | 'error';

// Обрыв связи посреди матча: столько секунд даётся на возврат (у соперника столько же ждёт и человек, и бот).
export const AWAY_SECONDS = 10;

export async function createRoom(): Promise<string> {
  const r = await fetch(`${NET_URL}/new`, { method: 'POST' });
  if (!r.ok) throw new Error(`сервер ответил ${r.status}`);
  return ((await r.json()) as { code: string }).code;
}

export class NetGame {
  status: NetStatus = 'connecting';
  error = ''; // код ошибки (текст — T.online.errors[код])
  start: StartInfo | null = null;
  rtt = 0; // время туда-обратно до сервера, мс
  stalled = 0; // сколько секунд ждём нажатий соперника
  desync = false; // контрольные суммы разошлись (ошибка в коде, а не в связи)
  rematchAsked = false; // соперник нажал «Реванш»
  result: NetResult | null = null; // итог рейтингового матча от сервера
  h2h: [number, number] | null = null; // личный счёт после матча (присылает сервер)
  rematchSent = false;
  onChange: () => void = () => {};
  onStart: (s: StartInfo) => void = () => {};

  private ws!: WebSocket;
  private rid = ''; // ключ возврата в матч после обрыва (выдаёт сервер)
  private replay: number[][] | null = null; // нажатия матча с начала — после возврата
  private ownBefore: number[] = []; // свои нажатия до обрыва
  private closing = false;
  private lastMsg = Date.now();
  awayUntil = 0; // своя связь пропала: время, до которого ещё можно вернуться
  peerAwayUntil = 0; // соперник пропал: время, до которого он может вернуться
  private local: number[] = []; // свои нажатия по кадрам (первые delay — нули)
  private delay = 2; // задержка своего нажатия, кадров по 20 мс; одна на обоих, её выбирает сервер (idelay)
  private remote: number[] = []; // нажатия соперника по кадрам
  private guess: number[] = []; // что показываемая партия считала за соперника
  private conf: Match | null = null; // подтверждённая партия
  private pred: Match | null = null; // показываемая партия
  private confFrame = 0; // следующий кадр подтверждённой
  private predFrame = 0; // следующий кадр показываемой
  private frame = 0; // своих кадров сыграно
  private sent = 0; // нажатия с этого кадра ещё не отправлены
  private acc = 0;
  private peerAhead = 0; // насколько соперник впереди по своим часам (присылает сам)
  rollbacks = 0; // откатов за партию (для отладки)
  skips = 0; // пропущенных кадров для сведения часов (для отладки)
  private lastSkip = -1;
  private pings: number[] = [];
  private helloSent = false;
  private pingTimer: number;

  constructor(readonly code: string, private hello: { car: CarId; look: Look; arena: string | null; nick: string; token?: string | null; gid?: string | null }) {
    this.connect();
    this.pingTimer = window.setInterval(() => {
      this.ping();
      // Связь «висит» (сокет не закрылся, но сервер молчит 6 с): считаем обрывом и возвращаемся заново.
      if (this.status === 'playing' && Date.now() - this.lastMsg > 6000) {
        const ws = this.ws;
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          // уже закрыт
        }
        this.retry();
      }
    }, 1000);
    if (import.meta.env.DEV) (window as unknown as { net: NetGame }).net = this; // для отладки и тестов
  }

  private connect() {
    const ws = (this.ws = new WebSocket(`${NET_URL.replace(/^http/, 'ws')}/room/${this.code}`));
    ws.onopen = () => {
      // Возврат в матч: сразу привет с ключом, без замеров связи.
      if (this.status === 'reconnecting') this.send({ t: 'hello', v: RULES_VERSION, ...this.hello, rtt: this.rtt, resume: this.rid });
      else this.ping();
    };
    ws.onmessage = (e) => {
      this.lastMsg = Date.now();
      this.receive(JSON.parse(String(e.data)));
    };
    ws.onclose = () => {
      if (this.ws !== ws || this.closing || this.status === 'left' || this.status === 'error') return;
      if (this.status === 'playing' || this.status === 'reconnecting') return this.retry();
      this.set('error', 'noconn');
    };
    ws.onerror = () => {
      if (this.status !== 'playing' && this.status !== 'reconnecting') this.set('error', 'connect');
    };
  }

  // Связь оборвалась посреди матча: пробуем вернуться, пока не выйдет срок.
  private retry() {
    if (this.status !== 'reconnecting') {
      this.awayUntil = Date.now() + AWAY_SECONDS * 1000;
      this.set('reconnecting');
    }
    if (Date.now() > this.awayUntil) return this.set('left', 'lost');
    window.setTimeout(() => {
      if (this.status === 'reconnecting' && !this.closing) this.connect();
    }, 1000);
  }

  private set(s: NetStatus, error = '') {
    this.status = s;
    if (error) this.error = error;
    this.onChange();
  }

  private ping() {
    this.send({ t: 'ping', c: performance.now() });
  }

  private send(m: object) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private receive(m: { t: string; [k: string]: unknown }) {
    switch (m.t) {
      case 'pong': {
        const rtt = performance.now() - Number(m.c);
        this.pings = [...this.pings.slice(-4), rtt];
        this.rtt = Math.min(...this.pings);
        // Привет с замером связи — после трёх замеров: по нему сервер выбирает задержку ввода.
        if (!this.helloSent && this.pings.length >= 3) {
          this.helloSent = true;
          this.send({ t: 'hello', v: RULES_VERSION, ...this.hello, rtt: this.rtt });
        }
        break;
      }
      case 'wait':
        this.set('waiting');
        break;
      case 'full':
        if (this.status === 'reconnecting') this.set('left', 'lost');
        else this.set('error', 'full');
        break;
      case 'start':
        this.begin(m as unknown as StartInfo);
        break;
      case 'resume': {
        // Вернулись в матч: партия пересчитывается с начала по всем нажатиям (физика у всех одинаковая).
        const log = (m.log as string[]).map((d) => [...d].map((c) => (c === '_' ? undefined : Number(c) - 1)) as number[]);
        this.awayUntil = 0;
        this.ownBefore = this.local; // свои нажатия до обрыва: часть могла не дойти до сервера
        this.begin(m as unknown as StartInfo, log);
        break;
      }
      case 'away':
        this.peerAwayUntil = Date.now() + Number(m.s ?? AWAY_SECONDS) * 1000;
        this.onChange();
        break;
      case 'back':
        this.peerAwayUntil = 0;
        this.onChange();
        break;
      case 'i': {
        const s = Number(m.s), d = String(m.d);
        for (let k = 0; k < d.length; k++) this.remote[s + k] = Number(d[k]) - 1;
        this.peerAhead = Number(m.a) || 0;
        break;
      }
      case 'again':
        this.rematchAsked = true;
        this.onChange();
        break;
      case 'result':
        this.result = m as unknown as NetResult;
        this.onChange();
        break;
      case 'h2h':
        this.h2h = m.score as [number, number];
        this.onChange();
        break;
      case 'nocoins':
        this.set('error', 'nocoins');
        break;
      case 'desync':
        this.desync = true;
        this.onChange();
        break;
      case 'left':
        this.set('left', 'left');
        break;
    }
  }

  private begin(s: StartInfo, replay: number[][] | null = null) {
    this.start = s;
    this.rid = String((s as StartInfo & { rid?: string }).rid ?? this.rid);
    this.replay = replay;
    this.peerAwayUntil = 0;
    // Первые delay кадров у обоих без нажатий.
    this.delay = (s as StartInfo & { idelay?: number }).idelay ?? 2;
    this.local = Array(this.delay).fill(0);
    this.remote = Array(this.delay).fill(0);
    this.guess = [];
    this.conf = this.pred = null;
    this.confFrame = this.predFrame = this.frame = 0;
    this.sent = this.delay;
    this.acc = 0;
    this.peerAhead = 0;
    this.rollbacks = 0;
    this.stalled = 0;
    this.desync = false;
    this.rematchAsked = false;
    this.rematchSent = false;
    this.result = null;
    this.h2h = null;
    const foe = s.profiles?.[1 - s.you];
    if (foe) rememberOpponent(foe.nick);
    this.set('playing');
    this.onStart(s);
  }

  // Новая партия (её создаёт сцена по карточке старта): дальше она становится подтверждённой.
  attach(m: Match): Match {
    this.conf = m;
    const r = this.replay, s = this.start;
    if (r && s) {
      // После возврата: свои и чужие нажатия с начала матча; подтверждённая партия догоняет до последнего общего кадра.
      this.replay = null;
      // Свои: что знает сервер, а пропуски (не дошедшие до него нажатия) — из своей памяти; дальше пропусков нет.
      const mine = r[s.you], before = this.ownBefore;
      const own: number[] = [];
      let missing = -1;
      for (let i = 0; i < Math.max(mine.length, before.length); i++) {
        const v = mine[i] ?? before[i];
        if (v === undefined) break;
        if (mine[i] === undefined && missing < 0) missing = i;
        own.push(v);
      }
      this.ownBefore = [];
      this.local = own.length >= this.delay ? own : Array(this.delay).fill(0);
      this.remote = r[1 - s.you].length >= this.delay ? r[1 - s.you] : Array(this.delay).fill(0);
      const inputs = (l: number, x: number) => (s.you === 0 ? [l, x] : [x, l]);
      while (this.local[this.confFrame] !== undefined && this.remote[this.confFrame] !== undefined) {
        m.tick(inputs(this.local[this.confFrame], this.remote[this.confFrame]));
        m.events.length = 0;
        this.confFrame++;
      }
      this.frame = Math.max(this.confFrame, this.local.length - this.delay);
      // Свои нажатия должны идти без пропусков до frame + delay: недостающие — последняя кнопка.
      while (this.local.length < this.frame + this.delay) this.local.push(this.local[this.local.length - 1] ?? 0);
      this.sent = missing >= 0 ? missing : mine.length; // недошедшее отправим заново
      this.predFrame = this.confFrame;
    }
    this.pred = m.clone();
    return this.pred;
  }

  // На сколько кадров мы впереди соперника по своим часам.
  private ahead(): number {
    return this.frame - this.remote.length;
  }

  // Каждый кадр отрисовки. onConfirmed вызывается после каждого подтверждённого кадра (для контрольной суммы).
  // Возвращает партию для показа и долю до следующего тика (для плавной отрисовки).
  advance(realDt: number, dir: number, onConfirmed: (frame: number, m: Match) => void): { match: Match; frac: number } {
    const s = this.start, conf = this.conf;
    if (!s || !conf || !this.pred || this.status !== 'playing') return { match: this.pred ?? conf!, frac: 0 };
    const dt = WORLD.dt;
    const inputs = (l: number, r: number) => (s.you === 0 ? [l, r] : [r, l]);

    // 1. Свои кадры по реальному времени. Кто впереди соперника, изредка пропускает кадр — часы сходятся.
    this.acc = Math.min(this.acc + realDt, 0.5);
    let waited = false;
    while (this.acc >= dt) {
      if (this.frame - this.confFrame >= MAX_AHEAD) {
        waited = true;
        break;
      }
      this.acc -= dt;
      if (this.ahead() - this.peerAhead > 2 && this.frame % 6 === 0 && this.lastSkip !== this.frame) {
        this.lastSkip = this.frame;
        this.skips++;
        continue;
      }
      this.local[this.frame + this.delay] = dir;
      this.frame++;
    }
    this.stalled = waited ? this.stalled + realDt : 0;
    this.flush();

    // 2. Подтверждённая партия — по известным нажатиям обоих. Несбывшаяся догадка — откат.
    let wrong = false;
    while (this.confFrame < this.frame && this.remote[this.confFrame] !== undefined) {
      const f = this.confFrame, r = this.remote[f];
      if (this.guess[f] !== undefined && this.guess[f] !== r) wrong = true;
      conf.tick(inputs(this.local[f], r));
      conf.events.length = 0; // эффекты и звуки берутся только из показываемой партии
      onConfirmed(f, conf);
      this.confFrame++;
    }
    const shown = this.predFrame;
    if (wrong) {
      this.pred = conf.clone();
      this.predFrame = this.confFrame;
      this.rollbacks++;
    }

    // 3. Показываемая партия — до своего текущего кадра; за соперника — последняя известная кнопка.
    const pred = this.pred;
    const last = this.remote[this.remote.length - 1] ?? 0;
    while (this.predFrame < this.frame) {
      const f = this.predFrame, r = this.remote[f] ?? last;
      this.guess[f] = r;
      pred.tick(inputs(this.local[f], r));
      if (f < shown) pred.events.length = 0; // уже показанные кадры: эффекты не повторяем
      this.predFrame++;
    }
    return { match: pred, frac: waited ? 0 : this.acc / dt };
  }

  // Нажатия уходят пачкой раз в два кадра или сразу, если кнопка изменилась.
  private flush() {
    const known = this.local.length;
    if (known <= this.sent) return;
    const changed = this.local[known - 1] !== this.local[this.sent - 1];
    if (known - this.sent < 2 && !changed) return;
    this.send({ t: 'i', s: this.sent, d: this.local.slice(this.sent).map((d) => d + 1).join(''), a: this.ahead() });
    this.sent = known;
  }

  sendHash(frame: number, hash: number) {
    this.send({ t: 'h', f: frame, h: hash });
  }

  rematch() {
    this.rematchSent = true;
    this.send({ t: 'again' });
    this.onChange();
  }

  // Выход по своей воле (кнопка «×», меню): сервер засчитывает его сразу, без ожидания возврата.
  close() {
    window.clearInterval(this.pingTimer);
    this.send({ t: 'leave' });
    this.closing = true;
    this.status = 'left';
    this.ws.close();
  }
}


// Ставки быстрого поиска по лиге рейтинга (docs/events.md «Рост сумм»); 0 — без ставки. Ставка не больше половины кошелька.
// Те же числа — на сервере (server/src/economy.ts, stakeOptions).
export function stakeOptions(rating: number): number[] {
  const sets = rating < 1100 ? [10, 25, 50] : rating < 1250 ? [100, 250, 500] : rating < 1400 ? [1000, 2500, 5000] : [2500, 5000, 10000];
  return [0, ...sets];
}

// Ник в сетевой игре: имя аккаунта, у гостя — «Гость» с постоянным номером.
export function myNick(username: string | null): string {
  if (username) return username;
  let n = localStorage.getItem(storeKey('guest-nick'));
  if (!n) localStorage.setItem(storeKey('guest-nick'), (n = `${T.guest}${1000 + Math.floor(Math.random() * 9000)}`));
  return n;
}

// Последние соперники (ники) — чтобы поиск не давал одного и того же подряд.
export function recentOpponents(): string[] {
  try {
    return JSON.parse(localStorage.getItem(storeKey('recent')) ?? '[]') as string[];
  } catch {
    return [];
  }
}
export function rememberOpponent(nick: string) {
  localStorage.setItem(storeKey('recent'), JSON.stringify([nick, ...recentOpponents().filter((n) => n !== nick)].slice(0, 5)));
}


// Постоянный номер игрока (выдаёт сервер, хранится на устройстве): по нему сервер ведёт личный счёт и турниры.
export async function guestId(): Promise<string | null> {
  const key = storeKey('gid');
  const have = localStorage.getItem(key);
  if (have) return have;
  try {
    const r = await fetch(`${NET_URL}/gid`, { method: 'POST' });
    const gid = ((await r.json()) as { gid?: string }).gid ?? null;
    if (gid) localStorage.setItem(key, gid);
    return gid;
  } catch {
    return null;
  }
}

// Быстрые турниры (docs/events.md): все действия одним запросом. Ответы — как в server/src/cups.ts (view):
// state → { cups }, enter { me: { nick, country, stage, car } } → { run }, pick { car } → { run }, play → { code } (комната
// турнирного матча: дальше new NetGame(code, hello)), retry / giveup → { run }, claim → { prize } (один раз), frequent → { list }.
export async function cupApi(op: string, cup: string | null, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const gid = await guestId();
  if (!gid) return { error: 'noconn' };
  try {
    const r = await fetch(`${NET_URL}/cup`, { method: 'POST', body: JSON.stringify({ gid, op, cup, ...extra }) });
    return (await r.json()) as Record<string, unknown>;
  } catch {
    return { error: 'noconn' };
  }
}

// Название страны на языке игры: свои названия стран тура, остальные — у браузера.
export function countryName(cc: string): string {
  if (!cc) return '';
  const own = country(cc);
  if (own) return own;
  try {
    return typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([lang], { type: 'region' }).of(cc) ?? cc : cc;
  } catch {
    return cc;
  }
}

// Быстрый поиск: очередь на сервере отвечает кодом комнаты.
export class QuickSearch {
  private ws: WebSocket;
  onMatch: (code: string) => void = () => {};
  onError: () => void = () => {};
  private done = false;

  constructor(profile: { nick: string; rating: number; stake: number; car: string; gid?: string | null }) {
    this.ws = new WebSocket(`${NET_URL.replace(/^http/, 'ws')}/quick`);
    this.ws.onopen = () => this.ws.send(JSON.stringify({ t: 'find', v: RULES_VERSION, profile, recent: recentOpponents() }));
    this.ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { t: string; code?: string };
      this.done = true;
      if (m.t === 'match' && m.code) this.onMatch(m.code);
      else this.onError();
    };
    this.ws.onclose = () => {
      if (!this.done) this.onError();
    };
  }

  cancel() {
    this.done = true;
    this.ws.close();
  }
}

// Отрисовка и ввод поверх модуля физики. Физика ничего не знает об этом файле.
import * as Phaser from 'phaser';
import type { PartState } from '../sim/car';
import { Match, Mode } from '../sim/match';
import { BotLevel, RULES } from '../sim/config';
import { drawWater } from './art';
import { Effects } from './effects';
import { CarSprite, loadArt, loadBodyColor } from './carSprites';
import { ArenaView } from './gfx/arenaArt';
import { TEAM_PAINT } from './gfx/bake';
import { Stamps } from './gfx/stamps';
import { CARS } from '../sim/cars';
import { density, px, safeInsets, viewSize } from './gfx/hidpi';
import { colorById, TEAM_LOOK, type Look } from './shopCatalog';
import { emitMatchEnd } from './ladder';
import { loseLine } from '../sim/career';
import { CAR_SHOP, HELMETS } from '../sim/economy';
import { RACERS, racerById, type Racer } from '../sim/racers';
import type { CarId } from '../sim/cars';
import { UNDER_ROUNDS, UNDER_SPOTS, UNDER_WATER, underBank, underRacer } from '../sim/underground';
import { sound } from './audio';
import { Hud, type Gain, type HudButton, type HudState } from './ui/hud';
import { account, coinsText, type MatchResult, type UnderResult } from './account';
import { toast } from './account-ui';
import { arenaName, itemName, placeName, T } from '../i18n';
import { countryName, type NetGame } from './net';

interface Btn { player: number; dir: number; x: number; y: number; w: number; h: number }

// С чем запускается матч: из меню или повтором.
export interface MatchStart { mode: Mode; level?: BotLevel; arena?: string | null; cars?: [CarId, CarId]; looks?: [Look, Look]; racer?: string; under?: { spot: number; duel: number }; net?: NetGame }

// Заслуженные скины и шлемы — одной строкой: в финале тура их бывает четыре сразу.
const earned = (ids: string[]): Gain[] => ids.length > 1 ? [{ label: T.match.newMany(ids.map(itemName).join(', ')) }]
  : ids.map((id) => ({ label: (HELMETS.some((x) => x.id === id) ? T.match.newHelmet : T.match.newSkin)(itemName(id)) }));

type P = { x: number; y: number };
const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class GameScene extends Phaser.Scene {
  private match!: Match;
  private mode: Mode = 'pvp';
  private g!: Phaser.GameObjects.Graphics;
  private hud!: Hud;
  private debugText!: Phaser.GameObjects.Text;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private showDebug = false;
  private touchSeen = false;
  private s = 1; // пикселей на метр
  private ox = 0;
  private oy = 0;
  private near = 1; // самый крупный масштаб камеры на этой арене
  private cam: { x: number; y: number; s: number } | null = null; // куда смотрит подвижная камера
  private buttons: Btn[] = [];
  private pressed = new Set<Btn>();
  private fx = new Effects();
  private gTop!: Phaser.GameObjects.Graphics;
  private carSprites: CarSprite[] = [];
  private gWater!: Phaser.GameObjects.Graphics; // ближняя вода поверх машинок
  private arenaView!: ArenaView;
  private air!: Stamps; // пылинки в воздухе за ареной
  private back!: Stamps; // дым и пыль позади машинок
  private front!: Stamps; // искры, осколки, вспышки
  private contact!: Stamps; // тень под колёсами
  private wet: boolean[] = [];
  private paused = false;

  constructor() {
    super('game');
  }

  private level: BotLevel = 'medium';

  private onlyArena: string | null = null;

  private carIds: [CarId, CarId] = ['zhuk', 'zhuk'];

  private looks: [Look, Look] = [TEAM_LOOK, TEAM_LOOK];
  private racer: Racer | null = null;
  private under: MatchStart['under']; // дуэль подполья: ночь
  private endSent = false;
  private lostRounds: string[] = []; // отчего проиграны раунды: от этого зависит фраза механика
  private net: NetGame | null = null; // сетевая игра: нажатия соперника приходят по сети (net.ts)

  init(data: MatchStart) {
    this.mode = data.mode;
    this.net = data.net ?? null;
    this.resultShown = false;
    const st = this.net?.start;
    if (st) Object.assign(data, { cars: st.cars, looks: st.looks, arena: st.arena });
    this.carIds = data.cars ?? ['zhuk', 'zhuk'];
    this.looks = data.looks ?? [TEAM_LOOK, TEAM_LOOK];
    this.racer = data.under ? underRacer(data.under.spot, data.under.duel) : data.racer ? racerById(data.racer) ?? null : null;
    this.under = data.under;
    this.cam = null;
    this.endSent = false;
    this.lostRounds = [];
    this.level = data.level ?? 'medium';
    this.onlyArena = data.arena ?? null;
  }

  // Кузов в купленном цвете грузится перед матчем.
  preload() {
    this.carIds.forEach((id, i) => loadBodyColor(this, id, i, this.looks[i].color));
    loadArt(this);
  }

  create() {
    const r = this.racer;
    if (r) this.carIds = [this.carIds[0], r.car];
    this.match = new Match(this.mode, r ? r.level : this.level, r ? r.arena : this.onlyArena, this.carIds, r ? { temper: r.temper, power: r.power, pro: r.pro, mistakes: r.mistakes } : {}, this.net?.start?.seed);
    const net = this.net;
    if (net) {
      if (net.start?.goal) this.match.scoreToWin = net.start.goal; // турнир: до 3 или до 5 побед
      this.match = net.attach(this.match); // показывается копия, подтверждённую партию ведёт net
      net.onStart = () => this.scene.restart({ mode: 'pvp', net } satisfies MatchStart); // реванш: новая партия с новым зерном
    }
    if (this.under) {
      this.match.scoreToWin = UNDER_ROUNDS;
      this.match.waterDelay = UNDER_WATER[this.under.duel];
    }
    this.fx = new Effects();
    this.lastCount = -1;
    this.resultSounded = false;
    this.matchRecorded = false;
    this.taken = null;
    this.result = null;
    this.duel = null;
    this.deciding = false;
    sound.setMusic(null); // в бою музыки пока нет
    this.events.once('shutdown', () => {
      sound.silenceEngines();
      sound.waterRising(false);
    });
    this.paused = false;
    if (import.meta.env.DEV) (window as unknown as { match: Match }).match = this.match; // для отладки из консоли
    this.arenaView = new ArenaView(this);
    this.events.once('shutdown', () => this.arenaView.destroy());
    this.air = new Stamps(this, -15);
    this.back = new Stamps(this, 4.5);
    this.contact = new Stamps(this, 7.2);
    this.front = new Stamps(this, 7.9);
    this.wet = [];
    this.fx.paint = this.looks.map((l, i) => parseInt((colorById(i === 1 && r ? null : l.color)?.hex ?? TEAM_PAINT[i]).slice(1), 16));
    this.g = this.add.graphics().setDepth(-10);
    this.gWater = this.add.graphics();
    this.gTop = this.add.graphics().setDepth(8);
    this.carSprites = this.match.carIds.map((id, i) => new CarSprite(this, id, i, i === 0 ? 1 : -1, 5, i === 1 && this.racer ? { color: null, paint: this.racer.livery } : this.looks[i]));
    // В сетевой партии паузы нет: кнопка в углу выводит из игры.
    this.hud = new Hud(() => (this.net ? this.toMenu() : (this.paused = true)), !!this.net);
    this.events.once('shutdown', () => this.hud.destroy());
    this.debugText = this.add.text(8, 8, '', { fontFamily: 'ui-monospace, monospace', fontSize: '13px', color: '#0b0', backgroundColor: '#000a' }).setDepth(40).setVisible(false);

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('A,D,LEFT,RIGHT,I,P,ESC,SPACE,ENTER') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-I', () => this.toggleDebug());
    kb.on('keydown-ESC', () => (this.paused || this.net ? this.toMenu() : (this.paused = true)));
    kb.on('keydown-P', () => (this.paused = !this.paused && !this.net)); // сетевую партию на паузу не поставить

    this.input.addPointer(4);
    this.input.on('pointerdown', (raw: Phaser.Input.Pointer) => {
      const p = px(raw);
      if (raw.wasTouch) this.touchSeen = true;
      if (import.meta.env.DEV && p.x < 60 && p.y < 60) this.toggleDebug();
    });
    this.touchSeen = this.sys.game.device.input.touch;
  }

  // Звук по состоянию партии: моторы, отсчёт, исход раунда, вода, скрип качелей.
  private lastCount = -1;
  private resultSounded = false;
  // Итог матча записывается один раз (монеты, приз этапа, банк подполья); строки о нём — под счётом.
  private matchRecorded = false;
  private recorded = false; // ответ о монетах получен (result = null — нет связи)
  private taken: number | null = null; // забранный банк подполья
  private result: MatchResult | null = null;
  private duel: UnderResult | null = null; // итог ночной дуэли
  private deciding = false; // решение о банке или покупке отправлено
  private bought = false; // машинка этапа куплена в итогах

  // Сетевая партия: тики идут, когда пришли нажатия соперника; каждые 50 кадров — сверка контрольной суммы.
  private netStep(dt: number, dir: number) {
    const net = this.net!;
    const r = net.advance(dt, dir, (frame, conf) => {
      if (frame % 50 === 49) net.sendHash(frame, conf.hash());
    });
    this.match = r.match; // после отката — новая копия партии
    if (import.meta.env.DEV) (window as unknown as { match: Match }).match = r.match;
    r.match.updateAlpha(r.frac);
  }

  // Сглаживание поправок после отката: машинка не прыгает на новое место, а доезжает туда за ~0,1 с.
  private shownCars: PartState[][] | null = null;
  private shownMatch: Match | null = null;
  private shownRound = 0;
  private corr: { x: number; y: number; a: number }[][] = [];
  private frameDt = 0;
  private smoothCars(cars: PartState[][]): PartState[][] {
    const m = this.match;
    if (!this.net) return cars;
    if (m.round !== this.shownRound) this.corr = []; // новый раунд: машинки на старте, сглаживать нечего
    else if (this.shownMatch && this.shownMatch !== m && this.shownCars) {
      // Откат: запоминаем, насколько новое место отличается от показанного.
      this.corr = cars.map((parts, ci) => parts.map((p, pi) => {
        const o = this.shownCars![ci]?.[pi];
        if (!o) return { x: 0, y: 0, a: 0 };
        const d = { x: o.x - p.x, y: o.y - p.y, a: Math.atan2(Math.sin(o.a - p.a), Math.cos(o.a - p.a)) };
        return Math.hypot(d.x, d.y) > 3 ? { x: 0, y: 0, a: 0 } : d; // большой скачок — не поправка, а телепорт
      }));
    }
    const k = Math.exp(-this.frameDt / 0.06);
    const out = cars.map((parts, ci) => parts.map((p, pi) => {
      const c = this.corr[ci]?.[pi];
      if (!c) return p;
      c.x *= k; c.y *= k; c.a *= k;
      return { ...p, x: p.x + c.x, y: p.y + c.y, a: p.a + c.a };
    }));
    this.shownCars = out;
    this.shownMatch = m;
    this.shownRound = m.round;
    return out;
  }

  private toMenu() {
    this.net?.close();
    this.scene.start('menu');
  }

  // Обрыв связи (свой или соперника) — для крупной надписи.
  private netLost(): { title: string; note: string } | null {
    const net = this.net;
    if (!net) return null;
    const left = (t: number) => Math.max(0, Math.ceil((t - Date.now()) / 1000));
    if (net.status === 'reconnecting') return { title: T.online.lostTitle, note: T.online.lostNote(left(net.awayUntil)) };
    if (net.status === 'playing' && net.peerAwayUntil > Date.now()) return { title: T.online.peerLostTitle, note: T.online.peerLostNote(left(net.peerAwayUntil)) };
    return null;
  }

  // Строка о связи в сетевой партии.
  private netLine(): string {
    const net = this.net;
    if (!net) return '';
    if (net.status !== 'playing' || this.netLost()) return ''; // обрыв показан крупно (netLost)
    if (net.desync) return T.online.desync;
    if (net.stalled > 0.5) return T.online.waitPeer(Math.ceil(net.stalled));
    return '';
  }

  private foe() {
    const st = this.net?.start;
    return st ? st.profiles?.[1 - st.you] : undefined;
  }

  // Итог рейтингового матча: монеты и рейтинг (их считает сервер).
  private resultShown = false;
  // Личный счёт (свой слева): перед первым раундом и в итоге; во время боя его нет, чтобы не спутать со счётом матча.
  private h2hBefore(): string {
    const h = this.net?.start?.h2h;
    return !h ? '' : h[0] + h[1] === 0 ? T.online.firstMeet : T.online.h2h(h[0], h[1]);
  }

  private h2hNote(): string {
    const h = this.net?.h2h;
    return h ? T.online.h2h(h[0], h[1]) : '';
  }

  private netGains(): { gains: Gain[]; note: string } {
    const r = this.net?.result;
    if (!r) return { gains: [], note: this.net?.start?.rated ? T.online.counting : this.h2hNote() };
    if (!this.resultShown) {
      this.resultShown = true;
      void account.refresh(); // монеты в меню
    }
    const gains: Gain[] = [];
    if (r.coinsDelta) gains.push({ label: r.coinsDelta > 0 ? T.online.winnings : T.online.stake, sum: r.coinsDelta }); // знак и «$» рисует табло
    gains.push({ label: T.online.ratingLine(r.rating, `${r.delta >= 0 ? '+' : '−'}${Math.abs(r.delta)}`) });
    return { gains, note: this.h2hNote() };
  }

  private recordMatch() {
    const m = this.match;
    if (this.net) return; // монеты и личный счёт сетевой партии считает сервер
    if (m.phase !== 'matchover' || this.matchRecorded) return;
    this.matchRecorded = true;
    this.recorded = false;
    this.bought = false;
    if (this.under) {
      void account.underResult(m.score[0], m.score[1], undefined, m.hits[0], m.hitsAbove[0], m.waters[0]).then((d) => {
        this.duel = d;
        this.recorded = true;
      });
      return;
    }
    const racer = this.racer ? RACERS.indexOf(this.racer) : null;
    void account.recordMatch(this.racer ? 'ladder' : this.mode, this.level, m.arena.name, m.score[0], m.score[1], racer, undefined, m.hits[0], m.hitsAbove[0], m.waters[0]).then((r) => {
      this.result = r;
      this.recorded = true;
    });
  }

  // Покупка машинки прямо из итогов этапа: покупаем и сразу садимся в неё.
  private buyCar(car: CarId) {
    if (this.deciding) return;
    this.deciding = true;
    const s = account.state;
    void account.buy(car).then(async (err) => {
      this.bought = !err;
      const problem = err ?? (await account.equip(car, s.color, s.paint));
      this.deciding = false;
      if (problem) toast(problem);
    });
  }

  // Строки о монетах в итогах матча.
  private gains(): { gains: Gain[]; note: string } {
    const r = this.result, gains: Gain[] = [];
    if (!this.recorded) return { gains, note: T.match.counting };
    if (!r) return { gains, note: T.match.offline };
    if (r.trophy && this.racer) {
      gains.push({ label: T.match.prize, sum: r.prize });
      gains.push({ label: T.match.newColor(itemName(r.trophy)), swatch: colorById(r.trophy)?.hex });
    }
    gains.push(...earned(r.skins));
    const opened = r.trophy && this.racer && UNDER_SPOTS.find((x) => x.unlockAfter === RACERS.indexOf(this.racer!) + 1);
    if (opened) gains.push({ label: T.match.opened(placeName(opened)) });
    gains.push({ label: r.bonus ? T.match.payDouble : T.match.pay, sum: r.coins - r.prize });
    return { gains, note: '' };
  }

  private updateSound(portrait: boolean) {
    const m = this.match;
    const live = !this.paused && !portrait && (m.phase === 'countdown' || m.phase === 'play' || m.phase === 'slowmo');
    const maxW = (1500 * Math.PI) / 180;
    m.cars.forEach((c, i) => {
      const rev = Math.min(1, Math.max(...c.wheels.map((w) => Math.abs(w.getAngularVelocity()))) / maxW);
      sound.engine(i, rev, Math.abs(m.inputs[i]), live);
    });
    if (m.phase === 'countdown') {
      const n = Math.max(1, Math.ceil(((RULES.countdown - m.phaseTime) / RULES.countdown) * 3));
      if (n !== this.lastCount) sound.countdown(n);
      this.lastCount = n;
      this.resultSounded = false;
    } else if (m.phase === 'play' && this.lastCount !== 0) {
      sound.countdown(0);
      this.lastCount = 0;
    }
    if (m.result && !this.resultSounded) {
      this.resultSounded = true;
      if (m.result.loser === 0) this.lostRounds.push(m.result.reason);
      if (m.result.reason === 'вода') sound.splash();
      sound.roundEnd(m.result.loser === -1);
    }
    if (m.phase !== 'countdown' && m.phase !== 'play') this.lastCount = -1;
    sound.waterRising(live && m.waterRising && m.phase === 'play');
    const saw = m.seesaws[0];
    if (live && saw) sound.creak(Math.abs(saw.body.getAngularVelocity()));
  }

  private toggleDebug() {
    this.showDebug = !this.showDebug;
    this.debugText.setVisible(this.showDebug);
  }

  private layout(dt: number) {
    const { W, H } = viewSize(this);
    const v = this.match.arena.view;
    const sa = safeInsets();
    // Арена вписывается в безопасную зону (без выреза и полоски «домой»), фон рисуется на весь экран.
    const SW = W - sa.left - sa.right;
    this.s = Math.min(SW / (v.x1 - v.x0), H / (v.y1 - v.y0));
    this.ox = sa.left + SW / 2 - ((v.x0 + v.x1) / 2) * this.s;
    this.oy = H / 2 + ((v.y0 + v.y1) / 2) * this.s;
    const bs = Math.round(Math.min(110, Math.max(70, H * 0.17), (W - 28 - 40) / 4)); // в портрете четыре кнопки должны влезть в ширину
    const pad = 14, y = H - bs - pad - sa.bottom;
    // Большая арена занимает всю ширину: пол поднят над кнопками, иначе они закрывают машинки у трамплинов.
    const closest = this.match.arena.camera?.minWidth, low = (s: number) => (this.touchSeen ? Math.min(v.y0, this.match.arena.floorY - (H - y) / s) : v.y0);
    if (closest) this.oy = H + low(this.s) * this.s;
    this.near = closest ? Math.max(this.s, SW / closest) : this.s;
    this.arenaView.fit(this.match.arena, W, H, this.ox, this.oy, this.s, density * (this.near / this.s), !!this.under);
    if (closest) this.follow(dt, SW, H, sa.left + SW / 2, low);
    const sh = this.fx.shakeOffset();
    this.ox += sh.x * this.s;
    this.oy += sh.y * this.s;

    const me = this.net?.start?.you ?? 0;
    this.buttons = this.mode === 'pvp' && !this.net
      ? [
          { player: 0, dir: -1, x: pad + sa.left, y, w: bs, h: bs },
          { player: 0, dir: 1, x: pad + sa.left + bs + 10, y, w: bs, h: bs },
          { player: 1, dir: -1, x: W - sa.right - pad - 2 * bs - 10, y, w: bs, h: bs },
          { player: 1, dir: 1, x: W - sa.right - pad - bs, y, w: bs, h: bs },
        ]
      : [
          { player: me, dir: -1, x: pad + sa.left, y, w: bs, h: bs },
          { player: me, dir: 1, x: W - sa.right - pad - bs, y, w: bs, h: bs },
        ];
  }

  // Подвижная камера большой арены: держит обе машинки с запасом, приближается, когда они рядом, за край арены не выходит.
  private follow(dt: number, SW: number, H: number, cx: number, low: (s: number) => number) {
    const m = this.match, v = m.arena.view, [a, b] = m.cars.map((c) => c.body.getPosition());
    const s = Math.max(this.s, Math.min(this.near, SW / (Math.abs(a.x - b.x) + 12), H / (Math.abs(a.y - b.y) + 8)));
    const to = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, s };
    const k = !this.cam || (m.phase === 'countdown' && m.phaseTime < 0.1) ? 1 : 1 - Math.exp(-dt / 0.3), c = this.cam ?? to;
    const inside = (p: number, lo: number, hi: number, half: number) => (hi - lo <= 2 * half ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, p)));
    const top = low(this.s) + H / this.s;
    const z = c.s + (to.s - c.s) * k;
    this.cam = { s: z, x: inside(c.x + (to.x - c.x) * k, v.x0, v.x1, SW / 2 / z), y: inside(c.y + (to.y - c.y) * k, low(z), top, H / 2 / z) };
    this.s = z;
    this.ox = cx - this.cam.x * z;
    this.oy = H / 2 + this.cam.y * z;
  }

  private tx(p: P): Phaser.Math.Vector2 {
    return new Phaser.Math.Vector2(this.ox + p.x * this.s, this.oy - p.y * this.s);
  }

  private readInputs(): number[] {
    this.pressed.clear();
    for (const raw of this.input.manager.pointers) {
      if (!raw || !raw.isDown) continue;
      const p = px(raw);
      for (const b of this.buttons) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) this.pressed.add(b);
    }
    const dirOf = (left: boolean, right: boolean) => (right ? 1 : 0) - (left ? 1 : 0);
    const k = this.keys;
    const touch = (player: number, dir: number) => [...this.pressed].some((b) => b.player === player && b.dir === dir);
    if (this.mode === 'bot' || this.net) {
      const me = this.net?.start?.you ?? 0;
      return [dirOf(k.A.isDown || k.LEFT.isDown || touch(me, -1), k.D.isDown || k.RIGHT.isDown || touch(me, 1)), 0];
    }
    return [
      dirOf(k.A.isDown || touch(0, -1), k.D.isDown || touch(0, 1)),
      dirOf(k.LEFT.isDown || touch(1, -1), k.RIGHT.isDown || touch(1, 1)),
    ];
  }

  update(_t: number, deltaMs: number) {
    let m = this.match;
    // Пробел и Enter на выбранной кнопке нажимают саму кнопку.
    if (m.phase === 'matchover' && !this.net && document.activeElement?.tagName !== 'BUTTON' && (this.keys.SPACE.isDown || this.keys.ENTER.isDown) && m.phaseTime > 0.8) {
      this.restart();
      return;
    }
    const dt = Math.min(deltaMs / 1000, 0.1);
    this.frameDt = dt;
    const roundBefore = m.round;
    const portrait = this.touchSeen && this.scale.height > this.scale.width;
    const inputs = this.readInputs();
    // Сетевую партию не останавливают ни пауза, ни поворот экрана. Время — настоящее (без обрезки до 0,1 с):
    // на медленном устройстве часы игрока иначе отстают, и соперник ждёт его нажатий.
    if (this.net) this.netStep(Math.min(deltaMs / 1000, 0.25), inputs[0]);
    else if (!this.paused && !portrait) m.update(dt, inputs);
    m = this.match; // сетевая партия после отката — уже другая копия
    if (m.round !== roundBefore) this.fx.reset();
    for (const e of m.events) {
      if (e.type === 'impact') {
        this.fx.impact(e.x, e.y, e.strength, e.cars); // стоп-кадр сильного удара решает симуляция
        sound.impact(e.strength);
      } else if (e.type === 'bump') {
        this.fx.bump(e.car, e.x, e.y, e.strength);
        sound.bump(e.strength);
      } else {
        this.fx.headHit(e.car, e.x, e.y);
        sound.headHit();
      }
    }
    m.events.length = 0;
    this.updateSound(portrait);
    this.recordMatch();
    if (!this.paused && !portrait) {
      this.wheelFx(dt);
      this.fx.update(dt);
    }
    this.layout(dt);
    this.draw();
    this.drawHud();
  }

  // Пыль из-под буксующих колёс и брызги: по состоянию физики, саму физику не трогает.
  private wheelFx(dt: number) {
    const m = this.match, live = m.phase === 'play' || m.phase === 'slowmo';
    m.cars.forEach((c, i) => {
      const v = c.body.getLinearVelocity(), r = CARS[this.match.carIds[i]].wheelR, a = c.body.getAngle();
      c.wheels.forEach((w, j) => {
        const p = w.getPosition(), k = i * 2 + j, roll = -w.getAngularVelocity() * r, along = v.x * Math.cos(a) + v.y * Math.sin(a);
        const x = p.x + Math.sin(a) * r, y = p.y - Math.cos(a) * r, slip = Math.abs(roll - along);
        const wet = p.y < m.waterY;
        if (wet && this.wet[k] === false && live) this.fx.splash(p.x, m.waterY, v.length(), this.arenaView.theme.foam);
        this.wet[k] = wet;
        if (live && c.grounded && !wet && slip > 4) this.fx.skid(x, y, Math.sign(roll - along), slip, dt * m.timeScale);
      });
    });
  }

  private draw() {
    const g = this.g, m = this.match, { W, H } = viewSize(this), s = this.s, view = this.arenaView, th = view.theme;
    const t = this.time.now / 1000, tx = (p: P) => this.tx(p), a = m.alpha;
    this.fx.dust = th.dust;
    this.fx.water = m.waterY;
    g.clear();
    drawWater(g, tx, m.waterY, m.arena.view, t, H, th, false);
    // Утонувшее видно сквозь воду. У арен со стенами порода — это срез перед водой, у островов вода впереди.
    this.gWater.setDepth(m.arena.walls.length ? 6 : 7.4).clear();
    drawWater(this.gWater, tx, m.waterY, m.arena.view, t, H, th, true);
    const saws = m.curr.seesaws.map((cur, i) => {
      const pr = m.prev.seesaws[i] ?? cur;
      return { x: pr.x + (cur.x - pr.x) * a, y: pr.y + (cur.y - pr.y) * a, a: lerpAngle(pr.a, cur.a, a) };
    });
    view.place(this.ox, this.oy, s, density, saws, tx);
    this.air.begin();
    for (let i = 0; i < 28; i++) {
      const q = (i * 0.618) % 1, z = 0.4 + ((i * 0.37) % 1), d = (3 + 7 * z) * (H / 700);
      this.air.put('soft', (q * W * 1.1 + t * 9 * z) % (W * 1.1) - W * 0.05, H * ((i * 0.271) % 1) + Math.sin(t * 0.5 * z + i) * 14, d, d, 0, th.mote, 0.08 * z * (0.6 + 0.4 * Math.sin(t * 0.9 + i * 1.7)), true);
    }
    this.air.end();

    const cars = this.smoothCars(m.curr.cars.map((parts, ci) => {
      const prev = m.prev.cars[ci] ?? parts;
      return parts.map((cur, pi) => lerpPart(prev[pi] ?? cur, cur, a));
    }));
    this.back.begin();
    this.fx.drawBack(this.back, tx, s);
    this.back.end();
    // Мягкая тень под каждым колесом на ближайшей поверхности; с высотой бледнеет, в полёте её нет.
    const FADE = 0.4;
    const ground = [...m.arena.chains, ...saws.map((st, i) => m.arena.seesaws[i].shape.map((p) => ({ x: st.x + p.x * Math.cos(st.a) - p.y * Math.sin(st.a), y: st.y + p.x * Math.sin(st.a) + p.y * Math.cos(st.a) })))];
    this.contact.begin();
    cars.forEach((parts, ci) => {
      const r = CARS[m.carIds[ci]].wheelR;
      for (const w of parts.slice(0, 2)) {
        const hit = nearest(ground, w), k = 1 - (hit.d - r) / FADE;
        if (k <= 0) continue;
        const c = tx(hit), f = Math.min(1, k);
        this.contact.put('soft', c.x, c.y, r * (2.3 + 0.9 * (1 - f)) * s, 0.34 * s, -hit.a, 0x0a0a10, 0.6 * f * f);
      }
    });
    this.contact.end();
    // Машинки — спрайты поверх арены; эффекты и затемнение — на верхнем слое gTop.
    cars.forEach((parts, ci) => this.carSprites[ci]?.update(parts, tx, s, this.fx.squashScale(ci), density * (this.near / s)));
    const top = this.gTop;
    top.clear();
    this.front.begin();
    this.fx.drawFront(top, this.front, tx, s);
    this.front.end();
    for (const c of this.fx.crosses) {
      const head = cars[c.car].find((p) => p.kind === 'head');
      if (head) this.fx.drawCross(top, tx, s, head, c.age);
    }
    this.fx.drawFlash(top, W, H);

    // Затемнение между раундами.
    if (m.phase === 'fade') top.fillStyle(0x000000, Math.min(1, m.phaseTime / RULES.fade)).fillRect(0, 0, W, H);
    if (m.phase === 'matchover') top.fillStyle(0x000000, 0.6).fillRect(0, 0, W, H);
  }

  private restart() {
    this.scene.restart({ mode: this.mode, level: this.level, arena: this.onlyArena, cars: this.carIds, looks: this.looks, racer: this.racer?.id, under: this.under } satisfies MatchStart);
  }

  private drawHud() {
    const m = this.match, { W, H } = viewSize(this);
    const portrait = this.touchSeen && H > W, bot = this.mode === 'bot', over = m.phase === 'matchover';
    const waterIn = Math.ceil(Math.max(0, m.waterDelay - m.roundTime));
    if (over && !this.endSent && !this.net) {
      this.endSent = true;
      emitMatchEnd({
        mode: this.racer && !this.under ? 'ladder' : this.mode, racerId: this.racer?.id, racerIndex: this.racer && !this.under ? RACERS.indexOf(this.racer) : undefined,
        level: bot ? this.match.level : undefined, won: m.score[0] > m.score[1], score: [m.score[0], m.score[1]],
        arena: this.onlyArena, cars: [this.carIds[0], this.carIds[1]],
      });
    }
    let call: HudState['call'] = null;
    if ((m.phase === 'slowmo' || m.phase === 'fade') && m.result) {
      const lost = m.result.loser;
      call = lost === -1 ? { team: -1, title: T.match.draw, note: T.match.helmets } : { team: 1 - lost, title: T.match.point(T.teams[1 - lost]), note: resultReason(m.result.reason) };
    }
    // Обрыв связи важнее итога раунда: крупно по центру и с отсчётом.
    const lost = this.netLost();
    if (lost) call = { team: -1, ...lost };
    const ps = this.net?.start?.profiles, foe = this.foe();
    // Перед первым раундом сетевой партии — кто соперник и откуда; дальше — строка связи.
    const netUnder = !this.net ? '' : m.phase === 'countdown' && foe && m.score[0] + m.score[1] === 0 && this.net.status === 'playing' && !this.net.peerAwayUntil
      ? [T.online.foe(foe.nick, foe.country ? countryName(foe.country) : ''), this.h2hBefore()].filter(Boolean).join(' · ') : this.netLine();
    this.hud.set({
      score: [m.score[0], m.score[1]], goal: m.scoreToWin,
      names: ps ? [ps[0]?.nick ?? T.teams[0], ps[1]?.nick ?? T.teams[1]] : bot ? [account.state.username ?? T.you, this.racer?.name ?? T.bot] : [T.teams[0], T.teams[1]],
      flags: ps ? [ps[0]?.country || null, ps[1]?.country || null] : [null, this.racer?.flag ?? null],
      water: waterIn > 0 ? waterIn : null,
      under: netUnder || (m.phase !== 'countdown' ? '' : this.under ? T.under.atStake(this.under.duel + 1, UNDER_WATER.length, coinsText(underBank(UNDER_SPOTS[this.under.spot].stake, this.under.duel + 1))) : arenaName(m.arena.name)),
      count: m.phase === 'countdown' ? String(Math.max(1, Math.ceil(((RULES.countdown - m.phaseTime) / RULES.countdown) * 3))) : m.phase === 'play' && m.phaseTime < 0.5 ? T.match.go : '',
      call, cover: this.cover(portrait),
      pads: this.touchSeen ? this.buttons.map((b) => ({ ...b, on: this.pressed.has(b) })) : [],
    });

    if (this.showDebug) {
      const lines = [`FPS ${this.game.loop.actualFps.toFixed(0)}  фаза ${m.phase}  время ${m.roundTime.toFixed(1)} с  масштаб ${m.timeScale}`];
      m.cars.forEach((c, i) => {
        const v = c.body.getLinearVelocity();
        const ww = c.wheels.map((w) => ((w.getAngularVelocity() * 180) / Math.PI).toFixed(0)).join('/');
        lines.push(`${['Красный', 'Синий'][i].padEnd(7)} кнопка ${String(m.inputs[i]).padStart(2)}  ${c.grounded ? 'на земле' : 'в воздухе'}  ` +
          `скорость ${v.length().toFixed(1)} м/с  наклон ${((c.tilt() * 180) / Math.PI).toFixed(0)}°  ` +
          `кузов ${((c.body.getAngularVelocity() * 180) / Math.PI).toFixed(0)}°/с  колёса ${ww}°/с`);
      });
      this.debugText.setText(lines.join('\n')).setPosition(8, 80);
    }
  }

  // Итоги ночной дуэли: забрать банк или рискнуть, банк сорван, банк сгорел.
  private nightCover({ spot, duel }: { spot: number; duel: number }): HudState['cover'] {
    const place = UNDER_SPOTS[spot], d = this.duel, won = this.match.score[0] > this.match.score[1];
    const steps = (wins: number, next: 'next' | 'lost' | '') => ({ spot, wins, next });
    const base = { kind: 'over' as const, title: won ? T.match.win : T.match.lose, gains: [] as Gain[], note: '', buttons: [] as HudButton[] };
    const map: HudButton = { label: T.map, action: () => this.scene.start('menu') };
    if (!this.recorded) return { ...base, note: T.match.counting, night: steps(duel, '') };
    if (!d) return { ...base, note: duel ? T.under.lostLinkBank : T.under.lostLinkStake, buttons: [{ ...map, primary: true }] };
    const gains: Gain[] = earned(d.skins);
    // Следующая дуэль начинается только после ответа о банке или ставке.
    const go = (ask: () => Promise<string | null>, next: number) => () => {
      if (this.deciding) return;
      this.deciding = true;
      void ask().then((err) => {
        this.deciding = false;
        if (err) return toast(err);
        this.under = { spot, duel: next };
        this.restart();
      });
    };
    if (!won) {
      gains.unshift({ label: duel ? T.under.burnedBank : T.under.burnedStake, sum: -underBank(place.stake, duel) });
      const again = !account.underBlock(spot);
      return { ...base, gains, night: steps(duel, 'lost'), say: account.state.coins < UNDER_SPOTS[0].stake ? T.underLines.broke : T.nights[spot].rivals[duel].lose,
        buttons: again ? [map, { label: T.under.bet(coinsText(place.stake)), action: go(() => account.underEnter(spot), 0), primary: true }] : [{ ...map, primary: true }] };
    }
    if (d.paid) return { ...base, title: T.under.jackpot, gains: [{ label: T.under.wallet, sum: d.paid }, ...gains], night: steps(d.wins || duel + 1, ''), say: T.underLines.jackpot, buttons: [{ ...map, primary: true }] };
    if (this.taken !== null) return { ...base, gains: [{ label: T.under.wallet, sum: this.taken }], night: steps(d.wins, ''), say: T.underLines.taken, buttons: [{ ...map, primary: true }] };
    const take = () => {
      if (this.deciding) return;
      this.deciding = true;
      void account.underTake().then((sum) => {
        this.deciding = false;
        if (sum) this.taken = sum;
        else toast(T.under.takeFailed);
      });
    };
    return { ...base, gains, night: steps(d.wins, 'next'), say: T.underLines.bank[d.wins - 1],
      buttons: [{ label: T.under.risk, small: T.under.orNothing(coinsText(d.bank * 2)), action: go(() => account.underNext(), d.wins) }, { label: T.under.take(coinsText(d.bank)), action: take, primary: true }] };
  }

  // Что закрывает поле: просьба повернуть телефон, пауза или итоги.
  private cover(portrait: boolean): HudState['cover'] {
    const m = this.match, menu = () => this.scene.start('menu'), back = this.racer ? T.map : T.menu;
    if (portrait) return { kind: 'turn', title: T.match.turn, gains: [], note: '', buttons: [] };
    const net = this.net;
    if (net) {
      // Сетевая партия: соперник ушёл — в меню; итоги — реванш по согласию обоих.
      const out: HudButton = { label: T.menu, action: () => this.toMenu() };
      const err = (net.error || 'left') as keyof typeof T.online.errors;
      if (net.status === 'left' || net.status === 'error') return { kind: 'over', title: T.online.errors[err] ?? T.online.errors.left, ...this.netGains(), buttons: [{ ...out, primary: true }] };
      if (m.phase !== 'matchover') return null;
      const w = m.score[0] > m.score[1] ? 0 : 1, foeNick = this.foe()?.nick ?? T.online.someone;
      const again = net.rematchSent ? T.online.rematchWait : net.rematchAsked ? T.online.rematchAsked : T.online.rematch;
      return { kind: 'over', title: w === net.start?.you ? T.online.win(foeNick) : T.online.lose(foeNick), ...this.netGains(),
        buttons: m.phaseTime > 0.6 ? [out, { label: again, action: () => net.rematchSent || net.rematch(), primary: true }] : [] };
    }
    if (this.paused) {
      const u = this.under, bank = u && underBank(UNDER_SPOTS[u.spot].stake, u.duel);
      return { kind: 'pause', title: T.match.pause, gains: [], note: u && m.phase !== 'matchover' ? (u.duel ? T.under.quitBank : T.under.quitStake)(coinsText(bank!)) : '', buttons: [
        { label: back, action: menu }, { label: T.match.resume, action: () => (this.paused = false), primary: true }] };
    }
    if (m.phase !== 'matchover') return null;
    if (this.under) return this.nightCover(this.under);
    const w = m.score[0] > m.score[1] ? 0 : 1, r = this.result;
    // Победа открыла покупку машинки: цена, чего не хватает или «уже ваша» после покупки здесь же.
    const car = r?.car && (!account.state.owned.includes(r.car) || this.bought) ? (r.car as CarId) : undefined;
    const price = car ? CAR_SHOP[car].price : 0, less = price - account.state.coins;
    const carNote = !car ? undefined : this.bought ? T.store.bought : less > 0 ? `${coinsText(price)}. ${T.store.short(coinsText(less))}` : coinsText(price);
    const title = this.mode === 'bot' ? (w === 0 ? T.match.win : T.match.lose) : T.match.won(T.teams[w]);
    let buttons: HudButton[] = [];
    if (m.phaseTime > 0.6) {
      const again = () => this.restart();
      buttons = r?.trophy ? [car && !this.bought && less <= 0 ? { label: T.store.buy(coinsText(price)), action: () => this.buyCar(car) } : { label: T.again, action: again }, { label: T.match.onMap, action: menu, primary: true }]
        : [{ label: back, action: menu }, { label: T.again, action: again, primary: true }];
    }
    // Механик говорит после первой победы на этапе и после любого поражения.
    const i = this.racer ? RACERS.indexOf(this.racer) : -1;
    const say = i < 0 ? undefined : w === 1 ? loseLine(i, this.lostRounds) : !r?.trophy ? undefined : i === RACERS.length - 1 ? `${T.stages[i].win} ${T.afterFinal}` : T.stages[i].win;
    return { kind: 'over', title, ...this.gains(), buttons, say, car, carNote, carTitle: car && (this.bought ? CARS[car].name : T.match.newCar(CARS[car].name)) };
  }
}

// Ближайшая к точке грань: место на ней, расстояние и наклон.
function nearest(loops: P[][], p: P): P & { d: number; a: number } {
  let best = { x: 0, y: 0, d: Infinity, a: 0 };
  for (const c of loops) for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length], ex = b.x - a.x, ey = b.y - a.y;
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (ex * ex + ey * ey || 1))), x = a.x + ex * k, y = a.y + ey * k, d = Math.hypot(p.x - x, p.y - y);
    if (d < best.d) best = { x, y, d, a: Math.atan2(ey, ex) };
  }
  return best;
}

function lerpPart(a: PartState, b: PartState, t: number): PartState {
  return { kind: b.kind, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: lerpAngle(a.a, b.a, t) };
}

function resultReason(r: string): string {
  return r === 'вода' ? T.match.inWater : r === 'за экраном' ? T.match.out : T.match.hit;
}

// Отступы безопасной зоны iPhone (вырез, полоска «домой») из CSS env(), через скрытый #safe в index.html.

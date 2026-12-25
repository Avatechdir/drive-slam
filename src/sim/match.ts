// Партия: мир planck, арена, две машинки, вода, раунды и счёт. Ничего не знает об отрисовке и вводе.
// Время идёт тиками по WORLD.dt (50 в секунду): один тик = один вызов tick(). Всё, что влияет на исход, считается
// в тиках, а не в реальном времени кадра, поэтому одинаковые нажатия дают одинаковую партию на любом устройстве
// (нужно для сетевой игры).
import './detmath';
import { Body, Chain, Contact, Polygon, RevoluteJoint, Vec2, World } from 'planck';
import { Arena, buildArenas, SEESAW } from './arenas';
import { deepClone } from './clone';
import { Bot } from './bot';
import { Car, helmetPoints, PartState, Tag } from './car';
import { CARS, type CarId } from './cars';
import type { Temper } from './racers';
import { BOT_LEVELS, BotLevel, Motor, PLAYER_MOTOR, RULES, WORLD } from './config';

export type Mode = 'pvp' | 'bot';
export type Phase = 'countdown' | 'play' | 'slowmo' | 'fade' | 'matchover';
export interface RoundResult {
  loser: number; // -1 = ничья
  reason: 'шлем' | 'вода' | 'за экраном' | 'шлем о шлем';
  hit?: boolean; // «шлем»: шлема коснулась машинка соперника (удар), а не земля или качели (сам упал)
  above?: boolean; // удар сверху: кузов победителя выше кузова проигравшего на 1.5 м и больше
}
// События для эффектов: отрисовка забирает их каждый кадр.
export type MatchEvent =
  | { type: 'impact'; x: number; y: number; strength: number; cars: number[] } // машинки ударились друг о друга
  | { type: 'bump'; x: number; y: number; strength: number; car: number } // машинка ударилась о землю или стену
  | { type: 'headHit'; car: number; x: number; y: number }; // шлем погиб (крестик)

export interface SeesawState {
  x: number;
  y: number;
  a: number;
}
export interface Snapshot {
  cars: PartState[][];
  seesaws: SeesawState[];
}

export class Match {
  score = [0, 0];
  arena!: Arena;
  world!: World;
  cars!: Car[];
  seesaws: { body: Body }[] = [];
  phase: Phase = 'countdown';
  phaseTime = 0; // секунды в текущей фазе (тики × dt)
  private phaseTicks = 0;
  roundTime = 0; // секунды симуляции с начала игры в раунде
  waterY = 0;
  result: RoundResult | null = null;
  inputs = [0, 0];
  prev!: Snapshot;
  curr!: Snapshot;
  alpha = 0;
  private acc = 0; // накопитель времени симуляции (в замедлении тик даёт 0.2 шага)
  private realAcc = 0; // накопитель реального времени для update()
  tickCount = 0; // тиков с начала партии
  events: MatchEvent[] = [];
  private freezeTicks = 0; // стоп-кадр после сильного удара или удара по шлему
  private impactCooldown = 0; // тиков до следующего стоп-кадра от удара машинок
  private rngState: number; // состояние генератора порядка арен (число, чтобы копировалось вместе с партией)
  round = 0; // номер раунда с начала партии
  private contactListener = (c: Contact) => this.onContact(c);
  private bag: number[] = [];
  private plays: number[] = [];
  private bot: Bot | null;
  motors: Motor[]; // мотор каждой машинки: у игрока свой, у бота — по уровню
  boosts: boolean[]; // усиление мотора по скорости (бот Сложный)
  // Подполье играет до 3 раундов и с ранней водой (src/sim/underground.ts); в остальных режимах — правила по умолчанию.
  scoreToWin = RULES.scoreToWin;
  waterDelay = RULES.waterDelay;
  private pendingDeaths: { car: number; reason: RoundResult['reason']; depth?: number; byCar?: boolean }[] = [];
  // Удары по шлему соперника за матч (для шлемов за удары): всего и сверху, по номеру машинки-победителя.
  hits = [0, 0];
  hitsAbove = [0, 0];
  waters = [0, 0]; // раунды, где соперника забрала вода (шлем «Акула»)

  // seed — зерно порядка арен: в сетевой игре у обоих игроков одно и то же.
  constructor(readonly mode: Mode, readonly level: BotLevel = 'medium', readonly onlyArena: string | null = null, readonly carIds: [CarId, CarId] = ['zhuk', 'zhuk'], botOpts: { temper?: Temper; power?: number; pro?: boolean; mistakes?: number } = {}, seed = (Math.random() * 2 ** 32) >>> 0) {
    this.rngState = seed >>> 0;
    this.bot = mode === 'bot' ? new Bot(level, botOpts.temper ?? 'normal', botOpts.power ?? 1, botOpts.pro, botOpts.mistakes) : null;
    this.motors = [PLAYER_MOTOR, this.bot ? this.bot.p.motor : PLAYER_MOTOR];
    this.boosts = [false, !!this.bot?.p.boost];
    this.newRound();
  }

  private nextArena(): Arena {
    // Выбранная в меню арена (для проверки) — всегда она; иначе «мешок» без повторов [разбор].
    const only = this.onlyArena ? buildArenas().findIndex((a) => a.name === this.onlyArena) : -1;
    if (only < 0 && this.bag.length === 0) {
      this.bag = shuffle(buildArenas().map((_, i) => i), () => this.rand());
    }
    const i = only >= 0 && this.bag.length === 0 ? only : this.bag.pop()!;
    this.plays[i] = (this.plays[i] ?? 0) + 1;
    return buildArenas(this.plays[i] - 1)[i]; // строится заново: у некоторых арен стороны чередуются
  }

  // Генератор с зерном (mulberry32): одинаковая последовательность в любом браузере.
  private rand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = this.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Точная копия партии (для отката в сетевой игре). Только без бота: у бота своё случайное поведение.
  clone(): Match {
    if (this.bot) throw new Error('Match.clone: партия с ботом не копируется');
    const m = deepClone(this as Match);
    // Обработчик контактов у копии должен вызывать копию, а не оригинал.
    m.world.off('begin-contact', m.contactListener);
    m.contactListener = (c: Contact) => m.onContact(c);
    m.world.on('begin-contact', m.contactListener);
    return m;
  }

  private newRound() {
    this.round++;
    this.arena = this.nextArena();
    this.world = new World({ gravity: Vec2(0, WORLD.gravity) });
    const ground = this.world.createBody();
    for (const loop of this.arena.chains) {
      ground.createFixture({ shape: new Chain(loop.map((p) => Vec2(p.x, p.y)), true), friction: WORLD.defaultFriction, userData: { kind: 'arena' } as Tag });
    }
    this.seesaws = this.arena.seesaws.map((s) => {
      const b = this.world.createBody({ type: 'dynamic', position: Vec2(s.x, s.y), angularDamping: s.damping ?? SEESAW.angularDamping });
      b.createFixture({ shape: new Polygon(s.shape.map((p) => Vec2(p.x, p.y))), density: 1, friction: WORLD.defaultFriction, userData: { kind: 'seesaw' } as Tag });
      const md = { mass: 0, center: Vec2(0, 0), I: 0 };
      b.getMassData(md);
      b.setMassData({ mass: SEESAW.mass, center: md.center, I: (md.I * SEESAW.mass) / md.mass });
      // В референсе ось держит заморозка позиции; шарнир к земле даёт то же самое. collideConnected: иначе качели проходят сквозь пол.
      // Барабан (без ограничителя) утоплен в дно и с ареной не сталкивается — только с машинками.
      this.world.createJoint(new RevoluteJoint(isFinite(s.limit) ? { collideConnected: true, enableLimit: true, lowerAngle: -s.limit, upperAngle: s.limit } : {}, ground, b, Vec2(s.x, s.y)));
      return { body: b };
    });
    const [a, b] = this.arena.spawns;
    // Машинки разного размера: старт поднимаем так, чтобы колёса не оказались в земле.
    const bottom = (id: CarId) => CARS[id].axleY - CARS[id].wheelR; // низ колёс относительно центра кузова
    const lift = (id: CarId) => Math.max(0, bottom('zhuk') - bottom(id));
    this.cars = [
      new Car(this.world, 0, a.x, a.y + lift(this.carIds[0]), 1, CARS[this.carIds[0]]),
      new Car(this.world, 1, b.x, b.y + lift(this.carIds[1]), -1, CARS[this.carIds[1]]),
    ];
    this.world.on('begin-contact', this.contactListener);
    this.waterY = this.arena.floorY - RULES.waterStartBelowFloor;
    this.roundTime = 0;
    this.result = null;
    this.pendingDeaths = [];
    this.events = [];
    this.freezeTicks = 0;
    this.impactCooldown = 0;
    this.bot?.reset();
    this.setPhase('countdown');
    this.acc = 0;
    this.curr = this.snapshot();
    this.prev = this.curr;
  }

  private onContact(c: Contact) {
    const ta = c.getFixtureA().getUserData() as Tag;
    const tb = c.getFixtureB().getUserData() as Tag;
    const carA = ta?.car !== undefined, carB = tb?.car !== undefined;
    if (carA || carB) {
      const wm = c.getWorldManifold(null);
      const p = wm?.points[0];
      if (wm && p) {
        const va = c.getFixtureA().getBody().getLinearVelocityFromWorldPoint(p);
        const vb = c.getFixtureB().getBody().getLinearVelocityFromWorldPoint(p);
        const strength = Math.abs((va.x - vb.x) * wm.normal.x + (va.y - vb.y) * wm.normal.y);
        if (carA && carB && ta.car !== tb.car) {
          this.events.push({ type: 'impact', x: p.x, y: p.y, strength, cars: [ta.car!, tb.car!] });
          // Сильный удар машинок — короткий стоп-кадр (раньше его решала отрисовка, теперь симуляция).
          if (strength >= RULES.impactMin && this.impactCooldown <= 0) {
            this.impactCooldown = RULES.impactCooldownTicks;
            if (strength >= RULES.impactBig) this.freezeTicks = Math.max(this.freezeTicks, RULES.impactFreezeTicks);
          }
        }
        else if (carA !== carB) this.events.push({ type: 'bump', x: p.x, y: p.y, strength, car: (carA ? ta : tb).car! });
      }
    }
    if (ta?.kind === 'head' && tb?.kind === 'head') {
      this.pendingDeaths.push({ car: -1, reason: 'шлем о шлем' });
      return;
    }
    // Касание своей же машинки не считается (страховка к фильтру столкновений в Car).
    if (ta?.kind === 'head' && tb?.car !== ta.car) this.pendingDeaths.push({ car: ta.car!, reason: 'шлем', byCar: tb?.car !== undefined });
    if (tb?.kind === 'head' && ta?.car !== tb.car) this.pendingDeaths.push({ car: tb.car!, reason: 'шлем', byCar: ta?.car !== undefined });
  }

  private setPhase(p: Phase) {
    this.phase = p;
    this.phaseTicks = 0;
    this.phaseTime = 0;
  }

  get timeScale(): number {
    return this.phase === 'slowmo' || this.phase === 'fade' ? RULES.deathTimeScale : 1;
  }

  get waterRising(): boolean {
    return this.roundTime > this.waterDelay;
  }

  // Вызывается каждый кадр с реальным временем кадра. inputs — направления игроков (-1/0/1).
  update(realDt: number, inputs: number[]) {
    this.realAcc = Math.min(this.realAcc + realDt, 0.25);
    while (this.realAcc >= WORLD.dt) {
      this.realAcc -= WORLD.dt;
      this.tick(inputs);
    }
    this.updateAlpha();
  }

  // Доля между прошлым и текущим снимком для плавной отрисовки.
  // Пока партия стоит (стоп-кадр, конец матча), показываем последний снимок: иначе картинка дрожит между двумя.
  updateAlpha(realFraction = this.realAcc / WORLD.dt) {
    this.alpha = this.still ? 1 : Math.min(1, (this.acc + realFraction * WORLD.dt * this.timeScale) / WORLD.dt);
  }
  private still = false; // в последнем тике физика не шла (только для отрисовки)

  // Ровно один тик партии.
  tick(inputs: number[]) {
    this.tickCount++;
    this.phaseTicks++;
    this.phaseTime = this.phaseTicks * WORLD.dt;
    this.still = true;
    if (this.phase === 'matchover') return;

    if (this.phase === 'countdown' && this.phaseTime >= RULES.countdown) this.setPhase('play');
    if (this.phase === 'slowmo' && this.phaseTime >= RULES.deathSlowmo) this.setPhase('fade');
    if (this.phase === 'fade' && this.phaseTime >= RULES.fade) {
      if (this.score.some((s) => s >= this.scoreToWin)) {
        this.setPhase('matchover');
        return;
      }
      this.newRound();
      return;
    }

    if (this.impactCooldown > 0) this.impactCooldown--;
    if (this.freezeTicks > 0) {
      this.freezeTicks--;
      return;
    }
    this.still = false;
    this.acc += WORLD.dt * this.timeScale;
    while (this.acc >= WORLD.dt - 1e-9) {
      this.acc = Math.max(0, this.acc - WORLD.dt);
      this.prev = this.curr;
      this.step(inputs);
      this.curr = this.snapshot();
    }
  }

  private step(inputs: number[]) {
    const dt = WORLD.dt;
    const canDrive = this.phase === 'play';
    const dirs = [inputs[0] ?? 0, inputs[1] ?? 0];
    if (this.bot) dirs[1] = this.bot.decide(this, 1, dt);
    this.inputs = canDrive ? dirs : [0, 0];
    // Во время прыжка наверх бот едет на моторе, на котором пути наверх найдены (см. climbRoutes.ts).
    this.cars.forEach((c, i) => c.drive(this.inputs[i], i === 1 && this.bot?.climbing ? BOT_LEVELS.medium.motor : this.boosts[i] ? boosted(this.motors[i], c) : this.motors[i], dt));
    // Во время отсчёта колёса на тормозе: машинки не скатываются со старта.
    if (this.phase === 'countdown') for (const c of this.cars) for (const w of c.wheels) w.setAngularVelocity(0);

    this.world.step(dt, WORLD.velocityIterations, WORLD.positionIterations);
    if (this.phase === 'play') this.roundTime += dt;
    if (this.waterRising) this.waterY += RULES.waterSpeed * dt;

    // Вода и вылет за экран проверяются по положению шлема.
    const v = this.arena.view;
    for (const car of this.cars) {
      const p = car.head.getPosition();
      // Вода забирает, когда шлем ушёл под воду целиком: верхняя точка шлема ниже линии воды при любом наклоне (правило пользователя).
      const top = Math.max(...helmetPoints(car.spec.headW, car.spec.headH).map((q) => car.head.getWorldPoint(Vec2(q.x, q.y)).y));
      const depth = this.waterY - top;
      if (depth > 0) this.pendingDeaths.push({ car: car.id, reason: 'вода', depth });
      const m = car.spec.headW;
      if (p.x < v.x0 - m || p.x > v.x1 + m || p.y < v.y0 - m || p.y > v.y1 + m) this.pendingDeaths.push({ car: car.id, reason: 'за экраном' });
    }
    this.resolveDeaths();
  }

  // Первое касание в раунде решает исход [разбор]. Обе гибели в один шаг считаем ничьей [предп.].
  private resolveDeaths() {
    const deaths = this.pendingDeaths;
    this.pendingDeaths = [];
    if (this.result || this.phase !== 'play' || deaths.length === 0) return;
    const draw = deaths.find((d) => d.car === -1);
    let losers = new Set(deaths.map((d) => d.car));
    // Оба шлема коснулись воды в один шаг: проигрывает тот, чей шлем глубже; ничья только при равенстве.
    if (!draw && losers.size > 1 && deaths.every((d) => d.reason === 'вода')) {
      const [a, b] = [0, 1].map((c) => Math.max(...deaths.filter((d) => d.car === c).map((d) => d.depth ?? 0)));
      if (a !== b) {
        const loser = a > b ? 0 : 1;
        losers = new Set([loser]);
        deaths.splice(0, deaths.length, ...deaths.filter((d) => d.car === loser));
      }
    }
    for (const car of losers.has(-1) ? [0, 1] : [...losers]) {
      const p = this.cars[car].head.getPosition();
      this.events.push({ type: 'headHit', car, x: p.x, y: p.y });
    }
    this.freezeTicks = Math.round(RULES.hitStop / WORLD.dt);
    if (draw || losers.size > 1) {
      this.result = { loser: -1, reason: draw ? 'шлем о шлем' : deaths[0].reason };
    } else {
      const loser = deaths[0].car, winner = 1 - loser;
      const hit = deaths.some((d) => d.car === loser && d.reason === 'шлем' && d.byCar);
      const above = hit && this.cars[winner].body.getPosition().y >= this.cars[loser].body.getPosition().y + 1.5;
      this.result = { loser, reason: deaths[0].reason, ...(deaths[0].reason === 'шлем' ? { hit, above } : {}) };
      this.score[winner]++;
      if (hit) { this.hits[winner]++; if (above) this.hitsAbove[winner]++; }
      if (deaths[0].reason === 'вода') this.waters[winner]++;
    }
    this.setPhase('slowmo');
  }

  // Контрольная сумма положения всех тел машинок: у двух игроков должна совпадать кадр в кадр.
  hash(): number {
    let h = 2166136261;
    const mix = (x: number) => {
      HASH_F64[0] = x;
      h = Math.imul(h ^ HASH_U32[0], 16777619);
      h = Math.imul(h ^ HASH_U32[1], 16777619) >>> 0;
    };
    for (const c of this.cars) for (const b of [c.body, c.head, ...c.wheels]) {
      const p = b.getPosition();
      mix(p.x);
      mix(p.y);
      mix(b.getAngle());
    }
    return h;
  }

  private snapshot(): Snapshot {
    return {
      cars: this.cars.map((c) => c.parts()),
      seesaws: this.seesaws.map((s) => {
        const p = s.body.getPosition();
        return { x: p.x, y: p.y, a: s.body.getAngle() };
      }),
    };
  }
}

// Усиление Hard из разбора: r = |скорость колеса| / максимум, множитель r·(r+1), ограничен 1…1.5.
// (В разборе максимум ещё делится на радиус коллайдера; здесь берём долю от предела оборотов [упрощение].)
function boosted(m: Motor, car: Car): Motor {
  const w = Math.max(...car.wheels.map((b) => Math.abs(b.getAngularVelocity())));
  const r = Math.min(1, w / ((m.wheelMaxAngVelDeg * Math.PI) / 180));
  const k = Math.min(1.5, Math.max(1, r * (r + 1)));
  return { ...m, wheelTorque: m.wheelTorque * k, vehicleTorque: m.vehicleTorque * k };
}

const HASH_F64 = new Float64Array(1), HASH_U32 = new Uint32Array(HASH_F64.buffer);

// Перемешивание Фишера — Йетса (sort со случайным сравнением в разных браузерах перемешивает по-разному).
function shuffle<T>(xs: T[], rand: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

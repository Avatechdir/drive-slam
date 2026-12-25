// Аккаунт игрока: гость (всё на этом устройстве) или вход по имени и паролю (Supabase).
// Монеты, покупки, лестница и серия аккаунта меняются только на сервере (supabase/migrations), здесь — запросы к нему.
// Гость считает всё сам по тем же правилам (settleGuest повторяет record_match) и хранит в localStorage.
import { createClient, type AuthError } from '@supabase/supabase-js';
import type { BotLevel } from '../sim/config';
import { COLORS, PAINTS, priceOf } from './shopCatalog';
import { type CarId } from '../sim/cars';
import { unlockStage, unlockedCars } from '../sim/career';
import { CAR_SHOP, HELMETS, MIGRATE_X, STARTER_HELMET, STAGE_PRIZE, START_COINS as START, matchPay, type HelmetItem } from '../sim/economy';
import { RACERS } from '../sim/racers';
import { coinsText } from '../sim/money';
import { country, placeName, T, lockedCar } from '../i18n';
import { storeKey } from './storage';
import { UNDER_DUELS, UNDER_ROUNDS, UNDER_SPOTS, underBank } from '../sim/underground';

const supabase = createClient('https://eonqtafobcaoplrvhrcv.supabase.co', 'sb_publishable_kJmDpE_jUHZAxnn5ppPZoA_bbMRq6-R');

// Drive Slam живёт на том же адресе, что старый Car Duel, поэтому ключи свои (storage.ts), а прогресс гостя
// при первом запуске копируется из старых ключей.
const GUEST_KEY = storeKey('guest');
// Стартовая сумма нового игрока. На сервере она же — default у progress.coins в supabase/migrations.
export const START_COINS = START; // $20 (src/sim/economy.ts)

export type MatchMode = 'bot' | 'pvp' | 'ladder' | 'under';

// Карьера (как ladder_racer на сервере): этапы 0–2 лёгкие, 3–5 средние, 6–9 сложные;
// за первую победу на этапе i — 100 + 50·i монет, его цвет-трофей (TROPHIES[i] в shopCatalog) и машинка этапа (RACERS[i].unlocks).
export const ladderLevel = (i: number): BotLevel => (i < 3 ? 'easy' : i < 6 ? 'medium' : 'hard');
export const ladderPrize = (i: number) => STAGE_PRIZE[i];
export const TROPHY_IDS = ['t-mint', 't-caramel', 't-lavender', 't-bordeaux', 't-copper', 't-lime', 't-granite', 't-gold', 't-raspberry', 't-chrome'];

interface GuestMatch { mode: MatchMode; level: BotLevel | null; arena: string | null; my: number; their: number; won: boolean | null; racer: number | null; at: string; car?: string; flag?: string }
interface Streak { wins: number; sum: number; open: boolean }
// Подполье: spot — точка серии (null — серии нет), wins — побед подряд, live — дуэль начата и не закончена (брошенная — проигрыш);
// total, jackpots — для скинов «Неон» и «Куш»; won — точки, где была победа (открывают скины Индии, Турции и «Граффити»).
export interface Under { spot: number | null; wins: number; live: boolean; total: number; jackpots: number; won: string[] }
const NO_UNDER: Under = { spot: null, wins: 0, live: false, total: 0, jackpots: 0, won: [] };
// Счётчики заслуженных скинов (те же условия, что earned_skins на сервере): победы против компьютера, этапы с победой 5:0,
// этапы, пройденные на Rookie (zhuk), страны побеждённых соперников.
export interface Stats { wins: number; zero: number; rookie: number; countries: number }
type Played = { mode: string; won: boolean | null; my: number; their: number; racer: number | null; car?: string | null; flag?: string | null };
function statsOf(ms: Played[]): Stats {
  const stages = (f: (m: Played) => boolean) => new Set(ms.filter((m) => m.mode === 'ladder' && f(m)).map((m) => m.racer)).size;
  const wins = ms.filter((m) => m.won && m.mode !== 'pvp');
  return { wins: wins.length, zero: stages((m) => m.my === 5 && m.their === 0), rookie: stages((m) => !!m.won && m.car === 'zhuk'),
    countries: new Set(wins.map((m) => m.flag).filter(Boolean)).size };
}
interface Wallet { coins: number; owned: string[]; car: string; color: string | null; paint: string | null; helmet: string | null; ladder: number; streak: Streak; under: Under; hits: Hits }
// Счётчики для шлемов (docs/skins.md «Шлемы»): удары по шлему соперника — всего, сверху, этапы тура с ударом;
// water — раунды, где соперника забрала вода; sweeps — этапы тура, выигранные 5:0; stageCars — машинка первой победы
// на каждом этапе (null — неизвестна, пройден до счётчика); sky — был матч 5:0 одними ударами сверху;
// night — точки подполья, где подряд сорван банк ×8 (проигрыш или забранный раньше банк обнуляют).
export interface Hits { total: number; above: number; stages: number[]; water: number; sweeps: number[]; stageCars: (string | null)[]; sky: boolean; night: string[] }
const NO_HITS: Hits = { total: 0, above: 0, stages: [], water: 0, sweeps: [], stageCars: [], sky: false, night: [] };
interface Guest extends Wallet { bonusDay: string | null; lastMatchAt: number; matches: GuestMatch[]; careerMigrated?: boolean; economy2?: boolean; helmets2?: boolean; hits: Hits }

export interface AccountState extends Wallet {
  username: string | null; // null — гость
  played: number;
  wonVsBot: number;
  stats: Stats; // счётчики для заслуженных скинов
  loading: boolean; // вошедший игрок: кошелёк и карьера ещё грузятся с сервера
  offline: boolean; // вошедший игрок: сервер не ответил, показан последний известный прогресс (победы не засчитаются)
}

// Итог ночной дуэли: won, bank — банк сейчас (0 — сгорел или выплачен), paid — выплачено (×8 после третьей победы),
// burned — сгоревший банк, wins — побед подряд. null — нет связи: вошедшему игроку дуэль не засчитана, ставка сгорела.
export interface UnderResult { won: boolean; bank: number; paid: number; burned: number; wins: number; skins: string[] }

// Итог матча для экрана после партии.
export interface MatchResult {
  coins: number; // зачислено в кошелёк сейчас
  reward: number; // награда за сам матч (у победы над ботом — ушла в банк серии)
  bank: number; // банк серии после матча (0 — серии нет)
  wins: number; // побед подряд в серии
  burned: number; // сгоревший банк
  prize: number; // приз лестницы
  trophy: string | null;
  car: string | null; // машинка, открытая этим этапом карьеры
  carRefund: number; // машинка этапа уже была куплена — вместо неё её старая цена
  skins: string[]; // заслуженные скины, выданные этим матчем
  bonus: boolean; // сработал «первый матч дня ×2»
}

// Суммы на экране: «$250», «$2 400» (src/sim/money.ts).
export { coinsText };

const today = () => new Date().toISOString().slice(0, 10); // день по UTC, как current_date на сервере
export const bankOf = (s: Streak) => (s.wins > 0 ? s.sum * 2 ** (s.wins - 1) : 0);

// Награда за матч без бонуса дня (src/sim/economy.ts): тур — по выплате этапа за раунд, победа — ещё пять выплат;
// быстрая игра — по уровню; вдвоём — за матч.
export function matchReward(mode: MatchMode, level: BotLevel, my: number, their: number, stage: number | null = null): number {
  return mode === 'under' ? 0 : matchPay(mode, level, stage, my, their);
}

function freshGuest(): Guest {
  return { coins: START_COINS, owned: ['zhuk', STARTER_HELMET], car: 'zhuk', color: null, paint: null, helmet: STARTER_HELMET, ladder: 0, streak: { wins: 0, sum: 0, open: false },
    under: { ...NO_UNDER }, hits: { ...NO_HITS }, bonusDay: null, lastMatchAt: 0, matches: [], economy2: true, helmets2: true };
}

function loadGuest(): Guest {
  let g: Guest;
  try {
    const saved = localStorage.getItem(GUEST_KEY);
    g = saved ? { ...freshGuest(), economy2: false, helmets2: false, ...JSON.parse(saved) } : freshGuest(); // сохранённый без отметки — прежний гость
  } catch {
    g = freshGuest();
  }
  g.hits = { ...NO_HITS, ...g.hits };
  // Прежний гость: гладкий шлем у него уже был, стартовый добавляется; ничего не отбираем (как ds_row на сервере).
  if (!g.helmets2) { g.owned = [...g.owned, ...['plain', STARTER_HELMET].filter((x) => !g.owned.includes(x))]; g.helmets2 = true; }
  // «Эндуро» заменил «Мотокросс»: заработанный шлем переходит в новый (как на сервере).
  if (g.owned.includes('cross')) { g.owned = g.owned.map((x) => (x === 'cross' ? 'enduro' : x)); if (g.helmet === 'cross') g.helmet = 'enduro'; }
  // Один раз — перенос в новую экономику (как ds_row на сервере): машинки за пройденные этапы бесплатно;
  // деньги и незакрытый банк ×5, а кто не сыграл ни одного матча и ничего не купил — начинает с $20.
  if (!g.economy2) {
    if (!g.careerMigrated) for (const c of unlockedCars(g.ladder)) if (!g.owned.includes(c)) g.owned = [...g.owned, c];
    const fresh = g.matches.length === 0 && g.ladder === 0 && g.owned.length <= 1;
    g.coins = fresh ? START : (g.coins + bankOf(g.streak)) * MIGRATE_X;
    g.streak = { wins: 0, sum: 0, open: false };
    g.careerMigrated = true;
    g.economy2 = true;
    try { saveGuest(g); } catch { /* без localStorage перенос повторится при следующем запуске */ }
  }
  return g;
}

const saveGuest = (g: Guest) => localStorage.setItem(GUEST_KEY, JSON.stringify(g));

function guestState(g: Guest): AccountState {
  return {
    username: null, coins: g.coins, owned: g.owned, car: g.car, color: g.color, paint: g.paint, helmet: g.helmet, ladder: g.ladder, streak: g.streak, under: g.under, hits: g.hits,
    played: g.matches.length, wonVsBot: g.matches.filter((m) => m.mode !== 'pvp' && m.won).length, stats: statsOf(g.matches), loading: false, offline: false,
  };
}

// Тот же расчёт, что record_match на сервере, — для гостя.
function settleGuest(g: Guest, mode: MatchMode, level: BotLevel, arena: string | null, my: number, their: number, racer: number | null, car: string, hits = 0, above = 0, water = 0): MatchResult {
  const res: MatchResult = { coins: 0, reward: 0, bank: 0, wins: 0, burned: 0, prize: 0, trophy: null, car: null, carRefund: 0, skins: [], bonus: false };
  const s = g.streak;
  if (mode === 'ladder') level = ladderLevel(racer ?? 0);
  // Банк старой серии (до подполья серия шла в туре) — целиком в кошелёк.
  if (s.wins > 0) { res.coins += bankOf(s); s.wins = 0; s.sum = 0; s.open = false; }
  const won = my > their;
  let reward = matchReward(mode, level, my, their, mode === 'ladder' ? racer : null);
  if (Date.now() - g.lastMatchAt < 20_000) reward = 0; // как на сервере: чаще раза в 20 с не награждаем
  else if (mode !== 'pvp' && reward > 0 && g.bonusDay !== today()) { reward *= 2; res.bonus = true; g.bonusDay = today(); }
  g.lastMatchAt = Date.now();
  res.reward = reward;
  res.coins += reward; // серии «всё или ничего» в туре нет: награда сразу в кошелёк
  if (mode === 'ladder' && won && racer === g.ladder) {
    const cars = [...g.hits.stageCars];
    cars[racer] = car;
    g.hits = { ...g.hits, stageCars: Array.from(cars, (c) => c ?? null) };
    res.prize = ladderPrize(racer);
    res.trophy = TROPHY_IDS[racer];
    res.coins += res.prize;
    g.ladder += 1;
    if (!g.owned.includes(res.trophy)) g.owned = [...g.owned, res.trophy];
    res.car = RACERS[racer].unlocks ?? null; // победа открывает покупку машинки этапа (сама машинка не выдаётся)
  }
  g.coins += res.coins;
  addHits(g, mode, mode === 'ladder' ? racer : null, my, their, hits, above, water);
  g.matches.push({ mode, level: mode === 'pvp' ? null : level, arena, my, their, won: mode === 'pvp' ? null : won, racer, at: new Date().toISOString(),
    car, flag: mode === 'ladder' && racer !== null ? RACERS[racer].flag : undefined });
  res.skins = grantEarned(g);
  return res;
}

// Счётчики шлемов за матч (как на сервере): удары и вода вместе не больше выигранных раундов, сверху — не больше ударов;
// вдвоём на одном устройстве не считаются.
function addHits(g: Guest, mode: MatchMode, stage: number | null, my: number, their: number, hits: number, above: number, water: number) {
  if (mode === 'pvp') return;
  const h = Math.max(0, Math.min(Math.floor(hits), my)), a = Math.max(0, Math.min(Math.floor(above), h)), w = Math.max(0, Math.min(Math.floor(water), my - h));
  const x = g.hits, add = (l: number[], ok: boolean) => (ok && stage !== null && !l.includes(stage) ? [...l, stage] : l);
  g.hits = { ...x, total: x.total + h, above: x.above + a, water: x.water + w, stages: add(x.stages, h > 0), sweeps: add(x.sweeps, my === 5 && their === 0),
    sky: x.sky || (my === 5 && their === 0 && a === 5) };
}

// Прогресс заслуженного шлема для подписи «12 из 25»: [have, of]; у Мотокросса 0 или 1 из 1. null — шлем продаётся или не шлем.
export function helmetGoal(id: string, st: AccountState): [number, number] | null {
  const x = HELMETS.find((h) => h.id === id), h = st.hits;
  if (!x || x.stage !== undefined) return null;
  const pairs: [number | undefined, number][] = [[x.hits, h.total], [x.above, h.above], [x.stages, h.stages.length], [x.water, h.water], [x.sweeps, h.sweeps.length], [x.wins, st.stats.wins]];
  for (const [of, have] of pairs) if (of !== undefined) return [Math.min(have, of), of];
  if (x.tour !== undefined) return [Math.min(st.ladder, x.tour), x.tour];
  if (x.starter) return [1, 1];
  if (x.rookieTour) return [Math.min(st.stats.rookie, 10), 10];
  if (x.nightRun) return [h.night.length, 3];
  return [h.sky ? 1 : 0, 1];
}

// Машинка, шлем или цвет закрыты до этапа: { stage } — индекс этапа в RACERS, после победы на котором продаётся; null — можно купить или уже есть.
export function itemLock(id: string, st: { ladder: number; owned: string[] }): { stage: number } | null {
  if (st.owned.includes(id)) return null;
  const stage = CAR_SHOP[id as CarId]?.stage ?? HELMETS.find((h) => h.id === id)?.stage ?? COLORS.find((c) => c.id === id)?.stage;
  return stage !== undefined && st.ladder <= stage ? { stage } : null;
}

// Условие шлема выполнено (wins — победы в матчах, rookie — этапы тура, где хоть раз выиграл на Rookie: Пионер, как «Старая школа»).
export function helmetEarned(x: HelmetItem, h: Hits, wins: number, rookie: number, ladder: number): boolean {
  return (x.tour !== undefined && ladder >= x.tour) || (x.hits !== undefined && h.total >= x.hits) || (x.above !== undefined && h.above >= x.above) || (x.stages !== undefined && h.stages.length >= x.stages)
    || (x.water !== undefined && h.water >= x.water) || (x.sweeps !== undefined && h.sweeps.length >= x.sweeps) || (x.wins !== undefined && wins >= x.wins)
    || (!!x.rookieTour && rookie >= 10)
    || (!!x.skyFive && h.sky) || (!!x.nightRun && h.night.length >= 3);
}

// Заслуженные скины — те же условия, что earned_skins на сервере. Возвращает только что выданные.
function grantEarned(g: Guest): string[] {
  const st = statsOf(g.matches);
  const want = [
    st.wins >= 10 && 'debut', st.wins >= 100 && 'veteran', st.zero >= 5 && 'zero', st.rookie >= 10 && 'oldschool', st.countries >= 10 && 'passport',
    g.under.total >= 10 && 'neon', g.under.jackpots >= 5 && 'jackpot',
    ...HELMETS.map((x) => x.stage === undefined && helmetEarned(x, g.hits, st.wins, st.rookie, g.ladder) && x.id),
  ].filter((x): x is string => !!x && !g.owned.includes(x));
  g.owned = [...g.owned, ...want];
  return want;
}

// Скин продаётся этому игроку? (как buy_item на сервере): страна — после победы на её этапе, подполье — после победы там.
export function paintForSale(id: string, st: { ladder: number; under: Under }): boolean {
  const p = PAINTS.find((x) => x.id === id);
  if (!p || p.earned) return false;
  if (p.stage !== undefined && st.ladder <= p.stage) return false;
  if (p.under && !(p.under === 'any' ? st.under.won.length > 0 : st.under.won.includes(p.under))) return false;
  return true;
}

// Почему скин закрыт: short — для карточки, long — для кнопки, have/of — прогресс («4 из 10»). null — можно купить или уже есть.
export interface SkinLock { short: string; long: string; have?: number; of?: number }
export function skinLock(id: string, st: AccountState): SkinLock | null {
  const p = PAINTS.find((x) => x.id === id);
  if (!p || st.owned.includes(id) || paintForSale(id, st)) return null;
  if (p.stage !== undefined) return { short: T.stageShort(p.stage + 1), long: T.store.passStage(p.stage + 1, country(RACERS[p.stage].country)) };
  if (p.under) {
    const spot = UNDER_SPOTS.find((s) => s.id === p.under);
    return spot ? { short: T.places[spot.id].toLowerCase(), long: T.store.winAt(placeName(spot)) } : { short: T.store.underTag, long: T.store.winAny };
  }
  const u = st.under, x = st.stats;
  const goal: Record<string, [number, number]> = {
    debut: [x.wins, 10], veteran: [x.wins, 100], zero: [x.zero, 5], oldschool: [x.rookie, 10],
    passport: [x.countries, 10], neon: [u.total, 10], jackpot: [u.jackpots, 5],
  };
  const g = goal[id];
  if (g) return { short: T.of(Math.min(g[0], g[1]), g[1]), long: T.store.done(Math.min(g[0], g[1]), g[1]), have: Math.min(g[0], g[1]), of: g[1] };
  return { short: T.store.soon, long: T.store.withRating }; // лиги и сезон
}

// Подпись закрытого скина, null — открыт для покупки или уже есть.
export function paintLock(id: string, st: { ladder: number; under: Under; owned: string[] }): string | null {
  const p = PAINTS.find((x) => x.id === id);
  if (!p || st.owned.includes(id) || paintForSale(id, st)) return null;
  if (p.earned) return T.store.need(T.earned[p.id as keyof typeof T.earned]);
  if (p.stage !== undefined) return T.store.passStage(p.stage + 1, country(RACERS[p.stage].country));
  const spot = UNDER_SPOTS.find((s) => s.id === p.under);
  return spot ? T.store.winAt(placeName(spot)) : T.store.winAny;
}

// Имя превращается во внутренний адрес почты: hex от UTF-8, чтобы подходили и русские имена.
// Почту никто не читает, подтверждение в проекте выключено.
function nameToEmail(name: string): string {
  const hex = Array.from(new TextEncoder().encode(name.trim().toLowerCase()), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex}@car-duel.local`;
}

export const NAME_RULE = /^[\p{L}\p{N}_-]{3,16}$/u;

function authMessage(e: AuthError | Error): string {
  const code = (e as AuthError).code;
  if (code === 'user_already_exists' || code === 'email_exists') return T.account.taken;
  if (code === 'invalid_credentials') return T.account.wrong;
  if (code === 'weak_password') return T.account.weak;
  if (code?.startsWith('over_')) return T.account.tooMany;
  if (e.name === 'AuthRetryableFetchError' || e instanceof TypeError) return T.account.offline;
  return T.account.other(e.message);
}

class Account {
  state: AccountState = guestState(loadGuest());
  guestMoved = false; // при последней регистрации гостевой прогресс перенесён в аккаунт
  private listeners = new Set<() => void>();

  onChange(f: () => void) {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private emit() {
    this.listeners.forEach((f) => f());
  }

  private get guest() {
    return this.state.username === null;
  }

  // Изменить гостя на устройстве и показать новое состояние.
  private withGuest<T>(f: (g: Guest) => T): T {
    const g = loadGuest();
    const out = f(g);
    saveGuest(g);
    this.state = guestState(g);
    this.emit();
    return out;
  }

  // При запуске: если на устройстве сохранён вход — подтягиваем кошелёк с сервера.
  async init() {
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      this.state = { ...this.state, loading: true };
      this.emit();
      await this.refresh();
    }
  }

  // Загрузить профиль, кошелёк и счётчики матчей вошедшего игрока.
  async refresh() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      this.state = guestState(loadGuest());
      this.emit();
      return;
    }
    const uid = session.user.id;
    const [profile, progress, played, won, hist] = await Promise.all([
      supabase.from('profiles').select('username').eq('id', uid).single(),
      // Кошелёк Drive Slam (ds_progress, отдельно от старой игры); ds_me создаёт его при первом входе копией из старого.
      supabase.rpc('ds_me'),
      supabase.from('matches').select('id', { count: 'exact', head: true }).eq('game', 'drive-slam'),
      supabase.from('matches').select('id', { count: 'exact', head: true }).eq('game', 'drive-slam').neq('mode', 'pvp').eq('won', true),
      supabase.from('matches').select('mode, won, my_score, their_score, racer, car, flag').eq('game', 'drive-slam').neq('mode', 'pvp').limit(5000),
    ]);
    const username = profile.data?.username ?? (session.user.user_metadata.username as string | undefined) ?? '…';
    // Вход сохранился (например, из старого Car Duel на том же адресе), а база Drive Slam ещё не готова — играем гостем.
    if (progress.error?.code === 'PGRST202') {
      this.state = guestState(loadGuest());
      this.emit();
      return;
    }
    const p = progress.data;
    // Без связи показываем имя и последний известный кошелёк.
    this.state = {
      ...this.state,
      ...(p ? { coins: p.coins, owned: p.owned, car: p.car, color: p.color, paint: p.paint, ladder: p.ladder,
        streak: { wins: 0, sum: 0, open: false }, // серии в туре Drive Slam нет
        under: { spot: p.under_spot, wins: p.under_wins, live: p.under_live, total: p.under_total, jackpots: p.under_jackpots, won: p.under_won ?? [] },
        helmet: p.helmet ?? null, hits: { total: p.hits_total ?? 0, above: p.hits_above ?? 0, stages: p.hit_stages ?? [], water: p.water_total ?? 0,
          sweeps: p.sweep_stages ?? [], stageCars: p.stage_cars ?? [], sky: p.sky_five ?? false, night: p.night_run ?? [] } } : {}),
      username, played: played.count ?? this.state.played, wonVsBot: won.count ?? this.state.wonVsBot,
      stats: hist.data ? statsOf(hist.data.map((m) => ({ ...m, my: m.my_score, their: m.their_score }))) : this.state.stats,
      loading: false, offline: !p,
    };
    this.emit();
  }

  // Регистрация: аккаунт, затем перенос гостевых монет (с банком серии), покупок, лестницы и матчей; гость обнуляется.
  // Готова ли база Drive Slam (функции ds_*): до запуска общего скрипта входа нет, играем гостем.
  // Без входа ds_me отвечает «нет прав» (функция есть) или PGRST202 «функция не найдена».
  private async serverReady(): Promise<boolean> {
    const { error } = await supabase.rpc('ds_me');
    return error?.code !== 'PGRST202';
  }

  async signUp(name: string, password: string): Promise<string | null> {
    if (!(await this.serverReady())) return T.account.soon;
    if (!NAME_RULE.test(name.trim())) return T.account.badName;
    if (password.length < 6) return T.account.shortPass;
    const { data, error } = await supabase.auth.signUp({ email: nameToEmail(name), password, options: { data: { username: name.trim() } } });
    if (error) return authMessage(error);
    if (!data.session) return T.account.notIn; // в Supabase включено подтверждение почты
    const g = loadGuest();
    const claim = await supabase.rpc('ds_claim_guest', {
      p_coins: g.coins + bankOf(g.streak), p_owned: g.owned, p_car: g.car, p_color: g.color, p_paint: g.paint,
      p_matches: g.matches, p_ladder: g.ladder, p_under: { total: g.under.total, jackpots: g.under.jackpots, won: g.under.won }, p_hits: g.hits, p_helmet: g.helmet,
    });
    if (!claim.error) {
      // Было что переносить: монеты сверх стартовых, покупки или сыгранные матчи.
      this.guestMoved = g.coins + bankOf(g.streak) !== START_COINS || g.owned.length > 1 || g.matches.length > 0;
      saveGuest(freshGuest());
    }
    await this.refresh();
    return null;
  }

  async signIn(name: string, password: string): Promise<string | null> {
    if (!name.trim() || !password) return T.account.empty;
    if (!(await this.serverReady())) return T.account.soon;
    const { error } = await supabase.auth.signInWithPassword({ email: nameToEmail(name), password });
    if (error) return authMessage(error);
    await this.refresh();
    return null;
  }

  async signOut() {
    await supabase.auth.signOut({ scope: 'local' });
    await this.refresh();
  }

  // Покупка. Гость платит из монет на устройстве, аккаунт — через сервер (он сам проверяет цену).
  async buy(item: string): Promise<string | null> {
    if (this.state.owned.includes(item)) return null;
    // Машинки и шлемы продаются после победы на своём этапе; шлемы за удары не продаются (как ds_buy_item на сервере).
    const car = CAR_SHOP[item as CarId], helmet = HELMETS.find((x) => x.id === item);
    if (car && this.state.ladder <= car.stage) return lockedCar(unlockStage(item as CarId), RACERS[unlockStage(item as CarId)].country);
    if (helmet && (helmet.stage === undefined || this.state.ladder <= helmet.stage)) return T.store.notYet;
    const color = COLORS.find((c) => c.id === item);
    if (color?.stage !== undefined && this.state.ladder <= color.stage) return T.store.notYet;
    if (PAINTS.some((p) => p.id === item) && !paintForSale(item, this.state)) return paintLock(item, this.state) ?? T.store.notYet;
    const price = car ? car.price : helmet ? helmet.price : priceOf(item);
    if (this.state.coins < price) return T.store.noMoney;
    if (this.guest) {
      this.withGuest((g) => { g.coins -= price; g.owned = [...g.owned, item]; });
      return null;
    }
    const { error } = await supabase.rpc('ds_buy_item', { p_item: item });
    if (error) return /fetch/i.test(error.message) ? T.account.offline : T.store.failed;
    await this.refresh();
    return null;
  }

  // Выбор машинки, цвета и раскраски из своего (null — цвет команды / родная раскраска).
  // helmet — шлем отдельно от скина машинки (null — гладкий в цвет машинки, если он есть: 'plain' в owned); не передан — прежний.
  async equip(car: string, color: string | null, paint: string | null, helmet: string | null = this.state.helmet): Promise<string | null> {
    if (!this.state.owned.includes(helmet ?? 'plain')) helmet = this.state.helmet; // гладкий (null) — тоже только свой
    if (this.guest) {
      this.withGuest((g) => Object.assign(g, { car, color, paint, helmet }));
      return null;
    }
    const prev = this.state;
    this.state = { ...prev, car, color, paint, helmet };
    this.emit();
    const { error } = await supabase.rpc('ds_equip', { p_car: car, p_color: color, p_paint: paint, p_helmet: helmet });
    if (error) {
      this.state = prev;
      this.emit();
      return T.account.notSaved;
    }
    return null;
  }

  // Итог матча: расчёт у гостя или на сервере. null — нет связи, ничего не начислено.
  // car — на какой машинке играл (по умолчанию надетая), для скина «Старая школа».
  // hits, above, water — удары по шлему соперника, из них сверху, и раунды, где его забрала вода (match.hits[0], hitsAbove[0], waters[0]);
  // сервер проверяет правдоподобие.
  async recordMatch(mode: MatchMode, level: BotLevel, arena: string | null, my: number, their: number, racer: number | null = null, car = this.state.car, hits = 0, above = 0, water = 0): Promise<MatchResult | null> {
    if (this.guest) return this.withGuest((g) => settleGuest(g, mode, level, arena, my, their, racer, car, hits, above, water));
    const { data, error } = await supabase.rpc('ds_record_match', { p_mode: mode, p_level: level, p_arena: arena, p_my: my, p_their: their, p_racer: racer, p_car: car, p_hits: hits, p_above: above, p_water: water });
    if (error) {
      this.state = { ...this.state, offline: true };
      this.emit();
      return null;
    }
    const d = { car: null, carRefund: 0, skins: [] as string[], ...(data as object) } as unknown as Omit<MatchResult, 'bonus'>; // старый сервер без карьеры не шлёт car и skins
    await this.refresh();
    return { ...d, bonus: d.reward > matchReward(mode, mode === 'ladder' ? ladderLevel(racer ?? 0) : level, my, their, mode === 'ladder' ? racer : null) };
  }

  // ——— Подполье (src/sim/underground.ts). Ставку списывает сервер до дуэли; у гостя — устройство по тем же правилам ———
  // Можно ли начать дуэль на точке: null — можно, иначе причина для показа вместо кнопки.
  underBlock(spot: number): string | null {
    const sp = UNDER_SPOTS[spot], u = this.state.under;
    if (this.state.ladder < sp.unlockAfter) return T.under.opensAfter(sp.unlockAfter);
    if (u.spot !== null && !u.live && u.wins > 0) return T.under.decide;
    if (!this.guest && this.state.offline) return T.under.onlineOnly;
    if (this.state.coins < sp.stake) return T.under.need(coinsText(sp.stake));
    return null;
  }

  // Первая дуэль на точке: списать ставку. Возвращает текст ошибки или null.
  async underEnter(spot: number): Promise<string | null> {
    const block = this.underBlock(spot);
    if (block) return block;
    if (this.guest) {
      this.withGuest((g) => {
        if (g.under.spot !== null && g.under.live) { g.under = { ...g.under, spot: null, wins: 0, live: false }; g.hits = { ...g.hits, night: [] }; } // брошенная дуэль — проигрыш
        g.coins -= UNDER_SPOTS[spot].stake;
        g.under = { ...g.under, spot, wins: 0, live: true };
      });
      return null;
    }
    const { error } = await supabase.rpc('ds_under_enter', { p_spot: spot });
    await this.refresh();
    return error ? (/coins/.test(error.message) ? T.under.need(coinsText(UNDER_SPOTS[spot].stake)) : T.under.enterFailed) : null;
  }

  // «Рискнуть»: следующая дуэль той же серии.
  async underNext(): Promise<string | null> {
    if (this.guest) {
      return this.withGuest((g) => {
        if (g.under.spot === null || g.under.live || g.under.wins < 1 || g.under.wins >= UNDER_DUELS) return T.under.noBank;
        g.under = { ...g.under, live: true };
        return null;
      });
    }
    const { error } = await supabase.rpc('ds_under_next');
    await this.refresh();
    return error ? T.account.failed : null;
  }

  // Итог дуэли до UNDER_ROUNDS побед.
  async underResult(my: number, their: number, car = this.state.car, hits = 0, above = 0, water = 0): Promise<UnderResult | null> {
    if (this.guest) {
      return this.withGuest((g) => {
        const u = g.under, res: UnderResult = { won: my > their, bank: 0, paid: 0, burned: 0, wins: 0, skins: [] };
        if (u.spot === null || !u.live || Math.max(my, their) !== UNDER_ROUNDS || my === their) return res;
        const sp = UNDER_SPOTS[u.spot];
        g.matches.push({ mode: 'under', level: 'hard', arena: sp.arena, my, their, won: res.won, racer: u.spot * 3 + u.wins, at: new Date().toISOString(), car, flag: sp.flag });
        addHits(g, 'under', null, my, their, hits, above, water);
        let next: Under = { ...u, live: false };
        if (res.won) {
          next = { ...next, wins: u.wins + 1, total: u.total + 1, won: u.won.includes(sp.id) ? u.won : [...u.won, sp.id] };
          if (next.wins >= UNDER_DUELS) {
            res.paid = underBank(sp.stake, UNDER_DUELS); g.coins += res.paid; next = { ...next, spot: null, wins: 0, jackpots: u.jackpots + 1 };
            if (!g.hits.night.includes(sp.id)) g.hits = { ...g.hits, night: [...g.hits.night, sp.id] };
          }
          else res.bank = underBank(sp.stake, next.wins);
        } else {
          res.burned = underBank(sp.stake, u.wins);
          next = { ...next, spot: null, wins: 0 };
          g.hits = { ...g.hits, night: [] };
        }
        g.under = next;
        res.wins = next.wins;
        res.skins = grantEarned(g);
        return res;
      });
    }
    const { data, error } = await supabase.rpc('ds_under_result', { p_my: my, p_their: their, p_hits: hits, p_above: above, p_water: water });
    if (error) {
      this.state = { ...this.state, offline: true };
      this.emit();
      return null;
    }
    const was = this.state.owned;
    await this.refresh();
    return { ...(data as Omit<UnderResult, 'skins'>), skins: this.state.owned.filter((x) => !was.includes(x)) };
  }

  // Забрать банк. Возвращает зачисленное.
  async underTake(): Promise<number> {
    if (this.guest) {
      return this.withGuest((g) => {
        const u = g.under;
        if (u.spot === null || u.live || u.wins < 1) return 0;
        const bank = underBank(UNDER_SPOTS[u.spot].stake, u.wins);
        g.coins += bank;
        g.under = { ...u, spot: null, wins: 0 };
        g.hits = { ...g.hits, night: [] }; // банк забран раньше ×8 — ночная серия заново
        return bank;
      });
    }
    const { data } = await supabase.rpc('ds_under_take');
    await this.refresh();
    return (data as number | null) ?? 0;
  }

}

export const account = new Account();

// Для сетевой игры: токен входа (по нему сервер игры узнаёт, кто играет) и рейтинг из progress.
export async function sessionToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
export async function onlineStats(): Promise<{ rating: number; played: number; wins: number } | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  // Кошелёк Drive Slam — ds_progress (rpc ds_me после общего скрипта базы); до него рейтинг лежит в progress.
  const me = await supabase.rpc('ds_me');
  const row = (Array.isArray(me.data) ? me.data[0] : me.data) as { rating?: number; online_played?: number; online_wins?: number } | null;
  if (!me.error && row && row.rating !== undefined) return { rating: row.rating, played: row.online_played ?? 0, wins: row.online_wins ?? 0 };
  let r = await supabase.from('ds_progress').select('rating, online_played, online_wins').eq('user_id', session.user.id).maybeSingle();
  if (r.error || !r.data) r = await supabase.from('progress').select('rating, online_played, online_wins').eq('user_id', session.user.id).maybeSingle();
  if (r.error || !r.data) return null; // рейтинга ещё нет (скрипт базы не обновлён) или нет связи
  return { rating: r.data.rating, played: r.data.online_played, wins: r.data.online_wins };
}

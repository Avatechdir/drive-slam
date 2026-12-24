// Аккаунт игрока: гость (всё на этом устройстве) или вход по имени и паролю (Supabase).
// Монеты, покупки, лестница и серия аккаунта меняются только на сервере (supabase/migrations), здесь — запросы к нему.
// Гость считает всё сам по тем же правилам (settleGuest повторяет record_match) и хранит в localStorage.
import { createClient, type AuthError } from '@supabase/supabase-js';
import type { BotLevel } from '../sim/config';
import { PAINTS, priceOf } from './shopCatalog';
import { CAR_IDS, type CarId } from '../sim/cars';
import { OLD_CAR_PRICE, unlockedCars } from '../sim/career';
import { RACERS } from '../sim/racers';
import { coinsText } from '../sim/money';
import { storeKey } from './storage';
import { UNDER_DUELS, UNDER_ROUNDS, UNDER_SPOTS, needCoins, underBank } from '../sim/underground';

const supabase = createClient('https://eonqtafobcaoplrvhrcv.supabase.co', 'sb_publishable_kJmDpE_jUHZAxnn5ppPZoA_bbMRq6-R');

// Drive Slam живёт на том же адресе, что старый Car Duel, поэтому ключи свои (storage.ts), а прогресс гостя
// при первом запуске копируется из старых ключей.
const GUEST_KEY = storeKey('guest');
const SOON = 'Вход скоро появится, пока можно играть гостем';
// Стартовая сумма нового игрока. На сервере она же — default у progress.coins в supabase/migrations.
export const START_COINS = 300;

export type MatchMode = 'bot' | 'pvp' | 'ladder' | 'under';

// Карьера (как ladder_racer на сервере): этапы 0–2 лёгкие, 3–5 средние, 6–9 сложные;
// за первую победу на этапе i — 100 + 50·i монет, его цвет-трофей (TROPHIES[i] в shopCatalog) и машинка этапа (RACERS[i].unlocks).
export const ladderLevel = (i: number): BotLevel => (i < 3 ? 'easy' : i < 6 ? 'medium' : 'hard');
export const ladderPrize = (i: number) => 100 + 50 * i;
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
interface Wallet { coins: number; owned: string[]; car: string; color: string | null; paint: string | null; ladder: number; streak: Streak; under: Under }
interface Guest extends Wallet { bonusDay: string | null; lastMatchAt: number; matches: GuestMatch[]; careerMigrated?: boolean }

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

// Награда за матч без бонуса дня: раунд +10, победа +50; Лёгкий ×0,5, Средний ×1, Сложный ×1,5; вдвоём +30.
export function matchReward(mode: MatchMode, level: BotLevel, my: number, their: number): number {
  if (mode === 'pvp') return 30;
  const base = my * 10 + (my > their ? 50 : 0);
  return Math.round(base * (level === 'easy' ? 0.5 : level === 'hard' ? 1.5 : 1));
}

function freshGuest(): Guest {
  return { coins: START_COINS, owned: ['zhuk'], car: 'zhuk', color: null, paint: null, ladder: 0, streak: { wins: 0, sum: 0, open: false },
    under: { ...NO_UNDER }, bonusDay: null, lastMatchAt: 0, matches: [] };
}

function loadGuest(): Guest {
  let g: Guest;
  try {
    g = { ...freshGuest(), ...JSON.parse(localStorage.getItem(GUEST_KEY) ?? '{}') };
  } catch {
    g = freshGuest();
  }
  // Один раз после появления карьеры: машинки за пройденные этапы, уже купленные — возвращаются ценой (как на сервере).
  if (!g.careerMigrated) {
    for (const c of unlockedCars(g.ladder)) {
      if (g.owned.includes(c)) g.coins += OLD_CAR_PRICE[c] ?? 0;
      else g.owned = [...g.owned, c];
    }
    g.careerMigrated = true;
    try { saveGuest(g); } catch { /* без localStorage перенос повторится при следующем запуске — он без последствий только для нового гостя */ }
  }
  return g;
}

const saveGuest = (g: Guest) => localStorage.setItem(GUEST_KEY, JSON.stringify(g));

function guestState(g: Guest): AccountState {
  return {
    username: null, coins: g.coins, owned: g.owned, car: g.car, color: g.color, paint: g.paint, ladder: g.ladder, streak: g.streak, under: g.under,
    played: g.matches.length, wonVsBot: g.matches.filter((m) => m.mode !== 'pvp' && m.won).length, stats: statsOf(g.matches), loading: false, offline: false,
  };
}

// Тот же расчёт, что record_match на сервере, — для гостя.
function settleGuest(g: Guest, mode: MatchMode, level: BotLevel, arena: string | null, my: number, their: number, racer: number | null, car: string): MatchResult {
  const res: MatchResult = { coins: 0, reward: 0, bank: 0, wins: 0, burned: 0, prize: 0, trophy: null, car: null, carRefund: 0, skins: [], bonus: false };
  const s = g.streak;
  if (mode === 'ladder') level = ladderLevel(racer ?? 0);
  // Банк старой серии (до подполья серия шла в туре) — целиком в кошелёк.
  if (s.wins > 0) { res.coins += bankOf(s); s.wins = 0; s.sum = 0; s.open = false; }
  const won = my > their;
  let reward = matchReward(mode, level, my, their);
  if (Date.now() - g.lastMatchAt < 20_000) reward = 0; // как на сервере: чаще раза в 20 с не награждаем
  else if (mode !== 'pvp' && reward > 0 && g.bonusDay !== today()) { reward *= 2; res.bonus = true; g.bonusDay = today(); }
  g.lastMatchAt = Date.now();
  res.reward = reward;
  res.coins += reward; // серии «всё или ничего» в туре нет: награда сразу в кошелёк
  if (mode === 'ladder' && won && racer === g.ladder) {
    res.prize = ladderPrize(racer);
    res.trophy = TROPHY_IDS[racer];
    res.coins += res.prize;
    g.ladder += 1;
    if (!g.owned.includes(res.trophy)) g.owned = [...g.owned, res.trophy];
    const car = RACERS[racer].unlocks;
    if (car && g.owned.includes(car)) { res.carRefund = OLD_CAR_PRICE[car] ?? 0; res.coins += res.carRefund; }
    else if (car) { res.car = car; g.owned = [...g.owned, car]; }
  }
  g.coins += res.coins;
  g.matches.push({ mode, level: mode === 'pvp' ? null : level, arena, my, their, won: mode === 'pvp' ? null : won, racer, at: new Date().toISOString(),
    car, flag: mode === 'ladder' && racer !== null ? RACERS[racer].flag : undefined });
  res.skins = grantEarned(g);
  return res;
}

// Заслуженные скины — те же условия, что earned_skins на сервере. Возвращает только что выданные.
function grantEarned(g: Guest): string[] {
  const st = statsOf(g.matches);
  const want = [
    st.wins >= 10 && 'debut', st.wins >= 100 && 'veteran', st.zero >= 5 && 'zero', st.rookie >= 10 && 'oldschool', st.countries >= 10 && 'passport',
    g.under.total >= 10 && 'neon', g.under.jackpots >= 5 && 'jackpot',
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
  if (p.stage !== undefined) return { short: `этап ${p.stage + 1}`, long: `Пройдите этап ${p.stage + 1}: ${RACERS[p.stage].country}` };
  if (p.under) {
    const spot = UNDER_SPOTS.find((s) => s.id === p.under);
    return spot ? { short: spot.name.toLowerCase(), long: `Победите в подполье: ${spot.name}, ${spot.country}` } : { short: 'подполье', long: 'Победите в подпольной дуэли' };
  }
  const u = st.under, x = st.stats;
  const goal: Record<string, [number, number, string]> = {
    debut: [x.wins, 10, 'побед'], veteran: [x.wins, 100, 'побед'], zero: [x.zero, 5, 'этапов 5:0'], oldschool: [x.rookie, 10, 'этапов на Rookie'],
    passport: [x.countries, 10, 'стран'], neon: [u.total, 10, 'ночных побед'], jackpot: [u.jackpots, 5, 'банков ×8'],
  };
  const g = goal[id];
  if (g) return { short: `${Math.min(g[0], g[1])} из ${g[1]}`, long: `${p.earned![0].toUpperCase()}${p.earned!.slice(1)}: ${Math.min(g[0], g[1])} из ${g[1]} ${g[2]}`, have: Math.min(g[0], g[1]), of: g[1] };
  return { short: 'скоро', long: 'Откроется вместе с рейтингом' }; // лиги и сезон
}

// Подпись закрытого скина, null — открыт для покупки или уже есть.
export function paintLock(id: string, st: { ladder: number; under: Under; owned: string[] }): string | null {
  const p = PAINTS.find((x) => x.id === id);
  if (!p || st.owned.includes(id) || paintForSale(id, st)) return null;
  if (p.earned) return `Не продаётся: ${p.earned}`;
  if (p.stage !== undefined) return `Откроется после этапа ${p.stage + 1}: ${RACERS[p.stage].country}`;
  const spot = UNDER_SPOTS.find((s) => s.id === p.under);
  return spot ? `Откроется после победы в подполье: ${spot.name}, ${spot.country}` : 'Откроется после первой победы в подполье';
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
  if (code === 'user_already_exists' || code === 'email_exists') return 'Это имя уже занято';
  if (code === 'invalid_credentials') return 'Неверное имя или пароль';
  if (code === 'weak_password') return 'Пароль слишком простой: нужно не меньше 6 символов';
  if (code?.startsWith('over_')) return 'Слишком много попыток, подождите минуту';
  if (e.name === 'AuthRetryableFetchError' || e instanceof TypeError) return 'Нет связи с сервером';
  return 'Не получилось: ' + e.message;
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
        under: { spot: p.under_spot, wins: p.under_wins, live: p.under_live, total: p.under_total, jackpots: p.under_jackpots, won: p.under_won ?? [] } } : {}),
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
    if (!(await this.serverReady())) return SOON;
    if (!NAME_RULE.test(name.trim())) return 'Имя: от 3 до 16 букв или цифр, можно _ и -';
    if (password.length < 6) return 'Пароль: не меньше 6 символов';
    const { data, error } = await supabase.auth.signUp({ email: nameToEmail(name), password, options: { data: { username: name.trim() } } });
    if (error) return authMessage(error);
    if (!data.session) return 'Аккаунт создан, но вход не выполнен: в Supabase включено подтверждение почты';
    const g = loadGuest();
    const claim = await supabase.rpc('ds_claim_guest', {
      p_coins: g.coins + bankOf(g.streak), p_owned: g.owned, p_car: g.car, p_color: g.color, p_paint: g.paint,
      p_matches: g.matches, p_ladder: g.ladder, p_under: { total: g.under.total, jackpots: g.under.jackpots, won: g.under.won },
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
    if (!name.trim() || !password) return 'Введите имя и пароль';
    if (!(await this.serverReady())) return SOON;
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
    if (CAR_IDS.includes(item as CarId)) return 'Машинки открываются в карьере'; // как buy_item на сервере
    if (PAINTS.some((p) => p.id === item) && !paintForSale(item, this.state)) return paintLock(item, this.state) ?? 'Пока не продаётся';
    const price = priceOf(item);
    if (this.state.owned.includes(item)) return null;
    if (this.state.coins < price) return 'Не хватает денег';
    if (this.guest) {
      this.withGuest((g) => { g.coins -= price; g.owned = [...g.owned, item]; });
      return null;
    }
    const { error } = await supabase.rpc('ds_buy_item', { p_item: item });
    if (error) return /fetch/i.test(error.message) ? 'Нет связи с сервером' : 'Покупка не прошла, попробуйте ещё раз';
    await this.refresh();
    return null;
  }

  // Выбор машинки, цвета и раскраски из своего (null — цвет команды / родная раскраска).
  async equip(car: string, color: string | null, paint: string | null): Promise<string | null> {
    if (this.guest) {
      this.withGuest((g) => Object.assign(g, { car, color, paint }));
      return null;
    }
    const prev = this.state;
    this.state = { ...prev, car, color, paint };
    this.emit();
    const { error } = await supabase.rpc('ds_equip', { p_car: car, p_color: color, p_paint: paint });
    if (error) {
      this.state = prev;
      this.emit();
      return 'Не сохранилось: нет связи с сервером';
    }
    return null;
  }

  // Итог матча: расчёт у гостя или на сервере. null — нет связи, ничего не начислено.
  // car — на какой машинке играл (по умолчанию надетая), для скина «Старая школа».
  async recordMatch(mode: MatchMode, level: BotLevel, arena: string | null, my: number, their: number, racer: number | null = null, car = this.state.car): Promise<MatchResult | null> {
    if (this.guest) return this.withGuest((g) => settleGuest(g, mode, level, arena, my, their, racer, car));
    const { data, error } = await supabase.rpc('ds_record_match', { p_mode: mode, p_level: level, p_arena: arena, p_my: my, p_their: their, p_racer: racer, p_car: car });
    if (error) {
      this.state = { ...this.state, offline: true };
      this.emit();
      return null;
    }
    const d = { car: null, carRefund: 0, skins: [] as string[], ...(data as object) } as unknown as Omit<MatchResult, 'bonus'>; // старый сервер без карьеры не шлёт car и skins
    await this.refresh();
    return { ...d, bonus: d.reward > matchReward(mode, mode === 'ladder' ? ladderLevel(racer ?? 0) : level, my, their) };
  }

  // ——— Подполье (src/sim/underground.ts). Ставку списывает сервер до дуэли; у гостя — устройство по тем же правилам ———
  // Можно ли начать дуэль на точке: null — можно, иначе причина для показа вместо кнопки.
  underBlock(spot: number): string | null {
    const sp = UNDER_SPOTS[spot], u = this.state.under;
    if (this.state.ladder < sp.unlockAfter) return `Откроется после этапа ${sp.unlockAfter}`;
    if (u.spot !== null && !u.live && u.wins > 0) return 'Сначала решите: забрать банк или рискнуть';
    if (!this.guest && this.state.offline) return 'Нет связи: ночные дуэли только онлайн';
    if (this.state.coins < sp.stake) return needCoins(sp.stake);
    return null;
  }

  // Первая дуэль на точке: списать ставку. Возвращает текст ошибки или null.
  async underEnter(spot: number): Promise<string | null> {
    const block = this.underBlock(spot);
    if (block) return block;
    if (this.guest) {
      this.withGuest((g) => {
        if (g.under.spot !== null && g.under.live) g.under = { ...g.under, spot: null, wins: 0, live: false }; // брошенная дуэль — проигрыш
        g.coins -= UNDER_SPOTS[spot].stake;
        g.under = { ...g.under, spot, wins: 0, live: true };
      });
      return null;
    }
    const { error } = await supabase.rpc('ds_under_enter', { p_spot: spot });
    await this.refresh();
    return error ? (/coins/.test(error.message) ? needCoins(UNDER_SPOTS[spot].stake) : 'Не получилось начать дуэль: нет связи с сервером') : null;
  }

  // «Рискнуть»: следующая дуэль той же серии.
  async underNext(): Promise<string | null> {
    if (this.guest) {
      return this.withGuest((g) => {
        if (g.under.spot === null || g.under.live || g.under.wins < 1 || g.under.wins >= UNDER_DUELS) return 'Нет банка';
        g.under = { ...g.under, live: true };
        return null;
      });
    }
    const { error } = await supabase.rpc('ds_under_next');
    await this.refresh();
    return error ? 'Не получилось: нет связи с сервером' : null;
  }

  // Итог дуэли до UNDER_ROUNDS побед.
  async underResult(my: number, their: number, car = this.state.car): Promise<UnderResult | null> {
    if (this.guest) {
      return this.withGuest((g) => {
        const u = g.under, res: UnderResult = { won: my > their, bank: 0, paid: 0, burned: 0, wins: 0, skins: [] };
        if (u.spot === null || !u.live || Math.max(my, their) !== UNDER_ROUNDS || my === their) return res;
        const sp = UNDER_SPOTS[u.spot];
        g.matches.push({ mode: 'under', level: 'hard', arena: sp.arena, my, their, won: res.won, racer: u.spot * 3 + u.wins, at: new Date().toISOString(), car, flag: sp.flag });
        let next: Under = { ...u, live: false };
        if (res.won) {
          next = { ...next, wins: u.wins + 1, total: u.total + 1, won: u.won.includes(sp.id) ? u.won : [...u.won, sp.id] };
          if (next.wins >= UNDER_DUELS) { res.paid = underBank(sp.stake, UNDER_DUELS); g.coins += res.paid; next = { ...next, spot: null, wins: 0, jackpots: u.jackpots + 1 }; }
          else res.bank = underBank(sp.stake, next.wins);
        } else {
          res.burned = underBank(sp.stake, u.wins);
          next = { ...next, spot: null, wins: 0 };
        }
        g.under = next;
        res.wins = next.wins;
        res.skins = grantEarned(g);
        return res;
      });
    }
    const { data, error } = await supabase.rpc('ds_under_result', { p_my: my, p_their: their });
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
        return bank;
      });
    }
    const { data } = await supabase.rpc('ds_under_take');
    await this.refresh();
    return (data as number | null) ?? 0;
  }

}

export const account = new Account();

// Что продаётся: машинки, цвета кузова, раскраски, шлемы. Цены те же, что в таблице ds_items на сервере
// (supabase/migrations) — сервер проверяет цену сам, здесь они для показа и для гостя.
import type { CarId } from '../sim/cars';
import { CAR_SHOP, HELMETS } from '../sim/economy';

export type Livery = 'fire' | 'bolt' | 'stripes' | 'check' | 'retro' | 'hex' | 'splash' | 'shards' | 'champion'
  | 'wave' | 'lava' | 'toucan' | 'reef' | 'stadium' | 'debut' | 'predator' | 'neon'
  | 'frost' | 'deco' | 'tulip' | 'sweater' | 'dunes' | 'lotus' | 'tile' | 'zero' | 'veteran' | 'oldschool' | 'passport' | 'pennant' | 'comet' | 'aurora' | 'graffiti' | 'jackpot';

// Машинки и шлемы — цены и этапы в src/sim/economy.ts (CAR_SHOP, HELMETS).

// Цвета кузова. Красный и синий — цвета команд, они бесплатны и не продаются (null = цвет команды).
// Первые четыре — $50 сразу, остальные — $100 после этапа 1 (stage — индекс в RACERS).
export const COLORS: { id: string; hex: string; price: number; stage?: number }[] = [
  { id: 'green', hex: '#3fbf4f', price: 50 },
  { id: 'yellow', hex: '#f2c230', price: 50 },
  { id: 'orange', hex: '#ff8a2a', price: 50 },
  { id: 'purple', hex: '#9b5cf0', price: 50 },
  { id: 'pink', hex: '#ff6fb5', price: 100, stage: 0 },
  { id: 'teal', hex: '#22c3b4', price: 100, stage: 0 },
  { id: 'black', hex: '#3b3a44', price: 100, stage: 0 },
  { id: 'white', hex: '#e9e7ef', price: 100, stage: 0 },
];

// Цвета-трофеи лестницы: по одному за каждого гонщика (порядок как в src/sim/racers.ts), не продаются.
export const TROPHIES: { id: string; hex: string }[] = [
  { id: 't-mint', hex: '#6fe3b0' },
  { id: 't-caramel', hex: '#c98a4b' },
  { id: 't-lavender', hex: '#c3b1f5' },
  { id: 't-bordeaux', hex: '#8e1f3a' },
  { id: 't-copper', hex: '#b5562a' },
  { id: 't-lime', hex: '#a6e22e' },
  { id: 't-granite', hex: '#6f7480' },
  { id: 't-gold', hex: '#d4a72c' },
  { id: 't-raspberry', hex: '#d81b60' },
  { id: 't-chrome', hex: '#b8c2cc' },
];
export const colorById = (id: string | null) => [...COLORS, ...TROPHIES].find((c) => c.id === id);

// Раскраски (скины, docs/skins.md). null = родная раскраска машинки (у каждой своя, бесплатно).
// stage — продаётся после победы на этом этапе тура (индекс в RACERS); under — после первой победы в подполье
// ('any' — где угодно, иначе id точки из src/sim/underground.ts); earned — не продаётся, выдаётся за условие. Названия и условия — в словаре (src/i18n: items, earned).
// Те же цены и условия на сервере: items.need_stage, items.need_under, kind = 'earned' и earned_skins.
// group — раздел магазина: классика, тур (страны), заслуги, подполье.
export interface Paint { id: Livery; price: number; group: 'classic' | 'tour' | 'merit' | 'night'; stage?: number; under?: 'any' | 'docks' | 'site'; earned?: true }
export const PAINTS: Paint[] = [
  { id: 'stripes', price: 200, group: 'classic' },
  { id: 'check', price: 300, group: 'classic', stage: 1 },
  { id: 'bolt', price: 400, group: 'classic', stage: 2 },
  { id: 'fire', price: 600, group: 'classic', stage: 3 },
  // Дорогие раскраски карьеры: призы тура дают много монет, их есть на что тратить (те же цены в supabase/migrations).
  { id: 'retro', price: 800, group: 'classic', stage: 4 },
  { id: 'hex', price: 1000, group: 'classic', stage: 5 },
  { id: 'splash', price: 1200, group: 'classic', stage: 6 },
  { id: 'shards', price: 1600, group: 'classic', stage: 7 },
  { id: 'champion', price: 3000, group: 'classic', stage: 9 }, // не «Чемпион»: так называется титул тура
  // Скины стран: в магазине после победы на этапе страны.
  { id: 'wave', price: 250, group: 'tour', stage: 0 },
  { id: 'lava', price: 350, group: 'tour', stage: 1 },
  { id: 'toucan', price: 500, group: 'tour', stage: 2 },
  { id: 'reef', price: 700, group: 'tour', stage: 3 },
  { id: 'frost', price: 900, group: 'tour', stage: 4 },
  { id: 'deco', price: 1100, group: 'tour', stage: 5 },
  { id: 'tulip', price: 1400, group: 'tour', stage: 6 },
  { id: 'sweater', price: 1800, group: 'tour', stage: 7 },
  { id: 'dunes', price: 2200, group: 'tour', stage: 8 },
  { id: 'stadium', price: 4000, group: 'tour', stage: 9 },
  { id: 'lotus', price: 1200, group: 'tour', under: 'docks' },
  { id: 'tile', price: 2000, group: 'tour', under: 'site' },
  { id: 'graffiti', price: 400, group: 'night', under: 'any' },
  // Заслуженные: купить нельзя.
  { id: 'debut', price: Infinity, group: 'merit', earned: true },
  { id: 'zero', price: Infinity, group: 'merit', earned: true },
  { id: 'veteran', price: Infinity, group: 'merit', earned: true },
  { id: 'oldschool', price: Infinity, group: 'merit', earned: true },
  { id: 'passport', price: Infinity, group: 'merit', earned: true },
  { id: 'neon', price: Infinity, group: 'night', earned: true },
  { id: 'jackpot', price: Infinity, group: 'night', earned: true },
  { id: 'pennant', price: Infinity, group: 'merit', earned: true },
  { id: 'predator', price: Infinity, group: 'merit', earned: true },
  { id: 'comet', price: Infinity, group: 'merit', earned: true },
  { id: 'aurora', price: Infinity, group: 'merit', earned: true },
];

export function priceOf(item: string): number {
  if (item in CAR_SHOP) return CAR_SHOP[item as CarId].price;
  const helmet = HELMETS.find((h) => h.id === item);
  if (helmet) return helmet.price; // за удары — Infinity, не продаётся
  const color = COLORS.find((c) => c.id === item);
  if (color) return color.price;
  if (TROPHIES.some((c) => c.id === item)) return Infinity; // трофей не продаётся
  return PAINTS.find((p) => p.id === item)?.price ?? Infinity;
}

// Внешний вид машинки игрока в матче.
// Шлем: рисунок на обычном или своя форма (вторая строка); основа всегда командного цвета. Нет поля или null — обычный гоночный.
export type Helmet = 'mohawk' | 'half' | 'rays' | 'feathers' | 'crown' | 'target' | 'crack' | 'skull' | 'falcon' | 'globe'
  | 'oldtimer' | 'pioneer' | 'pioneer-gold' | 'biker' | 'cafe' | 'scrambler' | 'enduro' | 'gladiator' | 'shark' | 'astro'
  | 'oldtimer-gold'; // не нарисован: нужен, только если стартовым шлемом станет «Ретро»
export interface Look { color: string | null; paint: Livery | null; helmet?: Helmet | null }
export const TEAM_LOOK: Look = { color: null, paint: null };

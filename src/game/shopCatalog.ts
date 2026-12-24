// Что продаётся: машинки, цвета кузова, раскраски. Цены те же, что в таблице items на сервере
// (supabase/migrations) — сервер проверяет цену сам, здесь они для показа и для гостя.
import type { CarId } from '../sim/cars';

export type Livery = 'fire' | 'bolt' | 'stripes' | 'check' | 'retro' | 'hex' | 'splash' | 'shards' | 'champion'
  | 'wave' | 'lava' | 'toucan' | 'reef' | 'stadium' | 'debut' | 'predator' | 'neon'
  | 'frost' | 'deco' | 'tulip' | 'sweater' | 'dunes' | 'lotus' | 'tile' | 'zero' | 'veteran' | 'oldschool' | 'passport' | 'pennant' | 'comet' | 'aurora' | 'graffiti' | 'jackpot';

export const CAR_PRICE: Record<CarId, number> = { zhuk: 0, utyug: 300, blokha: 300, taksa: 500, bizon: 800 };

// Цвета кузова. Красный и синий — цвета команд, они бесплатны и не продаются (null = цвет команды).
export const COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'green', name: 'Зелёный', hex: '#3fbf4f' },
  { id: 'yellow', name: 'Жёлтый', hex: '#f2c230' },
  { id: 'orange', name: 'Оранжевый', hex: '#ff8a2a' },
  { id: 'purple', name: 'Фиолетовый', hex: '#9b5cf0' },
  { id: 'pink', name: 'Розовый', hex: '#ff6fb5' },
  { id: 'teal', name: 'Бирюзовый', hex: '#22c3b4' },
  { id: 'black', name: 'Чёрный', hex: '#3b3a44' },
  { id: 'white', name: 'Белый', hex: '#e9e7ef' },
];
export const COLOR_PRICE = 100;

// Цвета-трофеи лестницы: по одному за каждого гонщика (порядок как в src/sim/racers.ts), не продаются.
export const TROPHIES: { id: string; name: string; hex: string }[] = [
  { id: 't-mint', name: 'Мятный', hex: '#6fe3b0' },
  { id: 't-caramel', name: 'Карамель', hex: '#c98a4b' },
  { id: 't-lavender', name: 'Лаванда', hex: '#c3b1f5' },
  { id: 't-bordeaux', name: 'Бордо', hex: '#8e1f3a' },
  { id: 't-copper', name: 'Медь', hex: '#b5562a' },
  { id: 't-lime', name: 'Лайм', hex: '#a6e22e' },
  { id: 't-granite', name: 'Гранит', hex: '#6f7480' },
  { id: 't-gold', name: 'Золото', hex: '#d4a72c' },
  { id: 't-raspberry', name: 'Малина', hex: '#d81b60' },
  { id: 't-chrome', name: 'Хром', hex: '#b8c2cc' },
];
export const colorById = (id: string | null) => [...COLORS, ...TROPHIES].find((c) => c.id === id);

// Раскраски (скины, docs/skins.md). null = родная раскраска машинки (у каждой своя, бесплатно).
// stage — продаётся после победы на этом этапе тура (индекс в RACERS); under — после первой победы в подполье
// ('any' — где угодно, иначе id точки из src/sim/underground.ts); earned — не продаётся, выдаётся за условие (текст для показа).
// Те же цены и условия на сервере: items.need_stage, items.need_under, kind = 'earned' и earned_skins.
// group — раздел магазина: классика, тур (страны), заслуги, подполье.
export interface Paint { id: Livery; name: string; price: number; group: 'classic' | 'tour' | 'merit' | 'night'; stage?: number; under?: 'any' | 'docks' | 'site'; earned?: string }
export const PAINTS: Paint[] = [
  { id: 'stripes', name: 'Полосы', price: 150 , group: 'classic'},
  { id: 'check', name: 'Шахматка', price: 200 , group: 'classic'},
  { id: 'bolt', name: 'Молния', price: 300 , group: 'classic'},
  { id: 'fire', name: 'Огонь', price: 400 , group: 'classic'},
  // Дорогие раскраски карьеры: призы тура дают много монет, их есть на что тратить (те же цены в supabase/migrations).
  { id: 'retro', name: 'Ретро', price: 500 , group: 'classic'},
  { id: 'hex', name: 'Соты', price: 600 , group: 'classic'},
  { id: 'splash', name: 'Брызги', price: 700 , group: 'classic'},
  { id: 'shards', name: 'Осколки', price: 900 , group: 'classic'},
  { id: 'champion', name: 'Гран-при', price: 1200 , group: 'classic'}, // не «Чемпион»: так называется титул тура
  // Скины стран: в магазине после победы на этапе страны.
  { id: 'wave', name: 'Волна', price: 600, group: 'tour', stage: 0 },
  { id: 'lava', name: 'Лава', price: 700, group: 'tour', stage: 1 },
  { id: 'toucan', name: 'Тукан', price: 700, group: 'tour', stage: 2 },
  { id: 'reef', name: 'Риф', price: 800, group: 'tour', stage: 3 },
  { id: 'frost', name: 'Мороз', price: 900, group: 'tour', stage: 4 },
  { id: 'deco', name: 'Ар-деко', price: 1000, group: 'tour', stage: 5 },
  { id: 'tulip', name: 'Тюльпан', price: 1000, group: 'tour', stage: 6 },
  { id: 'sweater', name: 'Свитер', price: 1200, group: 'tour', stage: 7 },
  { id: 'dunes', name: 'Дюны', price: 1400, group: 'tour', stage: 8 },
  { id: 'stadium', name: 'Стадион', price: 1800, group: 'tour', stage: 9 },
  { id: 'lotus', name: 'Лотос', price: 1500, group: 'tour', under: 'docks' },
  { id: 'tile', name: 'Изразец', price: 1500, group: 'tour', under: 'site' },
  { id: 'graffiti', name: 'Граффити', price: 900, group: 'night', under: 'any' },
  // Заслуженные: купить нельзя.
  { id: 'debut', name: 'Дебют', price: Infinity, group: 'merit', earned: '10 побед' },
  { id: 'zero', name: 'Ноль', price: Infinity, group: 'merit', earned: 'победа 5:0 на пяти разных этапах' },
  { id: 'veteran', name: 'Ветеран', price: Infinity, group: 'merit', earned: '100 побед' },
  { id: 'oldschool', name: 'Старая школа', price: Infinity, group: 'merit', earned: 'все десять этапов на Rookie' },
  { id: 'passport', name: 'Паспорт', price: Infinity, group: 'merit', earned: 'победы над соперниками из 10 стран' },
  { id: 'neon', name: 'Неон', price: Infinity, group: 'night', earned: '10 побед в подпольных дуэлях' },
  { id: 'jackpot', name: 'Куш', price: Infinity, group: 'night', earned: 'пять раз сорвать банк ×8' },
  { id: 'pennant', name: 'Вымпел', price: Infinity, group: 'merit', earned: 'национальная лига' },
  { id: 'predator', name: 'Хищник', price: Infinity, group: 'merit', earned: 'континентальная лига' },
  { id: 'comet', name: 'Комета', price: Infinity, group: 'merit', earned: 'мировая лига' },
  { id: 'aurora', name: 'Сияние', price: Infinity, group: 'merit', earned: 'финал восьми первого сезона' },
];

export function priceOf(item: string): number {
  if (item in CAR_PRICE) return CAR_PRICE[item as CarId];
  if (COLORS.some((c) => c.id === item)) return COLOR_PRICE;
  if (TROPHIES.some((c) => c.id === item)) return Infinity; // трофей не продаётся
  return PAINTS.find((p) => p.id === item)?.price ?? Infinity;
}

// Внешний вид машинки игрока в матче.
export interface Look { color: string | null; paint: Livery | null }
export const TEAM_LOOK: Look = { color: null, paint: null };

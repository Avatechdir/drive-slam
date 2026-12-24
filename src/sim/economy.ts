// Деньги Drive Slam (docs/career.md «Награды», docs/events.md «Рост сумм», docs/skins.md «Шлемы»).
// Те же числа на сервере: ds_stage, ds_items, ds_record_match в supabase/migrations/20261220_accounts.sql.
import type { BotLevel } from './config';
import type { CarId } from './cars';

export const START_COINS = 20; // гонщик начинает с $20

// Этапы тура (индекс как в RACERS): выплата за раунд и приз за первую победу. Победа — ещё пять выплат за раунд.
export const STAGE_ROUND = [2, 4, 8, 20, 40, 60, 80, 100, 120, 150];
export const STAGE_PRIZE = [50, 200, 600, 1500, 3000, 5000, 7000, 9000, 12000, 20000];
// Быстрая игра против компьютера: за раунд по уровню; вдвоём на одном устройстве — за матч.
export const QUICK_ROUND: Record<BotLevel, number> = { easy: 2, medium: 10, hard: 30 };
export const PVP_MATCH = 5;
export const WIN_ROUNDS = 5; // победа добавляет столько выплат за раунд

// Награда за матч без бонуса первого матча дня. stage — этап тура (null — быстрая игра).
export function matchPay(mode: 'bot' | 'pvp' | 'ladder', level: BotLevel, stage: number | null, my: number, their: number): number {
  if (mode === 'pvp') return PVP_MATCH;
  const per = mode === 'ladder' && stage !== null ? STAGE_ROUND[stage] : QUICK_ROUND[level];
  return per * (my + (my > their ? WIN_ROUNDS : 0));
}

// Машинки: цена и после какого этапа (индекс в RACERS, нужно ladder > stage) открывается покупка. Rookie есть с начала.
export const CAR_SHOP: Record<CarId, { price: number; stage: number }> = {
  zhuk: { price: 0, stage: -1 }, blokha: { price: 1000, stage: 1 }, utyug: { price: 5000, stage: 3 }, taksa: { price: 20000, stage: 5 }, bizon: { price: 90000, stage: 7 },
};

// Шлемы (docs/skins.md «Шлемы»): рисунок отдельно от скина машинки, зона касания одна. За деньги — после этапа (stage);
// остальные купить нельзя, условие — одно из полей ниже. Шлем «Ретро» зовётся oldtimer: id 'retro' занят скином машинки,
// а купленное и заслуженное лежит в одном списке owned.
export type HelmetId = 'mohawk' | 'half' | 'rays' | 'feathers' | 'crown' | 'target' | 'crack' | 'skull' | 'falcon' | 'globe'
  | 'pioneer' | 'cross' | 'gladiator' | 'shark' | 'astro' | 'oldtimer';
export interface HelmetItem {
  id: HelmetId; price: number; stage?: number;
  hits?: number; // ударов по шлему соперника
  above?: number; // ударов сверху
  stages?: number; // этапов тура с ударом
  water?: number; // раундов, где соперника забрала вода
  sweeps?: number; // этапов тура, выигранных 5:0
  rookieTour?: true; // весь тур (каждая первая победа на этапе) пройден на Rookie
  skyFive?: true; // матч выигран 5:0, все пять раундов — ударами сверху
  nightRun?: true; // ночью банк ×8 сорван в порту, доках и на стройке подряд, без проигрыша и без забранного раньше банка
  wins?: number; // побед в матчах
}
export const HELMETS: HelmetItem[] = [
  { id: 'mohawk', price: 200, stage: 0 }, { id: 'half', price: 400, stage: 2 }, { id: 'rays', price: 700, stage: 4 },
  { id: 'feathers', price: 1200, stage: 6 }, { id: 'crown', price: 2000, stage: 8 },
  { id: 'target', price: Infinity, hits: 25 }, { id: 'crack', price: Infinity, hits: 100 }, { id: 'skull', price: Infinity, hits: 300 },
  { id: 'falcon', price: Infinity, above: 50 }, { id: 'globe', price: Infinity, stages: 10 },
  { id: 'pioneer', price: Infinity, rookieTour: true }, { id: 'cross', price: Infinity, skyFive: true }, { id: 'gladiator', price: Infinity, nightRun: true },
  { id: 'shark', price: Infinity, water: 25 }, { id: 'astro', price: Infinity, sweeps: 10 }, { id: 'oldtimer', price: Infinity, wins: 250 },
];

// Перенос прежнего игрока в новую экономику: деньги и незакрытый банк ×5 один раз; кто не сыграл и ничего не купил — $20.
export const MIGRATE_X = 5;

// Ставки подполья по точкам (порт, доки, стройка).
export const UNDER_STAKE = [20, 200, 2000];

// Предел денег, которые гость переносит в аккаунт при регистрации.
export const GUEST_CAP = 100000;

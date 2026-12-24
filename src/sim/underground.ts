// Подполье (docs/events.md): ночные дуэли на ставку. Три точки, на каждой три соперника подряд;
// дуэль до 3 раундов, вода раньше с каждой победой, банк ×2, ×4, ×8. Монеты и банк считает сервер (under_* в supabase/migrations),
// у гостя — account.ts по тем же правилам. Поведение соперников — готовые гонщики тура (RACERS), ники свои.
import { racerById, type Racer } from './racers';

// tune — своя сила поверх гонщика тура (подобрана прогоном под цели docs/career.md «Цели по доле побед»).
export interface UnderRival { nick: string; racer: string; tune?: Pick<Racer, 'power' | 'mistakes'> }
export interface UnderSpot {
  id: 'port' | 'docks' | 'site';
  flag: string; // код страны; названия и фразы механика — в словаре (src/i18n: places, countries, nights)
  unlockAfter: number; // открывается, когда пройдено столько этапов тура
  arena: string;
  stake: number;
  rivals: [UnderRival, UnderRival, UnderRival];
}

export const UNDER_ROUNDS = 3; // дуэль до 3 побед в раундах
export const UNDER_WATER = [15, 8, 3]; // через сколько секунд вода: первая, вторая, третья дуэль
export const UNDER_DUELS = 3; // после третьей победы банк ×8 выплачивается сам
export const underBank = (stake: number, wins: number) => stake * 2 ** wins;

// Соперник берёт у модели сильного игрока на лучшей машинке (цель / замер): порт 17/15, 33/35, 41/39; доки 30/33, 41/39, 47/46;
// стройка 36/36, 44/45, 49/47 % раундов.
export const UNDER_SPOTS: UnderSpot[] = [
  { id: 'port', flag: 'BR', unlockAfter: 2, arena: 'Мост', stake: 20,
    rivals: [
      { nick: 'noite_9', racer: 'lisa' },
      { nick: 'rebite', racer: 'bychok', tune: { mistakes: 0.1 } },
      { nick: 'porto13', racer: 'skala' },
    ] },
  { id: 'docks', flag: 'IN', unlockAfter: 5, arena: 'Плот', stake: 200,
    rivals: [
      { nick: 'loha_king', racer: 'skala', tune: { mistakes: 0.32 } },
      { nick: 'tide_7', racer: 'tsar' },
      { nick: 'kabir_x', racer: 'molniya', tune: { mistakes: 0.4 } },
    ] },
  { id: 'site', flag: 'TR', unlockAfter: 8, arena: 'Барабан', stake: 2000,
    rivals: [
      { nick: 'beton34', racer: 'molniya', tune: { mistakes: 0.45 } },
      { nick: 'usta_gece', racer: 'prygun', tune: { mistakes: 0.4 } },
      { nick: 'son_tur', racer: 'chempion', tune: { mistakes: 0.4 } },
    ] },
];

// Соперник дуэли как гонщик: поведение и машинка готового гонщика тура, ник ночного соперника, карта точки.
export function underRacer(spot: number, duel: number): Racer {
  const s = UNDER_SPOTS[spot], r = s.rivals[duel], base = racerById(r.racer)!;
  return { ...base, ...r.tune, id: `${s.id}-${duel}`, name: r.nick, flag: s.flag, country: s.flag, arena: s.arena, unlocks: undefined };
}

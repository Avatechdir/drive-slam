// Подполье (docs/events.md): ночные дуэли на ставку. Три точки, на каждой три соперника подряд;
// дуэль до 3 раундов, вода раньше с каждой победой, банк ×2, ×4, ×8. Монеты и банк считает сервер (under_* в supabase/migrations),
// у гостя — account.ts по тем же правилам. Поведение соперников — готовые гонщики тура (RACERS), ники свои.
import { coinsText } from './money';
import { racerById, type Racer } from './racers';

export interface UnderRival { nick: string; racer: string; before: string; lose: string }
export interface UnderSpot {
  id: 'port' | 'docks' | 'site';
  name: string; // место
  country: string;
  flag: string;
  unlockAfter: number; // открывается, когда пройдено столько этапов тура
  arena: string;
  stake: number;
  opened: string; // фраза механика, когда точка открылась
  rivals: [UnderRival, UnderRival, UnderRival];
}

export const UNDER_ROUNDS = 3; // дуэль до 3 побед в раундах
export const UNDER_WATER = [15, 8, 3]; // через сколько секунд вода: первая, вторая, третья дуэль
export const UNDER_DUELS = 3; // после третьей победы банк ×8 выплачивается сам
export const underBank = (stake: number, wins: number) => stake * 2 ** wins;

export const UNDER_SPOTS: UnderSpot[] = [
  { id: 'port', name: 'Порт', country: 'Бразилия', flag: 'BR', unlockAfter: 2, arena: 'Мост', stake: 50,
    opened: 'Подвеска стоит больше, чем нам заплатили. Есть место в порту. Ночью. Там ставят деньги.',
    rivals: [
      { nick: 'noite_9', racer: 'lisa', before: 'Ни трибун, ни судей. Три раунда — и всё. Этот любит обмануть, не ведись.', lose: 'Дёргается, дразнит, а бьёт один раз. Дождись этого раза.' },
      { nick: 'rebite', racer: 'bychok', before: 'Этот прёт прямо. Мост узкий, разойтись негде. Бей первым или сверху.', lose: 'На мосту лоб в лоб — плохая идея. Теперь мы это знаем.' },
      { nick: 'porto13', racer: 'skala', before: 'Хозяин порта. Вода пойдёт почти сразу. Не засиживайся внизу.', lose: 'Он тут каждую ночь. Ничего, мы тоже можем.' },
    ] },
  { id: 'docks', name: 'Доки', country: 'Индия', flag: 'IN', unlockAfter: 5, arena: 'Плот', stake: 100,
    opened: 'Звонили из доков. Про порт они уже слышали. Ставка вдвое выше.',
    rivals: [
      { nick: 'loha_king', racer: 'skala', before: 'Здесь режут старые корабли. Берега нет, кругом вода. Не дай столкнуть себя.', lose: 'Столкнул. На плоту главное — середина.' },
      { nick: 'tide_7', racer: 'tsar', before: 'Займёт верх и будет ждать. А вода ждать не будет.', lose: 'Сверху он сильнее. Не давай ему туда заехать.' },
      { nick: 'kabir_x', racer: 'molniya', before: 'Быстрый и почти не ошибается. Думай на ход вперёд.', lose: 'Чуть-чуть не хватило. Чуть-чуть — это много.' },
    ] },
  { id: 'site', name: 'Стройка', country: 'Турция', flag: 'TR', unlockAfter: 8, arena: 'Барабан', stake: 300,
    opened: 'Есть ещё стройка. Туда не зовут, туда пускают. Нас пустят.',
    rivals: [
      { nick: 'beton34', racer: 'molniya', before: 'Сюда приезжают те, кого не взяли в тур. И те, кого оттуда выгнали. Серьёзные люди.', lose: 'Предупреждал: серьёзные. Поехали греться.' },
      { nick: 'usta_gece', racer: 'prygun', before: 'Прилетает сверху. Под стеной не стой.', lose: 'Опять сверху. Слушай мотор: стих — значит, летит.' },
      { nick: 'son_tur', racer: 'chempion', before: 'Последний. Его зовут, когда хотят забрать банк обратно. Заберём сами.', lose: 'Он своё дело знает. Теперь и мы знаем.' },
    ] },
];

// Соперник дуэли как гонщик: поведение и машинка готового гонщика тура, ник ночного соперника, карта точки.
export function underRacer(spot: number, duel: number): Racer {
  const s = UNDER_SPOTS[spot], r = s.rivals[duel], base = racerById(r.racer)!;
  return { ...base, id: `${s.id}-${duel}`, name: r.nick, flag: s.flag, country: s.country, arena: s.arena, phrase: r.before, lose: r.lose, win: '', unlocks: undefined };
}

export const UNDER_LINES = {
  bank: ['Удвоили. Можем забрать и уехать. Или остаться. Решать тебе.', 'Вчетверо. Вода теперь пойдёт почти сразу. Я бы подумал.'],
  taken: 'Правильно. Целые и с деньгами.',
  jackpot: 'Быстро в машину. Пока они считают.',
  burned: 'Бывает. В туре платят меньше, зато всегда.',
  broke: 'Пусто. Поехали в тур, там хотя бы не берут за вход.',
};

// Подпись вместо кнопки, если денег не хватает на ставку.
export const needCoins = (stake: number) => `Нужно ${coinsText(stake)}. Заработайте в туре`;

// Показать один раз при первом входе в подполье.
export const MONEY_NOTE = 'Доллары здесь игровые: их нельзя купить или вывести.';

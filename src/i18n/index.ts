// Язык игры. T — тексты текущего языка: читать в момент отрисовки (T.shop), не сохранять в константу модуля.
// Новый язык — один файл рядом с ru.ts и строка в LANGS.
import { storeKey } from '../game/storage';
import { en } from './en';
import { es } from './es';
import { ru, type Dict } from './ru';

export const LANGS = { ru, en, es };
export type Lang = keyof typeof LANGS;
const KEY = storeKey('lang');

// Сохранённый выбор, иначе язык браузера; для незнакомого языка — английский. В скриптах симуляции (без браузера) — русский.
function detect(): Lang {
  if (typeof document === 'undefined') return 'ru';
  const saved = localStorage.getItem(KEY), own = navigator.language.slice(0, 2);
  return saved && saved in LANGS ? (saved as Lang) : own in LANGS ? (own as Lang) : 'en';
}

export let lang: Lang = detect();
export let T: Dict = LANGS[lang];
if (typeof document !== 'undefined') document.documentElement.lang = lang;

const watchers = new Set<() => void>();
export function setLang(l: Lang) {
  lang = l;
  T = LANGS[l];
  localStorage.setItem(KEY, l);
  document.documentElement.lang = l;
  watchers.forEach((f) => f());
}
export function onLang(f: () => void): () => void {
  watchers.add(f);
  return () => void watchers.delete(f);
}

// Названия по ключу из данных игры.
export const country = (code: string) => T.countries[code as keyof Dict['countries']];
export const arenaName = (name: string) => T.arenas[name as keyof Dict['arenas']];
export const itemName = (id: string) => T.items[id as keyof Dict['items']];
export const placeName = (s: { id: keyof Dict['places']; flag: string }) => `${T.places[s.id]}, ${country(s.flag)}`;
export const lockedCar = (stage: number, code: string) => T.garage.locked(stage + 1, country(code));

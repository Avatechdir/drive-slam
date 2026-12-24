// Карьера — мировой тур (docs/career.md): 10 этапов, на каждом свой соперник, страна и карта, сложность растёт
// по порядку (power, pro и mistakes подобраны прогоном против модели сильного игрока, см. career.ts).
// Соперник берёт у модели на лучшей машинке на этапах 7–10: 43, 42, 44, 46% раундов (цели 42, 44, 46, 48).
// Это данные: монеты, призы и сохранение прогресса подключаются снаружи (см. src/game/ladder.ts и account.ts).
// Порядок важен: индекс этапа — это поле ladder в прогрессе игрока и номер приза на сервере.
import type { BotLevel } from './config';
import type { CarId, CarSpec } from './cars';

// Характер — как бот ведёт бой (см. Bot.think):
//  normal  — обычный: едет на соперника, встаёт на дыбы вблизи;
//  sleepy  — медленно реагирует и часто медлит;
//  coward  — держится повыше и подальше, атакует, только когда соперник опрокинулся или ниже;
//  ram     — всегда в лоб, не отступает, долго давит;
//  acrobat — отъезжает к стене и разгоняется по изгибу, чтобы прилететь сверху;
//  trickster — ложные атаки: подъехал, отскочил, ударил, когда соперник встал на дыбы;
//  king    — сразу занимает самое высокое место арены и сбивает тех, кто лезет к нему.
export type Temper = 'normal' | 'sleepy' | 'coward' | 'ram' | 'acrobat' | 'trickster' | 'king';

export interface Racer {
  id: string;
  name: string; // ник соперника: буквы, цифры, _ и -, 3–16 знаков
  flag: string; // код страны соперника (ISO 3166-1 alpha-2)
  country: string; // код страны этапа; названия стран и фразы механика — в словаре (src/i18n: countries, stages)
  arena: string; // карта этапа
  car: CarId;
  livery: CarSpec['livery'];
  level: BotLevel;
  temper: Temper;
  power?: number; // множитель мотора, подстраивает силу ступени (по умолчанию 1) [подобрано симуляцией]
  pro?: boolean; // приёмы сильного гонщика (BOT_PRO)
  mistakes?: number; // доля решений, когда гонщик медлит (вместо уровня сложности)
  unlocks?: CarId; // машинка, которая открывается после первой победы на этапе
}

export const RACERS: Racer[] = [
  { id: 'ponchik', name: 'yuzu_88', flag: 'JP', country: 'JP', arena: 'Капсула', car: 'zhuk', livery: 'stripes', level: 'easy', temper: 'normal', power: 0.65 },
  { id: 'timokha', name: 'hrafn', flag: 'IS', country: 'IS', arena: 'Расщелина', car: 'blokha', livery: 'bolt', level: 'easy', temper: 'coward', unlocks: 'blokha' },
  { id: 'sonya', name: 'canalero', flag: 'PA', country: 'PA', arena: 'Ярусы', car: 'zhuk', livery: 'check', level: 'easy', temper: 'sleepy', power: 0.7 },
  { id: 'bychok', name: 'roo_bar', flag: 'AU', country: 'AU', arena: 'Водопой', car: 'utyug', livery: 'fire', level: 'medium', temper: 'ram', power: 1.1, unlocks: 'utyug' },
  { id: 'lisa', name: 'senya_04', flag: 'RU', country: 'RU', arena: 'Восьмёрка', car: 'blokha', livery: 'fire', level: 'medium', temper: 'trickster', power: 1.2 },
  { id: 'prygun', name: 'mistral_13', flag: 'FR', country: 'FR', arena: 'Арка', car: 'taksa', livery: 'stripes', level: 'hard', temper: 'acrobat', pro: true, mistakes: 0.1, unlocks: 'taksa' },
  { id: 'skala', name: 'tukker_nl', flag: 'NL', country: 'NL', arena: 'Карусель', car: 'utyug', livery: 'check', level: 'hard', temper: 'ram', power: 1.1, pro: true, mistakes: 0.36 },
  { id: 'tsar', name: 'fjellkongen', flag: 'NO', country: 'NO', arena: 'Перевал', car: 'bizon', livery: 'check', level: 'hard', temper: 'king', pro: true, mistakes: 0.33, unlocks: 'bizon' },
  { id: 'molniya', name: 'dune_47', flag: 'NA', country: 'NA', arena: 'Барханы', car: 'zhuk', livery: 'bolt', level: 'hard', temper: 'normal', pro: true, mistakes: 0.34 },
  { id: 'chempion', name: 'marechal', flag: 'FR', country: 'US', arena: 'Плато', car: 'bizon', livery: 'fire', level: 'hard', temper: 'acrobat', power: 1.1, pro: true, mistakes: 0.3 },
];

export const racerById = (id: string) => RACERS.find((r) => r.id === id);

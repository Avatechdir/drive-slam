// Карьера — мировой тур (docs/career.md). Этапы — RACERS в racers.ts; здесь правила открытия машинок; тексты — в словаре (src/i18n).
import { CAR_IDS, type CarId } from './cars';
import { T } from '../i18n';
import { RACERS } from './racers';

// Машинка открывается первой победой на этапе, где на ней ездит соперник. Жук есть с самого начала.
export const STARTER_CAR: CarId = 'zhuk';

// После какого этапа (индекс в RACERS) машинка открывается; у стартовой — -1.
export function unlockStage(car: CarId): number {
  return car === STARTER_CAR ? -1 : RACERS.findIndex((r) => r.unlocks === car);
}

// Машинки, которые положены игроку, прошедшему `ladder` этапов (ladder = номер следующего непройденного).
export function unlockedCars(ladder: number): CarId[] {
  return CAR_IDS.filter((c) => unlockStage(c) < ladder);
}

// Уровень машинки для подбора соперника в рейтинге: первый — Жук и Блоха, второй — остальные.
export const carTier = (car: CarId): 1 | 2 => (car === 'zhuk' || car === 'blokha' ? 1 : 2);

// Старая цена машинки: её получает тот, кто уже купил машинку, положенную за этап.
export const OLD_CAR_PRICE: Partial<Record<CarId, number>> = { blokha: 300, utyug: 300, taksa: 500, bizon: 800 };

// Фраза механика после поражения: если вода забрала не меньше трёх проигранных раундов — про воду.
export function loseLine(stage: number, lostRounds: string[]): string {
  return lostRounds.filter((r) => r === 'вода').length >= 3 ? T.waterLoss : T.stages[stage].lose;
}

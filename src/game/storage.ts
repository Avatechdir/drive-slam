// Ключи localStorage Drive Slam. Игра живёт на том же адресе avatechdir.github.io, что и старый Car Duel,
// поэтому у неё свои ключи «drive-slam-…», а при первом запуске прогресс и настройки копируются из «car-duel-…»
// (старые ключи не меняются: старая игра продолжает работать со своими).
const OLD = 'car-duel-', NEW = 'drive-slam-', DONE = NEW + 'copied';

export const storeKey = (name: string) => NEW + name;

try {
  if (!localStorage.getItem(DONE)) {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(OLD) && localStorage.getItem(NEW + k.slice(OLD.length)) === null) localStorage.setItem(NEW + k.slice(OLD.length), localStorage.getItem(k)!);
    }
    localStorage.setItem(DONE, '1');
  }
} catch { /* без localStorage копировать нечего */ }

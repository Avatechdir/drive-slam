// Настройки звука: громкость, без звука, мотор. Одни и те же строки в окне меню и на паузе в матче.
import { MUSIC, sound } from '../audio';
import { openOverlay, closeAccount } from '../account-ui';
import { lang, LANGS, setLang, T, type Lang } from '../../i18n';
import { h, icon, swap, touch } from './dom';

export function soundRows(): HTMLElement {
  const box = h('div', { class: 'sets' });
  const draw = () => {
    const vol = sound.muted ? 0 : sound.volume;
    const range = document.createElement('input');
    const out = h('output', {}, sound.muted ? T.sets.off : `${Math.round(vol * 100)}%`);
    Object.assign(range, { type: 'range', min: '0', max: '1', step: '0.1', value: String(vol) });
    range.dataset.k = 'volume';
    range.setAttribute('aria-label', T.sets.volume);
    range.style.setProperty('--v', `${vol * 100}%`);
    range.oninput = () => {
      sound.unlock();
      sound.setVolume(Number(range.value));
      range.style.setProperty('--v', `${sound.volume * 100}%`);
      out.textContent = sound.muted ? T.sets.off : `${Math.round(sound.volume * 100)}%`;
    };
    range.onchange = () => { sound.click(); draw(); };
    swap(box,
      h('div', { class: 'row' },
        h('button', { class: 'mute', 'data-k': 'mute', 'aria-label': sound.muted ? T.sets.unmute : T.sets.mute, onclick: () => { sound.toggleMute(); draw(); } }, icon(sound.muted ? 'mute' : 'loud')),
        range, out),
      h('button', { class: 'switch', role: 'switch', 'data-k': 'engine', 'aria-checked': String(sound.engineOn), onclick: () => { sound.toggleEngine(); draw(); } }, T.sets.engine, h('i')));
  };
  draw();
  return box;
}

// Пробная сборка: выбор музыки меню (только в окне «Настройки»).
function musicRow(): HTMLElement {
  const box = h('div', { class: 'music' });
  const draw = () => swap(box, h('small', {}, ({ ru: 'Музыка', en: 'Music', es: 'Música' } as Record<string, string>)[lang] ?? 'Музыка'), h('div', { class: 'tabs' }, ...MUSIC.map((m, i) =>
    h('button', { class: i === sound.musicPick ? 'on' : '', 'data-k': `music-${i}`, onclick: () => { sound.musicPick = (i + MUSIC.length - 1) % MUSIC.length; sound.nextMusic(); draw(); } }, (m.name as Record<string, string>)[lang] ?? m.name.ru))));
  draw();
  return box;
}

// Выбор языка: каждый назван на себе самом (lang нужен шрифту: без него кириллица рисуется болгарскими буквами). Окно перерисовывается сразу, меню под ним — по onLang.
const langRow = (then: () => void) => h('div', { class: 'tabs', role: 'group', 'aria-label': T.sets.language }, ...(Object.keys(LANGS) as Lang[]).map((l) =>
  h('button', { class: l === lang ? 'on' : '', 'data-k': `lang-${l}`, lang: l, 'aria-pressed': String(l === lang), onclick: () => { setLang(l); then(); } }, LANGS[l].name)));

// Язык с главного экрана: выбрали — окно закрывается, меню уже на новом языке.
export function openLanguage() {
  openOverlay().append(h('div', { class: 'box' },
    h('button', { class: 'x', 'aria-label': T.close, onclick: closeAccount }, icon('close')),
    h('h2', {}, T.sets.language), langRow(closeAccount)));
}

export function openSettings() {
  openOverlay().append(h('div', { class: 'box two' },
    h('button', { class: 'x', 'aria-label': T.close, onclick: closeAccount }, icon('close')),
    h('h2', {}, T.settings),
    h('div', {}, soundRows(), musicRow(), langRow(openSettings)),
    h('div', { class: 'keys' }, ...(touch() ? T.sets.touch
      : T.sets.keys).map((t) => h('span', {}, t)))));
}

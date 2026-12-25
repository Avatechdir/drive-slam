// Окно «Игра по сети»: создать игру и позвать друга по ссылке или войти по коду. Обычный HTML поверх игры,
// как окно аккаунта (account-ui.ts).
import { CARS, type CarId } from '../sim/cars';
import { account, onlineStats, sessionToken } from './account';
import { closeAccount, openAccount, openOverlay } from './account-ui';
import { icon } from './ui/dom';
import { createRoom, guestId, myNick, NetGame, QuickSearch, stakeOptions } from './net';
import type { Helmet, Livery } from './shopCatalog';
import { coinsText } from '../sim/money';
import { T } from '../i18n';

// Только своё: крупный код и секундомер; кнопки, вкладки, поля и цвета — из дизайн-системы (ui/ui.css).
const css = `
.modal .code { margin: 6px 0 2px; font: 800 italic 48px/1.1 var(--display); letter-spacing: 6px; text-align: center; }
.modal .invite { margin: 0 0 6px; text-align: center; color: var(--dim); word-break: break-all; }
.modal .or { margin: 16px 0 0; text-align: center; color: var(--dim); }
.modal input.codein { text-transform: uppercase; letter-spacing: 8px; text-align: center; }
.modal .wait { text-align: center; }
.modal .stakes { margin-top: 6px; }
.modal .car { font-size: var(--t-s, 16px); }
/* Две колонки, как только окно не помещается по высоте: поиск слева, игра с другом справа */
@media (max-height: 720px) and (min-width: 540px) {
  .modal .box.two { width: min(700px, 100%); display: grid; grid-template-columns: 1fr 1fr; gap: 0 28px; }
  .modal .box.two h2 { grid-column: 1 / -1; }
}
@media (max-height: 460px) {
  .modal .code { font-size: 36px; margin: 0; }
  .modal .or { margin-top: 8px; }
}
`;

let current: NetGame | null = null;
let search: QuickSearch | null = null;
let stakeChoice = 0; // ставка быстрого поиска: 0, 50, 100, 200

// Ссылка-приглашение: та же страница игры с кодом комнаты.
function inviteLink(code: string) {
  const u = new URL(location.href);
  u.search = `?room=${code}`;
  u.hash = '';
  return u.toString();
}

// Код из ссылки, по которой открыли игру (один раз: потом убираем из адреса).
export function codeFromLink(): string | null {
  const code = new URLSearchParams(location.search).get('room');
  if (!code) return null;
  history.replaceState(null, '', location.pathname);
  return code.toUpperCase();
}

export function openOnline(arena: string | null, onStart: (net: NetGame) => void, joinCode?: string) {
  const root = openOverlay();
  if (!document.getElementById('online-css')) {
    const st = document.createElement('style');
    st.id = 'online-css';
    st.textContent = css;
    document.head.append(st);
  }
  const s = account.state;
  const hello = { car: s.car as CarId, look: { color: s.color, paint: s.paint as Livery | null, helmet: s.helmet as Helmet | null }, arena, nick: myNick(s.username), token: null as string | null, gid: null as string | null };
  void guestId().then((g) => (hello.gid = g));
  // Вошедший игрок: токен для сервера (рейтинг и ставки) и свой рейтинг.
  let rating = 1000, ratingLine = '';
  // Локальная проверка ставок с понарошечной базой (server/.dev.vars FAKE_DB): токен из localStorage.
  if (import.meta.env.DEV) hello.token = localStorage.getItem('car-duel:test-token');
  void sessionToken().then((t) => (hello.token = t ?? hello.token));
  void onlineStats().then((st) => {
    if (!st) return;
    rating = st.rating;
    ratingLine = T.online.rating(st.rating, st.played);
    if (box.querySelector('.stakes')) menu(); // кнопки ставок зависят от лиги рейтинга
  });
  const box = document.createElement('div');
  box.className = 'box';
  root.append(box);
  const cancel = () => {
    search?.cancel();
    search = null;
    current?.close();
    current = null;
    closeAccount();
  };
  // Закрытие окна (крестик, затемнение, Esc) отменяет ожидание.
  const observer = new MutationObserver(() => {
    if (!root.isConnected) {
      observer.disconnect();
      search?.cancel();
      search = null;
      if (current && current.status !== 'playing') {
        current.close();
        current = null;
      }
    }
  });
  observer.observe(document.body, { childList: true });

  const connect = (code: string, host: boolean, quickMatch = false) => {
    current?.close();
    const net = (current = new NetGame(code, hello));
    net.onStart = () => {
      net.onStart = () => {}; // реванш перезапускает партию сам
      observer.disconnect();
      closeAccount();
      onStart(net);
    };
    const show = () => {
      if (net.status === 'error') return menu(net.error);
      if (host) waiting(code, net.status === 'waiting' ? T.online.waitingFoe : T.online.connecting);
      else {
        box.classList.remove('two');
        box.innerHTML = `<h2>${quickMatch ? T.online.foundTitle : T.online.game(code)}</h2><p class="wait">${T.online.connecting}</p><button class="btn cancel">${T.online.cancel}</button>`;
      }
      box.querySelector<HTMLButtonElement>('.cancel')!.onclick = cancel;
    };
    net.onChange = show;
    show();
  };

  const waiting = (code: string, status: string) => {
    box.classList.remove('two');
    const link = inviteLink(code);
    const canShare = typeof navigator.share === 'function';
    box.innerHTML = `<h2>${T.online.title}</h2><p>${T.online.invite}</p>
      <div class="code">${code}</div><div class="invite">${link}</div>
      <button class="btn go share">${canShare ? T.online.share : T.online.copy}</button>
      <p class="wait">${status}</p><button class="btn cancel">${T.online.cancel}</button>`;
    const share = box.querySelector<HTMLButtonElement>('.share')!;
    share.onclick = async () => {
      try {
        if (canShare) await navigator.share({ title: 'Drive Slam', text: T.online.shareText(code), url: link });
        else {
          await navigator.clipboard.writeText(link);
          share.textContent = T.online.copied;
        }
      } catch {
        // отменили «Поделиться» — ничего не делаем
      }
    };
  };

  // Быстрый поиск: секундомер, пока сервер ищет соперника.
  const quick = () => {
    box.classList.remove('two');
    const t0 = Date.now();
    box.innerHTML = `<h2>${T.online.searching}</h2><div class="code timer">0:00</div><p class="wait">${T.online.searchWait}</p><button class="btn cancel">${T.online.cancel}</button>`;
    box.querySelector<HTMLButtonElement>('.cancel')!.onclick = () => {
      search?.cancel();
      search = null;
      clearInterval(tick);
      menu();
    };
    const timer = box.querySelector<HTMLDivElement>('.timer')!;
    const tick = window.setInterval(() => {
      const sec = Math.floor((Date.now() - t0) / 1000);
      timer.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    }, 250);
    search = new QuickSearch({ nick: hello.nick, rating, stake: s.username ? stakeChoice : 0, car: hello.car, gid: hello.gid });
    search.onMatch = (code) => {
      clearInterval(tick);
      search = null;
      box.querySelector<HTMLParagraphElement>('.wait')!.textContent = T.online.found;
      connect(code, false, true);
    };
    search.onError = () => {
      clearInterval(tick);
      search = null;
      menu('server');
    };
  };

  // err — код ошибки (T.online.errors).
  const menu = (err = '') => {
    const errText = err ? T.online.errors[err as keyof typeof T.online.errors] ?? err : '';
    // Ставка — из набора своей лиги и не больше половины кошелька.
    if (account.state.coins < 2 * stakeChoice || !stakeOptions(rating).includes(stakeChoice)) stakeChoice = 0;
    // На низком экране (телефон боком) — две колонки: поиск слева, игра с другом справа.
    box.classList.add('two');
    box.innerHTML = `<button class="x" aria-label="${T.close}"></button><h2>${T.online.title}</h2>
      <div>
      <small>${T.online.stakeNote}</small>
      <div class="tabs stakes">${stakeOptions(rating).map((v) => `<button data-v="${v}" ${!s.username && v || account.state.coins < 2 * v ? 'disabled' : ''} class="${v === (s.username ? stakeChoice : 0) ? 'on' : ''}">${v ? coinsText(v) : T.online.stakeNone}</button>`).join('')}</div>
      <button class="btn go quick">${T.online.quick}</button>
      <p class="err" role="alert">${errText}</p>
      ${s.username ? `<p class="rating">${ratingLine}</p>` : `<p>${T.online.loginForMoney}</p><button class="btn link login">${T.online.login}</button>`}
      <p class="car">${T.online.car(CARS[hello.car].name)}</p>
      </div><div>
      <div class="or">${T.online.orFriend}</div>
      <button class="btn create">${T.online.create}</button>
      <div class="or">${T.online.orCode}</div>
      <input class="codein" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${T.online.codePlaceholder}">
      <button class="btn join">${T.online.join}</button>
      </div>`;
    const x = box.querySelector<HTMLButtonElement>('.x')!;
    x.append(icon('close'));
    x.onclick = cancel;
    box.querySelector<HTMLButtonElement>('.quick')!.onclick = quick;
    box.querySelector<HTMLButtonElement>('.login')?.addEventListener('click', () => openAccount());
    // Ставка: победитель забирает обе.
    box.querySelectorAll<HTMLButtonElement>('.stakes button').forEach((b) => (b.onclick = () => {
      stakeChoice = Number(b.dataset.v);
      menu(err);
    }));
    const create = box.querySelector<HTMLButtonElement>('.create')!;
    create.onclick = async () => {
      create.disabled = true;
      create.textContent = T.online.creating;
      try {
        connect(await createRoom(), true);
      } catch {
        menu('server');
      }
    };
    const input = box.querySelector<HTMLInputElement>('.codein')!;
    const join = () => {
      const code = input.value.trim().toUpperCase();
      if (!/^[A-Z2-9]{4}$/.test(code)) return menu('code');
      connect(code, false);
    };
    box.querySelector<HTMLButtonElement>('.join')!.onclick = join;
    input.onkeydown = (e) => { if (e.key === 'Enter') join(); };
  };

  if (joinCode) connect(joinCode, false);
  else menu();
}

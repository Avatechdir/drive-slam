// Окно аккаунта поверх игры: обычная HTML-форма, потому что на холсте Phaser нет полей ввода.
import { account, coinsText } from './account';
import { openShop } from './shop-ui';
import { icon } from './ui/dom';
import { T } from '../i18n';

let root: HTMLDivElement | null = null;

export function closeAccount() {
  root?.remove();
  root = null;
}

// Затемнение с окном поверх игры; им же пользуются магазин и настройки. Открыто одно окно за раз.
export function openOverlay(): HTMLDivElement {
  root?.remove();
  const el = root = document.createElement('div');
  el.id = 'acc';
  el.className = 'modal';
  // Клик по затемнению вокруг окна закрывает его (магазин занимает весь экран, затемнения у него нет).
  el.addEventListener('click', (e) => { if (e.target === el && el.classList.contains('modal')) closeAccount(); });
  // Клавиши в полях не должны уходить в игру.
  el.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.append(el);
  return el;
}
// Esc закрывает окно, где бы ни был фокус.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root) { e.stopImmediatePropagation(); closeAccount(); } }, true);

export function openAccount() {
  openOverlay();
  render('in');
}

function render(tab: 'in' | 'up') {
  if (!root) return;
  const s = account.state, a = T.account;
  const stats = `<div class="stats"><span>${a.money}</span><b>${coinsText(s.coins)}</b><span>${a.played}</span><b>${s.played}</b><span>${a.wins}</span><b>${s.wonVsBot}</b><span>${a.racers}</span><b>${T.of(s.ladder, 10)}</b></div>`;
  const box = document.createElement('div');
  box.className = 'box';
  if (s.username !== null) {
    // Вошедший игрок: кто он, его кошелёк и что делать дальше — играть или в магазин; выйти — мелко внизу.
    box.innerHTML = `<button class="x" aria-label="${T.close}"></button><h2></h2>${stats}
      <button class="btn go play">${a.play}</button><button class="btn shopbtn">${T.shop}</button><button class="link out">${a.out}</button>`;
    box.querySelector('h2')!.textContent = s.username;
    box.querySelector<HTMLButtonElement>('.play')!.onclick = closeAccount;
    box.querySelector<HTMLButtonElement>('.shopbtn')!.onclick = () => openShop();
    box.querySelector<HTMLButtonElement>('.out')!.onclick = async () => { await account.signOut(); render('in'); };
  } else {
    const up = tab === 'up';
    box.innerHTML = `<button class="x" aria-label="${T.close}"></button><h2>${a.asGuest}</h2><div>${stats}
      <p>${a.local} ${up ? a.willMove : a.signIn}</p></div>
      <div><div class="tabs"><button data-t="in" class="${up ? '' : 'on'}">${a.tabIn}</button><button data-t="up" class="${up ? 'on' : ''}">${a.tabUp}</button></div>
      <form novalidate>
        <label for="acc-name">${a.name}</label>
        <input id="acc-name" name="username" autocomplete="username" maxlength="16" autocapitalize="off" spellcheck="false" required>
        <label for="acc-pass">${up ? a.passNew : a.pass}</label>
        <input id="acc-pass" name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" required>
        <button class="btn go" type="submit">${up ? a.create : a.enter}</button>
        <div class="err" role="alert"></div>
      </form></div>`;
    box.classList.add('two');
    box.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => (b.onclick = () => render(b.dataset.t as 'in' | 'up')));
    const form = box.querySelector('form')!;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const name = (form.elements.namedItem('username') as HTMLInputElement).value;
      const pass = (form.elements.namedItem('password') as HTMLInputElement).value;
      const btn = form.querySelector<HTMLButtonElement>('.go')!;
      const err = form.querySelector<HTMLDivElement>('.err')!;
      btn.disabled = true;
      btn.textContent = up ? a.creating : a.entering;
      err.textContent = '';
      const problem = up ? await account.signUp(name, pass) : await account.signIn(name, pass);
      if (problem) {
        err.textContent = problem;
        btn.disabled = false;
        btn.textContent = up ? a.create : a.enter;
      } else {
        // Вошли: окно закрывается, игрок в меню, короткое сообщение — кто он и что стало с прогрессом гостя.
        closeAccount();
        const st = account.state;
        toast(a.welcome(st.username!, coinsText(st.coins)) + (up && account.guestMoved ? `\n${a.moved}` : ''));
      }
    };
  }
  const x = box.querySelector<HTMLButtonElement>('.x')!;
  x.append(icon('close'));
  x.onclick = closeAccount;
  root.replaceChildren(box);
  // На телефоне не открываем клавиатуру сразу — она закроет половину окна.
  if (matchMedia('(pointer: fine)').matches) box.querySelector<HTMLInputElement>('input')?.focus();
}

// Всплывающее сообщение сверху на несколько секунд.
export function toast(text: string) {
  document.getElementById('toast')?.remove();
  const t = document.createElement('div');
  t.id = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = text;
  document.body.append(t);
  setTimeout(() => (t.style.opacity = '0'), 3500);
  setTimeout(() => t.remove(), 4000);
}

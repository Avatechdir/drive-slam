// Как показывать монеты: игровые доллары, «$250», разделитель тысяч свой у каждого языка — «$2 400», «$2,400».
// Поле coins в коде и на сервере не переименовывается; все суммы на экране — только через эту функцию.
import { T } from '../i18n';

export function coinsText(n: number): string {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, T.thousands);
  return `${n < 0 ? '−' : ''}$${s}`;
}

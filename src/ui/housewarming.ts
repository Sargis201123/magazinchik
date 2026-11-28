// Новоселье: после церемонии переезда в новое помещение (scenes/effects.ts celebrateExpansion и
// celebrateMove) - карточка «Позвать друга» посмотреть на новый магазин. Ведёт в то же приглашение, что
// «Пригласить по ссылке» в профиле (platform/social.ts inviteFriends): окно Telegram с карточкой и
// кнопкой «▶ Играть». Награда за друга - game/invite.ts.
//
// Только в Telegram с сервером (socialInfo) и не в сборке для Яндекса - там друзей нет. Иначе
// церемония идёт как раньше, без карточки.

import { t } from '../i18n';
import type { StoreState } from '../game/economy';
import { INVITE_FROM, inviteReward } from '../game/invite';
import { track } from '../platform/analytics';
import { inviteFriends, socialInfo } from '../platform/social';
import { IS_YANDEX } from '../platform/target';
import { haptic } from '../platform/telegram';
import { button, el, openModal } from './dom';

/** Есть кого звать: Telegram, сервер ответил, и это не Яндекс. */
export const canHousewarm = (): boolean => !IS_YANDEX && Boolean(socialInfo());

/** Карточка новоселья: «Позвать друга» или «Потом». Закрыли - церемония доигрывает, утро возвращается. */
export function housewarmingCard(state: StoreState, name: string): Promise<void> {
  return new Promise((done) => {
    const { card, close } = openModal();
    card.classList.add('ui-housewarming');
    const finish = () => {
      close();
      done();
    };
    card.append(
      el('h2', '', t('housewarming.title', { name })),
      el('p', '', t('housewarming.text', { n: inviteReward(state) })),
      button(t('housewarming.call'), () => {
        haptic.tap();
        track('invite_tap', state.day, INVITE_FROM.move);
        void inviteFriends(t('social.share'));
        finish();
      }, 'ui-btn'),
      button(t('housewarming.later'), finish, 'ui-btn secondary'),
    );
  });
}

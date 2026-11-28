import { describe, expect, it } from 'vitest';
import { HYPER_LEVEL, newGame, type StoreState } from '../src/game/economy';
import { INVITE_MAX, INVITE_MIN, inviteReward } from '../src/game/invite';
import { buyZar, switchDistrict } from '../src/game/zarechye';

// Награда за приглашённого друга (game/invite.ts): выручка вчерашнего дня главного магазина,
// не меньше 500 (как было всегда) и не больше 5 000 (от накрутки второй учёткой).

const withHistory = (history: number[]): StoreState => ({ ...newGame(), history });

describe('награда за друга', () => {
  it('выручка вчерашнего дня в пределах 500 … 5 000', () => {
    expect([INVITE_MIN, INVITE_MAX]).toEqual([500, 5000]);
    expect(inviteReward(withHistory([]))).toBe(500); // новая игра - как раньше
    expect(inviteReward(withHistory([3000, 120]))).toBe(500); // пустой вчерашний день
    expect(inviteReward(withHistory([900, 1234.4]))).toBe(1234);
    expect(inviteReward(withHistory([4000, 21000]))).toBe(5000); // гипермаркет - потолок
    expect(inviteReward({ ...newGame(), history: undefined as unknown as number[] })).toBe(500); // старое сохранение
  });

  it('в Заречье - по главному магазину, а не по лавке', () => {
    const g = newGame();
    const late: StoreState = {
      ...g,
      day: 200,
      debt: 0,
      rating: 4.8,
      story: { ...g.story, chapter: 5, introSeen: true },
      money: 200000,
      level: HYPER_LEVEL,
      history: [20000, 4200],
      contest: { wins: 1 } as StoreState['contest'],
      branch: { since: 150, tiers: { shelves: 1 }, earned: 0, moved: 160 },
    };
    const there = switchDistrict(buyZar(late)!, 'zar');
    expect(inviteReward({ ...there, history: [300] })).toBe(4200);
  });
});

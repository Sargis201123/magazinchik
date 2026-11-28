import { describe, expect, it } from 'vitest';
import { newGame, type StoreState } from '../src/game/economy';
import { CHAPTERS } from '../src/game/story';
import {
  GIANT_BATTLE_DAY,
  GIANT_BATTLE_DAYS,
  GIANT_BUILD_DAYS,
  GIANT_FAME,
  GIANT_PULL,
  GIANT_REMATCH_DAYS,
  giantGuests,
  giantLook,
  giantNews,
  giantNight,
  giantOpensOn,
  giantPull,
  giantReward,
  giantStage,
  seeGiantNews,
} from '../src/game/giant';

/** Стройка с прежнего 60-го дня: битва ровно через GIANT_BUILD_DAYS ночей, как было. */
const GIANT_FROM_DAY = GIANT_BATTLE_DAY - GIANT_BUILD_DAYS;

const free = (day: number, extra: Partial<StoreState> = {}): StoreState => ({
  ...newGame(),
  day,
  rating: 4.2,
  history: [1000, 1000, 1000, 1000, 1000, 1000, 1000],
  story: { chapter: CHAPTERS.length, introSeen: true, ordersDone: 0, inspectionsPassed: 0 },
  ...extra,
});

/** Прожить n ночей с одинаковой выручкой. */
function nights(s: StoreState, n: number, revenue: number): StoreState {
  for (let i = 0; i < n; i++) s = giantNight({ ...s, day: s.day + 1 }, revenue);
  return s;
}

describe('гипермаркет «Гигант»', () => {
  it('появляется только после сюжета - в первую же ночь свободной игры', () => {
    expect(giantNight({ ...newGame(), day: GIANT_FROM_DAY + 5 }, 0).giant).toBeUndefined();
    expect(giantStage({ ...newGame(), day: 30 })).toEqual({ phase: 'story' });
    const s = giantNight(free(45), 0);
    expect(s.giant?.phase).toBe('build');
    expect(s.giant?.since).toBe(45);
    expect(giantLook(s)).toBe('site');
    expect(giantNews(s)).toBe('build');
    expect(giantNews(seeGiantNews(s))).toBeNull();
  });

  it('стройка с финала, а битва прежняя: прошло 10 дней стройки и наступил 70-й день', () => {
    // Финал на 44-м: утром 45-го - забор, открытие на 70-м (25 дней стройки).
    const finale = free(44);
    expect(giantOpensOn(finale)).toBe(GIANT_BATTLE_DAY);
    expect(giantStage(finale)).toEqual({ phase: 'build', left: GIANT_BATTLE_DAY - 44, total: GIANT_BATTLE_DAY - 44 });
    let s = giantNight({ ...finale, day: 45 }, 0);
    expect(giantStage(s)).toEqual({ phase: 'build', left: GIANT_BATTLE_DAY - 45, total: GIANT_BATTLE_DAY - 45 });
    s = nights(s, GIANT_BATTLE_DAY - 45 - 1, 1000);
    expect(s.day).toBe(GIANT_BATTLE_DAY - 1);
    expect(s.giant?.phase).toBe('build');
    expect(giantStage(s)).toMatchObject({ phase: 'build', left: 1 });
    s = nights(s, 1, 1000);
    expect(s.day).toBe(GIANT_BATTLE_DAY);
    expect(s.giant?.phase).toBe('battle');
    // Финал поздно (80-й): стройка всё равно десять дней.
    let late = giantNight(free(81), 0);
    expect(giantOpensOn(late)).toBe(91);
    late = nights(late, GIANT_BUILD_DAYS, 1000);
    expect(late.day).toBe(91);
    expect(late.giant?.phase).toBe('battle');
    // Старое сохранение со стройкой с 60-го дня - битва, как и было, на 70-м.
    expect(giantOpensOn(free(65, { giant: { phase: 'build', since: 60, revenue: 0, target: 0 } }))).toBe(70);
  });

  it('награда за победу - около двух дней обычной выручки, но не меньше прежней', () => {
    const week = (n: number) => Array(7).fill(n) as number[];
    expect(giantReward(free(80, { level: 4, history: week(1000) }))).toBe(3000 + 2000 * 4);
    expect(giantReward(free(80, { level: 4, history: week(30000) }))).toBe(60000);
    // Новость показывает ровно то, что заплатили в ночь победы.
    let s = nights(giantNight(free(GIANT_FROM_DAY, { level: 4, history: week(20000) }), 0), GIANT_BUILD_DAYS, 20000);
    const money = s.money;
    s = nights(s, GIANT_BATTLE_DAYS, 20000);
    expect(s.giant?.phase).toBe('won');
    expect(s.giant?.reward).toBe(40000);
    expect(s.money - money).toBe(40000);
  });

  it('стройка → битва с целью; в битву часть гостей уходит, защита помогает', () => {
    let s = giantNight(free(GIANT_FROM_DAY), 0);
    s = nights(s, GIANT_BUILD_DAYS, 1000);
    expect(s.giant?.phase).toBe('battle');
    expect(s.giant?.target).toBeGreaterThan(0);
    expect(giantPull(s)).toBeCloseTo(GIANT_PULL);
    expect(giantGuests(s)).toBeCloseTo(1 - GIANT_PULL);
    const defended = { ...s, rating: 4.6, upgrades: ['loyalty', 'oven'] } as StoreState;
    expect(giantPull(defended)).toBeLessThan(giantPull(s));
  });

  it('победа: выручка и рейтинг — «Гигант» закрывается, награда и слава', () => {
    let s = nights(giantNight(free(GIANT_FROM_DAY), 0), GIANT_BUILD_DAYS, 1000);
    const money = s.money;
    s = nights(s, GIANT_BATTLE_DAYS, 2000);
    expect(s.giant?.phase).toBe('won');
    expect(s.money).toBeGreaterThan(money);
    expect(giantGuests(s)).toBe(GIANT_FAME);
    expect(giantLook(s)).toBe('closed');
  });

  it('поражение: остаётся и уводит гостей, через месяц — реванш', () => {
    let s = nights(giantNight(free(GIANT_FROM_DAY), 0), GIANT_BUILD_DAYS, 1000);
    s = nights(s, GIANT_BATTLE_DAYS, 100);
    expect(s.giant?.phase).toBe('lost');
    expect(giantPull(s)).toBeGreaterThan(0);
    s = nights(s, GIANT_REMATCH_DAYS, 100);
    expect(s.giant?.phase).toBe('battle');
    expect(s.giant?.revenue).toBe(0);
  });
});

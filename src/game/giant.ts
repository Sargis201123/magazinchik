// Гипермаркет «Гигант» — продолжение после сюжета. Когда Эдуард побеждён и магазин живёт
// своей жизнью, на пустыре за дорогой федеральная сеть начинает стройку. Десять дней видно, как
// растёт гипермаркет, — есть время подготовиться. Потом «Гигант» открывается, и начинается
// битва за покупателей на две недели: часть района уходит к нему. Удержать своих помогают
// высокий рейтинг, реклама, карта лояльности и свои постоянные покупатели.
// Цель битвы — выручка за 14 дней и рейтинг не ниже 4. Победа: «Гигант» закрывается, награда
// и слава района (+5% гостей навсегда). Поражение: он остаётся и забирает часть гостей, а через
// месяц — реванш.
//
// 28.11 (решение автора): стройка начинается в первую ночь свободной игры, сразу после финала - забор на
// пустыре видно с первого дня, и цель дня ведёт к «Гиганту». Раньше стройка ждала 60-го дня, и между
// финалом и битвой цели не было: все 4 посторонних игрока ушли как раз тогда. День битвы прежний: прошло
// 10 дней стройки и наступил 70-й день. Битву раньше не двигали: обычный игрок тогда проигрывал её у 5 из
// 8 прогонов вместо 2 из 8 (магазин ещё не окреп).

import { usualRevenue, type StoreState } from './economy';
import { activeAd } from './ads';
import { hasUpgrade } from './upgrades';
import { CHAPTERS } from './story';

export type GiantPhase = 'build' | 'battle' | 'won' | 'lost';

export interface GiantState {
  phase: GiantPhase;
  /** С какого дня идёт фаза. */
  since: number;
  /** Выручка за битву и сколько нужно. */
  revenue: number;
  target: number;
  /** Какую фазу игрок уже видел в новостях. */
  seen?: GiantPhase;
  /** Сколько заплатили за победу (giantReward в ночь победы) - новость показывает ровно эту сумму. */
  reward?: number;
}

export const GIANT_BUILD_DAYS = 10;
/** Битва - не раньше этого дня: стройка с финала сюжета идёт, пока не прошло GIANT_BUILD_DAYS и не наступил этот день. */
export const GIANT_BATTLE_DAY = 70;
export const GIANT_BATTLE_DAYS = 14;
export const GIANT_REMATCH_DAYS = 30;
/** Сколько гостей «Гигант» уводит в битву и после поражения. */
export const GIANT_PULL = 0.3;
export const GIANT_PULL_LOST = 0.12;
/** Нижняя граница — сколько бы ни старались, часть района всё равно сходит посмотреть. */
export const GIANT_PULL_MIN = 0.08;
/** Нужный рейтинг в конце битвы и слава района после победы. */
export const GIANT_RATING = 4;
export const GIANT_FAME = 1.05;
/**
 * Цель по выручке: столько от обычной выручки за 14 дней. 02.11 — 0,85 → 0,75: без ночных краж, болезней
 * и прочих наказаний неделя перед битвой ровнее и богаче, цель выросла, и первую битву выигрывали 7 из 16
 * прогонов вместо 13; с 0,75 — 14 из 16 (docs/BALANCE.md, «Спокойный персонал»).
 */
export const GIANT_TARGET_SHARE = 0.75;

const freePlay = (state: StoreState): boolean => state.story.chapter >= CHAPTERS.length;

export const giantOf = (state: StoreState): GiantState | undefined => state.giant;

/** Чем удерживаем своих покупателей: рейтинг, реклама, карта лояльности, своя выпечка «От бабушки». */
export function giantDefense(state: StoreState): { rating: boolean; ad: boolean; loyalty: boolean; brand: boolean } {
  return {
    rating: state.rating >= 4.5,
    ad: Boolean(activeAd(state)),
    loyalty: hasUpgrade(state, 'loyalty'),
    brand: hasUpgrade(state, 'oven'),
  };
}

/** Какая доля гостей сегодня уходит к «Гиганту». */
export function giantPull(state: StoreState): number {
  const giant = giantOf(state);
  if (!giant || (giant.phase !== 'battle' && giant.phase !== 'lost')) return 0;
  const base = giant.phase === 'battle' ? GIANT_PULL : GIANT_PULL_LOST;
  const d = giantDefense(state);
  const cut = (d.rating ? 0.08 : 0) + (d.ad ? 0.06 : 0) + (d.loyalty ? 0.05 : 0) + (d.brand ? 0.04 : 0);
  return Math.max(giant.phase === 'battle' ? GIANT_PULL_MIN : GIANT_PULL_MIN / 2, base - cut * (giant.phase === 'battle' ? 1 : 0.5));
}

/** Множитель гостей: битва и поражение — минус уведённые, победа — слава района. */
export const giantGuests = (state: StoreState): number => (giantOf(state)?.phase === 'won' ? GIANT_FAME : 1 - giantPull(state));

/** Цель битвы: обычная выручка последней недели × 14 дней × доля; не меньше 3000. */
export function giantTarget(state: StoreState): number {
  return Math.max(3000, Math.round((usualRevenue(state) * GIANT_BATTLE_DAYS * GIANT_TARGET_SHARE) / 100) * 100);
}

/** Награда за победу - столько дней обычной выручки (28.11, под «Трафик v2»). */
export const GIANT_REWARD_DAYS = 2;
/** Награда за победу: около двух дней обычной выручки, но не меньше прежней (3000 + 2000 × помещение). */
export const giantReward = (state: StoreState): number => Math.max(3000 + 2000 * state.level, Math.round((usualRevenue(state) * GIANT_REWARD_DAYS) / 100) * 100);

/** День, когда «Гигант» откроется: стройка идёт (или сюжет пройден и начнётся этой ночью); null - не строится. */
export function giantOpensOn(state: StoreState): number | null {
  const giant = giantOf(state);
  if (giant) return giant.phase === 'build' ? Math.max(giant.since + GIANT_BUILD_DAYS, GIANT_BATTLE_DAY) : null;
  return freePlay(state) ? Math.max(state.day + 1 + GIANT_BUILD_DAYS, GIANT_BATTLE_DAY) : null;
}

/**
 * Где сейчас история с «Гигантом» - для цели дня, «Развития» и карточки «Сегодня»:
 * story - сюжет ещё идёт; build - стройка (left дней до открытия из total); battle - битва (day из GIANT_BATTLE_DAYS);
 * lost - реванш через left дней; won - побеждён.
 */
export type GiantStage =
  | { phase: 'story' }
  | { phase: 'build'; left: number; total: number }
  | { phase: 'battle'; day: number; revenue: number; target: number }
  | { phase: 'lost'; left: number }
  | { phase: 'won' };

export function giantStage(state: StoreState): GiantStage {
  const giant = giantOf(state);
  const opens = giantOpensOn(state);
  if (opens !== null) {
    const start = giant?.since ?? state.day;
    return { phase: 'build', left: Math.max(1, opens - state.day), total: Math.max(1, opens - start) };
  }
  if (!giant) return { phase: 'story' };
  if (giant.phase === 'battle') return { phase: 'battle', day: state.day - giant.since + 1, revenue: giant.revenue, target: giant.target };
  if (giant.phase === 'lost') return { phase: 'lost', left: Math.max(1, GIANT_REMATCH_DAYS - (state.day - giant.since)) };
  return { phase: 'won' };
}

/** Событие giant_phase (docs/ONBOARDING.md): 1 стройка, 2 битва началась, 3 победа, 4 поражение; 5 - филиал куплен. */
export const GIANT_PHASE_CODE: Record<GiantPhase, number> = { build: 1, battle: 2, won: 3, lost: 4 };
export const GIANT_BRANCH_CODE = 5;

/**
 * Ночью: стройка начинается, битва открывается, выручка копится, итог подводится, реванш.
 * state — уже следующего дня (день сменился), revenue — выручка только что закончившегося дня.
 */
export function giantNight(state: StoreState, revenue: number): StoreState {
  const giant = giantOf(state);
  const day = state.day;
  if (!giant) {
    // Первая ночь свободной игры: на пустыре за дорогой ставят забор.
    if (!freePlay(state)) return state;
    return { ...state, giant: { phase: 'build', since: day, revenue: 0, target: 0 } };
  }
  if (giant.phase === 'build' && day >= giantOpensOn(state)!) {
    return { ...state, giant: { ...giant, phase: 'battle', since: day, revenue: 0, target: giantTarget(state) } };
  }
  if (giant.phase === 'battle') {
    const total = giant.revenue + (day - 1 >= giant.since ? revenue : 0);
    if (day - giant.since < GIANT_BATTLE_DAYS) return { ...state, giant: { ...giant, revenue: total } };
    const won = total >= giant.target && state.rating >= GIANT_RATING;
    if (!won) return { ...state, giant: { ...giant, phase: 'lost', since: day, revenue: total } };
    const reward = giantReward(state);
    return { ...state, money: state.money + reward, rating: Math.min(5, state.rating + 0.5), giant: { ...giant, phase: 'won', since: day, revenue: total, reward } };
  }
  if (giant.phase === 'lost' && day - giant.since >= GIANT_REMATCH_DAYS) {
    return { ...state, giant: { ...giant, phase: 'battle', since: day, revenue: 0, target: giantTarget(state) } };
  }
  return state;
}

/** Новость утром: фаза сменилась, а игрок её ещё не видел. */
export const giantNews = (state: StoreState): GiantPhase | null => {
  const giant = giantOf(state);
  return giant && giant.seen !== giant.phase ? giant.phase : null;
};

export const seeGiantNews = (state: StoreState): StoreState => (state.giant ? { ...state, giant: { ...state.giant, seen: state.giant.phase } } : state);

/** Как выглядит пустырь за дорогой. */
export type GiantLook = 'none' | 'site' | 'store' | 'closed';

export function giantLook(state: StoreState): GiantLook {
  const phase = giantOf(state)?.phase;
  if (!phase) return 'none';
  return phase === 'build' ? 'site' : phase === 'won' ? 'closed' : 'store';
}

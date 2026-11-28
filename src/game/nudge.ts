// Казуальная петля: одна понятная цель с полоской (HUD), мягкая подсказка «что дальше», если игрок
// застыл, и строка «Завтра:» в итогах дня. Ничего нового в экономике — только то, что уже есть в игре:
// глава сюжета, помещения, испытания недели, ярмарка, сезоны, праздники, погода.

import type { TextKey } from '../i18n/ru';
import { nextStoreLevel, PRODUCTS, SHELF_KINDS, START_DEBT, type StoreState } from './economy';
import { CHAPTERS } from './story';
import { arcTeaser } from './arcs';
import { isFairDay } from './fair';
import { seasonFor } from './endless';
import { weekFor, WEEKS } from './weeks';
import { holidayFor } from './calendar';
import { weatherFor, WEATHER_EFFECTS } from './weather';
import { dreamShelf, onbDone, openTabs, tabOpen } from './onboarding';
import { dreamEmpty, dreamGoal, quietDays } from './firstday';
import { restockPlan } from './restock';
import { priceFor } from './suppliers';
import { guestsToday } from './day';
import { tutStep } from './tutorial';
import { GIANT_REMATCH_DAYS, giantStage } from './giant';
import { BRANCH_PRICE, branchOpen } from './branch';
import { inZar, ZAR_PRICE, zarOpen } from './zarechye';
import { HOOD, hoodName, nextHood } from './hood';

type Params = Record<string, number | string>;

/** Главная цель: строка, полоска 0…1 и что делать дальше (одной строкой, по нажатию на полоску). */
export interface Goal {
  id: 'debt' | 'orders' | 'level' | 'rating' | 'inspections' | 'weekly' | 'dream' | 'giant' | 'branch' | 'zar' | 'hood';
  icon: string;
  key: TextKey;
  params: Params;
  progress: number;
  next: TextKey;
  /** Цель уже по карману: вместо полоски - призыв (мечта: «купи утром», firstday.ts). */
  call?: boolean;
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** Копить на следующее помещение (долг сначала: с долгом переезжать нельзя — expandStore). */
function levelGoal(s: StoreState): Goal | null {
  const next = nextStoreLevel(s);
  if (!next) return null;
  return {
    id: 'level',
    icon: '🏪',
    key: 'goal.level',
    params: { name: next.nameKey, n: Math.min(s.money, next.cost), cost: next.cost },
    progress: s.debt > 0 ? 0 : clamp01(s.money / next.cost),
    next: s.debt > 0 ? 'goal.next.debtFirst' : s.money >= next.cost ? 'goal.next.levelReady' : 'goal.next.level',
  };
}

/** Копить на покупку в «Развитии» (филиал, Заречье, улучшение района): «{name}»: деньги / цена. */
function buyGoal(s: StoreState, id: 'branch' | 'zar' | 'hood', icon: string, name: TextKey, cost: number, next: TextKey): Goal {
  return {
    id,
    icon,
    key: 'goal.level',
    params: { name, n: Math.min(s.money, cost), cost },
    progress: s.debt > 0 ? 0 : clamp01(s.money / cost),
    next: s.debt > 0 ? 'goal.next.debtBuy' : next,
  };
}

/** «Гигант» за дорогой: сколько до открытия, как идёт битва (выручка и рейтинг), когда реванш. null - побеждён. */
function giantGoal(s: StoreState): Goal | null {
  const stage = giantStage(s);
  switch (stage.phase) {
    case 'build':
      return { id: 'giant', icon: '🏗️', key: 'goal.giantBuild', params: { n: stage.left }, progress: clamp01(1 - stage.left / stage.total), next: 'giant.box.prepare' };
    case 'battle':
      return {
        id: 'giant',
        icon: '⚔️',
        key: 'goal.giantBattle',
        params: { n: Math.min(stage.revenue, stage.target), target: stage.target, r: s.rating.toFixed(1) },
        progress: clamp01(stage.revenue / Math.max(1, stage.target)),
        next: 'goal.next.giantBattle',
      };
    case 'lost':
      return { id: 'giant', icon: '🏬', key: 'goal.giantRematch', params: { n: stage.left }, progress: clamp01(1 - stage.left / GIANT_REMATCH_DAYS), next: 'giant.box.prepare' };
    default:
      return null;
  }
}

/**
 * Свободная игра (28.11): по очереди «Гигант» (стройка → битва → реванш), филиал в его здании, гипермаркет,
 * Заречье, самое дешёвое улучшение района. Раньше без филиала здесь сразу шли испытания недели - и игроку
 * между финалом и битвой было некуда идти. В Заречье - его помещения (у Центра своя очередь).
 */
function lateGoal(s: StoreState): Goal | null {
  if (inZar(s)) return levelGoal(s);
  const giant = giantGoal(s);
  if (giant) return giant;
  if (branchOpen(s)) return buyGoal(s, 'branch', '🏬', 'branch.title', BRANCH_PRICE, 'goal.next.branch');
  const level = levelGoal(s);
  if (level) return level;
  if (zarOpen(s)) return buyGoal(s, 'zar', '🌉', 'zar.title', ZAR_PRICE, 'goal.next.zar');
  const hood = nextHood(s);
  return hood ? buyGoal(s, 'hood', HOOD[hood].icon, hoodName(hood), HOOD[hood].price, 'goal.next.hood') : null;
}

/** Испытания недели: сколько из трёх уже готово (и доля пути к ближайшему). */
function weeklyGoal(s: StoreState): Goal | null {
  const list = s.weekly?.challenges ?? [];
  if (!list.length) return null;
  const done = list.filter((c) => c.done).length;
  const part = list.reduce((sum, c) => sum + (c.done ? 1 : clamp01(c.progress / Math.max(1, c.target))), 0);
  return { id: 'weekly', icon: '📅', key: 'goal.weekly', params: { n: done, total: list.length }, progress: part / list.length, next: 'goal.next.weekly' };
}

/**
 * Одна цель на экране: глава сюжета (её условие), после сюжета - «Гигант», филиал, гипермаркет, Заречье и район
 * (lateGoal), а когда всё это пройдено - испытания недели. null - показывать нечего.
 */
export function mainGoal(s: StoreState): Goal | null {
  // Первые дни новичка — мечта (новая полка, потом расширение), а не долг (firstday.ts).
  const dream = dreamGoal(s);
  if (dream) return dream;
  switch (CHAPTERS[s.story.chapter] ? s.story.chapter : -1) {
    case 0:
      return {
        id: 'debt',
        icon: '💳',
        key: 'goal.debt',
        params: { n: s.debt },
        progress: clamp01(1 - s.debt / Math.max(START_DEBT, s.debt)),
        next: 'goal.next.debt',
      };
    case 1: {
      const orders = Math.min(2, s.story.ordersDone);
      const staff = s.staff.length ? 1 : 0;
      return {
        id: 'orders',
        icon: '📦',
        key: 'goal.orders',
        params: { n: orders, staff: staff ? '✓' : '✗' },
        progress: (orders + staff) / 3,
        next: staff ? 'goal.next.orders' : 'goal.next.hire',
      };
    }
    case 2:
      // Сначала минимаркет, потом рейтинг 4★.
      if (s.level < 2) return levelGoal(s);
      return { id: 'rating', icon: '⭐', key: 'goal.rating', params: { r: s.rating.toFixed(1) }, progress: clamp01(s.rating / 4), next: 'goal.next.rating' };
    case 3: {
      const n = Math.min(2, s.story.inspectionsPassed);
      return { id: 'inspections', icon: '📋', key: 'goal.inspections', params: { n }, progress: n / 2, next: 'goal.next.inspections' };
    }
    case -1:
      // Сюжет пройден - свободная игра.
      return lateGoal(s) ?? weeklyGoal(s);
    default:
      return levelGoal(s) ?? weeklyGoal(s);
  }
}

// ---------- Подсказка «что дальше» ----------

/** До какого дня подсказывать: дальше игрок уже знает игру. */
export const NUDGE_LAST_DAY = 15;
/** Сколько секунд игрок бездействует, прежде чем подсказать. */
export const NUDGE_IDLE_MS = 12_000;
/** Не чаще раза в столько и не больше стольких за день. */
export const NUDGE_GAP_MS = 40_000;
export const NUDGE_PER_DAY = 3;

export type MorningNudge = 'restock' | 'grow' | 'open';
export type HallNudge = 'serve' | 'shelf';
export type NudgeKind = MorningNudge | HallNudge;

/** Что уже подсказано: за какой день, сколько раз и когда последний; каждую — раз в день. */
export interface NudgeMemo {
  day: number;
  shown: NudgeKind[];
  last: number;
}

export const freshMemo = (): NudgeMemo => ({ day: 0, shown: [], last: -Infinity });

/** Утро: что сейчас важнее всего. restock — «Закупить нужное» есть что купить (и хватает денег). */
export function morningNudge(s: StoreState, ctx: { restock: boolean }): MorningNudge | null {
  if (ctx.restock) return 'restock';
  const next = nextStoreLevel(s);
  if (next && s.debt === 0 && s.money >= next.cost) return 'grow';
  return 'open';
}

/** Зал: покупатель ждёт у кассы хозяина или опустела полка, а товар на складе есть. */
export function hallNudge(ctx: { waiting: boolean; emptyShelf: boolean }): HallNudge | null {
  if (ctx.waiting) return 'serve';
  if (ctx.emptyShelf) return 'shelf';
  return null;
}

/** Можно ли подсказать сейчас: ранние дни, игрок застыл, не та же подсказка дважды, не чаще и не больше лимита. */
export function canNudge(memo: NudgeMemo, day: number, kind: NudgeKind, now: number, idleMs: number): boolean {
  if (day > NUDGE_LAST_DAY || idleMs < NUDGE_IDLE_MS) return false;
  if (memo.day !== day) return true;
  return !memo.shown.includes(kind) && memo.shown.length < NUDGE_PER_DAY && now - memo.last >= NUDGE_GAP_MS;
}

export function noteNudge(memo: NudgeMemo, day: number, kind: NudgeKind, now: number): NudgeMemo {
  const shown = memo.day === day ? memo.shown : [];
  return { day, shown: [...shown, kind], last: now };
}

// ---------- «Завтра:» в итогах дня ----------

export interface Teaser {
  key: TextKey;
  params: Params;
}

/** Цель почти достигнута — с этой доли полоски зовём «завтра дожмёшь». */
export const TEASER_NEAR = 0.75;

/**
 * Одна строка на завтра — чтобы хотелось вернуться. s — уже утро следующего дня (после ночи):
 * глава готова к награде, цель почти взята, сезонная неделя, ярмарка, сезон, праздник, новая вкладка — иначе погода.
 */
export function tomorrowTeaser(s: StoreState): Teaser {
  const day = s.day;
  // После первого дня новичка — обещание: утром позвонит бабушка с гостинцем, и закупка — своя.
  if (quietDays(s) && day === 2) return { key: 'teaser.first', params: {} };
  const chapter = CHAPTERS[s.story.chapter];
  if (chapter && s.story.introSeen && chapter.done(s)) return { key: 'teaser.chapter', params: { title: chapter.titleKey } };
  // Хроники района: завтра — новый шаг истории постоянных (arcs.ts).
  const arc = arcTeaser(s);
  if (arc) return { key: 'teaser.arc', params: { icon: arc.icon, name: `arc.${arc.id}.name` } };
  const goal = mainGoal(s);
  // Отсчёт до «Гиганта» и до реванша - не цель, которую можно «дожать» (полоска растёт сама).
  const countdown = goal?.key === 'goal.giantBuild' || goal?.key === 'goal.giantRematch';
  if (goal && goal.id !== 'weekly' && !countdown && goal.progress >= TEASER_NEAR && goal.progress < 1) return { key: 'teaser.goal', params: { goal: goal.key, ...goal.params } };
  if (goal?.id === 'level' && goal.progress >= 1) return { key: 'teaser.levelReady', params: { name: goal.params.name } };
  const weekly = (s.weekly?.challenges ?? []).find((c) => !c.done && c.progress / Math.max(1, c.target) >= 0.8);
  if (weekly) return { key: 'teaser.weekly', params: {} };
  // Завтра начинается сезонная неделя (weeks.ts).
  const week = weekFor(day);
  if (week?.n === 1) return { key: 'teaser.week', params: { icon: WEEKS[week.id].icon, name: WEEKS[week.id].nameKey } };
  if (isFairDay(day)) return { key: 'teaser.fair', params: {} };
  const season = seasonFor(day);
  if (season && !seasonFor(day - 1)) return { key: 'teaser.season', params: { icon: season.icon, name: season.nameKey } };
  const holiday = holidayFor(day);
  if (holiday && holiday !== holidayFor(day - 1)) return { key: `teaser.holiday.${holiday}` as TextKey, params: {} };
  const tab = openTabs(s).opened[0];
  if (tab) return { key: 'teaser.tab', params: { tab: `tab.${tab}` } };
  const weather = weatherFor(day);
  return { key: weather === 'clear' ? 'teaser.clear' : 'teaser.weather', params: { icon: WEATHER_EFFECTS[weather].icon, name: `weather.name.${weather}` } };
}

// ---------- Мечта на 2-е утро (28.11) ----------
// Здесь, а не в firstday.ts: нужен план «Закупить нужное» (restock.ts), а он через day.ts сам тянет firstday.ts.

/** Куда бабушка ведёт к мечте: buy - к кнопке самой полки во «Зале», stock - положить в новую полку товар. */
export type DreamLead = 'buy' | 'stock';

/**
 * Мечта сегодня поставлена и пуста (firstday.ts dreamEmpty), а «Закупить нужное» её товар правда купит: хватает
 * денег и места. Склад после утренней закупки забит - не купит (покупка идёт через склад), и звать незачем.
 */
export function dreamStockable(s: StoreState): boolean {
  const kind = s.onb?.dream?.kind;
  return Boolean(kind) && dreamEmpty(s) && restockPlan(s, priceFor(s), guestsToday(s)).lines.some((l) => PRODUCTS[l.pid].category === kind);
}

/**
 * На мечту хватит и после «Закупить нужное». Во 2-е утро бабушка ведёт к мечте уже после закупки (план пуст), а в 3-е
 * закупки до мечты ещё не было: без этой проверки мечта съедала деньги на товар для тех полок, что уже стоят
 * (утро 3-го дня с 400-600 монетами: после мечты закупка брала молоко и 1 хлеб вместо хлеба и картошки, 28.11).
 */
function dreamAfterRestock(s: StoreState): boolean {
  const kind = dreamShelf(s);
  return kind !== null && s.money - restockPlan(s, priceFor(s), guestsToday(s)).total >= SHELF_KINDS[kind].price;
}

/**
 * Бабушка ведёт к мечте во 2-е и 3-е утро, пока идёт её обучение, - после «Закупить нужное» (шаг «Открыть»
 * во 2-е утро, «Зал» - в 3-е). buy - на мечту хватает и после закупки и вкладка «Зал» открыта: стрелка на вкладку,
 * потом на кнопку полки; stock - мечту поставили сегодня, она пустая, а закупка её наполнит: стрелка на «Закупить
 * нужное». null - как раньше: денег не хватает, обучение пропущено, кончилось или идёт повтором из профиля, мечта уже стоит.
 */
export function dreamLead(s: StoreState): DreamLead | null {
  const step = s.tut?.replay ? null : tutStep(s);
  if (!quietDays(s) || s.day < 2 || (step !== 'open' && step !== 'hall')) return null;
  if (s.onb?.dream) return dreamStockable(s) ? 'stock' : null;
  return !onbDone(s, 'dream') && tabOpen(s, 'hall') && dreamAfterRestock(s) ? 'buy' : null;
}

/**
 * Итоги 1-го дня новичка: на мечту хватит и после утренней «Закупить нужное» - строка «утром поставишь свою
 * мечту» (утром бабушка к ней и ведёт, dreamLead выше). s - уже утро 2-го дня (после ночи).
 */
export function dreamTeaser(s: StoreState): Teaser | null {
  if (!quietDays(s) || s.day !== 2 || !dreamAfterRestock(s)) return null;
  return { key: 'teaser.dream', params: { name: SHELF_KINDS[dreamShelf(s)!].nameKey } };
}

/** Параметры, которые сами — ключи текста (название помещения, главы, погоды), переводятся при показе. */
export const TEXT_PARAMS = ['name', 'title', 'goal', 'tab'] as const;

/**
 * Текст цели или «Завтра:» через переводчик tr: сначала простые ключи (помещение, глава, вкладка),
 * потом вложенная цель — уже с переведёнными (иначе в строке осталось бы «store.l3»).
 */
export function formatText(key: TextKey, params: Params, tr: (key: TextKey, params: Params) => string): string {
  const out: Params = { ...params };
  for (const name of TEXT_PARAMS) {
    const v = params[name];
    if (name !== 'goal' && typeof v === 'string') out[name] = tr(v as TextKey, params);
  }
  if (typeof params.goal === 'string') out.goal = tr(params.goal as TextKey, out);
  return tr(key, out);
}

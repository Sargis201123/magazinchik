// Начало игры новичка (docs/PLAN.md «Дальше» п. 1, А–Е): первый день — гарантированный успех, первые
// три дня — тишина без технических окон и с одной подсказкой за раз, первая цель — мечта, а не долг,
// зал первой недели без лишнего шума, а первая сессия кончается подарком от бабушки.
// Здесь — только правила (кто, когда и сколько); как это выглядит — StoreScene.ts, ui/hud.ts, ui/morning.ts.
// Всё — только для нового начала (onboarding === 'play'): старые сохранения и прежнее начало идут как раньше.

import type { TextKey } from '../i18n/ru';
import { buyShelf, newGame, nextStoreLevel, shelfCapacity, onShelves, PRODUCT_IDS, PRODUCTS, sellableProducts, SHELF_KINDS, shelveAll, warehouseCapacity, warehouseCount, warehouseOf, type Category, type ProductId, type StoreState } from './economy';
import { decorItem, type DecorId } from './decor';
import { dreamShelf, markOnb, onbDone, playDayOne, startCohort } from './onboarding';
import type { Goal } from './nudge';

/** Сколько первых дней тихие: без технических окон, цель — мечта, о долге — только тёплой историей. */
export const QUIET_DAYS = 3;
/** Сколько дней зал без шума: закрытые пристройки без надписей, «Сдаётся» и «+» — когда дорастёшь. */
export const CLEAN_DAYS = 7;

/** Новичок нового начала. */
const newbie = (s: StoreState): boolean => s.onboarding === 'play';

/** Тихие первые дни новичка (Б, В). */
export const quietDays = (s: StoreState): boolean => newbie(s) && s.day <= QUIET_DAYS;

/** Зал первой недели без шума (Д): только в киоске — дальше пристройки уже нужны. */
export const cleanHall = (s: StoreState): boolean => newbie(s) && s.day <= CLEAN_DAYS && s.level === 0;

/**
 * Бабушка весь первый день за прилавком (Г): стоит у кассы, иногда пробивает сама, раскладывает товар.
 * Сохранение, где она уже уехала (прежняя версия игры), — без неё.
 */
export const grannyStays = (s: StoreState): boolean => playDayOne(s) && !onbDone(s, 'bye');

/**
 * Бабушка сама раскладывает опустевшую полку (А). В первый раз — сразу, показывает, как это делается
 * (demoed — уже показала); дальше обучение подсвечивает полку, а бабушка ждёт GRANNY_LATE_MS: не
 * нажал — разложит сама. Покупатель в первый день не уходит из-за полки, долго стоящей пустой.
 */
export const grannyStocksNow = (s: StoreState, emptyMs: number, demoed: boolean): boolean => grannyStays(s) && (!demoed || emptyMs >= GRANNY_LATE_MS);
export const GRANNY_LATE_MS = 9000;

/**
 * Через сколько мс ожидания у кассы хозяина бабушка пробивает покупателя сама: хозяин стоит у кассы —
 * дольше (пусть игрок успеет сам), ушёл по делам — скорее. До первой продажи — никогда: её делает игрок.
 */
export const GRANNY_SERVE_MS = 7000;
export const GRANNY_SERVE_BUSY_MS = 2500;
/** Бабушка пробивает медленнее хозяина. */
export const GRANNY_SCAN_SLOW = 1.7;

export function grannyServesAfter(s: StoreState, ownerBusy: boolean): number | null {
  if (!grannyStays(s) || !onbDone(s, 'sale')) return null;
  return ownerBusy ? GRANNY_SERVE_BUSY_MS : GRANNY_SERVE_MS;
}

/** Бабушка хвалит: на серии покупок подряд (комбо) и на счёте покупок, пробитых самим новичком. */
export const PRAISE_COMBOS = [3, 6, 10] as const;
export const PRAISE_OWN = [4, 8, 14] as const;
export const praiseAt = (s: StoreState, combo: number, own: number): boolean =>
  grannyStays(s) && ((PRAISE_COMBOS as readonly number[]).includes(combo) || (PRAISE_OWN as readonly number[]).includes(own));

/**
 * Первый день новичка: покупатель, не нашедший товар (кончился совсем), не считается ушедшим без
 * покупки — «всё раскупили» в первый день не провал. Очередь в этот день держит бабушка.
 */
export const gentleDay = (s: StoreState): boolean => playDayOne(s);

/** Сколько штук товара всего (склад и полки). */
const stockTotal = (s: StoreState, id: ProductId): number => (s.warehouse[id]?.length ?? 0) + onShelves(s, id);

/**
 * Подвоз - только если не хватает хотя бы такой доли стартового запаса. Посреди дня игра сохраняется по событиям,
 * чаще всего - на первой продаже: вернулся - не хватает штуки-другой. Без порога единственный подвоз уходил на 1 штуку
 * (живой прогон 28.11), а когда товар потом кончался по-настоящему, второго уже не было.
 */
const REFILL_MIN_SHARE = 0.25;

/**
 * Новичок закрыл игру посреди первого дня (28.11: из 6 ушедших в 1-й день не вернулся никто): при входе день
 * начинается заново, а склад и полки - как в сохранении, часто уже пустые («0/20»), а закупки в первый день нет -
 * через минуту «Нет товара». Бабушка «подвезла товар»: каждого товара - до стартового запаса новой игры (только
 * если сейчас меньше), бесплатно, сколько влезет на склад, и сразу на полки. Один раз за игру (шаг refill):
 * выйти и зайти ещё раз за товаром нельзя. День ещё не начинался (новая игра) или товара и так почти столько же,
 * сколько в начале (не хватает меньше REFILL_MIN_SHARE), - null, и подвоз остаётся на потом.
 */
export function dayOneRefill(s: StoreState): { state: StoreState; units: number } | null {
  if (!playDayOne(s) || onbDone(s, 'refill') || !(onbDone(s, 'open') || onbDone(s, 'ribbon'))) return null;
  const start = startCohort(newGame(), 'play');
  const startUnits = PRODUCT_IDS.reduce((sum, id) => sum + stockTotal(start, id), 0);
  const missing = PRODUCT_IDS.reduce((sum, id) => sum + Math.max(0, stockTotal(start, id) - stockTotal(s, id)), 0);
  if (missing < startUnits * REFILL_MIN_SHARE) return null;
  let next = shelveAll(s);
  let units = 0;
  // Склад маленький: что не влезло - на полки, и ещё раз.
  for (let pass = 0; pass < 3; pass++) {
    let added = 0;
    for (const id of PRODUCT_IDS) {
      const need = Math.min(stockTotal(start, id) - stockTotal(next, id), warehouseCapacity(next) - warehouseCount(next));
      if (need <= 0) continue;
      next = { ...next, warehouse: { ...next.warehouse, [id]: [...(next.warehouse[id] ?? []), ...Array.from({ length: need }, () => ({ age: 0 }))] } };
      added += need;
    }
    if (!added) break;
    units += added;
    next = shelveAll(next);
  }
  return units ? { state: markOnb(next, 'refill'), units } : null;
}

/**
 * Рейтинг тихих дней не падает (может расти): before — утром, after — после ночи, s — ещё до ночи (день — тот,
 * что кончился). Первый день — праздник с бабушкой (А); во 2-й и 3-й новичок впервые сам и за кассой, и у полок,
 * пусть учится без штрафа (07.11: кто во 2-й день жал только кассу, получал «10 ушли» и минус рейтинга).
 */
export const quietRating = (s: StoreState, before: number, after: number): number => (quietDays(s) ? Math.max(before, after) : after);

/**
 * Вечер 2-го и 3-го дня новичка: за ушедших без покупки бабушка не ругает, а подсказывает, что делать
 * (первый вечер — её прощание, с 4-го — обычные оценки дня). s — ещё до ночи.
 */
export const learningEvening = (s: StoreState): boolean => quietDays(s) && !playDayOne(s);

/**
 * Покупатель у полки, где товар кончился, а на складе он есть, говорит «сейчас поднесут» и ждёт.
 * В первый день — пока бабушка в зале (она и разложит); во 2-й и 3-й — новичку: подсветка обучения
 * и строчка снизу показывают полку, и он успевает нажать её сам.
 */
export const shelfWaits = (s: StoreState, grannyHere: boolean): boolean => (gentleDay(s) ? grannyHere : quietDays(s));

// ---------- Цель-мечта (В) ----------

// Полка-мечта считается в onboarding.ts: по ней же «Зал» открывается на день раньше, когда на неё уже хватает.
export { dreamShelf };

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/**
 * Первая цель новичка — мечта: накопить на новую полку (потом — на первое расширение), с полоской.
 * null — не тихие дни, у HUD обычная цель (глава сюжета).
 */
export function dreamGoal(s: StoreState): Goal | null {
  if (!quietDays(s)) return null;
  const kind = dreamShelf(s);
  if (kind) {
    const cost = SHELF_KINDS[kind].price;
    return {
      id: 'dream',
      icon: '✨',
      // Хватает — полоска не стоит полной до вечера, а зовёт за покупкой.
      key: s.money >= cost ? 'goal.dream.shelfReady' : 'goal.dream.shelf',
      params: { name: SHELF_KINDS[kind].nameKey, n: Math.min(s.money, cost), cost },
      progress: clamp01(s.money / cost),
      next: s.money >= cost ? 'goal.next.dreamReady' : 'goal.next.dream',
      // Полная полоска ничего не говорит, а призыв «купи утром» с ней не влезал в 390 px (28.11).
      call: s.money >= cost,
    };
  }
  const next = nextStoreLevel(s);
  if (!next) return null;
  return {
    id: 'dream',
    icon: '✨',
    key: 'goal.dream.level',
    params: { name: next.nameKey, n: Math.min(s.money, next.cost), cost: next.cost },
    progress: clamp01(s.money / next.cost),
    next: 'goal.next.dreamGrow',
  };
}

// ---------- Мечта сбылась: 2-е и 3-е утро (28.11) ----------

/**
 * Новичок покупает полку kind - и это его мечта: та, что сейчас стоит целью на экране (тихие дни), и она
 * ещё не сбывалась. После тихих дней цель на экране - глава, и покупка полки праздником уже не встречается.
 */
export const isDreamBuy = (s: StoreState, kind: Category): boolean => quietDays(s) && !onbDone(s, 'dream') && dreamShelf(s) === kind;

/**
 * Купить полку. Мечта новичка - ещё и шаг 'dream' с днём и видом полки (dream: true - праздник «Мечта сбылась!»
 * и событие onb_dream). null - купить нельзя: нет места, денег или отдел закрыт.
 */
export function buyShelfDream(s: StoreState, kind: Category): { state: StoreState; dream: boolean } | null {
  const bought = buyShelf(s, kind);
  if (!bought) return null;
  if (!isDreamBuy(s, kind)) return { state: bought, dream: false };
  const marked = markOnb(bought, 'dream');
  return { state: { ...marked, onb: { ...marked.onb, done: marked.onb?.done ?? [], dream: { day: s.day, kind } } }, dream: true };
}

/** Мечта сбылась сегодня: бабушка радуется ей, а не просто зовёт открывать (ui/morning.ts). */
export const dreamToday = (s: StoreState): boolean => s.onb?.dream?.day === s.day;

/**
 * Мечта сбылась сегодня, а стоит пустая: её товара нет ни на полках, ни на складе. Бабушка зовёт наполнить её
 * («Закупить нужное», nudge.ts dreamLead) или, если закупка не может (склад забит, денег нет), - «завтрашней закупкой».
 */
export function dreamEmpty(s: StoreState): boolean {
  const dream = s.onb?.dream;
  if (!dream || dream.day !== s.day) return false;
  const goods = sellableProducts(s).filter((id) => PRODUCTS[id].category === dream.kind);
  return goods.length > 0 && goods.every((id) => onShelves(s, id) + warehouseOf(s, id) === 0);
}

/** Сколько штук бабушка кладёт на новоселье в пустую мечту. */
export const DREAM_GIFT = 4;

/**
 * Мечта сбылась, а сегодняшняя закупка её не наполнит (склад забит утренней закупкой, nudge.ts dreamStockable):
 * бабушка на новоселье кладёт немного товара прямо на новую полку, чтобы мечта не стояла пустой весь день.
 * Один раз: отметка gift в onb.dream.
 */
export function dreamGift(s: StoreState): StoreState {
  const dream = s.onb?.dream;
  if (!dream || dream.gift || !dreamEmpty(s)) return s;
  const pid = sellableProducts(s).find((id) => PRODUCTS[id].category === dream.kind);
  const index = s.shelves.findIndex((sh) => sh.kind === dream.kind && Object.values(sh.items).every((u) => !u?.length));
  if (!pid || index < 0) return s;
  const n = Math.min(DREAM_GIFT, shelfCapacity(s.shelves[index]));
  const shelves = s.shelves.map((sh, i) => (i === index ? { ...sh, items: { ...sh.items, [pid]: Array.from({ length: n }, () => ({ age: 0 })) } } : sh));
  return { ...s, shelves, onb: { ...s.onb!, dream: { ...dream, gift: n } } };
}

/** Бабушка сегодня положила товар в мечту (dreamGift). */
export const dreamGifted = (s: StoreState): boolean => dreamToday(s) && Boolean(s.onb?.dream?.gift);

/** Тёплая версия реплики о долге во втором утре (бабушкина семейная история, без давления). */
export const WARM_LINES: Partial<Record<TextKey, TextKey>> = {
  'story.ch1.intro2': 'story.ch1.intro2warm',
  'story.ch1.goal': 'story.ch1.goalWarm',
};
export const warmKey = (s: StoreState, key: TextKey): TextKey => (newbie(s) && s.day <= CLEAN_DAYS ? (WARM_LINES[key] ?? key) : key);

// ---------- Подарок после первого дня (Е) ----------

/** Бабушкин подарок за первый день: ваза с цветами на прилавок (вещь оформления, без бонусов к экономике). */
export const FIRST_GIFT: DecorId = 'counter_vase';

/**
 * Подарок за первый день: в оформление и сразу на прилавок (если там ничего нет). state — уже после ночи
 * первого дня; null — не новичок, уже подарено или вещь уже есть.
 */
export function firstDayGift(s: StoreState): StoreState | null {
  if (!newbie(s) || s.day !== 2 || onbDone(s, 'gift')) return null;
  const item = decorItem(FIRST_GIFT);
  const owned = s.decor.owned.includes(FIRST_GIFT);
  const decor = {
    ...s.decor,
    owned: owned ? s.decor.owned : [...s.decor.owned, FIRST_GIFT],
    active: s.decor.active[item.kind] ? s.decor.active : { ...s.decor.active, [item.kind]: FIRST_GIFT },
  };
  return { ...s, decor, onb: { ...s.onb, done: [...(s.onb?.done ?? []), 'gift'] } };
}

// ---------- Бабушкина шкатулка: загадка первых вечеров ----------

/** Со второго утра за прилавком стоит запертая шкатулка с запиской «не открывать до дня 4». */
export const BOX_FROM_DAY = 2;
export const BOX_OPENS_DAY = 4;
/** Что внутри, кроме старого ключа с биркой «у моста» (зацепка к Заречью): монеты «на первые полки». */
export const BOX_COINS = 150;

/** Шкатулка в зале: заперта, ждёт касания или её уже нет (не новичок, рано, открыта). */
export function grannyBox(s: StoreState): 'locked' | 'ready' | null {
  if (!newbie(s) || onbDone(s, 'box') || s.day < BOX_FROM_DAY) return null;
  return s.day >= BOX_OPENS_DAY ? 'ready' : 'locked';
}

/** Открыть шкатулку: монеты в кассу, шаг пройден. Не пора — состояние как было. */
export function openGrannyBox(s: StoreState): StoreState {
  if (grannyBox(s) !== 'ready') return s;
  return markOnb({ ...s, money: s.money + BOX_COINS }, 'box');
}

// ---------- Первая монета в рамке ----------

/** Первая выручка новичка — в рамку на стену (один раз, только в новом начале). */
export function frameFirstCoin(s: StoreState, total: number): StoreState {
  if (!newbie(s) || s.onb?.firstCoin) return s;
  return { ...s, onb: { ...s.onb, done: s.onb?.done ?? [], firstCoin: Math.max(1, Math.round(total)) } };
}

/** Сколько было в первой выручке; нет рамки — undefined. */
export const firstCoin = (s: StoreState): number | undefined => s.onb?.firstCoin;

// ---------- Первый постоянный и гость дня ----------

/** Первый постоянный новичка: Пётр Ильич (хлеб каждое утро). */
export const FIRST_REGULAR = 'petr' as const;

/**
 * Когда (доля дня) заходит первый постоянный и что говорит: в 1-й день — знакомится («оставь батон на
 * завтра»), во 2-й — с утра, как обещал, и зовёт магазин по имени. Дальше — как все постоянные.
 */
export function firstRegularVisit(s: StoreState): { at: number; line: 'meet' | 'back' } | null {
  if (!newbie(s)) return null;
  if (s.day === 1) return { at: 0.45, line: 'meet' };
  if (s.day === 2) return { at: 0.12, line: 'back' };
  return null;
}

/** Первые дни новичка в каждый день гарантированно заходит один редкий гость — «гость дня» (альбом). */
export const GUEST_OF_DAY_DAYS = 3;
export const GUEST_OF_DAY_AT = 0.6;
export const guestOfDay = (s: StoreState): boolean => newbie(s) && s.day <= GUEST_OF_DAY_DAYS;

/** Первые тихие дни новичка (09.11, решение автора): воров нет — первые впечатления без «Украли!». */
export const noThieves = (s: StoreState): boolean => quietDays(s);

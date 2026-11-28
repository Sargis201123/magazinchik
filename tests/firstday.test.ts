import { afterEach, describe, expect, it, vi } from 'vitest';
import { newGame, onShelves, SHELF_KINDS, STORE_LEVELS, warehouseCapacity, warehouseCount, type ProductId, type StoreState } from '../src/game/economy';
import { markOnb, onbDone, startCohort } from '../src/game/onboarding';
import {
  cleanHall,
  dayOneRefill,
  dreamGoal,
  dreamShelf,
  FIRST_GIFT,
  firstDayGift,
  quietRating,
  GRANNY_LATE_MS,
  GRANNY_SERVE_BUSY_MS,
  GRANNY_SERVE_MS,
  grannyServesAfter,
  grannyStays,
  grannyStocksNow,
  praiseAt,
  QUIET_DAYS,
  quietDays,
  warmKey,
} from '../src/game/firstday';
import { mainGoal } from '../src/game/nudge';
import { ru } from '../src/i18n/ru';
import { en } from '../src/i18n/en';

const fresh = (patch: Partial<StoreState> = {}): StoreState => ({ ...startCohort(newGame(), 'play'), ...patch });
const old = (patch: Partial<StoreState> = {}): StoreState => ({ ...newGame(), tourDone: true, ...patch });

describe('начало игры: только новичку нового начала', () => {
  it('тихие дни, чистый зал и бабушка — у новичка; у старых сохранений и прежнего начала — нет', () => {
    expect(quietDays(fresh())).toBe(true);
    expect(quietDays(fresh({ day: QUIET_DAYS }))).toBe(true);
    expect(quietDays(fresh({ day: QUIET_DAYS + 1 }))).toBe(false);
    expect(cleanHall(fresh({ day: 7 }))).toBe(true);
    expect(cleanHall(fresh({ day: 8 }))).toBe(false);
    // Магазин уже подрос — пристройки и «Сдаётся» нужны.
    expect(cleanHall(fresh({ level: 1 }))).toBe(false);
    for (const s of [old(), startCohort(newGame(), 'tour')]) {
      expect(quietDays(s)).toBe(false);
      expect(cleanHall(s)).toBe(false);
      expect(grannyStays(s)).toBe(false);
      expect(dreamGoal(s)).toBeNull();
      expect(quietRating(s, 3, 2.6)).toBe(2.6);
    }
  });

  it('бабушка за прилавком весь первый день, если ещё не уехала (сохранение прежней версии)', () => {
    expect(grannyStays(fresh())).toBe(true);
    expect(grannyStays(fresh({ day: 2 }))).toBe(false);
    expect(grannyStays(markOnb(fresh(), 'bye'))).toBe(false);
  });

  it('полку в первый раз бабушка раскладывает сразу, потом — если новичок не нажал её сам', () => {
    const s = fresh();
    expect(grannyStocksNow(s, 0, false)).toBe(true);
    expect(grannyStocksNow(s, 0, true)).toBe(false);
    expect(grannyStocksNow(s, GRANNY_LATE_MS, true)).toBe(true);
    expect(grannyStocksNow(fresh({ day: 2 }), GRANNY_LATE_MS, false)).toBe(false);
  });

  it('пробивать за новичка бабушка начинает только после его первой продажи', () => {
    expect(grannyServesAfter(fresh(), false)).toBeNull();
    const sold = markOnb(fresh(), 'sale');
    expect(grannyServesAfter(sold, false)).toBe(GRANNY_SERVE_MS);
    expect(grannyServesAfter(sold, true)).toBe(GRANNY_SERVE_BUSY_MS);
    expect(GRANNY_SERVE_BUSY_MS).toBeLessThan(GRANNY_SERVE_MS);
  });

  it('хвалит на сериях и на счёте своих покупок', () => {
    expect(praiseAt(fresh(), 3, 0)).toBe(true);
    expect(praiseAt(fresh(), 2, 4)).toBe(true);
    expect(praiseAt(fresh(), 2, 5)).toBe(false);
    expect(praiseAt(fresh({ day: 2 }), 3, 4)).toBe(false);
  });

  it('рейтинг тихих дней (1–3) не падает, но растёт; с 4-го — как у всех', () => {
    for (const day of [1, 2, QUIET_DAYS]) {
      expect(quietRating(fresh({ day }), 3, 2.7)).toBe(3);
      expect(quietRating(fresh({ day }), 3, 3.2)).toBe(3.2);
    }
    expect(quietRating(fresh({ day: QUIET_DAYS + 1 }), 3, 2.7)).toBe(2.7);
  });
});

describe('первая цель — мечта', () => {
  it('в первые дни — новая полка на свободное место, с полоской', () => {
    const s = fresh({ money: 150 });
    const kind = dreamShelf(s)!;
    expect(kind).toBe('dairy');
    const goal = mainGoal(s)!;
    expect(goal.id).toBe('dream');
    expect(goal.key).toBe('goal.dream.shelf');
    expect(goal.params).toMatchObject({ name: SHELF_KINDS[kind].nameKey, n: 150, cost: SHELF_KINDS[kind].price });
    expect(goal.progress).toBeCloseTo(150 / SHELF_KINDS[kind].price);
    expect(mainGoal(fresh({ money: 1000 }))!.next).toBe('goal.next.dreamReady');
  });

  it('места под полку нет — мечта о расширении; после тихих дней — снова глава (долг)', () => {
    const full = fresh();
    full.shelves = [...full.shelves, { kind: 'dairy', level: 0, items: {} }];
    const goal = mainGoal(full)!;
    expect(goal.key).toBe('goal.dream.level');
    expect(goal.params.cost).toBe(STORE_LEVELS[1].cost);
    expect(mainGoal(fresh({ day: QUIET_DAYS + 1 }))!.id).toBe('debt');
    expect(mainGoal(old())!.id).toBe('debt');
  });

  it('долг бабушки новичку — тёплой историей, остальным — как раньше', () => {
    expect(warmKey(fresh({ day: 2 }), 'story.ch1.intro2')).toBe('story.ch1.intro2warm');
    expect(warmKey(fresh({ day: 2 }), 'story.ch1.goal')).toBe('story.ch1.goalWarm');
    expect(warmKey(fresh({ day: 2 }), 'story.ch1.intro1')).toBe('story.ch1.intro1');
    expect(warmKey(old({ day: 2 }), 'story.ch1.intro2')).toBe('story.ch1.intro2');
  });
});

describe('подарок после первого дня', () => {
  it('ваза на прилавок — один раз, только новичку утром второго дня', () => {
    const s = fresh({ day: 2 });
    const gifted = firstDayGift(s)!;
    expect(gifted.decor.owned).toContain(FIRST_GIFT);
    expect(gifted.decor.active.counter).toBe(FIRST_GIFT);
    expect(firstDayGift(gifted)).toBeNull();
    expect(firstDayGift(fresh())).toBeNull();
    expect(firstDayGift(old({ day: 2 }))).toBeNull();
  });

  it('на прилавке уже что-то стоит — ваза только в оформление', () => {
    const s = fresh({ day: 2 });
    s.decor = { owned: ['counter_piggy'], active: { counter: 'counter_piggy' } };
    const gifted = firstDayGift(s)!;
    expect(gifted.decor.active.counter).toBe('counter_piggy');
    expect(gifted.decor.owned).toEqual(['counter_piggy', FIRST_GIFT]);
  });

  afterEach(() => delete (globalThis as Record<string, unknown>).localStorage);
  it('сохранение с подарком и новыми шагами загружается', async () => {
    vi.resetModules();
    const local: Record<string, string> = {};
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => local[k] ?? null, setItem: (k: string, v: string) => (local[k] = v), removeItem: (k: string) => delete local[k] } });
    const { loadGame } = await import('../src/game/save');
    const s = markOnb(firstDayGift(fresh({ day: 2 }))!, 'stock');
    local['magazinchik.save'] = JSON.stringify({ version: 11, state: s });
    const loaded = loadGame();
    expect(loaded?.onb?.done).toEqual(expect.arrayContaining(['gift', 'stock']));
    expect(loaded?.decor.active.counter).toBe(FIRST_GIFT);
  });
});

describe('закрыл игру посреди первого дня - бабушка подвезла товар', () => {
  const stockOf = (s: StoreState, id: ProductId): number => (s.warehouse[id]?.length ?? 0) + onShelves(s, id);
  const start = fresh();
  // Распродал почти всё и вышел: день начнётся заново, а склад и полки - как в сохранении.
  const sold = (patch: Partial<StoreState> = {}): StoreState =>
    markOnb(
      markOnb(
        fresh({
          money: 900,
          warehouse: {},
          shelves: start.shelves.map((sh) => (sh.kind === 'produce' ? { ...sh, items: { potatoes: [{ age: 0 }, { age: 0 }] } } : { ...sh, items: {} })),
          ...patch,
        }),
        'open',
      ),
      'sale',
    );

  it('склад и полки - до стартового запаса новой игры, один раз', () => {
    const r = dayOneRefill(sold())!;
    expect(r).not.toBeNull();
    for (const id of ['bread', 'apples', 'potatoes'] as const) expect(stockOf(r.state, id)).toBe(stockOf(start, id));
    expect(r.units).toBe(stockOf(start, 'bread') + stockOf(start, 'apples') + stockOf(start, 'potatoes') - 2);
    // Не за деньги и в пределах склада; товар сразу на полках.
    expect(r.state.money).toBe(900);
    expect(warehouseCount(r.state)).toBeLessThanOrEqual(warehouseCapacity(r.state));
    expect(r.state.shelves.find((sh) => sh.kind === 'bakery')!.items.bread?.length).toBeGreaterThan(0);
    // Вышел и зашёл ещё раз - второй раз не подвозит.
    expect(onbDone(r.state, 'refill')).toBe(true);
    expect(dayOneRefill(r.state)).toBeNull();
    const again = { ...r.state, warehouse: {}, shelves: sold().shelves };
    expect(dayOneRefill(again)).toBeNull();
  });

  it('только меньше стартового: лишнего не убирает, полного не трогает', () => {
    const r = dayOneRefill(sold({ warehouse: { potatoes: Array.from({ length: 15 }, () => ({ age: 0 })) } }))!;
    expect(stockOf(r.state, 'potatoes')).toBe(17);
    expect(stockOf(r.state, 'bread')).toBe(stockOf(start, 'bread'));
    // Товара и так как в начале (вышел сразу после ленточки) - ничего, и отметки нет: подвоз ещё впереди.
    const full = markOnb(fresh(), 'ribbon');
    expect(dayOneRefill(full)).toBeNull();
    expect(onbDone(full, 'refill')).toBe(false);
  });

  it('не хватает штуки-другой (сохранение с первой продажи) - подвоз не тратится, остаётся на потом', () => {
    // Продал 2 картошки и вышел: сохранение с первой продажи, товара почти как в начале.
    const potatoes = stockOf(start, 'potatoes');
    const almost = markOnb(markOnb(fresh({ warehouse: { ...start.warehouse, potatoes: (start.warehouse.potatoes ?? []).slice(2) } }), 'open'), 'sale');
    expect(stockOf(almost, 'potatoes')).toBe(potatoes - 2);
    expect(dayOneRefill(almost)).toBeNull();
    expect(onbDone(almost, 'refill')).toBe(false);
    // Потом товар кончился по-настоящему - подвоз есть.
    expect(dayOneRefill(sold())).not.toBeNull();
  });

  it('только первый день начавшейся игры нового начала', () => {
    // День ещё не начинался (новая игра, до ленточки) - это не «заново».
    expect(dayOneRefill(fresh({ warehouse: {} }))).toBeNull();
    expect(dayOneRefill(sold({ day: 2 }))).toBeNull();
    expect(dayOneRefill(markOnb({ ...old(), warehouse: {}, onboarding: 'tour' }, 'open'))).toBeNull();
    expect(dayOneRefill({ ...old(), warehouse: {} })).toBeNull();
  });
});

describe('тексты начала игры', () => {
  it('есть на обоих языках, без «продавца» в подсказках новичку', () => {
    const keys = Object.keys(ru).filter((k) => k.startsWith('first.') || k.startsWith('goal.dream') || k.startsWith('goal.next.dream') || k === 'teaser.first' || k.endsWith('Warm') || k.endsWith('warm'));
    expect(keys.length).toBeGreaterThan(15);
    for (const k of keys) expect(en[k as keyof typeof en]).toBeTruthy();
    for (const k of ['hint.restock', 'hint.bin', 'hint.clean', 'hint.recall', 'tut.restock'] as const) expect(ru[k]).not.toMatch(/продав/);
  });
});

import { BOX_COINS, BOX_FROM_DAY, BOX_OPENS_DAY, firstCoin, frameFirstCoin, grannyBox, openGrannyBox } from '../src/game/firstday';

describe('Бабушкина шкатулка и первая монета в рамке', () => {
  it('шкатулка: со второго дня заперта, с четвёртого открывается один раз', () => {
    expect(grannyBox(fresh({ day: 1 }))).toBeNull();
    expect(grannyBox(fresh({ day: BOX_FROM_DAY }))).toBe('locked');
    // Заперта — открыть нельзя, денег не прибавилось.
    const locked = fresh({ day: BOX_FROM_DAY, money: 100 });
    expect(openGrannyBox(locked)).toBe(locked);
    const ready = fresh({ day: BOX_OPENS_DAY, money: 100 });
    expect(grannyBox(ready)).toBe('ready');
    const opened = openGrannyBox(ready);
    expect(opened.money).toBe(100 + BOX_COINS);
    expect(grannyBox(opened)).toBeNull();
    // Второй раз не открывается.
    expect(openGrannyBox(opened).money).toBe(opened.money);
    // Старое сохранение и прежнее начало — без шкатулки.
    expect(grannyBox(old({ day: BOX_OPENS_DAY }))).toBeNull();
  });

  it('первая выручка — в рамку один раз и только в новом начале', () => {
    const s = frameFirstCoin(fresh(), 37);
    expect(firstCoin(s)).toBe(37);
    expect(firstCoin(frameFirstCoin(s, 90))).toBe(37);
    expect(firstCoin(frameFirstCoin(old(), 37))).toBeUndefined();
  });
});

import { firstRegularVisit, guestOfDay, GUEST_OF_DAY_DAYS } from '../src/game/firstday';

describe('Первый постоянный и гость дня', () => {
  it('Пётр Ильич: в 1-й день знакомится, во 2-й возвращается с утра, дальше — как все', () => {
    expect(firstRegularVisit(fresh({ day: 1 }))?.line).toBe('meet');
    const back = firstRegularVisit(fresh({ day: 2 }));
    expect(back?.line).toBe('back');
    expect(back!.at).toBeLessThan(firstRegularVisit(fresh({ day: 1 }))!.at);
    expect(firstRegularVisit(fresh({ day: 3 }))).toBeNull();
    expect(firstRegularVisit(old({ day: 1 }))).toBeNull();
  });

  it('гость дня — только первые дни нового начала', () => {
    expect(guestOfDay(fresh({ day: 1 }))).toBe(true);
    expect(guestOfDay(fresh({ day: GUEST_OF_DAY_DAYS }))).toBe(true);
    expect(guestOfDay(fresh({ day: GUEST_OF_DAY_DAYS + 1 }))).toBe(false);
    expect(guestOfDay(old({ day: 1 }))).toBe(false);
  });
});

import { noThieves } from '../src/game/firstday';

describe('Воров в первые дни новичка нет', () => {
  it('дни 1–3 нового начала — без воров, дальше и в прежнем начале — как обычно', () => {
    expect(noThieves(fresh({ day: 1 }))).toBe(true);
    expect(noThieves(fresh({ day: 3 }))).toBe(true);
    expect(noThieves(fresh({ day: 4 }))).toBe(false);
    expect(noThieves(old({ day: 1 }))).toBe(false);
  });
});

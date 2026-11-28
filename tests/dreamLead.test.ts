// Мечта на 2-е утро (28.11): бабушка ведёт к кнопке мечты, после покупки - праздник, в итогах 1-го дня -
// «утром поставишь свою мечту», цель-мечта с призывом без полоски. Старые сохранения и прочие игроки - как раньше.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newGame, SHELF_KINDS, shelfCapacity, warehouseCapacity, type StoreState } from '../src/game/economy';
import { openTabs, startCohort } from '../src/game/onboarding';
import { buyShelfDream, DREAM_GIFT, dreamEmpty, dreamGift, dreamGifted, dreamGoal, dreamToday, isDreamBuy, QUIET_DAYS } from '../src/game/firstday';
import { dreamLead, dreamStockable, dreamTeaser, formatText } from '../src/game/nudge';
import { restockPlan } from '../src/game/restock';
import { priceFor } from '../src/game/suppliers';
import { guestsToday } from '../src/game/day';
import { tutPass, tutReplay, tutSkip } from '../src/game/tutorial';
import { ru, type TextKey } from '../src/i18n/ru';
import { en } from '../src/i18n/en';

const PRICE = SHELF_KINDS.dairy.price;
/** Утро новичка: день n, деньги, шаг обучения; вкладки утра - какие открылись бы сами. */
const morning = (n: number, money: number, step: NonNullable<StoreState['tut']>['step'] = 'open'): StoreState =>
  openTabs({ ...startCohort(newGame(), 'play'), day: n, money, tut: { step } }).state;
const old = (patch: Partial<StoreState> = {}): StoreState => ({ ...newGame(), tourDone: true, ...patch });

describe('покупка мечты', () => {
  it('новичок в тихие дни покупает полку-мечту: шаг dream, день и вид полки', () => {
    const s = morning(2, 1000);
    expect(isDreamBuy(s, 'dairy')).toBe(true);
    const r = buyShelfDream(s, 'dairy')!;
    expect(r.dream).toBe(true);
    expect(r.state.money).toBe(1000 - PRICE);
    expect(r.state.shelves.at(-1)?.kind).toBe('dairy');
    expect(r.state.onb?.done).toContain('dream');
    expect(r.state.onb?.dream).toEqual({ day: 2, kind: 'dairy' });
    expect(dreamToday(r.state)).toBe(true);
    expect(dreamToday({ ...r.state, day: 3 })).toBe(false);
    // Новая полка пустая - пока в неё не положили товар (и только в день покупки).
    expect(dreamEmpty(r.state)).toBe(true);
    expect(dreamEmpty({ ...r.state, warehouse: { ...r.state.warehouse, milk: [{ age: 0 }] } })).toBe(false);
    expect(dreamEmpty({ ...r.state, day: 3 })).toBe(false);
    expect(dreamEmpty(s)).toBe(false);
  });

  it('праздник один раз: продал мечту и купил снова - уже без праздника', () => {
    const first = buyShelfDream(morning(2, 5000), 'dairy')!.state;
    const sold = { ...first, shelves: first.shelves.filter((sh) => sh.kind !== 'dairy') };
    expect(isDreamBuy(sold, 'dairy')).toBe(false);
    expect(buyShelfDream(sold, 'dairy')!.dream).toBe(false);
  });

  it('не мечта: другая полка, после тихих дней, старое сохранение, прежнее начало', () => {
    const s = morning(2, 1000);
    // Второй хлебный стеллаж дешевле - но мечта не он.
    expect(buyShelfDream(s, 'bakery')!.dream).toBe(false);
    expect(isDreamBuy(s, 'meat')).toBe(false);
    expect(buyShelfDream({ ...s, day: QUIET_DAYS + 1 }, 'dairy')!.dream).toBe(false);
    expect(buyShelfDream(old({ money: 1000 }), 'dairy')!.dream).toBe(false);
    expect(buyShelfDream({ ...startCohort(newGame(), 'tour'), money: 1000 }, 'dairy')!.dream).toBe(false);
    // Купить нельзя - null, как buyShelf.
    expect(buyShelfDream(morning(2, PRICE - 1), 'dairy')).toBeNull();
  });
});

describe('бабушка ведёт к мечте', () => {
  it('2-е утро после закупки: хватает - к кнопке мечты, не хватает - как раньше', () => {
    expect(dreamLead(morning(2, 1000))).toBe('buy');
    expect(dreamLead(morning(2, PRICE - 1))).toBeNull();
    // До «Закупить нужное» - сначала закупка.
    expect(dreamLead(morning(2, 1000, 'reorder'))).toBeNull();
  });

  it('3-е утро, шаг «Зал»: тоже ведёт; с 4-го дня - нет', () => {
    expect(dreamLead(morning(3, 1000, 'hall'))).toBe('buy');
    expect(dreamLead(morning(QUIET_DAYS + 1, 1000, 'hall'))).toBeNull();
  });

  it('3-е утро до закупки: мечта не съедает деньги на товар - ведёт, только если хватит на то и другое', () => {
    // Полки к утру пустые: закупки ещё не было, «Закупить нужное» потратит своё.
    const base = morning(3, 0, 'hall');
    const s: StoreState = { ...base, shelves: base.shelves.map((sh) => ({ ...sh, items: {} })), warehouse: {} };
    const restock = restockPlan({ ...s, money: 5000 }, priceFor(s), guestsToday(s)).total;
    expect(restock).toBeGreaterThan(0);
    expect(dreamLead({ ...s, money: PRICE + restock - 40 })).toBeNull();
    expect(dreamLead({ ...s, money: PRICE + restock })).toBe('buy');
  });

  it('обучение пропущено, кончилось или идёт повтором из профиля - не ведёт', () => {
    const s = morning(2, 1000);
    expect(dreamLead(tutSkip(s))).toBeNull();
    expect(dreamLead({ ...s, tut: { step: 'done' } })).toBeNull();
    const replay = tutPass(tutReplay(s), 'reorder');
    expect(replay.tut?.step).toBe('open');
    expect(dreamLead(replay)).toBeNull();
    expect(dreamLead(old({ day: 2, money: 1000 }))).toBeNull();
  });

  it('«Зал» не открыт - вести некуда', () => {
    const s = morning(2, 1000);
    expect(dreamLead({ ...s, onb: { ...s.onb!, tabs: { buy: true } } })).toBeNull();
  });

  it('мечту поставили: пустую - наполнить («Закупить нужное»), с товаром или без денег - дальше как обычно', () => {
    const bought = buyShelfDream(morning(2, 1000), 'dairy')!.state;
    expect(dreamLead(bought)).toBe('stock');
    const milk: StoreState = { ...bought, warehouse: { ...bought.warehouse, milk: [{ age: 0 }] } };
    expect(dreamLead(milk)).toBeNull();
    expect(dreamLead({ ...bought, money: 0 })).toBeNull();
    // Склад после утренней закупки забит: молоко через него не пройдёт - звать в «Закупку» незачем (28.11, живая проверка).
    const units = (n: number) => Array.from({ length: n }, () => ({ age: 0 }));
    const full: StoreState = {
      ...bought,
      shelves: bought.shelves.map((sh) => (sh.kind === 'bakery' ? { ...sh, items: { bread: units(shelfCapacity(sh)) } } : sh.kind === 'produce' ? { ...sh, items: { potatoes: units(shelfCapacity(sh)) } } : sh)),
      warehouse: { potatoes: units(warehouseCapacity(bought)) },
    };
    expect(dreamLead(full)).toBeNull();
    // То же без обучения (пропустил): строчка бабушки выбирается по тому же правилу.
    expect(dreamStockable(tutSkip(bought))).toBe(true);
    expect(dreamStockable(full)).toBe(false);
    // Назавтра - уже не ведёт.
    expect(dreamLead({ ...bought, day: 3, tut: { step: 'hall' } })).toBeNull();
  });

  it('склад забит, закупка мечту не наполнит - бабушка кладёт товар на новоселье, один раз', () => {
    const bought = buyShelfDream(morning(2, 1000), 'dairy')!.state;
    const units = (n: number) => Array.from({ length: n }, () => ({ age: 0 }));
    const full: StoreState = {
      ...bought,
      shelves: bought.shelves.map((sh) => (sh.kind === 'bakery' ? { ...sh, items: { bread: units(shelfCapacity(sh)) } } : sh.kind === 'produce' ? { ...sh, items: { potatoes: units(shelfCapacity(sh)) } } : sh)),
      warehouse: { potatoes: units(warehouseCapacity(bought)) },
    };
    expect(dreamStockable(full)).toBe(false);
    const gifted = dreamGift(full);
    const dream = gifted.shelves.at(-1)!;
    expect(Object.values(dream.items).flat()).toHaveLength(DREAM_GIFT);
    expect(dreamEmpty(gifted)).toBe(false);
    expect(dreamGifted(gifted)).toBe(true);
    expect(gifted.onb?.dream?.gift).toBe(DREAM_GIFT);
    // Второй раз не дарит; не мечта, другой день или полка с товаром - тоже.
    expect(dreamGift(gifted)).toBe(gifted);
    expect(dreamGift({ ...full, day: 3 })).toEqual({ ...full, day: 3 });
    expect(dreamGift(morning(2, 1000))).toEqual(morning(2, 1000));
    expect(dreamGifted({ ...gifted, day: 3 })).toBe(false);
  });
});

describe('цель-мечта на экране', () => {
  it('хватает - призыв вместо полоски; не хватает - полоска', () => {
    expect(dreamGoal(morning(2, 1000))!.call).toBe(true);
    expect(dreamGoal(morning(2, 100))!.call).toBeFalsy();
  });

  it('призыв «купи утром» стоит в строке целиком и коротко (влезает в 390 px)', () => {
    const goal = dreamGoal(morning(2, 1000))!;
    expect(goal.key).toBe('goal.dream.shelfReady');
    const text = formatText(goal.key, goal.params, (k, p) => (ru[k as TextKey] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(p[n] ?? '')));
    expect(text).toBe('Мечта: Молочный холодильник - купи утром!');
    expect(en['goal.dream.shelfReady']).toMatch(/morning/);
  });
});

describe('итоги 1-го дня: «утром поставишь свою мечту»', () => {
  it('хватает и после утренней закупки - строка с названием полки', () => {
    const s = morning(2, 5000);
    expect(dreamTeaser(s)).toEqual({ key: 'teaser.dream', params: { name: SHELF_KINDS.dairy.nameKey } });
  });

  it('закупка съест деньги мечты - не обещаем', () => {
    // К вечеру 1-го дня полки и склад пустые: утром «Закупить нужное» потратит своё.
    const day1 = morning(2, 0);
    const s = { ...day1, shelves: day1.shelves.map((sh) => ({ ...sh, items: {} })), warehouse: {} };
    const restock = restockPlan({ ...s, money: 5000 }, priceFor(s), guestsToday(s)).total;
    expect(restock).toBeGreaterThan(0);
    expect(dreamTeaser({ ...s, money: PRICE + restock })).not.toBeNull();
    expect(dreamTeaser({ ...s, money: PRICE + restock - 40 })).toBeNull();
  });

  it('не 2-е утро, старое сохранение, прежнее начало - без строки', () => {
    expect(dreamTeaser(morning(3, 5000))).toBeNull();
    expect(dreamTeaser(old({ day: 2, money: 5000 }))).toBeNull();
    expect(dreamTeaser({ ...startCohort(newGame(), 'tour'), day: 2, money: 5000 })).toBeNull();
  });
});

describe('сохранения', () => {
  afterEach(() => delete (globalThis as Record<string, unknown>).localStorage);
  it('сохранение с мечтой загружается, старое без неё - тоже', async () => {
    vi.resetModules();
    const local: Record<string, string> = {};
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => local[k] ?? null, setItem: (k: string, v: string) => (local[k] = v), removeItem: (k: string) => delete local[k] } });
    const { loadGame } = await import('../src/game/save');
    const s = buyShelfDream(morning(2, 1000), 'dairy')!.state;
    local['magazinchik.save'] = JSON.stringify({ version: 11, state: s });
    const loaded = loadGame()!;
    expect(loaded.onb?.dream).toEqual({ day: 2, kind: 'dairy' });
    expect(dreamLead(loaded)).toBe('stock');
    local['magazinchik.save'] = JSON.stringify({ version: 11, state: morning(2, 1000) });
    expect(dreamLead(loadGame()!)).toBe('buy');
  });
});

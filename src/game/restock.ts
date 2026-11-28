// «Закупить нужное»: по каждому товару — сколько разберут за день (по продажам прошлых дней, а без
// истории — поровну от числа гостей) с запасом, минус то, что уже есть на полках и складе.
// Берём у того поставщика, у кого сегодня дешевле. Сначала — то, чего меньше всего.

import { buyChance, canPlace, CARRY, homemade, PRODUCT_IDS, PRODUCTS, shelfCapacity, shelfFree, shelveAll, productAvailable, seasonalDemand, sellableProducts, warehouseCapacity, warehouseCount, type Category, type ProductId, type StoreState } from './economy';
import { perceivedBase, seasonFor } from './endless';
import { crisisExtraItems, crisisTolerance } from './crisis';
import { dayDemand } from './demand';
import { bigDayDemand } from './bigday';
import { bakeModeOf, bakeryWorking, stockOf, usualSales } from './bakery';
import { ovenBatch, ovenBatchCost } from './gear';
import { AUTO_RESERVE, type ReorderPlan } from './reorder';
import { rushBoost } from './events';
import { lineInputNeed } from './lines';
import { SUPPLIER_IDS, SUPPLIERS, supplierOpen, type SupplierId } from './suppliers';

/** Сколько покупок в среднем делает гость (на все товары вместе). */
const ITEMS_PER_GUEST = 1.5;

/** Самая низкая цена товара сегодня и у кого. null — никто не продаёт (или нет полки отдела). */
export function bestOffer(
  state: StoreState,
  pid: ProductId,
  priceOf: (sid: SupplierId, pid: ProductId) => number | null,
): { sid: SupplierId; price: number } | null {
  let best: { sid: SupplierId; price: number } | null = null;
  for (const sid of SUPPLIER_IDS) {
    if (!supplierOpen(SUPPLIERS[sid], state.shelves)) continue;
    const price = priceOf(sid, pid);
    if (price !== null && (!best || price < best.price)) best = { sid, price };
  }
  return best;
}

/**
 * Запас к открытию сверх ожидаемых продаж: ×1,2, а в большом магазине для того, что не испортится за пару дней, - больше.
 * 28.11 (автор на «Универмаге»: «к вечеру закончились все полки, закуп больше»): разброс гостей по дням (час пик,
 * погода) там в штуках крупнее, а подвоз днём дороже утренней закупки. «Супермаркет» - ×1,3, «Универмаг» и
 * «Гипермаркет» - ×1,4. Мясо, молоко, хлеб, выпечка (срок 3 дня и меньше) - как было: лишнее испортится.
 */
export const RESERVE_STEP = 0.1;
export const restockReserve = (state: StoreState, pid: ProductId): number =>
  AUTO_RESERVE + (PRODUCTS[pid].shelfLife > 3 ? RESERVE_STEP * Math.min(2, Math.max(0, state.level - 2)) : 0);

/**
 * Сколько штук держать к открытию — по той же модели спроса, по которой покупатели выбирают товар:
 * сезон, погода, акции, ценовая война, своя марка, здания района, и насколько им нравится цена.
 * Особый день не учитываем: о нём узнают только при открытии. Продажи прошлых дней занижают спрос
 * (чего не было на полке, того и не продали), поэтому из модели и истории берём большее. Час пик известен с утра
 * (events.ts rushBoost): в этот день берём больше.
 */
export function restockTarget(state: StoreState, pid: ProductId, guests: number): number {
  const weight = (id: ProductId) =>
    (seasonFor(state.day)?.demand[id] ?? 1) * seasonalDemand(id, state.day) * (dayDemand(state, id) / bigDayDemand(state.day, id));
  // Свою выпечку и банки своей марки специально не ищут — они не делят спрос с остальным.
  const pool = sellableProducts(state).filter((id) => !homemade(id));
  const total = pool.reduce((sum, id) => sum + weight(id), 0) || 1;
  // В беду района берут впрок и не торгуются за воду и хлеб (crisis.ts) — «Закупить нужное» это знает.
  const modelled = guests * (ITEMS_PER_GUEST + crisisExtraItems(state)) * (weight(pid) / total) * buyChance(state.prices[pid], perceivedBase(state, pid) * crisisTolerance(state, pid));
  const usual = usualSales(state, pid) ?? 0;
  // Больше, чем встанет на полки (плюс пара походов со склада), не берём: лишнее лежит и портится,
  // а деньги нужны на расширение.
  const category = PRODUCTS[pid].category;
  const room = state.shelves.filter((sh) => sh.kind === category).reduce((sum, sh) => sum + shelfCapacity(sh), 0);
  const neighbours = Math.max(1, pool.filter((id) => PRODUCTS[id].category === category).length);
  // 22.11 «Трафик v2»: сверх полок — своя доля склада, а не две ходки. В большом магазине гостей вчетверо больше, чем
  // встаёт на полки, и прежний потолок (полки + 12 штук) оставлял пустые полки к обеду при полупустом складе (замер в
  // сцене на «Универмаге»: сока купили 24, а хотели 36 — 25 гостей ушли ни с чем). В ларьке склад мал — как было.
  const stash = Math.max(CARRY * 2, warehouseCapacity(state) / pool.length);
  const want = Math.max(usual, modelled);
  // Час пик (events.ts rushBoost): запас не меньше ×1,2 и на его гостей - ×1,46 для всего, и для мяса с молоком.
  // Не поверх ×1,4: тот запас нескоропортящегося уже покрывает лишних гостей, а ×1,4 × 1,22 в симуляторе шло на
  // склад мёртвым грузом и в порчу (деньги к 150-му дню у «Закупать сам» -6% против -0% так).
  const reserve = Math.max(restockReserve(state, pid), AUTO_RESERVE * rushBoost(state));
  // Запас сверх ×1,2 ложится на склад сверх доли товара (иначе потолок «полки + доля склада» его бы срезал).
  return Math.ceil(Math.min(want * reserve, room / neighbours + Math.max(stash, want * (reserve - AUTO_RESERVE))));
}

/** Сколько закладок своей печи за день считаем, закупая хлеб: пекарь успевает больше, но утром полки пустые. */
export const OVEN_DAY_BATCHES = 3;

/**
 * Сколько хлеба за день испечёт своя пекарня (пекарь на смене, печь, режим не «не печь»): столько у
 * поставщика не берём — иначе пекарю некуда класть свой, а купленный лежит и черствеет. Первый противень
 * пекарь печёт до открытия (bakery.ts morningBake) — считаем все противни дня.
 */
export const ownBreadToday = (state: StoreState): number =>
  bakeryWorking(state) && bakeModeOf(state) !== 'off' && state.money >= ovenBatchCost(state) ? ovenBatch(state) * OVEN_DAY_BATCHES : 0;

/** Товар можно закупить сегодня: сезон, есть полка, кто-то продаёт. Своё (выпечка, банки своей марки) не закупают. */
export const canStock = (state: StoreState, pid: ProductId): boolean =>
  !homemade(pid) && productAvailable(pid, state.day) && state.shelves.some((sh) => canPlace(pid, sh));

/**
 * Сколько ещё встанет на полки отдела: свободные места на рабочих полках минус то, что уже ждёт на
 * складе (его разложат первым). Бракованная партия ждёт решения и на полки не идёт.
 */
export function shelfRoom(state: StoreState, category: Category): number {
  const free = state.shelves.filter((sh) => sh.kind === category).reduce((sum, sh) => sum + Math.max(0, shelfFree(sh)), 0);
  const waiting = PRODUCT_IDS.filter((id) => PRODUCTS[id].category === category).reduce(
    (sum, id) => sum + (state.warehouse[id] ?? []).filter((u) => !u.pending).length,
    0,
  );
  return Math.max(0, free - waiting);
}

/**
 * План «Закупить нужное»: чего не хватит до цели, у самого дешёвого поставщика, в пределах места и
 * денег. Купленное сразу встаёт на полки (shelveAll), поэтому место — свободные полки своего отдела
 * плюс склад: одно нажатие заполняет и то и другое. Сначала товары, которых меньше всего относительно цели.
 */
export function restockPlan(
  state: StoreState,
  priceOf: (sid: SupplierId, pid: ProductId) => number | null,
  guests: number,
  /** Что не брать (автозаказ: строки, которые игрок вернул). */
  skip: ProductId[] = [],
  /** Сколько хлеба ещё испечёт своя печь сегодня (симулятор печёт до закупки и передаёт остаток). */
  ownBread = ownBreadToday(state),
): ReorderPlan {
  const wants = sellableProducts(state)
    .filter((pid) => canStock(state, pid) && !skip.includes(pid))
    .map((pid) => {
      // Сверху — то, что сегодня заберут с доски «Заказы» (orders.ts): заказ клиента, кафе и сосед, просивший
      // отложить, — иначе полки опустеют к открытию. Повар продукты не трогает — у кухни своя кладовая,
      // она закупает сама (kitchen.ts). И сырьё, которое ночью уйдёт на свою марку: яблоки на варенье,
      // мясо на пельмени, хлеб на квас (lines.ts).
      const neighbour = state.ret?.order?.day === state.day && state.ret.order.pid === pid ? state.ret.order.qty : 0;
      const reserved = (state.plan?.order?.product === pid ? state.plan.order.qty : 0) + (state.cafe?.deal?.items[pid] ?? 0) + neighbour + lineInputNeed(state, pid);
      const target = Math.max(0, restockTarget(state, pid, guests) - (pid === 'bread' ? ownBread : 0)) + reserved;
      const have = stockOf(state, pid);
      return { pid, need: target - have, fill: have / Math.max(1, target), offer: bestOffer(state, pid, priceOf) };
    })
    .filter((w) => w.need > 0 && w.offer)
    .sort((a, b) => a.fill - b.fill);
  // Место считаем как после раскладки: ждущее на складе, чему есть полка, уйдёт туда первым.
  const shelved = shelveAll(state);
  let room = Math.max(0, warehouseCapacity(shelved) - warehouseCount(shelved));
  // Свободные места на полках — по отделам: молоко не встанет на хлебную полку.
  const shelves = new Map<Category, number>();
  let money = state.money;
  let short: ReorderPlan['short'];
  const lines: ReorderPlan['lines'] = [];
  for (const w of wants) {
    const { sid, price } = w.offer!;
    const category = PRODUCTS[w.pid].category;
    // Покупка идёт через склад: забит он тем, что на полки не встанет, — до полок товару не дойти.
    const onShelf = room > 0 ? (shelves.get(category) ?? shelfRoom(shelved, category)) : 0;
    const afford = Math.floor(money / price);
    const qty = Math.max(0, Math.min(w.need, onShelf + room, afford));
    // Почему не всё: сначала кончилось место или деньги (первая причина и решает, что подсказать).
    if (qty < w.need) short ??= afford < Math.min(w.need, onShelf + room) ? 'money' : 'room';
    if (qty <= 0) continue;
    const toShelf = Math.min(qty, onShelf);
    shelves.set(category, onShelf - toShelf);
    room -= qty - toShelf;
    money -= qty * price;
    lines.push({ sid, pid: w.pid, qty, price });
  }
  return { lines, total: lines.reduce((sum, l) => sum + l.qty * l.price, 0), cut: Boolean(short), ...(short ? { short } : {}) };
}

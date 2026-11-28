// Чистая игровая логика без Phaser: её легко тестировать и потом переиспользовать
// на сервере (проверка сохранений, расчёт дохода офлайн).

import { legacyMentor, legacyPurchase, type Legacy } from './legacy';
import type { TalesState } from './tales';
import type { PassState } from './pass';
import type { DishId } from './kitchen';
import type { LineId } from './lines';
import type { StaffEvent } from './staffEvents';
import type { DistrictState } from './district';
import type { Trick } from './tricks';
import type { NightState } from './nightGuests';
import type { TextKey } from '../i18n/ru';
import type { DayPlan } from './events';
import type { StoryState } from './story';
import { newDecor, type DecorState } from './decor';
import type { ReviewTopic, Review } from './reviews';
import type { War } from './war';
import type { ShopCat } from './cat';
import type { DayReport } from './reports';
import type { AdId } from './ads';
import type { FloorWear } from './wear';
import { afterLoanPayment, loanDue } from './bank';
import { SALE_DISCOUNT, saleOn, weekDemand, weekProductOk } from './weeks';
import { fridgeLife, fridgePower, lightsPower, warehouseRoom, type GearId } from './gear';
import { inZar, zarAwayBill, zarBillShare, zarNextLevel } from './zarshop';
import { coldPower, coldRoom } from './basement';
import { gentBill } from './gentrify';

/**
 * Тип полки определяет, какой товар на неё можно ставить: мясо не кладут к хлебу.
 * Ларь с мороженым (у входа) и цветы у кассы — тоже «полки», но стоят на своих местах,
 * а не на местах под полки в зале.
 */
export type Category = 'bakery' | 'produce' | 'dairy' | 'meat' | 'drinks' | 'frozen' | 'household' | 'icebox' | 'florist' | 'brand' | 'license';

export type ProductId =
  | 'bread'
  | 'apples'
  | 'potatoes'
  | 'milk'
  | 'meat'
  | 'icecream'
  | 'tangerines'
  | 'pumpkins'
  | 'watermelons'
  | 'flowers'
  | 'water'
  | 'juice'
  | 'dumplings'
  | 'fish'
  | 'soap'
  | 'detergent'
  // Своя выпечка «От бабушки» (brand.ts): печёт пекарь, у поставщиков её нет.
  | 'pies'
  | 'buns'
  | 'honeycake'
  // Линейки своей марки (lines.ts): делают ночью из сырья со склада, у поставщиков их нет.
  | 'jam'
  | 'pickles'
  | 'pelmeni'
  | 'kvass'
  // По лицензии (license.ts): без неё их нет ни у поставщика, ни на полках.
  | 'beer'
  | 'cigarettes';

export interface Product {
  id: ProductId;
  nameKey: TextKey;
  icon: string;
  category: Category;
  /** Базовая цена закупки за штуку (у поставщика может отличаться). */
  cost: number;
  /** «Справедливая» розничная цена: при ней спрос нормальный. */
  basePrice: number;
  /** Сколько дней товар живёт (и на складе, и на полке), потом портится. */
  shelfLife: number;
  color: number;
}

/** Срок годности у товаров, которые не портятся: вода, сок в пачках, мыло, порошок. */
const NEVER = Infinity;

export const PRODUCTS: Record<ProductId, Product> = {
  bread: { id: 'bread', nameKey: 'product.bread', icon: '🍞', category: 'bakery', cost: 25, basePrice: 40, shelfLife: 2, color: 0xd9a066 },
  apples: { id: 'apples', nameKey: 'product.apples', icon: '🍎', category: 'produce', cost: 16, basePrice: 30, shelfLife: 5, color: 0xd04648 },
  potatoes: { id: 'potatoes', nameKey: 'product.potatoes', icon: '🥔', category: 'produce', cost: 10, basePrice: 20, shelfLife: 7, color: 0xa47a52 },
  milk: { id: 'milk', nameKey: 'product.milk', icon: '🥛', category: 'dairy', cost: 36, basePrice: 60, shelfLife: 3, color: 0xeef3f7 },
  meat: { id: 'meat', nameKey: 'product.meat', icon: '🥩', category: 'meat', cost: 90, basePrice: 150, shelfLife: 2, color: 0xb83a4b },
  // Сезонные товары: продаются только в свои месяцы (см. SEASONAL).
  icecream: { id: 'icecream', nameKey: 'product.icecream', icon: '🍦', category: 'icebox', cost: 30, basePrice: 55, shelfLife: 4, color: 0xf6c6d6 },
  tangerines: { id: 'tangerines', nameKey: 'product.tangerines', icon: '🍊', category: 'produce', cost: 20, basePrice: 40, shelfLife: 6, color: 0xf77622 },
  flowers: { id: 'flowers', nameKey: 'product.flowers', icon: '💐', category: 'florist', cost: 35, basePrice: 70, shelfLife: 3, color: 0xe43b44 },
  // Товары сезонных недель (weeks.ts): тыквы — на «Ярмарке урожая», арбузы — на «Летнем фестивале».
  pumpkins: { id: 'pumpkins', nameKey: 'product.pumpkins', icon: '🎃', category: 'produce', cost: 22, basePrice: 45, shelfLife: 7, color: 0xf77622 },
  watermelons: { id: 'watermelons', nameKey: 'product.watermelons', icon: '🍉', category: 'produce', cost: 30, basePrice: 60, shelfLife: 4, color: 0x3e8948 },
  // Новые отделы больших магазинов: напитки, заморозка, бытовая химия (полки — с уровня помещения).
  water: { id: 'water', nameKey: 'product.water', icon: '💧', category: 'drinks', cost: 12, basePrice: 25, shelfLife: NEVER, color: 0x0099db },
  juice: { id: 'juice', nameKey: 'product.juice', icon: '🧃', category: 'drinks', cost: 28, basePrice: 50, shelfLife: NEVER, color: 0xfeae34 },
  dumplings: { id: 'dumplings', nameKey: 'product.dumplings', icon: '🥟', category: 'frozen', cost: 45, basePrice: 80, shelfLife: 20, color: 0xead4aa },
  fish: { id: 'fish', nameKey: 'product.fish', icon: '🐟', category: 'frozen', cost: 60, basePrice: 110, shelfLife: 14, color: 0x8b9bb4 },
  soap: { id: 'soap', nameKey: 'product.soap', icon: '🧼', category: 'household', cost: 15, basePrice: 35, shelfLife: NEVER, color: 0xb55088 },
  detergent: { id: 'detergent', nameKey: 'product.detergent', icon: '🧴', category: 'household', cost: 55, basePrice: 99, shelfLife: NEVER, color: 0x5fcde4 },
  // Своя выпечка: cost — мука и начинка на штуку.
  pies: { id: 'pies', nameKey: 'product.pies', icon: '🥧', category: 'bakery', cost: 16, basePrice: 45, shelfLife: 2, color: 0xfeae34 },
  buns: { id: 'buns', nameKey: 'product.buns', icon: '🥐', category: 'bakery', cost: 14, basePrice: 40, shelfLife: 2, color: 0xead4aa },
  honeycake: { id: 'honeycake', nameKey: 'product.honeycake', icon: '🍰', category: 'bakery', cost: 40, basePrice: 110, shelfLife: 3, color: 0xb86f50 },
  // Своя марка (lines.ts): cost — сырьё и банка на штуку (как считает lineUnitCost).
  jam: { id: 'jam', nameKey: 'product.jam', icon: '🍯', category: 'brand', cost: 28, basePrice: 75, shelfLife: 40, color: 0xa22633 },
  pickles: { id: 'pickles', nameKey: 'product.pickles', icon: '🥒', category: 'brand', cost: 24, basePrice: 60, shelfLife: 40, color: 0x3e8948 },
  pelmeni: { id: 'pelmeni', nameKey: 'product.pelmeni', icon: '🥟', category: 'brand', cost: 57, basePrice: 130, shelfLife: 20, color: 0xf4ecd8 },
  kvass: { id: 'kvass', nameKey: 'product.kvass', icon: '🍺', category: 'brand', cost: 14, basePrice: 45, shelfLife: 4, color: 0x8f563b },
  // По лицензии (license.ts, 13.11): наценка высокая — розница вдвое с лишним дороже закупки. Пиво в банках
  // (значок — банка, а не кружка: у кваса своя 🍺), сигареты не портятся.
  beer: { id: 'beer', nameKey: 'product.beer', icon: '🥫', category: 'license', cost: 30, basePrice: 65, shelfLife: 30, color: 0xf2a65e },
  cigarettes: { id: 'cigarettes', nameKey: 'product.cigarettes', icon: '🚬', category: 'license', cost: 75, basePrice: 150, shelfLife: NEVER, color: 0xc0cbdc },
};

/**
 * Товар только для взрослых — пиво и сигареты (license.ts). Им не место в заданиях дня, испытаниях недели,
 * заказах кафе, скидках дня, у оптовика-бизнесмена и в гостинце от бабушки (gift.ts): игра для всех возрастов, их не рекламируем — просто продаём.
 */
export const restricted = (id: ProductId): boolean => PRODUCTS[id].category === 'license';

/** Своя выпечка по ступеням марки «От бабушки»: первая ступень — пирожки, вторая — булочки, третья — медовик. */
export const OWN_PRODUCTS: ProductId[] = ['pies', 'buns', 'honeycake'];
/** Своя выпечка открыта на этой ступени марки (обычные товары — всегда). */
export const ownProductOpen = (state: { brand?: number; lines?: StoreState['lines'] }, id: ProductId): boolean => {
  const line = LINE_OF[id];
  if (line) return (state.lines?.[line] ?? 0) > 0;
  const i = OWN_PRODUCTS.indexOf(id);
  return i < 0 || i < (state.brand ?? 0);
};
/** Товар линейки своей марки → линейка (lines.ts; здесь — чтобы не тянуть её в экономику). */
const LINE_OF: Partial<Record<ProductId, LineId>> = { jam: 'jam', pickles: 'pickles', pelmeni: 'pelmeni', kvass: 'kvass' };
/**
 * Своё, сделанное в магазине: выпечка «От бабушки» и линейки своей марки. У поставщиков его нет,
 * специально за ним не идут — берут, когда видят на полке.
 */
export const homemade = (id: ProductId): boolean => OWN_PRODUCTS.includes(id) || LINE_OF[id] !== undefined;

export const PRODUCT_IDS = Object.keys(PRODUCTS) as ProductId[];

/** Квас своей марки (lines.ts) — весной и летом (месяцы 4…10, как yearTime в calendar.ts): зимой бочку увозят. */
const KVASS_MONTHS = [4, 5, 6, 7, 8, 9, 10];
/** Месяцев в игровом году (= YEAR_MONTHS в calendar.ts, проверяется тестом). */
const YEAR_MONTHS = 16;
/**
 * Сезонные товары: в какие месяцы игрового года (0…15) их продают.
 * Мороженое — летом, мандарины — перед Новым годом и в новогоднюю неделю, цветы — весной;
 * арбузы и тыквы — только в свою сезонную неделю (weeks.ts WEEKS.*.month; совпадение проверяет тест).
 */
export const SEASONAL: Partial<Record<ProductId, number[]>> = { tangerines: [2, 3], flowers: [4, 5, 6], watermelons: [9], pumpkins: [13], kvass: KVASS_MONTHS };

export const monthInYear = (day: number): number => (monthOf(day) - 1) % YEAR_MONTHS;
export const productAvailable = (id: ProductId, day: number): boolean => (SEASONAL[id]?.includes(monthInYear(day)) ?? true) && weekProductOk(id, day);

/** Через сколько дней начнётся сезон товара (0 — уже сезон или товар всегда в продаже). */
export function daysUntilSeason(id: ProductId, day: number): number {
  for (let n = 0; n <= YEAR_MONTHS * MONTH_DAYS; n++) if (productAvailable(id, day + n)) return n;
  return 0;
}

/** Летние месяцы (7…10) — мороженое продаётся круглый год, но летом его берут охотнее, в Новый год — реже. */
const SUMMER_MONTHS = [7, 8, 9, 10];

/**
 * Спрос на сезонный товар: в сезон берут охотно, на 8 Марта (первые два дня весны) цветы — нарасхват.
 * В сезонную неделю (weeks.ts) любимое недели — ещё охотнее.
 */
export const seasonalDemand = (id: ProductId, day: number): number => seasonBase(id, day) * weekDemand(id, day);

function seasonBase(id: ProductId, day: number): number {
  if (id === 'icecream') return SUMMER_MONTHS.includes(monthInYear(day)) ? 1.5 : monthInYear(day) === 3 ? 0.6 : 1;
  if (!SEASONAL[id]) return 1;
  if (id === 'flowers' && monthInYear(day) === 4 && (day - 1) % MONTH_DAYS < 2) return 5;
  return 1.5;
}

export interface ShelfKind {
  nameKey: TextKey;
  /** Цена покупки новой полки такого типа. */
  price: number;
  /** Холодильник: каждый день тратит электричество. */
  fridge: boolean;
  /** С какого уровня помещения можно поставить (новые отделы — только в больших магазинах). */
  minLevel?: number;
  /** Стоит на своём месте (ларь у входа, цветы у кассы), а не на месте под полку; такой — один. */
  fixture?: boolean;
  /** Холодильник работает только в сезон своего товара (сейчас таких нет: мороженое — круглый год). */
  seasonal?: ProductId;
}

export const SHELF_KINDS: Record<Category, ShelfKind> = {
  bakery: { nameKey: 'shelf.bakery', price: 150, fridge: false },
  produce: { nameKey: 'shelf.produce', price: 150, fridge: false },
  dairy: { nameKey: 'shelf.dairy', price: 300, fridge: true },
  meat: { nameKey: 'shelf.meat', price: 400, fridge: true },
  drinks: { nameKey: 'shelf.drinks', price: 250, fridge: false, minLevel: 1 },
  frozen: { nameKey: 'shelf.frozen', price: 450, fridge: true, minLevel: 2 },
  household: { nameKey: 'shelf.household', price: 250, fridge: false, minLevel: 3 },
  icebox: { nameKey: 'shelf.icebox', price: 350, fridge: true, fixture: true, minLevel: 1 },
  florist: { nameKey: 'shelf.florist', price: 0, fridge: false, fixture: true },
  // Полка «От бабушки» у входа (09.11, решение автора): вся своя марка — варенье, соленья, пельмени, квас —
  // на ней, а не вперемешку на обычных полках. Появляется сама с первой открытой линейкой (lines.ts).
  brand: { nameKey: 'shelf.brand', price: 0, fridge: true, fixture: true },
  // «Витрина 18+» у кассы (license.ts): встаёт сама с лицензией и уходит, если её отберут. С «Супермаркета»:
  // в «Минимаркете» у кассы нет свободного пола (layout.ts licenseSpotFor).
  license: { nameKey: 'shelf.license', price: 0, fridge: false, fixture: true, minLevel: 3 },
};

/** Ларь с мороженым у входа и цветы у кассы: стоят на своих местах, мест под полки не занимают. */
export const FIXTURE_KINDS = (Object.keys(SHELF_KINDS) as Category[]).filter((k) => SHELF_KINDS[k].fixture);
export const isFixture = (shelf: Shelf): boolean => Boolean(SHELF_KINDS[shelf.kind].fixture);
export const fixtureIndex = (state: StoreState, kind: Category): number => state.shelves.findIndex((s) => s.kind === kind);
/**
 * Номер места в зале для полки state.shelves[index]: считаются только обычные полки.
 * Для ларя и цветов — −1 (у них свои места).
 */
export function slotOf(state: StoreState, index: number): number {
  if (!state.shelves[index] || isFixture(state.shelves[index])) return -1;
  return state.shelves.slice(0, index).filter((s) => !isFixture(s)).length;
}

/** Новые отделы больших магазинов: за водой, пельменями и порошком заходят отдельно. */
export const NEW_DEPARTMENTS: Category[] = ['drinks', 'frozen', 'household'];
/** Каждый открытый новый отдел приводит столько гостей сверху. */
export const DEPARTMENT_GUESTS = 0.06;
export const departmentGuests = (state: StoreState): number =>
  1 + DEPARTMENT_GUESTS * NEW_DEPARTMENTS.filter((k) => state.shelves.some((s) => s.kind === k)).length;

/** Можно ли поставить полку такого типа в этом помещении. */
export const shelfKindOpen = (state: StoreState, kind: Category): boolean => state.level >= (SHELF_KINDS[kind].minLevel ?? 0);

/** Проданная полка возвращает часть цены. */
export const SHELF_RESALE = 0.5;
/** Электричество одного холодильника за месяц. */
export const FRIDGE_POWER = 100;

/** Обычные полки, которые покупают на свободные места в зале. */
export const CATEGORIES = (Object.keys(SHELF_KINDS) as Category[]).filter((k) => !SHELF_KINDS[k].fixture);

/** Уровни полки: вместимость и цена улучшения до этого уровня. */
export const SHELF_LEVELS = [
  { capacity: 8, cost: 0 },
  { capacity: 12, cost: 120 },
  { capacity: 16, cost: 250 },
  { capacity: 24, cost: 500 },
] as const;

/**
 * Помещение магазина. Растёт за монеты: больше места под полки, больше склад,
 * больше гостей — но и аренда выше.
 */
export interface StoreLevel {
  nameKey: TextKey;
  /** Цена расширения до этого уровня. */
  cost: number;
  /** Сколько полок помещается. */
  slots: number;
  warehouse: number;
  /** Аренда за месяц. */
  rent: number;
  /** Коммуналка за месяц: вода, вывоз мусора. */
  utilities: number;
  /** Электричество за месяц без холодильников: свет, касса, вывеска. */
  power: number;
  /** Множитель потока гостей: большой магазин видно с улицы. */
  guests: number;
  /**
   * Сколько покупателей одновременно бывает в зале. 21.11: на одного больше, чем было, — рук хозяина у кассы хватает;
   * кто не поместился, берёт своё «на бегу» у касс без хозяина (traffic.ts), а не ждёт за дверью.
   */
  maxCustomers: number;
}

export const STORE_LEVELS: StoreLevel[] = [
  { nameKey: 'store.l1', cost: 0, slots: 3, warehouse: 20, rent: 140, utilities: 40, power: 30, guests: 1, maxCustomers: 6 },
  { nameKey: 'store.l2', cost: 1500, slots: 7, warehouse: 45, rent: 350, utilities: 70, power: 50, guests: 1.3, maxCustomers: 8 },
  { nameKey: 'store.l3', cost: 4000, slots: 9, warehouse: 90, rent: 600, utilities: 110, power: 80, guests: 1.6, maxCustomers: 10 },
  // 28.11 (автор доиграл до «Универмага»: «к вечеру закончились все полки, склад нужно больше»): склады с
  // «Супермаркета» больше - 150/230/320 стало 220/350/480. Замер e2e на «Универмаге» в день часа пика (4 кассы,
  // склад без улучшений): со складом 230 к 90% дня 5 полок из 17 стояли «пусто», кончались мясо и вода; с 350,
  // запасом побольше и вторым грузчиком - товара на полках к вечеру в полтора раза больше (docs/BALANCE.md, 28.11).
  { nameKey: 'store.l4', cost: 20000, slots: 14, warehouse: 220, rent: 1000, utilities: 160, power: 120, guests: 1.9, maxCustomers: 12 },
  { nameKey: 'store.l5', cost: 40000, slots: 17, warehouse: 350, rent: 1500, utilities: 230, power: 170, guests: 2.2, maxCustomers: 14 },
  // Гипермаркет — переезд в здание «Гиганта» за дорогой, когда там уже открыт свой филиал (branch.ts):
  // старый магазин становится филиалом. Цена подобрана симулятором (docs/BALANCE.md «Гипермаркет»).
  { nameKey: 'store.l6', cost: 120000, slots: 22, warehouse: 480, rent: 2300, utilities: 340, power: 260, guests: 5, maxCustomers: 20 },
];

/**
 * Гипермаркет — последнее помещение. Переезд туда открывается только с филиалом в здании «Гиганта»:
 * без него универмаг — последний, и всё, что смотрит на «следующее помещение» (цель дня, «Развитие»,
 * подсказки, симулятор), ведёт себя как раньше.
 */
export const HYPER_LEVEL = STORE_LEVELS.length - 1;

/**
 * Игровой месяц — 7 дней (~15–20 минут игры). В конце месяца приходят счета:
 * аренда, коммуналка, электричество, зарплаты и платёж по кредиту.
 */
/** Сколько последних дней помнить для графика выручки. */
export const HISTORY_DAYS = 14;

/**
 * Обычная выручка дня этого магазина: средняя за последние days дней (0 - истории ещё нет). От неё растут
 * награды поздней игры (задания дня, испытания недели, победа над «Гигантом»): после «Трафика v2» выручка
 * «Универмага» в разы больше прежней, а награды по номеру помещения остались бы копеечными.
 */
export function usualRevenue(state: StoreState, days = 7): number {
  const week = (state.history ?? []).slice(-days);
  return week.length ? week.reduce((a, b) => a + b, 0) / week.length : 0;
}

/**
 * С какого помещения задания дня и испытания недели платят от выручки: с «Универмага». До него награды прежние,
 * по номеру помещения: от выручки уже на «Супермаркете» «Универмаг» брали на 4-7 дней раньше (симулятор, 28.11).
 */
export const LATE_REWARD_LEVEL = HYPER_LEVEL - 1;
/** Обычная выручка дня для наград поздней игры: с «Универмага» - usualRevenue, раньше - 0 (остаётся пол по помещению). */
export const lateRevenue = (state: StoreState): number => (state.level >= LATE_REWARD_LEVEL ? usualRevenue(state) : 0);

export const MONTH_DAYS = 7;
/** Не хватило денег на счета — недостача уходит в долг, сверху пени. */
export const LATE_PENALTY = 0.1;

/** Бабушкин кредит: платёж раз в месяц вместе со счетами, можно гасить досрочно. */
export const START_DEBT = 500;
export const DEBT_PAYMENT = 250;

export type StaffRole = 'cashier' | 'cashier2' | 'cashier3' | 'cashier4' | 'cashier5' | 'cleaner' | 'loader' | 'loader2' | 'guard' | 'manager' | 'baker' | 'barista' | 'cook';

/**
 * Сотрудники: каждый забирает у игрока одно ручное дело. Зарплата — базовая за месяц.
 * За первой кассой всегда сам хозяин; cashier — его сменщик, cashier2…5 — кассиры остальных касс (registers.ts).
 */
export const STAFF_ROLES: Record<StaffRole, { nameKey: TextKey; descKey: TextKey; wage: number; minLevel?: number; needs?: 'oven' | 'coffee' | 'kitchen' }> = {
  // Сменщик — с «Магазинчика»: в ларьке хозяин справляется сам (нанятого раньше не увольняем — registers.ts).
  cashier: { nameKey: 'staff.cashier', descKey: 'staff.cashier.desc', wage: 420, minLevel: 1 },
  cashier2: { nameKey: 'staff.cashier2', descKey: 'staff.cashier2.desc', wage: 420 },
  cashier3: { nameKey: 'staff.cashier3', descKey: 'staff.cashier3.desc', wage: 420 },
  cashier4: { nameKey: 'staff.cashier4', descKey: 'staff.cashier4.desc', wage: 420 },
  cashier5: { nameKey: 'staff.cashier5', descKey: 'staff.cashier5.desc', wage: 420 },
  cleaner: { nameKey: 'staff.cleaner', descKey: 'staff.cleaner.desc', wage: 280 },
  loader: { nameKey: 'staff.loader', descKey: 'staff.loader.desc', wage: 350 },
  // 28.11 (автор, «Универмаг»: «второй грузчик, чтоб расставлял»): второй грузчик - с «Универмага». Носят вдвоём, к
  // одной полке не идут (loader.ts shelfToFill); зарплата - как у первого.
  loader2: { nameKey: 'staff.loader2', descKey: 'staff.loader2.desc', wage: 350, minLevel: 4 },
  guard: { nameKey: 'staff.guard', descKey: 'staff.guard.desc', wage: 490 },
  // Менеджер зала — только в супермаркете и больше: организует работу (все быстрее), сам
  // заказывает срочный подвоз, когда товар кончился, и встаёт за кассу вместо отсутствующего.
  manager: { nameKey: 'staff.manager', descKey: 'staff.manager.desc', wage: 450, minLevel: 3 },
  // Пекарь работает в пекарне во флигеле (нужна печь), бариста — в кофейне (нужен кофейный уголок).
  baker: { nameKey: 'staff.baker', descKey: 'staff.baker.desc', wage: 380, needs: 'oven' },
  barista: { nameKey: 'staff.barista', descKey: 'staff.barista.desc', wage: 360, needs: 'coffee' },
  // Повар — на кухне над кофейней (нужно улучшение «Кухня»): готовит весь день сам, без него — только утром руками.
  cook: { nameKey: 'staff.cook', descKey: 'staff.cook.desc', wage: 400, needs: 'kitchen' },
};

/** Можно ли нанять на эту должность в этом помещении. */
export const roleOpen = (state: StoreState, role: StaffRole): boolean => {
  const { minLevel = 0, needs } = STAFF_ROLES[role];
  return state.level >= minLevel && (!needs || (state.upgrades ?? []).includes(needs));
};

export const STAFF_ROLE_IDS = Object.keys(STAFF_ROLES) as StaffRole[];

/**
 * Черта характера: трудоголик работает быстрее и просит больше, тормоз — наоборот,
 * «нечист на руку» дешёвый, но подворовывает из кассы.
 */
export type Trait = 'hardworker' | 'slowpoke' | 'sticky';

export const TRAITS: Record<Trait, { nameKey: TextKey; descKey: TextKey; speed: number; pay: number }> = {
  hardworker: { nameKey: 'trait.hardworker', descKey: 'trait.hardworker.desc', speed: 1.25, pay: 1.15 },
  slowpoke: { nameKey: 'trait.slowpoke', descKey: 'trait.slowpoke.desc', speed: 0.75, pay: 0.85 },
  sticky: { nameKey: 'trait.sticky', descKey: 'trait.sticky.desc', speed: 1, pay: 0.8 },
};

/** Навык 1–3 ★: скорость и зарплата. */
const SKILL_SPEED = [0.8, 1, 1.25];
const SKILL_PAY = [0.85, 1, 1.3];
/** «Нечист на руку» уносит такую долю дневной выручки. */
export const STICKY_SKIM = 0.04;
/** Навык растёт каждые столько месяцев работы. */
export const MONTHS_PER_SKILL = 2;
/** Сколько сотрудников помещается в помещении каждого уровня (в больших — все должности, с поваром и вторым грузчиком). */
export const STAFF_LIMIT = [1, 3, 5, 10, 12, 13];

export interface StaffMember {
  role: StaffRole;
  /** Индекс имени в списке имён (имя переводится при показе). */
  name: number;
  skill: number;
  trait?: Trait;
  /** Зарплата за месяц. */
  wage: number;
  /** Сколько месяцев проработал. */
  months: number;
  /** Воодушевлён (поддержали, похвалили): столько дней работает быстрее (staffEvents.ts). */
  inspired?: number;
  /** Друг из Telegram (staff.ts): работает под своим именем, раз в неделю получает долю. */
  friend?: { id: number; name: string };
  /** Сын Светы на летней подработке (arcs.ts): уйдёт учиться в конце лета. */
  summer?: boolean;
  /** Герой сценки на работе (echoes.ts, Денис-грузчик): ключ текста с его именем — вместо имени из списка. */
  alias?: string;
  /** Карьера (career.ts): с какого дня работает, опыт, звание, «сотрудник месяца», летопись. */
  career?: import('./career').Career;
  /** Статистика (staffStats.ts): дела за всё время, рекорд смены, пройденные метры. */
  tally?: import('./staffStats').StaffTally;
  /** Только у менеджера зала: что он сделал вчера и за всё время (managerLog.ts, с 15.11). */
  mgr?: import('./managerLog').ManagerLog;
}

/** Звание (career.ts): старший работает чуть быстрее, администратор зала — ещё быстрее. */
export const RANK_SPEED: Record<import('./career').Rank, number> = { senior: 1.06, admin: 1.1 };
/** Администратор зала на смене — весь зал чуть собраннее (вместе с менеджером, если он есть). */
export const ADMIN_BOOST = 1.03;

/** Воодушевлённый сотрудник работает быстрее. */
export const INSPIRED_SPEED = 1.15;

export function wageFor(role: StaffRole, skill: number, trait?: Trait): number {
  const pay = SKILL_PAY[skill - 1] * (trait ? TRAITS[trait].pay : 1);
  return Math.round((STAFF_ROLES[role].wage * pay) / 10) * 10;
}

/** Множитель скорости работы: 1 — обычная. */
export const workSpeed = (m: StaffMember): number =>
  SKILL_SPEED[m.skill - 1] * (m.trait ? TRAITS[m.trait].speed : 1) * (m.inspired ? INSPIRED_SPEED : 1) * (m.career?.rank ? RANK_SPEED[m.career.rank] : 1);

// 02.11: у персонала больше нет усталости, выходных, «отпроситься», болезней, просьб о прибавке и обид —
// всё это стоило игроку внимания почти каждое утро, а на итог влияло на проценты. Кто нанят — тот на смене.

/** Менеджер зала на месте — все работают быстрее (и хозяин за кассой тоже). */
export const MANAGER_BOOST = 1.1;
export const managerBoost = (state: StoreState): number =>
  (state.staff.some((m) => m.role === 'manager') ? MANAGER_BOOST : 1) *
  (state.staff.some((m) => m.career?.rank === 'admin') ? ADMIN_BOOST : 1);

/** Конец дня для персонала: воодушевление (staffEvents.ts, «сотрудник месяца») тает на день. */
export const restStaff = (state: StoreState): StoreState =>
  state.staff.some((m) => m.inspired)
    ? { ...state, staff: state.staff.map((m) => (m.inspired ? { ...m, inspired: m.inspired - 1 || undefined } : m)) }
    : state;

export const staffOf = (state: StoreState, role: StaffRole): StaffMember | undefined => state.staff.find((m) => m.role === role);
/** Сотрудник на этой должности есть (а раз есть — он на смене: выходных больше нет). */
export const onShift = (state: StoreState, role: StaffRole): boolean => Boolean(staffOf(state, role));
export const staffLimit = (state: StoreState): number => STAFF_LIMIT[Math.min(state.level, STAFF_LIMIT.length - 1)];

/** Нанять: одна роль — один человек, не больше лимита помещения. */
export function hire(state: StoreState, member: StaffMember): StoreState | null {
  if (staffOf(state, member.role) || state.staff.length >= staffLimit(state)) return null;
  const jobSearch = state.jobSearch && { ...state.jobSearch, candidates: state.jobSearch.candidates.filter((c) => c !== member) };
  // Опытные знакомые (наследие): новичок приходит на ступень-две опытнее.
  const skilled = legacyMentor(state) ? { ...member, skill: Math.min(3, member.skill + legacyMentor(state)) } : member;
  // Летопись карьеры — с дня найма (career.ts).
  const hired: StaffMember = { ...skilled, career: { hired: state.day, xp: 0, log: [{ day: state.day, kind: 'hired' }] } };
  return { ...state, staff: [...state.staff, hired], jobSearch };
}

export function fire(state: StoreState, role: StaffRole): StoreState {
  // Церемония и повышение уволенного снимаются: на его место придёт другой человек.
  const c = state.career;
  const career = c && (c.offer?.role === role || c.ceremony?.role === role) ? { ...c, offer: c.offer?.role === role ? undefined : c.offer, ceremony: c.ceremony?.role === role ? undefined : c.ceremony } : c;
  return { ...state, staff: state.staff.filter((m) => m.role !== role), career };
}

/**
 * Конец месяца для персонала: опыт растёт, раз в MONTHS_PER_SKILL месяцев — и навык. Ставка сама
 * поднимается до положенной по навыку (раньше сотрудник просил прибавку, а отказ обижал его).
 * Кто уже получает больше, тому не урезаем.
 */
export function monthForStaff(staff: StaffMember[]): StaffMember[] {
  return staff.map((m) => {
    const months = m.months + 1;
    const skill = months % MONTHS_PER_SKILL === 0 ? Math.min(3, m.skill + 1) : m.skill;
    // Только когда навык вырос: друг и летний помощник (arcs.ts) работают дешевле ставки и так и остаются.
    return { ...m, months, skill, wage: skill > m.skill ? Math.max(m.wage, wageFor(m.role, skill, m.trait)) : m.wage };
  });
}

/** Сколько за день унесли из кассы сотрудники «нечист на руку». */
export const skimmedToday = (state: StoreState, revenue: number): number =>
  Math.round(revenue * STICKY_SKIM * state.staff.filter((m) => m.trait === 'sticky').length);

/** Доля покупателей-воров: в большом магазине больше. */
export const thiefChance = (level: number): number => 0.05 + 0.015 * level;
/** Шанс, что охранник поймает вора у выхода. */
export const guardCatchChance = (m: StaffMember): number => Math.min(0.95, 0.6 * workSpeed(m));

// ---------- Касса: пробивка занимает время ----------

/** Навык кассы хозяина: сколько покупателей надо обслужить для каждого уровня (★1…★5). */
export const OWNER_LEVELS = [0, 25, 70, 150, 300];
/** Секунд на один товар у хозяина по уровням навыка. */
const OWNER_SCAN = [1.0, 0.85, 0.72, 0.6, 0.48];
/** Сколько секунд кассир с обычной скоростью тратит на товар и на оплату. */
const CASHIER_SCAN = 0.7;
const CASHIER_PAY = 0.5;

export const ownerLevel = (served: number): number => OWNER_LEVELS.filter((n) => served >= n).length;

/** Сколько осталось до следующего уровня навыка кассы (null — максимум). */
export const ownerNextLevelAt = (served: number): number | null => OWNER_LEVELS[ownerLevel(served)] ?? null;

export interface ScanTiming {
  /** Секунд на один товар. */
  item: number;
  /** Секунд на оплату. */
  pay: number;
}

export function ownerScan(served: number): ScanTiming {
  const item = OWNER_SCAN[ownerLevel(served) - 1];
  return { item, pay: item * 0.7 };
}

export const cashierScan = (m: StaffMember): ScanTiming => ({ item: CASHIER_SCAN / workSpeed(m), pay: CASHIER_PAY / workSpeed(m) });

/** Средняя корзина в штуках и сколько секунд покупатель подходит к кассе и отходит. */
export const AVG_BASKET = 1.4;
export const QUEUE_STEP_SECONDS = 0.3;
/** Сколько покупателей за день успевает пробить тот, кто стоит за кассой без перерыва. */
export const servePerDay = (t: ScanTiming): number => Math.floor(DAY_SECONDS / (checkoutSeconds(t, AVG_BASKET) + QUEUE_STEP_SECONDS));

/** Сколько секунд пробивается корзина. */
export const checkoutSeconds = (t: ScanTiming, items: number): number => t.item * items + t.pay;

/** Сколько штук продавец уносит со склада за один поход. */
export const CARRY = 6;

export const PRICE_STEP = 5;
export const DAY_SECONDS = 90;

/** Уценённый товар продаётся за половину цены. */
export const MARKDOWN = 0.5;
/** Поставщик забирает бракованную партию и возвращает половину денег. */
export const RETURN_REFUND = 0.5;
/** Шанс, что покупатель пожалуется на бракованный товар без уценки. */
export const BAD_COMPLAINT_CHANCE = 0.5;

/** Одна штука товара. */
export interface Unit {
  /** Сколько дней лежит. */
  age: number;
  /** Брак: портится на день раньше, покупатели могут жаловаться. */
  bad?: boolean;
  /** Уценён: продаётся дешевле, жалоб нет. */
  markdown?: boolean;
  /** Бракованная партия, по которой игрок ещё не принял решение. */
  pending?: boolean;
}

export type Stock = Partial<Record<ProductId, Unit[]>>;

export interface Shelf {
  kind: Category;
  level: number;
  /** Товар на полке, у каждого товара самые старые штуки — в начале. */
  items: Stock;
  /** Старая отметка «в первую очередь» из прежних сохранений — больше не используется. */
  priority?: boolean;
}

export interface StoreState {
  /** Своя расстановка мест под полки в этом помещении (scenes/placement.ts); после расширения — стандартная. */
  slotPos?: { level: number; at: { x: number; y: number }[] };
  /** Касса (с очередью и всем, что при ней) сдвинута вдоль нижней стены (scenes/placement.ts). */
  tillPos?: { level: number; dx: number; short?: boolean };
  /** Вещи зала, сдвинутые при перестановке: автомат, ведро, растения (scenes/placement.ts). */
  propPos?: { level: number; at: Record<string, { x: number; y: number }> };
  /** Потёртость пола от шагов покупателей (wear.ts): дорожки от двери к кассе, швабра их стирает. */
  floorWear?: FloorWear;
  /** Полки, убранные из зала в запас: стоят без товара, их можно поставить обратно бесплатно. */
  storedShelves?: Shelf[];
  /** Своё название магазина на вывеске (иначе — название уровня). */
  shopName?: string;
  day: number;
  money: number;
  /** Уровень помещения — индекс в STORE_LEVELS. */
  level: number;
  /** Долг: пока он есть, арендодатель не даёт расширяться. */
  debt: number;
  /**
   * «Новоселье»: из какого помещения (индекс в STORE_LEVELS) переехали после прошлых счетов. Первый счёт
   * после переезда — по аренде и коммуналке старого помещения, потом поле убирают. Нет поля — не переезжали.
   */
  movedFrom?: number;
  staff: StaffMember[];
  /** Сколько покупателей хозяин обслужил сам — от этого растёт навык кассы. */
  ownerServed: number;
  /** Выручка за всё время — от неё растёт звание магазина. */
  totalRevenue: number;
  /** Редкие гости, которых уже обслужили (альбом). */
  album: string[];
  /** Сегодняшнее объявление о вакансии и кандидаты по нему. */
  jobSearch?: { day: number; role: StaffRole; candidates: StaffMember[] };
  /** План сегодняшнего дня: событие утра, проверка, час пик. */
  plan?: DayPlan;
  story: StoryState;
  /** Оформление магазина. */
  decor: DecorState;
  /** Выручка последних дней — для графика в итогах дня. */
  history: number[];
  /** Открытые достижения (id из achievements.ts). */
  achievements: string[];
  /** Счётчики за всю игру — для достижений. */
  lifetime: Lifetime;
  /** Подарок за ежедневный вход: когда забрали последний (дата YYYY-MM-DD) и какой по счёту день подряд. */
  gift: { lastDate: string; streak: number };
  /** Постоянные покупатели: доверие (0…5) и до какого дня обиделись (regulars.ts). */
  regulars?: Record<string, { loyalty: number; awayUntil: number }>;
  /** Какую карточку «Что нового» игрок уже закрыл (ui/morning.ts). */
  whatsNew?: number;
  /** Новости жизни района, которые игрок уже видел (life.ts). */
  lifeSeen?: string[];
  /** Купленные улучшения кассы (upgrades.ts). */
  upgrades?: string[];
  /** Реклама из старых сохранений (одна за раз); новые кампании — в adRuns (ads.ts). */
  ads?: { id: 'flyers' | 'banner' | 'blogger'; from: number; until: number };
  /** Рекламные кампании: какая и в какие дни (включительно) работает; их может быть несколько. */
  adRuns?: { id: AdId; from: number; until: number }[];
  /** Стойка со сладостями у кассы (impulse.ts). */
  rack?: { level: number; stock: number };
  /** Подсказку к перестановке уже показали (в первый раз). */
  arrangeIntro?: boolean;
  /** Полка «Уценка» у входа (bargain.ts): товар, который испортится этой ночью, — за полцены. */
  bargain?: Stock;
  /** Своё зерно магазина: от него зависит расписание особых дней (у каждого игрока своё). */
  seed?: number;
  /** Просрочку отдают в приют, а не выбрасывают: о магазине говорят хорошо (рейтинг). */
  donate?: boolean;
  /** Сколько хлеба печёт пекарь (bakery.ts): по спросу, сколько влезет или не печь хлеб. */
  bakeMode?: 'auto' | 'full' | 'off';
  /** Сколько касс куплено (registers.ts). Нет поля — старое сохранение: кассы ставились сами. */
  registers?: number;
  /** Кассы самообслуживания (lanes.ts): сколько стоит и какая модель. Нет поля — киоск был улучшением selfCheckout. */
  kiosks?: { n: number; tier: number };
  /**
   * Первая касса — хозяина, кассиры — за остальными (registers.ts). Нет поля — сохранение до этого:
   * при загрузке кассир переходит за свою кассу (migrateOwnerTill).
   */
  ownerTill?: boolean;
  /** Стаканчики в кофейном уголке (coffee.ts). */
  cups?: number;
  /** Лотерея у кассы (lottery.ts): с какого дня стоит стойка, проданные билеты, выигрыш и запрет. Нет поля — не куплена. */
  lottery?: import('./lottery').LotteryState;
  /** Ценовая война с Эдуардом (war.ts). */
  war?: War;
  /** Кот магазина (cat.ts) и с какого дня снова предложить его оставить. */
  cat?: ShopCat;
  catAsk?: number;
  /** Отзывы за последний день (reviews.ts). */
  reviews?: Review[];
  /** Испытания недели (weekly.ts). */
  weekly?: { month: number; challenges: { kind: string; target: number; product?: ProductId; progress: number; reward: number; done?: boolean }[] };
  /** Какие подсказки о новых механиках уже показаны (tips.ts). */
  seenTips?: string[];
  /** 14.11, аудит: в какой день утром закрыли карточку «Новое!» — вторая в то же утро не идёт (tips.ts pendingTip). */
  tipDay?: number;
  /** Кредит в банке: сколько осталось вернуть и платёж в месяц (bank.ts). */
  /** day — когда взят (в старых сохранениях нет): в тот же вечер платёж не берут. */
  loan?: { left: number; payment: number; day?: number };
  /** Отчёт по дням: последние REPORT_DAYS дней (reports.ts). */
  reports?: DayReport[];
  /** Радио: какая волна играет (radio.ts); нет поля — приёмник не куплен. */
  radio?: 'off' | 'retro' | 'hits';
  /**
   * Конкурент напротив после сюжета (eduard.ts): какой по счёту, с какого дня, какую новость видели,
   * сколько вечеров подряд держим его планку рейтинга и побеждён ли он.
   */
  eduard?: { stage: number; since: number; seen: number; streak?: number; beaten?: boolean; beatenSeen?: number };
  /** Долг выше предела: банк предупредил (bankruptcy.ts). */
  debtWarning?: { seen: boolean };
  /** Бабушка уже выручила в этой игре: сколько погасила и видел ли игрок. */
  grandmaRescue?: { paid: number; seen: boolean };
  /** Магазин закрыт за долги — остаётся только начать заново. */
  bankrupt?: boolean;
  /** Сколько игр начато заново. */
  runs?: number;
  /**
   * Режим тестировщика (tester.ts, 16.11): игрок брал бесплатные монеты кнопкой. Навсегда — сервер по
   * этой пометке не пускает магазин в рейтинги и турнир (api/_lib/stats.ts).
   */
  tester?: true;
  /** За какую неделю уже забрана награда торговой недели и гильдии (platform/multiplayer.ts). */
  duelClaimed?: number;
  guildClaimed?: number;
  /** Ситуация с сотрудниками, ждущая решения (staffEvents.ts). */
  staffEvent?: StaffEvent;
  /** Карьера сотрудников (career.ts): «сотрудник месяца», доска почёта, повышения, управляющий филиалом. */
  career?: import('./career').CareerState;
  /** Район: о каких открытиях рассказали и кого поздравили (district.ts). */
  district?: DistrictState;
  /** Козни конкурента на улице (tricks.ts). */
  trick?: Trick;
  /** Ночные гости: долг студента, таксист рассказал о нас (nightGuests.ts). */
  nightGuests?: NightState;
  /** Готовые порции на полке «Еда» у входа (kitchen.ts; в старых сохранениях — «в витрине кухни», те же порции). */
  kitchen?: Partial<Record<DishId, number>>;
  /** Кладовая кухни (kitchen.ts): продукты, которые кухня сама закупила у поставщиков, — штук каждого. */
  pantry?: Partial<Record<ProductId, number>>;
  /** Без повара кухня готовит сама каждое утро (kitchen.ts autoCook); false — выключено игроком. */
  kitchenSelf?: boolean;
  /** Меню дня для повара (kitchen.ts): какие блюда готовить; не задано — «авто». */
  cookMenu?: DishId[];
  /** Идут выходные «Чёрной пятницы района» (rush.ts) и за какие выходные забран приз. */
  rush?: boolean;
  rushClaimed?: number;
  /** Турнир района (social.ts): за какую неделю забрана награда; полка памяти — открытки друзей и кубки. */
  leagueClaimed?: number;
  keepsakes?: import('./social').Keepsake[];
  /** «Позвать на помощь» (help.ts): в какой день друзья на подмоге и в какой день уже звал. */
  helpDay?: number;
  helpAsked?: number;
  /** «Заглянуть к конкуренту» (rival.ts): проделки у босса, позванные гости, беспорядок к открытию. */
  rival?: import('./rival').RivalState;
  /** Сезонный пропуск (pass.ts). */
  pass?: PassState;
  /** Поддержал автора звёздами (support.ts): самая щедрая ступень, ⭐. Принадлежит игроку. */
  supporter?: number;
  /** Питомцы за звёзды (pets.ts): купленные, кто в зале, имена. Только для красоты. Принадлежат игроку. */
  pets?: import('./pets').PetsState;
  /** Истории постоянных покупателей (tales.ts). */
  tales?: TalesState;
  /** Мечты соседей (dreams.ts): во что вложились, кому отказали и когда была последняя карточка. */
  dreams?: import('./dreams').DreamsState;
  /** Лицензия на пиво и сигареты (license.ts): с какого дня, нарушения, штрафы, последняя проверка. */
  license?: import('./license').LicenseState;
  /** Сценки дня (skits.ts): идущая история, законченные, прибавка гостей. */
  skits?: import('./skits').SkitsState;
  /** «Дело недели» (cases.ts): идущее дело с уликами и допросами, закрытые дела, «слава района». */
  cases?: import('./cases').CasesState;
  /** Хроники района после финала: истории постоянных, договор с кафе, летний помощник (arcs.ts). */
  arcs?: import('./arcs').ArcsState;
  /** «Эхо решений» (echoes.ts): что вернётся через недели и прибавка (или убыль) гостей от эха. */
  echoes?: import('./echoes').EchoesState;
  /** Наследие проданных магазинов (legacy.ts): очки и вечные бонусы. */
  legacy?: Legacy;
  /** Сколько должна добрая бабушка, которой дали хлеба в долг (special.ts). */
  grannyOwed?: number;
  /** Договор с кафе «Пончик» по соседству (cafe.ts). */
  cafe?: import('./cafe').CafeState;
  /** Гипермаркет «Гигант» за дорогой — после сюжета (giant.ts). */
  giant?: import('./giant').GiantState;
  /** Филиал в здании «Гиганта» (branch.ts): куплен после победы над ним, на последнем помещении. */
  branch?: import('./branch').BranchState;
  /** Второй магазин в Заречье (zarechye.ts): где работаем сегодня и второй магазин целиком. */
  zar?: import('./zarechye').ZarState;
  /** В какой день показали карточку «В Заречье пустует торговая улица» (и ответили «Потом» или открыли). */
  zarCard?: number;
  /** Альбом коллекций (collections.ts): собранное по наборам, закрытые наборы, новое в альбоме. */
  collections?: import('./collections').CollectionState;
  /** Что копится без игрока и ждёт его утром: сундучок выручки, письмо, заказ соседа (returns.ts). */
  ret?: import('./returns').ReturnState;
  /** Благоустройство района (hood.ts): что куплено и в какой день. */
  hood?: import('./hood').HoodState;
  /** Арендаторы комнат флигеля (tenants.ts): кто снимает, по порядку комнат. */
  tenants?: import('./tenants').TenantId[];
  /** Район (town.ts): общая цель недели — что забрано и когда победили. */
  town?: import('./town').TownState;
  /** Вторая отделка комнаты арендатора, его доверие (0…3) и чьи просьбы сегодня уже закрыты (tenants.ts). */
  tenantUp?: Partial<Record<import('./tenants').TenantId, 1>>;
  tenantPal?: Partial<Record<import('./tenants').TenantId, number>>;
  tenantAsk?: { day: number; done: import('./tenants').TenantId[] };
  /** Аренда флигеля (tenants.ts, 21.11): сколько заплатили в последний вечер (за какой день) и всего — для карточки «Арендаторы». */
  tenantLog?: { day: number; last: number; total: number };
  /** Сезонный торговец у входа (tenants.ts): кто и до какого дня стоит. */
  pitch?: { kind: import('./tenants').PitchKind; until: number };
  /** Стойка проката у входа (rental.ts, 13.11): как прошёл прошлый день и сколько принесла всего (27.11: без залога). */
  rental?: import('./rental').Rental;
  /** «Бабушкин двор» (garden.ts): сколько грядок, что принёс вчера и всего (старые сохранения - с урожаем по часам). */
  garden?: import('./garden').GardenState;
  /** Фургон выездной торговли (van.ts): сегодняшний выезд, итог прошлого. Нет поля — фургона нет. */
  van?: import('./van').VanState;
  /** Ученик из района (apprentice.ts), выпускники с лавками на улице и с какого дня снова предложить ученика. */
  appr?: import('./apprentice').Apprentice;
  apprGrads?: import('./apprentice').ApprGrad[];
  apprAsk?: number;
  /** Серая схема (grey.ts): сделки с Жорой, скрытые «хвосты», «договорённость» с проверяющим, опечатанный день. */
  grey?: import('./grey').GreyState;
  /** Ночная охрана: пёс Бобик, сторож и новость о ночных ворах (watch.ts). */
  security?: import('./watch').Security;
  /** Ломбард в подсобке (pawnshop.ts): вещи в залоге, полка «Разное», изъятое полицией. Нет поля — ещё не открывали. */
  pawn?: import('./pawnshop').PawnState;
  /** Конкурсы «Лучший магазин района, города…» — финал истории и звания (contest.ts). */
  contest?: import('./contest').ContestState;
  /** Сюжет «Папа и Соня»: сколько сцен показано (drama.ts). На экономику не влияет. */
  drama?: import('./drama').DramaState;
  /** Сколько ночных смен подряд отработано: Соня это замечает (drama.ts, sonyaNightNote). На экономику не влияет. */
  nightRun?: number;
  /** «Бабушкина тетрадь» — стержень сюжета (notebook.ts): пришла ли, ответ Эдуарду, строчка Сони. */
  nb?: import('./notebook').NotebookState;
  /** Праздники по настоящему календарю (live.ts): открытые открытки и когда заходил гость. */
  live?: import('./live').LiveState;
  /** Сезонные недели игрового года (weeks.ts): дорожки и вечер распродажи. */
  weeks?: import('./weeks').WeeksState;
  /** Ступень своей марки «От бабушки» (0 — нет, brand.ts). */
  brand?: number;
  /** Ступени линеек своей марки: варенье, соленья, пельмени, квас (lines.ts; нет — не открыты). */
  lines?: Partial<Record<LineId, number>>;
  /** Личные рекорды игрока (records.ts) — переживают новую игру. */
  records?: import('./records').Records;
  /** Очередь утренних новостей: одна за утро, остальные ждут (headlines.ts). */
  newsQ?: import('./headlines').NewsQueue;
  /** Последние мини-события дня — чтобы не повторялись подряд (live.ts). */
  liveRecent?: import('./minievents').LiveKind[];
  /** Автозаказ: включён ли, лимит и что купил сегодня (autoorder.ts). */
  autoOrder?: import('./autoorder').AutoOrder;
  /** Бабушкино обучение: false — показать (новая игра или «пройти заново»), нет поля — старое сохранение. */
  tourDone?: boolean;
  /**
   * Как начинал новичок (onboarding.ts, A/B): прежний обход вкладок или сразу в зале.
   * Нет поля — сохранение старше этого сравнения (или «Начать заново»): всё как раньше.
   * В newGame не добавлять: недостающие поля старых сохранений берутся из новой игры.
   */
  onboarding?: import('./onboarding').Cohort;
  /** Шаги первых минут и открытые вкладки утра (onboarding.ts). */
  onb?: import('./onboarding').OnbState;
  /** Бабушкино обучение: какой шаг идёт (tutorial.ts). Нет поля — старое сохранение без обучения. */
  tut?: import('./tutorial').TutState;
  /** Модели оборудования (номер модели; нет — начальная). */
  gear?: Partial<Record<GearId, number>>;
  /** Рейтинг доставки на дом 1..5 (delivery.ts); нет — 4 звезды. */
  deliveryRating?: number;
  /** Беда района (crisis.ts): идёт сейчас — и чем кончилась прошлая (новость утром, пауза до следующей). */
  crisis?: import('./crisis').CrisisState;
  crisisEnd?: import('./crisis').CrisisEnd;
  /** «Крыша» (racket.ts): пришли ли ребята, что решили, пакости и доля. Нет поля — ещё не приходили. */
  racket?: import('./racket').RacketState;
  /** Этажи здания (floors.ts, 13.11): какие открыты и отделка. Нет поля — этажей нет, всё как раньше. */
  floors?: import('./floors').FloorsState;
  /** Подвал (basement.ts): автоматы, склад-холодильник, «серая» подсобка, облава. Нет поля — внизу пусто. */
  basement?: import('./basement').BasementState;
  /** Второй этаж — магазин одежды (clothes.ts, 13.11): вещи на стойках, распродажа, продавец. Нет поля — наверху пусто. */
  clothes?: import('./clothes').ClothesState;
  /** Фудкорт на третьем этаже (foodcourt.ts, 13.11): точки еды, ответы на праздник и жалобу, прошлый вечер. Нет поля — пусто. */
  foodcourt?: import('./foodcourt').FoodcourtState;
  /** Доброе имя района −100…100 (goodwill.ts); нет поля — 0. */
  goodwill?: number;
  /** Жители района (residents.ts): сколько семей, последний переезд, кто из постоянных уехал или въехал. Нет поля — 12 семей. */
  residents?: import('./residents').ResidentsState;
  /** Район дорожает (gentrify.ts): престиж района 0…100 и ответ «для кого магазин». Нет поля — престиж 0. */
  gentrify?: import('./gentrify').GentState;
  /** Скупленная улица (estate.ts): какие помещения наши и кто в них. Нет поля — ничего не куплено. */
  estate?: import('./estate').EstateState;
  /** 0..5 звёзд, влияет на поток покупателей. */
  rating: number;
  /** Склад рядом с магазином: сюда приезжает закупка. */
  warehouse: Stock;
  shelves: Shelf[];
  prices: Record<ProductId, number>;
}

export interface Lifetime {
  served: number;
  caught: number;
  trashCleaned: number;
  bestCombo: number;
  /** Дней без единой жалобы (и хотя бы с 10 покупателями). */
  cleanDays: number;
  /** Счётчики новых механик (для достижений; в старых сохранениях их нет). */
  coffees?: number;
  burnt?: number;
  nights?: number;
  deliveries?: number;
  mice?: number;
  fairs?: number;
  wars?: number;
}

export const newLifetime = (): Lifetime => ({ served: 0, caught: 0, trashCleaned: 0, bestCombo: 0, cleanDays: 0 });

export interface DayStats {
  revenue: number;
  served: number;
  /** Ушли без покупки: не дождались кассы или не нашли товар. */
  lost: number;
  /** Купили, но остались недовольны: грязь, туалет, брак. */
  complaints: number;
  spoiled: number;
  /** На сколько украли воры. */
  stolen: number;
  /** Сколько воров поймали. */
  caught: number;
  /** Сколько унесли из кассы сотрудники «нечист на руку». */
  skimmed: number;
  /** Продано штук каждого товара — для заданий дня. */
  sold: Partial<Record<ProductId, number>>;
  /** Сколько мусора убрали. */
  trashCleaned: number;
  /** Самая длинная серия: покупатели, которых игрок пробил подряд, не заставив ждать у кассы (series.ts). */
  bestCombo: number;
  /** Чаевые за серию у кассы за день (входят в revenue; с 13.11 — вместе с чаевыми за ритм, tillRhythm.ts). */
  seriesTips?: number;
  /** Касса в ритме: сколько товаров проехало по ленте под касание и сколько из них пробито «Идеально». */
  beats?: number;
  perfects?: number;
  /** Премия за час пик без потерь (rushHour.ts; в revenue не входит — как награды заданий). */
  rushBonus?: number;
  /** Что заметили покупатели — для отзывов (reviews.ts). */
  notes?: Partial<Record<ReviewTopic, number>>;
  /** Выручка ночной смены (входит в revenue). */
  nightRevenue?: number;
  /** Сколько гостей за день привела реклама (ads.ts). */
  adGuests?: number;
  /**
   * 21.11: сколько всего зашло за день — в зал и «на бегу», пока зал был полон (traffic.ts), и сколько из вторых
   * купили. По ним итоги дня сверяются с утренним прогнозом, а реклама считает приведённых.
   */
  came?: number;
  quick?: number;
  /**
   * 21.11 (по разбору): из ушедших «не дождались кассы» — сколько стояли в очереди «на бегу» (traffic.ts). Её не видно
   * и касаниями не ускорить, поэтому час пик и испытание «без очереди» считают только очередь зала (losses.ts hallQueueLost).
   */
  quickQueue?: number;
  /** Хозяин один за кассой, зал полон — столько гостей заглянули и прошли мимо (не в обиде, рейтинг не трогают). */
  passed?: number;
  /** Счётчики новых механик за день. */
  fair?: boolean;
  coffees?: number;
  burnt?: number;
  deliveries?: number;
  /** Доставка за день: деньги за привезённое (с чаевыми), из них чаевые, сколько звонков пропустили или отклонили. */
  deliveryPay?: number;
  deliveryTips?: number;
  deliveryMissed?: number;
  mice?: number;
  /** Кухня: сколько порций продали и сколько раз хотели порцию (вместе с теми, кому не хватило). */
  dishes?: number;
  dishWanted?: number;
  /** Сколько кухня потратила за день на продукты в свою кладовую (утром и докупая днём). */
  kitchenSpent?: number;
  /** Дела менеджера зала за день: звонки, заказы на дом, срочный подвоз и экономия на нём (managerLog.ts). */
  mgr?: import('./managerLog').ManagerDayStats;
  /** Сделано сотрудниками за день по должностям: пробили, убрали, разложили, испекли (career.ts). */
  work?: Partial<Record<StaffRole, number>>;
  /** То же поштучно (без весов «сотрудника месяца») и сколько прошли по залу, точек мира (staffStats.ts). */
  deeds?: Partial<Record<StaffRole, number>>;
  walked?: Partial<Record<StaffRole, number>>;
  /** Почему ушли без покупки (losses.ts) и каких товаров не хватило или показались дорогими. */
  lostWhy?: Partial<Record<LostReason, number>>;
  missing?: Partial<Record<ProductId, number>>;
  pricey?: Partial<Record<ProductId, number>>;
  /** Сколько дел за день сделал ученик (apprentice.ts): упаковал покупок, разложил коробок, подсказал гостям. */
  appr?: number;
  /** Активные моменты дня (moments.ts): сколько показали, сколько поймали и сколько из них — искорки к рейтингу. */
  momentsShown?: number;
  moments?: number;
  momentStars?: number;
  /** Моменты этажей (floorLife.ts, 15.11): сколько позвали, сколько поймали и сколько денег они дали. */
  floorShown?: number;
  floorCaught?: number;
  floorMoney?: number;
}

export type LostReason = 'queue' | 'empty' | 'expensive' | 'eduard';

/** Учёт проданного (для заданий дня). */
export function recordSale(stats: DayStats, items: CartItem[]): void {
  for (const { id } of items) stats.sold[id] = (stats.sold[id] ?? 0) + 1;
}

export interface CartItem {
  id: ProductId;
  unit: Unit;
}

const fresh = (n: number): Unit[] => Array.from({ length: n }, () => ({ age: 0 }));

export const newGame = (): StoreState => ({
  day: 1,
  money: 150,
  level: 0,
  debt: START_DEBT,
  staff: [],
  ownerServed: 0,
  totalRevenue: 0,
  album: [],
  story: { chapter: 0, introSeen: false, ordersDone: 0, inspectionsPassed: 0 },
  tourDone: false,
  decor: newDecor(),
  history: [],
  achievements: [],
  lifetime: newLifetime(),
  gift: { lastDate: '', streak: 0 },
  rack: { level: 0, stock: 6 },
  registers: 1,
  ownerTill: true,
  rating: 3,
  warehouse: { bread: fresh(4), apples: fresh(4) },
  shelves: [
    { kind: 'bakery', level: 0, items: { bread: fresh(4) } },
    { kind: 'produce', level: 0, items: { apples: fresh(3), potatoes: fresh(3) } },
    // Вёдра для цветов у кассы — с самого начала, весной в них ставят букеты.
    { kind: 'florist', level: 0, items: {} },
  ],
  prices: { bread: 40, apples: 30, potatoes: 20, milk: 60, meat: 150, icecream: 55, tangerines: 40, flowers: 70, pumpkins: 45, watermelons: 60, water: 25, juice: 50, dumplings: 80, fish: 110, soap: 35, detergent: 99, pies: 45, buns: 40, honeycake: 110, jam: 75, pickles: 60, pelmeni: 130, kvass: 45, beer: 65, cigarettes: 150 },
});

export const storeLevel = (state: StoreState): StoreLevel => STORE_LEVELS[state.level];
export const nextStoreLevel = (state: StoreState): StoreLevel | undefined =>
  // В Заречье — своя, короткая лестница помещений (zarechye.ts).
  inZar(state) ? zarNextLevel(state) : state.level + 1 === HYPER_LEVEL && !state.branch ? undefined : STORE_LEVELS[state.level + 1];
/** Сколько мест на складе: по помещению и оборудованию склада (gear.ts). */
// Склад-холодильник в подвале (basement.ts) — ещё доля к складу помещения.
export const warehouseCapacity = (state: StoreState): number => levelWarehouse(state, storeLevel(state));
/**
 * Склад помещения lvl у этого игрока: оборудование склада и холодильник в подвале переезжают вместе с ним.
 * 27.11: карточка «Развития» писала базу помещения («склад 230»), а у игрока с автоскладом - 368.
 */
export const levelWarehouse = (state: StoreState, lvl: StoreLevel): number => Math.round(lvl.warehouse * (warehouseRoom(state) + coldRoom(state)));
export const freeSlots = (state: StoreState): number => storeLevel(state).slots - state.shelves.filter((s) => !isFixture(s)).length;

export const emptyDayStats = (): DayStats => ({
  revenue: 0,
  served: 0,
  lost: 0,
  complaints: 0,
  spoiled: 0,
  stolen: 0,
  caught: 0,
  skimmed: 0,
  sold: {},
  trashCleaned: 0,
  bestCombo: 0,
  notes: {},
});

// ---------- Подсчёты ----------

const countStock = (stock: Stock): number => Object.values(stock).reduce((sum, units) => sum + (units?.length ?? 0), 0);

/**
 * Занято мест на складе. 27.11: кузов фургона мест склада больше не держит — груз фургон берёт сам, у поставщика,
 * и остатка на склад не привозит (van.ts).
 */
export const warehouseCount = (state: StoreState): number => countStock(state.warehouse);
export const warehouseOf = (state: StoreState, id: ProductId): number => state.warehouse[id]?.length ?? 0;
export const shelfCapacity = (shelf: Shelf): number => SHELF_LEVELS[shelf.level].capacity;
export const shelfCount = (shelf: Shelf): number => countStock(shelf.items);
export const shelfFree = (shelf: Shelf): number => shelfCapacity(shelf) - shelfCount(shelf);
export const canPlace = (id: ProductId, shelf: Shelf): boolean => PRODUCTS[id].category === shelf.kind;

/** Сколько штук товара стоит на всех полках. */
export const onShelves = (state: StoreState, id: ProductId): number =>
  state.shelves.reduce((sum, shelf) => sum + (shelf.items[id]?.length ?? 0), 0);

/** Индекс полки, куда идти за этим товаром (первая, где он есть, иначе первая подходящая). */
export function shelfFor(state: StoreState, id: ProductId): number {
  const withStock = state.shelves.findIndex((s) => (s.items[id]?.length ?? 0) > 0);
  return withStock >= 0 ? withStock : state.shelves.findIndex((s) => canPlace(id, s));
}

/** Товары, для которых в магазине есть подходящая полка: только их и ищут покупатели. */
export const sellableProducts = (state: StoreState): ProductId[] =>
  PRODUCT_IDS.filter((id) => productAvailable(id, state.day) && ownProductOpen(state, id) && state.shelves.some((s) => canPlace(id, s)));

// ---------- Цены и спрос ----------

/**
 * Вероятность, что покупатель возьмёт товар при такой цене.
 * Дешевле базовой — берут охотнее (в два раза дешевле → 100%).
 * Дороже — спрос падает круто: +20% → 55%, +50% → 25%, +75% и выше → почти никто.
 * Так выгоднее всего держать цену чуть выше базовой, а задирать её — себе дороже.
 */
export function buyChance(price: number, basePrice: number): number {
  const ratio = price / basePrice;
  const chance = ratio <= 1 ? 0.75 + 0.5 * (1 - ratio) : 0.75 - (ratio - 1);
  return Math.min(1, Math.max(0.02, chance));
}

/** Цена считается «дешёвой» (хвалят в отзывах), если она ниже ожидаемой хотя бы на столько. */
export const CHEAP_RATIO = 0.85;

/**
 * Слава о ценах: магазин, где в среднем дешевле обычного, зовёт больше гостей, дорогой — меньше.
 * Средняя цена на 10% ниже обычной — гостей на 6% больше; в пределах ±15%.
 */
export function priceAppeal(state: StoreState): number {
  const ids = sellableProducts(state);
  if (!ids.length) return 1;
  const avg = ids.reduce((sum, id) => sum + state.prices[id] / PRODUCTS[id].basePrice, 0) / ids.length;
  return Math.min(1.15, Math.max(0.85, 1 + (1 - avg) * 0.6));
}

export const unitSalePrice = (state: StoreState, id: ProductId, unit: Unit): number => {
  // Вечер «Ночи распродаж» (weeks.ts): всё на 20% дешевле. «Акции дня» больше нет (02.11: в минус по марже).
  const price = saleOn(state) ? Math.max(1, Math.round(state.prices[id] * SALE_DISCOUNT)) : state.prices[id];
  return unit.markdown ? Math.max(1, Math.round(price * MARKDOWN)) : price;
};

export function setPrice(state: StoreState, id: ProductId, price: number): StoreState {
  const clamped = Math.max(PRICE_STEP, Math.min(PRODUCTS[id].basePrice * 3, price));
  return { ...state, prices: { ...state.prices, [id]: clamped } };
}

// ---------- Закупка и склад ----------

/**
 * Покупка у поставщика: товар приезжает на склад (на полки его раскладывает shelveAll). bad — партия оказалась бракованной,
 * штуки ждут решения игрока (см. resolveBadBatch).
 * Возвращает null, если не хватает денег или места на складе.
 */
export function buyStock(state: StoreState, id: ProductId, qty: number, unitPrice: number, bad = false): StoreState | null {
  // Старые связи с поставщиками (наследие) — скидка на всю закупку.
  const total = Math.round(qty * unitPrice * legacyPurchase(state));
  if (qty <= 0 || total > state.money || warehouseCount(state) + qty > warehouseCapacity(state)) return null;
  const units: Unit[] = Array.from({ length: qty }, () => (bad ? { age: 0, bad: true, pending: true } : { age: 0 }));
  return {
    ...state,
    money: state.money - total,
    warehouse: { ...state.warehouse, [id]: [...(state.warehouse[id] ?? []), ...units] },
  };
}

export type BadBatchChoice = 'shelf' | 'markdown' | 'return';

/** Решение по бракованной партии на складе: оставить как есть, уценить или вернуть поставщику. */
export function resolveBadBatch(state: StoreState, id: ProductId, choice: BadBatchChoice, unitPrice: number): StoreState {
  const units = state.warehouse[id] ?? [];
  if (choice === 'return') {
    const returned = units.filter((u) => u.pending).length;
    return {
      ...state,
      money: state.money + Math.round(returned * unitPrice * RETURN_REFUND),
      warehouse: { ...state.warehouse, [id]: units.filter((u) => !u.pending) },
    };
  }
  const resolved = units.map((u) =>
    u.pending ? { age: u.age, bad: true, ...(choice === 'markdown' ? { markdown: true } : {}) } : u,
  );
  return { ...state, warehouse: { ...state.warehouse, [id]: resolved } };
}

/**
 * Переносит товар со склада на полку: самые старые штуки, только подходящего типа,
 * не больше свободного места и не больше limit. Если товар не указан — раскладывает
 * все подходящие товары по очереди, чтобы на полке было всего понемногу.
 */
export function moveToShelf(
  state: StoreState,
  shelfIndex: number,
  id?: ProductId,
  limit = Infinity,
): { state: StoreState; moved: number } {
  const shelf = state.shelves[shelfIndex];
  if (!shelf) return { state, moved: 0 };
  const candidates = (id ? [id] : PRODUCT_IDS).filter((p) => canPlace(p, shelf));
  const warehouse: Stock = { ...state.warehouse };
  const items: Stock = { ...shelf.items };
  let room = Math.min(shelfFree(shelf), limit);
  let moved = 0;

  let progress = true;
  while (room > 0 && progress) {
    progress = false;
    for (const p of candidates) {
      const [unit, ...rest] = warehouse[p] ?? [];
      if (!unit || room === 0 || unit.pending) continue;
      warehouse[p] = rest;
      items[p] = [...(items[p] ?? []), unit];
      room--;
      moved++;
      progress = true;
    }
  }
  if (moved === 0) return { state, moved };
  const shelves = state.shelves.map((s, i) => (i === shelfIndex ? { ...s, items } : s));
  return { state: { ...state, warehouse, shelves }, moved };
}

/**
 * Разложить со склада всё, что влезает на полки (самое старое — первым). Так работает
 * закупка (купленное сразу встаёт на полки, лишнее — на склад) и утро (за ночь склад
 * доливает полки). Просроченное сюда не попадает: оно списывается ночью.
 */
export function shelveAll(state: StoreState): StoreState {
  let next = state;
  next.shelves.forEach((_, i) => (next = moveToShelf(next, i).state));
  return next;
}

// ---------- Полки ----------

/** Вёдра с цветами улучшаются только раз: товар сезонный, больше мест не окупится (и букетов в вёдрах — 9). */
export const FIXTURE_MAX_LEVEL = 1;
/** Ларь с мороженым растёт вместе с магазином, как обычная полка (было — только раз). */
export const ICEBOX_MAX_LEVEL = 3;
// Витрина 18+ растёт, как ларь: в большом магазине пива и сигарет берут больше.
const fixtureMax = (kind: Category): number => (kind === 'icebox' || kind === 'license' ? ICEBOX_MAX_LEVEL : FIXTURE_MAX_LEVEL);

export function upgradeCost(shelf: Shelf): number | null {
  if (SHELF_KINDS[shelf.kind].fixture && shelf.level >= fixtureMax(shelf.kind)) return null;
  return SHELF_LEVELS[shelf.level + 1]?.cost ?? null;
}

export function upgradeShelf(state: StoreState, shelfIndex: number): StoreState | null {
  const shelf = state.shelves[shelfIndex];
  const cost = shelf && upgradeCost(shelf);
  if (!shelf || cost === null || cost > state.money) return null;
  const shelves = state.shelves.map((s, i) => (i === shelfIndex ? { ...s, level: s.level + 1 } : s));
  return { ...state, money: state.money - cost, shelves };
}

export function buyShelf(state: StoreState, kind: Category): StoreState | null {
  const price = SHELF_KINDS[kind].price;
  // Ларь и цветы — по одному, на своём месте; обычной полке нужно свободное место в зале.
  const room = SHELF_KINDS[kind].fixture ? fixtureIndex(state, kind) < 0 : freeSlots(state) > 0;
  if (!room || price > state.money || !shelfKindOpen(state, kind)) return null;
  return { ...state, money: state.money - price, shelves: [...state.shelves, { kind, level: 0, items: {} }] };
}

/**
 * Сохранения до ларя с мороженым: мороженое стояло в молочном холодильнике, цветы — на овощном
 * прилавке. Переносим их в ларь и вёдра у кассы (что не влезло — на склад), вёдра ставим всем,
 * а тем, у кого был молочный холодильник (legacy), — ещё и ларь, чтобы летом мороженое не пропало.
 */
/** Полка своей марки сразу большая (24 места): на ней четыре линейки. */
export const BRAND_SHELF_LEVEL = 3;

export function normalizeShelves(state: StoreState, legacy = false): StoreState {
  const shelves: Shelf[] = state.shelves.map((s) => ({ ...s, items: { ...s.items } }));
  if (!shelves.some((s) => s.kind === 'florist')) shelves.push({ kind: 'florist', level: 0, items: {} });
  // Открыта своя марка — у входа её полка (товар линеек с обычных полок переедет на неё ниже).
  if (Object.values(state.lines ?? {}).some((tier) => (tier ?? 0) > 0) && !shelves.some((s) => s.kind === 'brand')) shelves.push({ kind: 'brand', level: BRAND_SHELF_LEVEL, items: {} });
  if (legacy && !shelves.some((s) => s.kind === 'icebox') && shelves.some((s) => s.kind === 'dairy')) shelves.push({ kind: 'icebox', level: 0, items: {} });
  const warehouse: Stock = { ...state.warehouse };
  let moved = false;
  for (const shelf of shelves) {
    for (const id of PRODUCT_IDS) {
      const units = shelf.items[id];
      if (!units?.length || canPlace(id, shelf)) continue;
      moved = true;
      delete shelf.items[id];
      let left = units;
      const home = shelves.find((s) => canPlace(id, s));
      if (home) {
        const fit = left.slice(0, Math.max(0, shelfFree(home)));
        home.items[id] = [...(home.items[id] ?? []), ...fit];
        left = left.slice(fit.length);
      }
      if (left.length) warehouse[id] = [...(warehouse[id] ?? []), ...left];
    }
  }
  if (!moved && shelves.length === state.shelves.length) return state;
  return { ...state, shelves, warehouse };
}

/** Сколько вернут за полку: половина цены самой полки и её улучшений. */
export function shelfResale(shelf: Shelf): number {
  const upgrades = SHELF_LEVELS.slice(1, shelf.level + 1).reduce((sum, l) => sum + l.cost, 0);
  return Math.round((SHELF_KINDS[shelf.kind].price + upgrades) * SHELF_RESALE);
}

/** Продать полку, чтобы освободить место под другую. Товар с неё уходит на склад (что не влезло — пропадает). */
export function sellShelf(state: StoreState, shelfIndex: number): StoreState | null {
  const shelf = state.shelves[shelfIndex];
  // Вёдра для цветов у кассы бесплатные — их не продают.
  if (!shelf || (isFixture(shelf) && !SHELF_KINDS[shelf.kind].price)) return null;
  const warehouse: Stock = { ...state.warehouse };
  let room = warehouseCapacity(state) - warehouseCount(state);
  for (const id of PRODUCT_IDS) {
    const units = shelf.items[id] ?? [];
    const kept = units.slice(0, Math.max(0, room));
    room -= kept.length;
    if (kept.length) warehouse[id] = [...(warehouse[id] ?? []), ...kept];
  }
  return {
    ...state,
    money: state.money + shelfResale(shelf),
    warehouse,
    shelves: state.shelves.filter((_, i) => i !== shelfIndex),
  };
}

/**
 * Убрать полку в запас: товар с неё уходит на склад. Если на складе не хватит места — нельзя
 * (товар не выбрасываем). Ларь и цветы стоят на своих местах — их не убирают.
 */
export function storeShelf(state: StoreState, shelfIndex: number): StoreState | null {
  const shelf = state.shelves[shelfIndex];
  if (!shelf || isFixture(shelf)) return null;
  const units = PRODUCT_IDS.reduce((sum, id) => sum + (shelf.items[id]?.length ?? 0), 0);
  if (units > warehouseCapacity(state) - warehouseCount(state)) return null;
  const warehouse: Stock = { ...state.warehouse };
  for (const id of PRODUCT_IDS) {
    const moved = shelf.items[id] ?? [];
    if (moved.length) warehouse[id] = [...(warehouse[id] ?? []), ...moved];
  }
  return {
    ...state,
    warehouse,
    shelves: state.shelves.filter((_, i) => i !== shelfIndex),
    storedShelves: [...(state.storedShelves ?? []), { kind: shelf.kind, level: shelf.level, items: {} }],
  };
}

/** Поставить полку из запаса на свободное место в зале. */
export function placeStored(state: StoreState, k: number): StoreState | null {
  const shelf = state.storedShelves?.[k];
  if (!shelf || freeSlots(state) <= 0 || !shelfKindOpen(state, shelf.kind)) return null;
  const rest = state.storedShelves!.filter((_, i) => i !== k);
  return { ...state, shelves: [...state.shelves, shelf], storedShelves: rest.length ? rest : undefined };
}

// ---------- Помещение и долг ----------

/**
 * Расширение магазина. Нельзя, пока висит долг. Запоминаем, откуда переехали: первый счёт — по старой
 * аренде («новоселье»), иначе стройка, полки и новая аренда разом загоняли в долг с пени. Два переезда
 * до счетов — счёт по тому помещению, где встретили прошлые счета.
 */
export function expandStore(state: StoreState): StoreState | null {
  const next = nextStoreLevel(state);
  if (!next || state.debt > 0 || next.cost > state.money) return null;
  const moved = { ...state, money: state.money - next.cost, level: state.level + 1, movedFrom: state.movedFrom ?? state.level };
  // Переезд в гипермаркет: филиал помнит день — его образец выручки считает гипермаркетом только дни после него (branch.ts).
  return moved.level === HYPER_LEVEL && state.branch ? { ...moved, branch: { ...state.branch, moved: state.day } } : moved;
}

/** Помещение, по которому придёт ближайший счёт за аренду и коммуналку: после переезда — старое. */
export const billLevel = (state: StoreState): number => Math.min(state.level, state.movedFrom ?? state.level);

export function payDebt(state: StoreState, amount: number): StoreState | null {
  const paid = Math.min(amount, state.debt, state.money);
  if (paid <= 0) return null;
  return { ...state, money: state.money - paid, debt: state.debt - paid };
}

/** Счета за месяц. */
export interface Bill {
  rent: number;
  utilities: number;
  /** Свет помещения + холодильники. */
  power: number;
  salaries: number;
  /** Платёж по кредиту. */
  debt: number;
  /** Платёж банку (bank.ts). */
  loan?: number;
  /** «Новоселье»: аренда и коммуналка — ещё по старому помещению. */
  housewarming?: boolean;
}

/** Холодильник включён: ларь с мороженым работает только летом, остальные — всегда. */
export function fridgeOn(state: StoreState, shelf: Shelf): boolean {
  const kind = SHELF_KINDS[shelf.kind];
  return kind.fridge && (!kind.seasonal || productAvailable(kind.seasonal, state.day));
}

export function monthlyBill(state: StoreState): Bill {
  const level = storeLevel(state);
  // Аренда и коммуналка — по старому помещению, если переехали после прошлых счетов; свет — уже новый.
  const old = billLevel(state);
  const fridges = state.shelves.filter((s) => fridgeOn(state, s)).length;
  // Два магазина (zarechye.ts): каждый платит за дни месяца, что в нём работали; без Заречья доля — 1.
  const share = state.zar ? zarBillShare(state, state.zar.at) : 1;
  const other = zarAwayBill(state);
  const part = (n: number) => Math.round(n * share);
  // Район подорожал (gentrify.ts, 13.11): аренда и коммуналка магазина в Центре — на несколько процентов выше.
  const dear = gentBill(state);
  return {
    rent: part(STORE_LEVELS[old].rent * dear) + other.rent,
    utilities: part(STORE_LEVELS[old].utilities * dear) + other.utilities,
    // Свет в зале дешевле с LED, холодильники — с новыми моделями (gear.ts; солнечные панели убраны 02.11).
    // Склад-холодильник в подвале (basement.ts) гудит как ещё один холодильник.
    power: part(Math.round(level.power * lightsPower(state) + fridges * FRIDGE_POWER * fridgePower(state) + coldPower(state))) + other.power,
    salaries: part(state.staff.reduce((sum, m) => sum + m.wage, 0)) + other.salaries,
    debt: Math.min(DEBT_PAYMENT, state.debt),
    loan: loanDue(state),
    ...(old < state.level ? { housewarming: true } : {}),
  };
}

export const billTotal = (b: Bill): number => b.rent + b.utilities + b.power + b.salaries + b.debt + (b.loan ?? 0);

export const monthOf = (day: number): number => Math.ceil(day / MONTH_DAYS);
/** Сколько дней до счетов: 0 — счета придут сегодня вечером. */
export const daysUntilBill = (day: number): number => (MONTH_DAYS - (day % MONTH_DAYS)) % MONTH_DAYS;

/** Оплата счетов. Если денег не хватает, недостача с пени уходит в долг. */
export function payBill(state: StoreState): { state: StoreState; bill: Bill; shortfall: number } {
  const bill = monthlyBill(state);
  const total = billTotal(bill);
  const paid = Math.min(total, Math.max(0, state.money));
  const shortfall = total - paid;
  const penalty = Math.round(shortfall * LATE_PENALTY);
  // Новоселье — на один счёт: дальше аренда по новому помещению.
  const { movedFrom: _movedFrom, ...cleared } = state;
  // Второй магазин (zarechye.ts) тоже заплатил свою долю — его «новоселье» тоже кончилось.
  const rest = cleared.zar?.away.movedFrom !== undefined ? { ...cleared, zar: { ...cleared.zar, away: Object.fromEntries(Object.entries(cleared.zar.away).filter(([k]) => k !== 'movedFrom')) } } : cleared;
  return {
    // Платёж банку засчитан в любом случае: не хватило — недостача ушла в долг вместе со счетами.
    state: afterLoanPayment({ ...rest, money: state.money - paid, debt: state.debt - bill.debt + shortfall + penalty }, bill.loan ?? 0),
    bill,
    shortfall,
  };
}

// ---------- Продажа ----------

/** Покупатель берёт с полки самую старую штуку. Возвращает null, если товара нет. */
export function takeFromShelf(
  state: StoreState,
  shelfIndex: number,
  id: ProductId,
): { state: StoreState; unit: Unit } | null {
  const shelf = state.shelves[shelfIndex];
  const [unit, ...rest] = shelf?.items[id] ?? [];
  if (!unit) return null;
  const shelves = state.shelves.map((s, i) => (i === shelfIndex ? { ...s, items: { ...s.items, [id]: rest } } : s));
  return { state: { ...state, shelves }, unit };
}

/** Покупатель ушёл из очереди: товар возвращается на свою полку, а если там нет места — на склад. */
export function returnToShelf(state: StoreState, items: CartItem[]): StoreState {
  let next = state;
  for (const { id, unit } of items) {
    const index = next.shelves.findIndex((s) => canPlace(id, s) && shelfFree(s) > 0);
    if (index >= 0) {
      next = {
        ...next,
        shelves: next.shelves.map((s, i) =>
          i === index ? { ...s, items: { ...s.items, [id]: [unit, ...(s.items[id] ?? [])] } } : s,
        ),
      };
    } else {
      next = { ...next, warehouse: { ...next.warehouse, [id]: [unit, ...(next.warehouse[id] ?? [])] } };
    }
  }
  return next;
}

/** markup — ночная наценка (цена на ценнике × markup, округляя вверх). */
export function checkout(state: StoreState, items: CartItem[], markup = 1): { state: StoreState; total: number } {
  const total = items.reduce((sum, { id, unit }) => sum + Math.ceil(unitSalePrice(state, id, unit) * markup), 0);
  return { state: { ...state, money: state.money + total }, total };
}

/** В корзине есть брак без уценки — покупатель может пожаловаться. */
export const hasUnmarkedBad = (items: CartItem[]): boolean => items.some(({ unit }) => unit.bad && !unit.markdown);

// ---------- Конец дня ----------

/**
 * Сколько довольных нужно, чтобы рейтинг не падал. У звёздного магазина планка выше (0,7),
 * у отстающего — ниже (0,55): иначе, раз упав, рейтинг уже не поднять (видно в симуляторе).
 */
export const ratingTarget = (rating: number): number => 0.55 + 0.03 * rating;

/**
 * Ушедший из-за цены злится вдвое меньше, чем не нашедший товар: «дороговато» — не «пусто».
 * Иначе цена чуть выше разумной запускала спираль: ушли — рейтинг упал — гостей меньше — магазин
 * закрылся (в симуляторе: +10% к ценам — богаче всех, +20% — рейтинг 0,2 и банкротства).
 */
export const PRICE_FORGIVE = 0.5;

/**
 * Пришедшие по рекламе и ушедшие ни с чем злятся вдвое меньше: зашли из любопытства, а не к «своему»
 * магазину. Иначе большая реклама в тесном магазине только роняла бы рейтинг (видно в симуляторе).
 */
export const AD_FORGIVE = 0.5;

/**
 * 21.11, трафик: гости «на бегу», не дождавшиеся кассы (traffic.ts, stats.quickQueue), в рейтинг идут на четверть.
 * Они в зал не заходили и магазина толком не видели — иначе реклама в людный день роняла рейтинг на 0,2 за вечер
 * (замер: Универмаг с ТВ — 539 ушли, рейтинг −0,2), и спираль «больше гостей — ниже рейтинг» съедала смысл рекламы.
 */
export const QUICK_FORGIVE = 0.25;

/** 0..1: доля довольных посетителей. Жалоба считается за «полпокупателя». */
export function satisfaction(stats: DayStats, lostWeight = 1): number {
  const priced0 = Math.max(0, stats.lost - Math.min(stats.lost, stats.lostWhy?.expensive ?? 0) * (1 - PRICE_FORGIVE));
  const priced = Math.max(0, priced0 - Math.min(priced0, stats.quickQueue ?? 0) * (1 - QUICK_FORGIVE));
  const lost = Math.max(0, priced - Math.min(priced, stats.adGuests ?? 0) * AD_FORGIVE);
  const visitors = stats.served + lost * lostWeight;
  if (visitors === 0) return 0.5;
  return Math.max(0, (stats.served - stats.complaints * 0.5) / visitors);
}

/**
 * С картой лояльности «свои», ушедшие ни с чем, прощают: в рейтинг они идут на треть легче —
 * завтра вернутся (upgrades.ts → loyalty).
 */
export const LOYALTY_FORGIVE = 0.65;

/**
 * Сколько дней проживёт штука: брак портится на день раньше, а молочка и мясо в хороших
 * холодильниках — дольше (fresh — сколько дней добавляют холодильники, gear.ts).
 */
export const unitLife = (id: ProductId, unit: Unit, fresh = 0): number =>
  Math.max(1, PRODUCTS[id].shelfLife + (SHELF_KINDS[PRODUCTS[id].category].fridge ? fresh : 0) - (unit.bad ? 1 : 0));

/** Сколько штук в этом запасе испортится этой ночью (и ещё не уценено). */
export const expiringIn = (state: StoreState, stock: Stock): number =>
  PRODUCT_IDS.reduce((sum, id) => sum + (stock[id] ?? []).filter((u) => !u.markdown && !u.pending && u.age + 1 >= unitLife(id, u, fridgeLife(state))).length, 0);

/** Сколько штук испортится этой ночью (и ещё не уценено). */
export function expiringCount(state: StoreState): number {
  return expiringIn(state, state.warehouse) + state.shelves.reduce((sum, s) => sum + expiringIn(state, s.items), 0);
}

/**
 * Вечерняя уценка (сама у всех с 02.11; раньше — электронные ценники и кнопка «Уценить»): уценить из того,
 * что испортится ночью, только лишнее — сверх того,
 * что ещё успеют купить по полной цене (expected: сколько штук товара продадут до закрытия).
 * Покупатели берут сначала старое, поэтому первые expected штук продадутся и так.
 */
export function markdownSurplus(state: StoreState, expected: (id: ProductId) => number): { state: StoreState; count: number } {
  let count = 0;
  const fresh = fridgeLife(state);
  const expiring = (u: Unit, id: ProductId) => !u.markdown && !u.pending && u.age + 1 >= unitLife(id, u, fresh);
  // Сколько уценить по каждому товару.
  const quota: Partial<Record<ProductId, number>> = {};
  for (const id of PRODUCT_IDS) {
    const all = [...(state.warehouse[id] ?? []), ...state.shelves.flatMap((s) => s.items[id] ?? [])];
    const n = all.filter((u) => expiring(u, id)).length - Math.ceil(expected(id));
    if (n > 0) quota[id] = n;
  }
  const mark = (stock: Stock): Stock => {
    const next: Stock = {};
    for (const id of PRODUCT_IDS) {
      const units = stock[id];
      if (!units) continue;
      next[id] = units.map((u) => {
        if (!quota[id] || !expiring(u, id)) return u;
        quota[id]!--;
        count++;
        return { ...u, markdown: true };
      });
    }
    return next;
  };
  // Сначала полки (там уценку видно сразу), потом склад.
  const shelves = state.shelves.map((s) => ({ ...s, items: mark(s.items) }));
  const next = { ...state, shelves, warehouse: mark(state.warehouse) };
  return { state: count ? next : state, count };
}

function ageStock(stock: Stock, fresh: number, by: Partial<Record<ProductId, number>> = {}): { stock: Stock; spoiled: number } {
  let spoiled = 0;
  const next: Stock = {};
  for (const id of PRODUCT_IDS) {
    const units = stock[id];
    if (!units) continue;
    const aged = units.map((u) => ({ ...u, age: u.age + 1 }));
    const kept = aged.filter((u) => u.age < unitLife(id, u, fresh));
    spoiled += aged.length - kept.length;
    if (aged.length > kept.length) by[id] = (by[id] ?? 0) + aged.length - kept.length;
    next[id] = kept;
  }
  return { stock: next, spoiled };
}

export interface NightResult {
  state: StoreState;
  spoiled: number;
  /** Что именно испортилось (для отчёта). */
  spoiledBy: Partial<Record<ProductId, number>>;
  /** Счета, если сегодня конец месяца. */
  bill: Bill | null;
  /** Сколько не хватило на счета (ушло в долг с пени). */
  shortfall: number;
  /** Сколько унесли из кассы сотрудники «нечист на руку». */
  skimmed: number;
}

/** Просрочка в приют: за каждые 10 штук +0.03 к рейтингу, но не больше 0.06 за ночь. */
export const donationRating = (units: number): number => Math.min(0.06, Math.floor(units / 10) * 0.03);
export const toggleDonate = (state: StoreState): StoreState => ({ ...state, donate: !state.donate });

/**
 * Ночь: товар стареет и портится (и на складе, и на полках), рейтинг двигается
 * от довольства покупателей, в конце месяца приходят счета.
 */
export function endDay(state: StoreState, stats: DayStats): NightResult {
  const spoiledBy: Partial<Record<ProductId, number>> = {};
  const warehouse = ageStock(state.warehouse, fridgeLife(state), spoiledBy);
  let spoiled = warehouse.spoiled;
  const shelves = state.shelves.map((shelf) => {
    const aged = ageStock(shelf.items, fridgeLife(state), spoiledBy);
    spoiled += aged.spoiled;
    return { ...shelf, items: aged.stock };
  });
  // Полка уценки тоже стареет: что не купили — портится.
  const bargain = state.bargain ? ageStock(state.bargain, fridgeLife(state), spoiledBy) : null;
  if (bargain) spoiled += bargain.spoiled;
  const donated = state.donate ? spoiled : 0;
  const rating = Math.min(5, Math.max(0, state.rating + (satisfaction(stats, state.upgrades?.includes('loyalty') ? LOYALTY_FORGIVE : 1) - ratingTarget(state.rating)) * 0.5 + donationRating(donated)));
  const skimmed = Math.min(Math.max(0, state.money), skimmedToday(state, stats.revenue));
  const aged = {
    ...state,
    day: state.day + 1,
    money: state.money - skimmed,
    totalRevenue: state.totalRevenue + stats.revenue,
    history: [...(state.history ?? []), stats.revenue].slice(-HISTORY_DAYS),
    rating: Math.round(rating * 100) / 100,
    warehouse: warehouse.stock,
    shelves,
    ...(bargain ? { bargain: bargain.stock } : {}),
  };
  if (daysUntilBill(state.day) !== 0) return { state: aged, spoiled, spoiledBy, bill: null, shortfall: 0, skimmed };
  const paid = payBill(aged);
  // Зарплату выплатили — сотрудники набираются опыта (ставка растёт сама вместе с навыком).
  const promoted = { ...paid.state, staff: monthForStaff(paid.state.staff) };
  return { state: promoted, spoiled, spoiledBy, bill: paid.bill, shortfall: paid.shortfall, skimmed };
}

/** Гостей за день в ларьке при 3★ — с этого рейтинга начинается игра. */
export const BASE_GUESTS = 20;
/** Каждая звезда рейтинга — в e^0.46 ≈ 1.6 раза больше гостей. */
export const RATING_GUESTS = 0.46;

/**
 * Секунд между появлениями покупателей. Рейтинг решает очень многое: в ларьке при 2★ — ~12
 * гостей за день, при 3★ — 20, при 4★ — ~35, при 5★ — ~60; большой магазин привлекает больше.
 */
export const spawnInterval = (rating: number, level = 0): number =>
  DAY_SECONDS / (BASE_GUESTS * Math.exp(RATING_GUESTS * (rating - 3)) * STORE_LEVELS[level].guests);

/** Примерно столько гостей придёт за день. */
export const expectedGuests = (rating: number, level = 0): number => Math.round(DAY_SECONDS / spawnInterval(rating, level));

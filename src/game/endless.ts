// Бесконечная игра: задания дня, сезоны, альбом редких гостей и звание магазина.
// Всё случайное зависит от номера дня — перезапуск игры ничего не меняет.

import type { TextKey } from '../i18n/ru';
import {
  monthOf,
  onShelves,
  homemade,
  PRODUCTS,
  restricted,
  sellableProducts,
  seasonalDemand,
  lateRevenue,
  type DayStats,
  type ProductId,
  type StoreState,
} from './economy';
import { rng } from './random';
import { gentTolerance } from './gentrify';

// ---------------------------------------------------------------- сезоны

export type SeasonId = 'newyear' | 'bbq' | 'school' | 'harvest';

export interface Season {
  id: SeasonId;
  nameKey: TextKey;
  descKey: TextKey;
  icon: string;
  /** Множитель потока гостей. */
  guests: number;
  /** Каких товаров хотят чаще (вес при выборе корзины). */
  demand: Partial<Record<ProductId, number>>;
  /** К ценам терпимее: базовая цена в глазах покупателя ×tolerance. */
  priceTolerance: number;
}

export const SEASONS: Record<SeasonId, Season> = {
  newyear: { id: 'newyear', nameKey: 'season.newyear', descKey: 'season.newyear.desc', icon: '🎄', guests: 1.25, demand: {}, priceTolerance: 1.1 },
  bbq: { id: 'bbq', nameKey: 'season.bbq', descKey: 'season.bbq.desc', icon: '🍖', guests: 1.1, demand: { meat: 2.5, bread: 1.8 }, priceTolerance: 1 },
  school: { id: 'school', nameKey: 'season.school', descKey: 'season.school.desc', icon: '🎒', guests: 1.1, demand: { milk: 2.5, apples: 1.8 }, priceTolerance: 1 },
  harvest: { id: 'harvest', nameKey: 'season.harvest', descKey: 'season.harvest.desc', icon: '🧺', guests: 1.15, demand: { potatoes: 2.2, apples: 1.6 }, priceTolerance: 1.05 },
};

const SEASON_ORDER: SeasonId[] = ['newyear', 'bbq', 'school', 'harvest'];
/** Каждый такой по счёту месяц — праздничный. */
export const SEASON_EVERY = 4;

export function seasonFor(day: number): Season | null {
  const month = monthOf(day);
  if (month % SEASON_EVERY !== 0) return null;
  return SEASONS[SEASON_ORDER[(month / SEASON_EVERY - 1) % SEASON_ORDER.length]];
}

/**
 * Корзина покупателя: 1–2 разных товара, в сезон любимые товары выбирают чаще.
 * demand — спрос дня сверх сезона (погода, ценовая война, запах хлеба; см. demand.ts).
 */
export function pickWanted(state: StoreState, random: () => number, count: number, demand: (id: ProductId) => number = () => 1): ProductId[] {
  const season = seasonFor(state.day);
  // Свою выпечку «От бабушки» и банки своей марки (lines.ts) хотят, когда видят на полке: за ними не идут специально,
  // и если пекарь не успел — никто не уходит ни с чем.
  const pool = sellableProducts(state)
    .filter((id) => !homemade(id) || onShelves(state, id) > 0)
    .map((id) => ({ id, w: (season?.demand[id] ?? 1) * seasonalDemand(id, state.day) * demand(id) }));
  const picked: ProductId[] = [];
  while (picked.length < count && pool.length) {
    const total = pool.reduce((s, p) => s + p.w, 0);
    let roll = random() * total;
    const index = pool.findIndex((p) => (roll -= p.w) < 0);
    picked.push(pool.splice(index < 0 ? pool.length - 1 : index, 1)[0].id);
  }
  return picked;
}

/** «Справедливая» цена в глазах покупателя сегодня (в праздник к ценам терпимее). */
export const perceivedBase = (state: StoreState, id: ProductId): number =>
  // «Для новых» (gentrify.ts, 13.11): богатые соседи на ценник смотрят меньше — к наценке терпимее.
  PRODUCTS[id].basePrice * (seasonFor(state.day)?.priceTolerance ?? 1) * gentTolerance(state);

// ---------------------------------------------------------------- задания дня

export type QuestKind = 'serve' | 'revenue' | 'sell' | 'noComplaints' | 'catchThief' | 'cleanTrash' | 'moments';

export interface Quest {
  kind: QuestKind;
  target: number;
  product?: ProductId;
  reward: number;
  /** Награда уже выдана днём, сразу как выполнили (payQuests) — вечером второй раз не платим. */
  paid?: boolean;
}

export const QUEST_TEXT: Record<QuestKind, TextKey> = {
  serve: 'quest.serve',
  revenue: 'quest.revenue',
  sell: 'quest.sell',
  noComplaints: 'quest.noComplaints',
  catchThief: 'quest.catchThief',
  cleanTrash: 'quest.cleanTrash',
  moments: 'quest.moments',
};

/**
 * Прежняя награда за задание дня по помещению: в ларьке 10, в универмаге ~80. Теперь это пол: награда не
 * меньше этой (на ранних помещениях она почти всегда и есть), а дальше растёт с выручкой (questRewardFor).
 */
export const questReward = (level: number): number => Math.round((10 + 10 * level ** 1.4) / 5) * 5;
/**
 * Награда за одно задание - такая доля обычной выручки дня. Решение автора 31.10: задания дня - около 5%
 * прибыли дня; прибыль - около 38% выручки, а выполняют в среднем 2-2,5 задания из трёх (npm run sim:quests).
 */
export const QUEST_REVENUE_SHARE = 0.0075;
/**
 * Награда за задание дня: от обычной выручки (lateRevenue), но не меньше прежней по помещению. 28.11: после
 * «Трафика v2» выручка «Универмага» 25-50 тыс. в день, а награда оставалась ~80 - поздние игроки бросали задания.
 */
export const questRewardFor = (state: StoreState): number => Math.max(questReward(state.level), Math.round((lateRevenue(state) * QUEST_REVENUE_SHARE) / 5) * 5);
/** Все три задания за день — бонус к рейтингу. */
export const ALL_QUESTS_RATING = 0.1;

/** С этого дня появляются задания: первые дни игрок только осваивается. */
export const QUESTS_FROM_DAY = 3;

/**
 * Три задания на день; цели растут вместе с магазином и потоком гостей. moments — сколько сегодня будет
 * активных моментов (moments.ts momentCount; передаёт day.ts — отсюда модуль моментов не тянем).
 */
export function questsFor(state: StoreState, guests: number, moments = 0): Quest[] {
  if (state.day < QUESTS_FROM_DAY) return [];
  const random = rng(state.day * 31337 + 11);
  const reward = questRewardFor(state);
  // Пиво и сигареты в задания дня не попадают (economy.ts restricted).
  const sellable = sellableProducts(state).filter((id) => !restricted(id));
  const pool: Quest[] = [
    { kind: 'serve', target: Math.max(5, Math.round(guests * 0.55)), reward },
    { kind: 'revenue', target: Math.max(150, Math.round((guests * 22) / 10) * 10), reward },
    { kind: 'noComplaints', target: 0, reward },
    { kind: 'cleanTrash', target: 2 + state.level, reward },
  ];
  if (sellable.length) {
    const product = sellable[Math.floor(random() * sellable.length)];
    pool.push({ kind: 'sell', product, target: Math.max(3, Math.round((guests * 0.9) / sellable.length)), reward });
  }
  if (state.day > 3) pool.push({ kind: 'catchThief', target: 1, reward: reward + 20 });
  // Активные моменты: поймать на один меньше, чем их будет за день.
  if (moments >= 2) pool.push({ kind: 'moments', target: moments - 1, reward });
  const quests: Quest[] = [];
  while (quests.length < 3 && pool.length) quests.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  return quests;
}

/** Текущий прогресс задания (для «без жалоб» — 1, пока жалоб нет и обслужено хотя бы 5). */
export function questProgress(q: Quest, stats: DayStats): number {
  switch (q.kind) {
    case 'serve':
      return stats.served;
    case 'revenue':
      return stats.revenue;
    case 'sell':
      return stats.sold[q.product!] ?? 0;
    case 'noComplaints':
      return stats.complaints === 0 && stats.served >= 5 ? 1 : 0;
    case 'catchThief':
      return stats.caught;
    case 'cleanTrash':
      return stats.trashCleaned;
    case 'moments':
      return stats.moments ?? 0;
  }
}

export const questGoal = (q: Quest): number => (q.kind === 'noComplaints' ? 1 : q.target);
export const questDone = (q: Quest, stats: DayStats): boolean => questProgress(q, stats) >= questGoal(q);

/**
 * Награды за задания вечером: выполненное, но ещё не оплаченное днём (в симуляторе — всё), плюс бонус к
 * рейтингу за все три. earned — за все выполненные, вместе с выданными днём (для итогов дня).
 */
export function rewardQuests(state: StoreState, quests: Quest[], stats: DayStats): { state: StoreState; earned: number; done: number } {
  const done = quests.filter((q) => q.paid || questDone(q, stats));
  const earned = done.reduce((s, q) => s + q.reward, 0);
  const owed = done.filter((q) => !q.paid).reduce((s, q) => s + q.reward, 0);
  const allDone = quests.length > 0 && done.length === quests.length;
  return {
    state: { ...state, money: state.money + owed, rating: Math.min(5, state.rating + (allDone ? ALL_QUESTS_RATING : 0)) },
    earned,
    done: done.length,
  };
}

/**
 * Днём: задание выполнено — награда сразу (и отметка в плане дня, чтобы вечером не заплатить второй раз,
 * даже если игру перезапустят посреди дня). paid — что выдали сейчас.
 */
export function payQuests(state: StoreState, stats: DayStats): { state: StoreState; paid: Quest[] } {
  const quests = state.plan?.quests ?? [];
  // «Ни одной жалобы» решается только к вечеру: жалоба может прийти и последним покупателем.
  const paid = quests.filter((q) => !q.paid && q.kind !== 'noComplaints' && questDone(q, stats));
  if (!paid.length || !state.plan) return { state, paid: [] };
  const plan = { ...state.plan, quests: quests.map((q) => (paid.includes(q) ? { ...q, paid: true } : q)) };
  const money = paid.reduce((s, q) => s + q.reward, 0);
  return { state: { ...state, money: state.money + money, plan }, paid };
}

// ---------------------------------------------------------------- альбом редких гостей

export type RareGuestId =
  | 'blogger'
  | 'rockstar'
  | 'mayor'
  | 'astronaut'
  | 'footballer'
  | 'artist'
  | 'detective'
  | 'santa'
  | 'queen'
  | 'pirate'
  | 'clown'
  | 'knight'
  | 'alien'
  | 'magician'
  | 'viking'
  | 'superhero'
  | 'ballerina'
  | 'ninja';

/**
 * Внешность редкого гостя: цвета человечка и вещи из гардероба (src/scenes/wardrobe.ts) —
 * корона, треуголка, латы, плащ… Имена вещей проверяет тест гардероба.
 */
export interface RareLook {
  shirt: number;
  pants: number;
  hair: number;
  skin: number;
  style: 'short' | 'long' | 'bun' | 'cap' | 'bald' | 'ponytail' | 'curly' | 'beanie';
  hat?: string;
  hatTint?: number;
  outfit?: string;
  outfitTint?: number;
  prop?: string;
  propTint?: number;
  face?: string;
  faceTint?: number;
  back?: string;
  backTint?: number;
  glasses?: boolean;
}

export interface RareGuest {
  id: RareGuestId;
  nameKey: TextKey;
  icon: string;
  look: RareLook;
}

export const RARE_GUESTS: RareGuest[] = [
  { id: 'blogger', nameKey: 'rare.blogger', icon: '📱', look: { shirt: 0xf6757a, pants: 0x262b44, hair: 0xb55088, style: 'long', skin: 0xf2d3ab, hat: 'headphones', hatTint: 0xffffff, prop: 'camera', face: 'sunglasses' } },
  { id: 'rockstar', nameKey: 'rare.rockstar', icon: '🎸', look: { shirt: 0x181425, pants: 0x181425, hair: 0xe43b44, style: 'long', skin: 0xeec39a, outfit: 'leather', back: 'guitar', face: 'sunglasses' } },
  { id: 'mayor', nameKey: 'rare.mayor', icon: '🎩', look: { shirt: 0xffffff, pants: 0x262b44, hair: 0x8b9bb4, style: 'bald', skin: 0xf2d3ab, hat: 'tophat', outfit: 'suit', face: 'mustache', prop: 'briefcase', propTint: 0x733e39 } },
  { id: 'astronaut', nameKey: 'rare.astronaut', icon: '🚀', look: { shirt: 0xffffff, pants: 0xc0cbdc, hair: 0xffffff, style: 'cap', skin: 0xd9a066, outfit: 'spacesuit' } },
  { id: 'footballer', nameKey: 'rare.footballer', icon: '⚽', look: { shirt: 0xffffff, pants: 0xffffff, hair: 0x181425, style: 'short', skin: 0x8f563b, outfit: 'tracksuit', outfitTint: 0x63c74d, hat: 'headband', hatTint: 0xffffff, prop: 'bottle' } },
  { id: 'artist', nameKey: 'rare.artist', icon: '🎨', look: { shirt: 0xfeae34, pants: 0x124e89, hair: 0x733e39, style: 'bun', skin: 0xeec39a, hat: 'beret', hatTint: 0xe43b44, prop: 'palette', face: 'mustache' } },
  { id: 'detective', nameKey: 'rare.detective', icon: '🕵️', look: { shirt: 0xffffff, pants: 0x3a4466, hair: 0x4a2c1a, style: 'short', skin: 0xf2d3ab, hat: 'flatcap', hatTint: 0xb86f50, outfit: 'cardigan', outfitTint: 0xc28569, prop: 'newspaper', face: 'mustache' } },
  { id: 'santa', nameKey: 'rare.santa', icon: '🎅', look: { shirt: 0xe43b44, pants: 0xe43b44, hair: 0xffffff, style: 'bald', skin: 0xf2d3ab, hat: 'ushanka', hatTint: 0xe43b44, outfit: 'furcoat', face: 'beard', faceTint: 0xffffff, prop: 'cane' } },
  { id: 'queen', nameKey: 'rare.queen', icon: '👑', look: { shirt: 0xb55088, pants: 0x68386c, hair: 0xfee761, style: 'long', skin: 0xf2d3ab, hat: 'crown', outfit: 'gown', back: 'mantle', prop: 'scepter' } },
  { id: 'pirate', nameKey: 'rare.pirate', icon: '🦜', look: { shirt: 0xffffff, pants: 0x262b44, hair: 0x181425, style: 'long', skin: 0xd9a066, hat: 'tricorn', outfit: 'piratecoat', face: 'eyepatch', prop: 'parrot' } },
  { id: 'clown', nameKey: 'rare.clown', icon: '🤡', look: { shirt: 0xfee761, pants: 0xfee761, hair: 0xf77622, style: 'bald', skin: 0xffffff, hat: 'clownwig', outfit: 'clownsuit', face: 'clownnose', prop: 'balloon', propTint: 0xe43b44 } },
  { id: 'knight', nameKey: 'rare.knight', icon: '🛡️', look: { shirt: 0xc0cbdc, pants: 0xc0cbdc, hair: 0x733e39, style: 'short', skin: 0xeec39a, hat: 'knighthelmet', outfit: 'armor', prop: 'sword' } },
  { id: 'alien', nameKey: 'rare.alien', icon: '👽', look: { shirt: 0xc0cbdc, pants: 0xc0cbdc, hair: 0x63c74d, style: 'bald', skin: 0x63c74d, hat: 'antennae', outfit: 'spacesuit', prop: 'raygun' } },
  { id: 'magician', nameKey: 'rare.magician', icon: '🪄', look: { shirt: 0xffffff, pants: 0x181425, hair: 0x181425, style: 'short', skin: 0xf2d3ab, hat: 'tophat', outfit: 'suit', back: 'cape', backTint: 0x262b44, prop: 'wand', face: 'mustache' } },
  { id: 'viking', nameKey: 'rare.viking', icon: '🪓', look: { shirt: 0x8f563b, pants: 0x733e39, hair: 0xe4a672, style: 'long', skin: 0xf2d3ab, hat: 'viking', outfit: 'vikingfur', face: 'beard', back: 'shield' } },
  { id: 'superhero', nameKey: 'rare.superhero', icon: '🦸', look: { shirt: 0x0099db, pants: 0x0099db, hair: 0x181425, style: 'short', skin: 0xeec39a, outfit: 'herosuit', face: 'heromask', back: 'cape', backTint: 0xe43b44 } },
  { id: 'ballerina', nameKey: 'rare.ballerina', icon: '🩰', look: { shirt: 0xf6757a, pants: 0xf6757a, hair: 0x4a2c1a, style: 'bun', skin: 0xf2d3ab, hat: 'tiara', outfit: 'tutu' } },
  { id: 'ninja', nameKey: 'rare.ninja', icon: '🥷', look: { shirt: 0x181425, pants: 0x181425, hair: 0x181425, style: 'bald', skin: 0xeec39a, hat: 'ninjahood', outfit: 'ninja' } },
];

/** Шанс, что зашёл редкий гость: в большом магазине чаще. */
export const rareGuestChance = (level: number): number => 0.02 + 0.006 * level;
/** Редкий гость оставляет чаевые: столько же, сколько стоит корзина. */
export const RARE_TIP = 1;
export const ALBUM_REWARD = { money: 3000, rating: 0.5 };

/** Кто зайдёт: скорее тот, кого ещё нет в альбоме. */
export function pickRareGuest(state: StoreState, random: () => number): RareGuest {
  const missing = RARE_GUESTS.filter((g) => !state.album.includes(g.id));
  const pool = missing.length && random() < 0.7 ? missing : RARE_GUESTS;
  return pool[Math.floor(random() * pool.length)];
}

/** Обслужили редкого гостя: новый — в альбом; полный альбом — большая награда один раз. */
export function collectRareGuest(state: StoreState, id: RareGuestId): { state: StoreState; isNew: boolean; completed: boolean } {
  if (state.album.includes(id)) return { state, isNew: false, completed: false };
  const album = [...state.album, id];
  const completed = album.length === RARE_GUESTS.length;
  return {
    state: {
      ...state,
      album,
      money: state.money + (completed ? ALBUM_REWARD.money : 0),
      rating: Math.min(5, state.rating + (completed ? ALBUM_REWARD.rating : 0)),
    },
    isNew: true,
    completed,
  };
}

// ---------------------------------------------------------------- звание магазина

const RANK_KEYS: TextKey[] = ['rank.0', 'rank.1', 'rank.2', 'rank.3', 'rank.4', 'rank.5', 'rank.6'];
const RANK_THRESHOLDS = [0, 3_000, 10_000, 30_000, 80_000, 200_000, 500_000];
/** Каждое звание — навсегда +3% гостей. */
export const RANK_GUESTS = 0.03;

/** Порог звания n: после «Легенды» каждое следующее — вдвое больше выручки, без конца. */
export function rankThreshold(n: number): number {
  if (n < RANK_THRESHOLDS.length) return RANK_THRESHOLDS[n];
  return RANK_THRESHOLDS[RANK_THRESHOLDS.length - 1] * 2 ** (n - RANK_THRESHOLDS.length + 1);
}

export function rankOf(totalRevenue: number): number {
  let n = 0;
  while (totalRevenue >= rankThreshold(n + 1)) n++;
  return n;
}

/** Название звания: после «Легенды» — «Легенда II», «Легенда III»… */
export function rankName(n: number, t: (key: TextKey) => string): string {
  if (n < RANK_KEYS.length) return t(RANK_KEYS[n]);
  return `${t(RANK_KEYS[RANK_KEYS.length - 1])} ${toRoman(n - RANK_KEYS.length + 2)}`;
}

function toRoman(n: number): string {
  const map: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, r] of map) while (n >= v) [n, out] = [n - v, out + r];
  return out;
}

export const rankGuests = (state: StoreState): number => 1 + RANK_GUESTS * rankOf(state.totalRevenue);

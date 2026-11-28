// Хозяин и сотрудники за работой: дела хозяина (раскладка товара, уборка мусора) и возврат к кассе,
// сменщик и кассиры у касс, уборщица (мусор, лужи, туалет, затёртый пол), грузчик со склада, управляющий;
// новенький в первый день, мокрый пол и подскользнувшиеся, гниющий мусор. Кто нанят — game/economy.ts.

import type { StoreScene } from './StoreScene';
import Phaser from 'phaser';
import {
  canPlace,
  PRODUCTS,
  staffOf,
  managerBoost,
  SHELF_KINDS,
  workSpeed,
  moveToShelf,
  PRODUCT_IDS,
  shelfFree,
  cashierScan,
  type StaffRole,
} from '../game/economy';
import { t, type TextKey } from '../i18n';
import { sound } from '../platform/sound';
import { haptic } from '../platform/telegram';
import { carryOf, staffCarry, withUpgrades } from '../game/upgrades';
import { playDayOne } from '../game/onboarding';
import { slotSide, standFor } from './placement';
import type { Point } from './layout';
import { Halo } from './halo';
import { addStep, encodeWear, mopWear, MOP_RADIUS, settleWear, WEAR_CELL, wornSpot } from '../game/wear';
import { binSmell, ROTS, rotStage, smellLevel, type RotStage } from '../game/rot';
import { TRASH_KEYS } from './textures';
import { carryBonus } from '../game/owner';
import { MANAGER_QTY, managerPick } from '../game/urgent';
import { urgentSaving } from '../game/managerLog';
import { binCapacity, gearTier } from '../game/gear';
import { isLoaderRole, loaderLoad, loaderSpeed, LOADER_WALK_MAX, shelfToFill } from '../game/loader';
import { registerOfRole, RELIEF_ROLE } from '../game/registers';
import { note } from '../game/reviews';
import {
  ART,
  FACADE_H,
  SELLER_SPEED,
  SPILL_TINTS,
  PICKUP_MS,
  PLACE_MS,
  randomLook,
  STAFF_SPEED,
  type Worker,
  staffKey,
  type ChoreStep,
  ROT_TIP,
} from './common';
import { staffLook } from '../game/staffLook';
import * as motion from './motion';
import * as effects from './effects';
import * as deliveries from './deliveries';
import * as food from './food';
import * as shoppers from './shoppers';
import * as persons from './persons';
import * as visitors from './visitors';
import * as newcomer from './newcomer';
import * as shelves from './shelves';
import * as building from './building';
import { syncAppr } from './apprentice';

/** Как часто покупатель у пустой кассы зовёт продавца. */
const CALL_EVERY_MS = 3000;
const MAX_TRASH = 8;
const MOP_MS = 1300;
/** Сколько мусора влезает в ведро. Полное ведро пахнет — покупатели жалуются, проверка снимает баллы. */
const BIN_DROP_MS = 250;
/** Больше стольких ходок за одно касание полки продавец не делает (дальше — новое касание). */
const MAX_RESTOCK_TRIPS = 4;
const SPILL_MOP_MS = 1700;
const TOILET_CLEAN_MS = 1000;
const TRASH_CLEAN_MS = 400;
/** Уборщик без дела натирает самое потёртое место — не чаще, чем раз в столько мс, и если потёрто не меньше. */
const POLISH_EVERY_MS = 9000;
const POLISH_MIN_WEAR = 0.25;
type TrashKind = 'trash' | 'mud' | 'spill';

// ---------- Продавец: уборка и выкладка ----------

/**
 * Продавец уходит от кассы по шагам и возвращается. Пока его нет, касса пустует. kind - раскладка товара
 * или другое дело: пока хозяин раскладывает товар, покупатель у кассы не кричит «Касса!».
 */
export async function doChore(scene: StoreScene, steps: ChoreStep[], kind: 'restock' | 'other' = 'other'): Promise<void> {
  if (scene.sellerBusy || scene.ownerScanning()) return;
  const id = ++scene.choreId;
  scene.sellerBusy = true;
  scene.ownerChore = kind;
  haptic.tap();
  for (const step of steps) {
    await persons.walk(scene, scene.seller, step.x, step.y, SELLER_SPEED);
    if (id !== scene.choreId) return;
    step.arrive?.();
    if (step.ms) await scene.wait(step.ms);
    if (id !== scene.choreId) return;
    step.action?.();
    // Касса ждёт: дальше дело не идёт, если его уже можно оставить (коробка на полке) - к кассе. Ждавший ушёл,
    // а других у кассы нет - ходки не бросаем: пробьёт, кто подойдёт, когда вернётся.
    if (scene.serveQueued && step.canLeave?.() && scene.ownerRegister()) break;
  }
  await returnSeller(scene);
}

/**
 * Хозяина позвали к кассе (касание кассы или улицы), пока он занят делом. С 28.11 дело он не бросает:
 * раньше бросал на полпути - коробка пряталась, товар оставался на складе, раскладка отменялась, а новичок,
 * которого бабушка учила «жми на улицу», во 2-й день оставался с пустыми полками. Теперь доделывает (раскладку -
 * до конца ходки: коробку на полку, дальше ходок нет), возвращается и сам пробивает ждущего (returnSeller).
 */
export function queueServe(scene: StoreScene): void {
  if (!scene.sellerBusy) return;
  haptic.tap();
  // Уже идёт к кассе пробивать (shoppers.serveNext) или уже позвали - второй раз не нужно.
  if (scene.serveQueued || !scene.ownerChore) return;
  scene.serveQueued = true;
  // Короткая реплика над хозяином: услышал, сейчас подойдёт.
  scene.popup(scene.seller.x, scene.seller.y - 22, t(scene.ownerChore === 'restock' ? 'popup.ownerSoonStock' : 'popup.ownerSoon'), '#fff3b0');
}

/** Хозяин бросает дело на полпути (взяли в заложники и т. п.): дальше оно не идёт. */
export function dropChore(scene: StoreScene): void {
  scene.choreId++;
  scene.ownerChore = null;
  scene.serveQueued = false;
  stopMop(scene, scene.seller);
  scene.tweens.killTweensOf(scene.carried);
  // Ключ мог замереть посреди поворота (liveFx.wrenchTurns) — ровно.
  scene.carried.setVisible(false).setTexture('box').setPosition(0, 3).setAngle(0);
  // Несли мусор — роняем обратно; несли мешок — он «возвращается» в ведро.
  if (scene.carryingTrash) dropTrash(scene, scene.seller.x, scene.seller.y - 6);
  scene.carryingTrash = false;
  if (scene.binBy === 'seller') {
    scene.binFill = Math.min(binCapacity(scene.state), scene.binFill + scene.bagCarried);
    scene.bagCarried = 0;
    scene.binBusy = false;
    scene.binBy = null;
    building.refreshBin(scene);
  }
}

export async function returnSeller(scene: StoreScene): Promise<void> {
  const id = scene.choreId;
  const home = ownerHome(scene);
  // С улицы — через дверь, а не сквозь стену.
  if (scene.seller.y > scene.layout.h - 2) {
    await persons.walkVia(scene, 
      scene.seller,
      [
        { x: scene.layout.door.x, y: scene.layout.h + FACADE_H + 6 },
        { x: scene.layout.door.x, y: scene.layout.door.y - 8 },
      ],
      SELLER_SPEED,
    );
    if (id !== scene.choreId) return;
  }
  // После дела — всегда к своей кассе, даже если наняты кассиры: первая касса — его.
  await persons.walk(scene, scene.seller, home.x, home.y, SELLER_SPEED);
  if (id !== scene.choreId) return;
  scene.sellerBusy = false;
  scene.ownerChore = null;
  // Пока был занят, нажали кассу - пробить ждущего (ушёл, не дождавшись, - ничего).
  if (scene.serveQueued) {
    scene.serveQueued = false;
    void shoppers.serveNext(scene);
  }
}

/** Где стоит хозяин (игрок): за первой кассой, а когда за ней сменщик — рядом, у той же стойки. */
export function ownerHome(scene: StoreScene): { x: number; y: number } {
  if (reliefOnDuty(scene)) return reliefSpot(scene);
  return scene.registers[0]?.clerk ?? scene.layout.sellerHome;
}

/** Сменщик нанят (а значит, на смене): тогда касса хозяина — его на весь день. */
export function reliefOnDuty(scene: StoreScene): boolean {
  return Boolean(staffOf(scene.state, RELIEF_ROLE));
}

/** Место рядом с кассой хозяина, у той же стойки: тут стоит хозяин, когда за его кассой сменщик. */
export function reliefSpot(scene: StoreScene): { x: number; y: number } {
  const { sellerHome } = scene.layout;
  return { x: sellerHome.x, y: sellerHome.y - 24 };
}

export function callSellerIfNeeded(scene: StoreScene): void {
  const r = scene.ownerRegister();
  const front = r?.customer;
  if (!r || !front || !scene.atSpot(r)) return;
  // Хозяин несёт товар или уже идёт пробивать (нажали кассу) - не зовём: он подойдёт сам.
  if (scene.serveQueued || scene.ownerChore === 'restock') return;
  // Зовём, если хозяин занят делом или стоит не у этой кассы.
  if (!scene.sellerBusy && Phaser.Math.Distance.Between(scene.seller.x, scene.seller.y, r.clerk.x, r.clerk.y) <= 2) return;
  if (scene.time.now - scene.lastCall < CALL_EVERY_MS) return;
  scene.lastCall = scene.time.now;
  scene.popup(front.sprite.x, front.sprite.y - 22, t('popup.callRegister'), '#fff3b0');
}

/** Каждый кадр дня: полку нажали во время пробивки - хозяин освободился, идёт раскладывать. */
export function restockIfQueued(scene: StoreScene): void {
  if (scene.restockQueued < 0 || scene.sellerBusy || scene.ownerScanning()) return;
  const index = scene.restockQueued;
  scene.restockQueued = -1;
  // Ограбление: пробивку оборвали, хозяина согнали в угол - нажатая до этого полка не в счёт, из угла он не уходит.
  if (scene.siege) return;
  restockShelf(scene, index);
}

/** Касание полки: продавец идёт на склад, берёт коробку подходящего товара и раскладывает. */
export function restockShelf(scene: StoreScene, index: number): void {
  if (!scene.running || scene.sellerBusy) return;
  const shelf = scene.state.shelves[index];
  const slot = shelves.spotOf(scene, index);
  if (shelfFree(shelf) === 0) {
    scene.popup(slot.x, slot.y - 18, t('popup.shelfFull'), '#fff3b0');
    return;
  }
  const available = PRODUCT_IDS.some((id) => canPlace(id, shelf) && (scene.state.warehouse[id] ?? []).some((u) => !u.pending));
  if (!available) {
    scene.popup(slot.x, slot.y - 18, t('popup.warehouseEmpty'), '#ffd0d0');
    return;
  }
  // Хозяин пробивает покупку: полка - следом, как закончит (раньше касание пропадало молча, а шаг обучения
  // «Разложи товар» засчитывался - во 2-й день новичок оставался с пустой полкой и без подсветки). «Полка полная»
  // и «На складе пусто» - сразу, в очередь встаёт только то, что есть смысл раскладывать.
  if (scene.ownerScanning()) {
    scene.restockQueued = index;
    haptic.tap();
    return;
  }
  // Одно касание — полка заполняется целиком: продавец ходит на склад, пока есть место и товар.
  const stock = PRODUCT_IDS.reduce((sum, id) => sum + (canPlace(id, shelf) ? (scene.state.warehouse[id] ?? []).filter((u) => !u.pending).length : 0), 0);
  const trips = Math.max(1, Math.ceil(Math.min(shelfFree(shelf), stock) / (carryOf(scene.state) + carryBonus(scene.state))));
  const { doorway, pickup } = scene.layout.warehouse;
  // К ларю на улице — через дверь и обратно.
  const route = shelves.routeTo(scene, index);
  const stand = route[route.length - 1];
  const back = route.slice(0, -1).reverse();
  // Позвали к кассе посреди раскладки: коробку, что уже взял (или за которой идёт), он докладывает на полку,
  // а оставшиеся ходки - потом, новым касанием. Пока ни одной коробки не разложил - ходка доделывается.
  let holding = false;
  let placed = 0;
  const canLeave = (): boolean => placed > 0 && !holding;
  const trip: ChoreStep[] = [
    { ...doorway },
    {
      ...pickup,
      ms: PICKUP_MS,
      action: () => {
        holding = true;
        scene.carried.setTexture('box').setPosition(0, 3).setVisible(true);
      },
    },
    { ...doorway },
    ...route.slice(0, -1).map((p) => ({ ...p })),
    {
      x: stand.x,
      y: stand.y - (shelf.kind === 'icebox' ? 0 : 2),
      ms: PLACE_MS,
      action: () => {
        holding = false;
        placed++;
        scene.carried.setVisible(false);
        stockShelf(scene, index, scene.seller);
      },
    },
    ...back.map((p) => ({ ...p })),
  ].map((step) => ({ ...step, canLeave }));
  void doChore(scene, Array.from({ length: Math.min(trips, MAX_RESTOCK_TRIPS) }, () => trip).flat(), 'restock');
  // Шаг обучения «Разложи товар»: полку нажали — хозяин уже несёт коробку.
  newcomer.passTut(scene, 'restock');
  // Новичок разложил полку сам (до этого в первый день её раскладывала бабушка).
  if (playDayOne(scene.state)) newcomer.onbStep(scene, 'stock');
}

/** Товар из коробки на полку: штуки вылетают по одной и встают на место с «чпок». load - во сколько раз больше обычной тележки (грузчик на пределе шага). */
export function stockShelf(scene: StoreScene, index: number, by: Phaser.GameObjects.Container, load = 1): void {
  const view = scene.shelfViews[index];
  const before = view ? view.items.filter((img) => img.visible).length : 0;
  // Хозяин-силач носит больше (навык «Силач»), сотрудники — как обычно.
  scene.state = moveToShelf(scene.state, index, undefined, by === scene.seller ? carryOf(scene.state) + carryBonus(scene.state) : Math.round(staffCarry(scene.state) * load)).state;
  // Без съезда: новые штуки сами летят на свои места, а сдвинутые соседи просто встают рядом.
  scene.refreshShelves(false);
  building.refreshWarehouse(scene);
  const items = scene.shelfViews[index]?.items ?? [];
  const backs = scene.shelfViews[index]?.backItems ?? [];
  const kind = scene.state.shelves[index]?.kind;
  const fresh = items.filter((img, n) => img.visible && n >= before);
  // Задний ряд проявляется, когда штука долетела до полки.
  backs.forEach((back, n) => n >= before && back.visible && back.setAlpha(0));
  scene.time.delayedCall(fresh.length * 90 + 300, () => backs.forEach((back) => back.active && back.alpha < 1 && scene.tweens.add({ targets: back, alpha: 1, duration: 200 })));
  // Кто выкладывает — замах и толчок, когда первая штука ложится на полку (летит 280 мс).
  if (fresh.length) scene.time.delayedCall(210, () => motion.beat(scene, by, 0.7));
  fresh.forEach((img, n) => {
    const { x, y } = img;
    const scale = img.scaleX;
    const from = { x: by.x, y: by.y - 4 };
    // Пока летит, место ведёт полёт: если в это время с полки возьмут товар, эта штука не съезжает.
    img.setPosition(from.x, from.y).setScale(scale * 0.6).setAlpha(0).setData('flying', true);
    // Летит дугой вверх из рук на своё место и подпрыгивает.
    scene.tweens.addCounter({
      from: 0,
      to: 1,
      delay: n * 90,
      duration: 280,
      onStart: () => {
        img.setAlpha(1);
      },
      onUpdate: (tween) => {
        const k = tween.getValue() ?? 0;
        img.setPosition(from.x + (x - from.x) * k, from.y + (y - from.y) * k - Math.sin(k * Math.PI) * 10);
        img.setScale(scale * (0.6 + 0.4 * k));
      },
      onComplete: () => {
        img.setPosition(x, y).setData('flying', false);
        // Касание: звук материала отдела (бутылки звенят, хлеб ложится мягко…) — когда штука встала, а не
        // когда вылетела; через штуку — без «пулемёта». Белый кадр и пружинка.
        if (n % 2 === 0 && kind) sound.shelf(kind, n, x);
        motion.flashWhite(scene, img, 40);
        scene.tweens.add({ targets: img, scale: { from: scale * 1.35, to: scale }, duration: 140, ease: 'Back.easeOut' });
        // Свежий товар поблёскивает; из коробки сыплется пыль.
        if (n === fresh.length - 1) {
          freshShine(scene, index);
          const shelfView = scene.shelfViews[index];
          if (shelfView) scene.time.delayedCall(60, () => motion.hopShelf(scene, shelfView, 2.5));
        }
      },
    });
  });
}

export function freshShine(scene: StoreScene, index: number): void {
  const view = scene.shelfViews[index];
  if (!view) return;
  const { x, y } = view.at;
  for (let i = 0; i < 3; i++) {
    const spark = scene.art(x + Phaser.Math.Between(-15, 15), y - Phaser.Math.Between(2, 12), 'spark').setScale(0.4 / ART).setDepth(y + 5);
    scene.tweens.add({ targets: spark, scale: 1 / ART, angle: 90, alpha: 0, delay: i * 120, duration: 450, onComplete: () => spark.destroy() });
  }
  for (let i = 0; i < 3; i++) food.steamPuff(scene, x + Phaser.Math.Between(-10, 10), y + 12, 0xc8b8a0);
}

export function cleanToilet(scene: StoreScene): void {
  if (scene.toiletDirt === 0) return;
  void doChore(scene, [
    {
      x: scene.layout.wc.x,
      y: scene.layout.wc.spotY,
      ms: TOILET_CLEAN_MS,
      action: () => {
        scene.toiletDirt = 0;
        building.refreshToilet(scene);
        effects.bubbles(scene, scene.layout.wc.x, scene.layout.wc.y);
        effects.cleanSparkle(scene, scene.layout.wc.x, scene.layout.wc.spotY - 4, 20);
      },
    },
  ]);
}

/**
 * Мусор на полу. trash — фантики и стаканчики: подобрать и отнести в ведро;
 * mud — грязные следы с улицы и spill — пролитое: их моют шваброй, это дольше.
 */
export function dropTrash(scene: StoreScene, x: number, y: number, kind: TrashKind = 'trash'): Phaser.GameObjects.Image | undefined {
  if (scene.trash.size >= MAX_TRASH) return undefined;
  // Чаще всего — бумажка, остальное вразнобой (art/litter.py).
  const key = kind === 'trash' ? Phaser.Utils.Array.GetRandom(['trash', ...TRASH_KEYS]) : kind;
  const area =
    kind === 'mud' ? new Phaser.Geom.Rectangle(-2, -2, 30, 26) : kind === 'spill' ? new Phaser.Geom.Rectangle(-2, -4, 32, 20) : new Phaser.Geom.Rectangle(-5, -5, 16, 15);
  const piece = scene
    .art(x + Phaser.Math.Between(-6, 6), y + Phaser.Math.Between(4, 8), key)
    .setDepth(kind === 'trash' ? 1 : 0.5)
    .setInteractive(area, Phaser.Geom.Rectangle.Contains);
  piece.setData('kind', kind);
  // Сколько секунд лежит на полу и стадия гниения (rot.ts), base — картинка без «_rot».
  piece.setData('age', 0).setData('rot', 0).setData('base', key);
  piece.setData('glow', new Halo(scene, piece, 0xffffff));
  piece.on('pointerup', () => {
    if (scene.dragged || scene.claimedTrash.has(piece) || scene.sellerBusy || scene.ownerScanning()) return;
    if (kind === 'trash' && building.binFull(scene)) {
      // Ведро полное — сначала вынести.
      scene.popup(building.binSpot(scene).x, building.binSpot(scene).y - 18, t('popup.binFull'), '#ffd0d0');
      sound.bad();
      return;
    }
    scene.claimedTrash.add(piece);
    if (kind === 'trash') {
      const stand = building.binStand(scene);
      void doChore(scene, [
        {
          x: piece.x + 6,
          y: piece.y,
          ms: TRASH_CLEAN_MS,
          action: () => {
            scene.carried.setTexture(piece.texture.key).setPosition(5, 0).setVisible(true);
            scene.carryingTrash = true;
            removeTrash(scene, piece);
          },
        },
        {
          ...stand,
          ms: BIN_DROP_MS,
          action: () => {
            scene.carryingTrash = false;
            scene.carried.setVisible(false).setTexture('box').setPosition(0, 3);
            building.putInBin(scene);
          },
        },
      ]);
      return;
    }
    // Продавец берёт швабру и трёт пол туда-сюда.
    scene.carried.setTexture('mop').setPosition(5, -1).setVisible(true);
    let scrub: Phaser.Tweens.Tween | undefined;
    const mopMs = kind === 'spill' ? SPILL_MOP_MS : MOP_MS;
    void doChore(scene, [
      {
        x: piece.x + 7,
        y: piece.y,
        action: () => {
          // Каждый мах шваброй — с телом: продавец чуть подаётся вслед (motion.squash).
          scrub = scene.tweens.add({ targets: scene.carried, x: 1, duration: 160, yoyo: true, repeat: -1, onYoyo: () => motion.squash(scene, scene.seller, 1.03, 0.96, 70) });
          mopSound(scene, scene.seller, piece.x, mopMs);
        },
      },
      {
        x: piece.x + 7,
        y: piece.y,
        ms: mopMs,
        action: () => {
          scrub?.remove();
          stopMop(scene, scene.seller);
          scene.carried.setVisible(false).setTexture('box').setPosition(0, 3);
          if (kind === 'spill') wetSign(scene, piece.x, piece.y);
          effects.cleanSparkle(scene, piece.x, piece.y, 16);
          motion.beat(scene, scene.seller, 0.6);
          removeTrash(scene, piece);
        },
      },
    ]);
  });
  scene.trash.add(piece);
  return piece;
}

/** После мытья — табличка «Мокрый пол» и влажный блеск, пока пол сохнет. */
export function wetSign(scene: StoreScene, x: number, y: number): void {
  const sheen = scene.add.ellipse(x, y + 1, 18, 7, 0xc8f0ff, 0.35).setDepth(0.55);
  scene.wetSheens.add(sheen);
  sheen.once('destroy', () => scene.wetSheens.delete(sheen));
  const sign = scene.art(x + 7, y - 5, 'wet_sign').setDepth(y + 3);
  scene.time.delayedCall(7000, () => {
    if (!sign.active) return;
    scene.tweens.add({ targets: [sign, sheen], alpha: 0, duration: 600, onComplete: () => [sign, sheen].forEach((o) => o.destroy()) });
  });
}

/** Покупатель уронил покупку: лужа и опрокинутый пакет. По луже скользко. */
export function spill(scene: StoreScene, x: number, y: number): void {
  const piece = dropTrash(scene, x, y, 'spill');
  if (!piece) return;
  piece.setTint(Phaser.Utils.Array.GetRandom(SPILL_TINTS));
  const pack = scene.art(piece.x + 9, piece.y - 3, 'spill_pack').setAngle(70).setDepth(0.6);
  piece.once('destroy', () => pack.destroy());
  sound.bad();
  scene.popup(x, y - 16, t('popup.spill'), '#ffd0d0');
}

/** Протёк холодильник: лужа перед ним (её моют, как пролитое). */
export function fridgeLeaks(scene: StoreScene): void {
  const fridges = scene.state.shelves.map((s, i) => ({ s, i })).filter(({ s }) => SHELF_KINDS[s.kind].fridge && !SHELF_KINDS[s.kind].fixture);
  if (!fridges.length) return;
  const slot = shelves.spotOf(scene, Phaser.Utils.Array.GetRandom(fridges).i);
  const front = standFor(scene.layout, slot);
  const piece = dropTrash(scene, front.x + Phaser.Math.Between(-6, 6), front.y + 2, 'spill');
  if (!piece) return;
  piece.setTint(0xc8f0ff);
  sound.bad();
  scene.popup(slot.x, slot.y + 8, t('popup.leak'), '#ffd0d0');
}

/** Наступил в лужу — чуть не упал: настроение испорчено. */
export function checkSlips(scene: StoreScene): void {
  const spills = [...scene.trash].filter((piece) => piece.getData('kind') === 'spill');
  if (!spills.length) return;
  for (const c of scene.customers) {
    if (c.slipped || c.gone || c.thief) continue;
    const feetY = c.sprite.y + 8;
    if (!spills.some((sp) => Math.abs(sp.x - c.sprite.x) < 7 && Math.abs(sp.y - feetY) < 4)) continue;
    c.slipped = true;
    c.unhappy = true;
    note(scene.stats, 'slip');
    scene.tweens.add({ targets: c.sprite, angle: { from: -14, to: 12 }, duration: 110, yoyo: true, repeat: 1, onComplete: () => c.sprite.setAngle(0) });
    effects.emote(scene, c.sprite, 'emo_angry');
    scene.popup(c.sprite.x, c.sprite.y - 18, t('popup.slip'), '#ffd0d0');
  }
}

/**
 * Мусор на полу стареет и гниёт (rot.ts): темнеет, над ним мухи и вонь. Переполненное ведро,
 * которое долго не выносят, тоже пахнет. В первый раз — всплывашка над гнилым мусором.
 */
export function updateRot(scene: StoreScene, dt: number): void {
  for (const piece of scene.trash) {
    if (!(ROTS as readonly string[]).includes(piece.getData('kind') as string)) continue;
    const age = ((piece.getData('age') as number) ?? 0) + dt;
    piece.setData('age', age);
    const stage = rotStage(age);
    if (stage <= ((piece.getData('rot') as RotStage) ?? 0)) continue;
    piece.setData('rot', stage);
    scene.rotting.apply(piece, stage, piece.y);
    if (stage === 1 && !scene.state.seenTips?.includes(ROT_TIP) && !scene.rotWarned) {
      scene.rotWarned = true;
      sound.bad();
      scene.popup(piece.x, piece.y - 14, t('popup.rotFirst'), '#d8f0a0');
    }
  }
  scene.binFullFor = building.binFull(scene) && !scene.binBusy ? scene.binFullFor + dt : 0;
  const bin = binSmell(scene.binFullFor) && scene.binImg?.active ? building.binSpot(scene) : null;
  scene.rotting.bin(bin && { x: bin.x, y: bin.y - 12 }, (bin?.y ?? 0) + 31);
  // Чем дольше стоит полное, тем гуще вонь над ним.
  scene.binStink?.setScale((binSmell(scene.binFullFor) === 2 ? 1.35 : 1) / ART);
  scene.rotting.tick(scene.time.now);
}

/** Сколько пахнет в зале: гнилой мусор и давно полное ведро (rot.ts). */
export function smell(scene: StoreScene): number {
  return smellLevel([...scene.trash].map((piece) => (piece.getData('age') as number) ?? 0), scene.binFullFor);
}

export function removeTrash(scene: StoreScene, piece: Phaser.GameObjects.Image): void {
  if (scene.trash.has(piece)) scene.stats.trashCleaned++;
  // Убрали первый гнилой мусор — подсказка про запах больше не нужна.
  if (piece.getData('rot') && !scene.state.seenTips?.includes(ROT_TIP)) scene.state = { ...scene.state, seenTips: [...(scene.state.seenTips ?? []), ROT_TIP] };
  scene.trash.delete(piece);
  scene.claimedTrash.delete(piece);
  if (piece.getData('kind') === 'trash') effects.puff(scene, piece.x, piece.y);
  else {
    effects.bubbles(scene, piece.x, piece.y);
    // Мыли шваброй — заодно стёрли и потёртость пола вокруг.
    polishFloor(scene, piece.x, piece.y);
  }
  piece.destroy();
}

/**
 * Шаги для потёртости пола (game/wear.ts): кто сейчас идёт по залу — в клетку под его ногами.
 * Смотрим по таймеру времени игры, а не каждый кадр: на ×2 таймер тикает вдвое чаще вместе с игрой.
 */
export function sampleSteps(scene: StoreScene): void {
  const wear = scene.wear;
  if (!wear || wear.level !== scene.state.level) return;
  const { w, h, wallH } = scene.layout;
  for (const person of scene.people) {
    if (!person.active || !person.visible || !person.getData('walking') || person.displayList !== scene.children) continue;
    const feet = person.y + 8 * person.scaleY;
    if (person.x <= 0 || person.x >= w || feet <= wallH || feet >= h) continue;
    addStep(wear.steps, wear.grid, person.x, feet - wallH);
  }
}

/** Конец дня: шаги дня — в потёртость пола; с уборщиком и решёткой у входа пол стирается медленнее. */
export function settleFloorWear(scene: StoreScene): void {
  const wear = scene.wear;
  if (!wear || wear.level !== scene.state.level) return;
  wear.cells = settleWear(wear.cells, wear.steps, wear.grid, { cleaner: scene.workers.has('cleaner'), entrance: gearTier(scene.state, 'entrance') });
  wear.steps.fill(0);
  scene.state = { ...scene.state, floorWear: encodeWear(wear.cells, wear.level, wear.grid) };
  scene.floor.setWear(scene.wearLayer());
}

/** Помыли пол в точке (x, y) зала: потёртость вокруг уходит — в сохранении и на картинке пола (только там). */
export function polishFloor(scene: StoreScene, x: number, y: number): void {
  const wear = scene.wear;
  const { wallH } = scene.layout;
  if (!wear || wear.level !== scene.state.level || !mopWear(wear.cells, wear.grid, x, y - wallH)) return;
  scene.state = { ...scene.state, floorWear: encodeWear(wear.cells, wear.level, wear.grid) };
  const r = MOP_RADIUS + WEAR_CELL;
  scene.floor.setWear(scene.wearLayer(), { x: x - r, y: y - r, w: 2 * r, h: 2 * r });
}

// ---------- Сотрудники ----------

/** Сотрудник сделал дело — для «сотрудника месяца» (game/career.ts): пробил, убрал, разложил, испёк. */
export function credit(scene: StoreScene, role: StaffRole, n = 1): void {
  const work = (scene.stats.work ??= {});
  work[role] = (work[role] ?? 0) + n;
  // Поштучно — для статистики сотрудника (game/staffStats.ts): одно дело — одна штука.
  const deeds = (scene.stats.deeds ??= {});
  deeds[role] = (deeds[role] ?? 0) + 1;
}

/** Сотрудник прошёл путь — в его метры за смену (game/staffStats.ts). */
function noteWalk(scene: StoreScene, w: Worker, points: Point[]): void {
  let from: Point = { x: w.sprite.x, y: w.sprite.y };
  let dist = 0;
  for (const p of points) {
    dist += Math.hypot(p.x - from.x, p.y - from.y);
    from = p;
  }
  const walked = (scene.stats.walked ??= {});
  walked[w.member.role] = (walked[w.member.role] ?? 0) + dist;
}

/** Расставляет нанятых сотрудников по местам и запускает их работу. */
export function syncStaff(scene: StoreScene): void {
  const gen = ++scene.staffGen;
  // Повара переставляют посреди варки — сваренное не пропадает, а встаёт в витрину.
  food.flushCooking(scene);
  for (const w of scene.workers.values()) {
    stopMop(scene, w.sprite);
    persons.haltWalk(w.sprite);
    scene.tweens.killTweensOf(w.sprite);
    w.sprite.destroy();
  }
  scene.workers.clear();
  scene.newcomers.clear();
  scene.reliefReady = false;
  scene.managerOnFloor = false;
  scene.claimedTrash.clear();
  scene.stocking.clear();
  if (scene.binBy === 'cleaner') {
    scene.binFill = Math.min(binCapacity(scene.state), scene.binFill + scene.bagCarried);
    scene.bagCarried = 0;
    scene.binBusy = false;
    scene.binBy = null;
    building.refreshBin(scene);
  }
  for (const member of scene.state.staff) {
    const home = workerHome(scene, member.role);
    // Новенький в первый день не стоит сразу на месте, а входит с улицы.
    const fresh = scene.dayOpen && scene.newHires.has(staffKey(member));
    const at = fresh ? visitors.streetSpawn(scene) : home;
    // Кожа и волосы — как на портрете этого человека в окнах, и одни и те же каждый день (game/staffLook.ts).
    const face = staffLook(member);
    const sprite = persons.makePerson(scene, at.x ?? home.x, at.y ?? home.y, {
      ...randomLook(face.shirt),
      skin: face.skin,
      style: face.style,
      acc: face.acc,
      accTint: face.accTint,
      // У охранника форменная кепка, у пекаря — белый колпак.
      hair: face.hair,
      // Повар — в поварском колпаке и белом кителе.
      ...(member.role === 'cook' ? { hat: 'toque' as const, outfit: 'chefcoat' as const } : {}),
    });
    // Звание (game/career.ts): золотая нашивка на плече — старший одна полоска, администратор две.
    const rank = member.career?.rank;
    if (rank) sprite.add(scene.art(-3, rank === 'admin' ? -1.5 : -1, `rank_${rank}`));
    const carried = scene.art(0, 3, 'box').setVisible(false);
    sprite.add(carried);
    const worker: Worker = { member, sprite, carried, home };
    scene.workers.set(member.role, worker);
    const loop = {
      cashier: reliefLoop,
      cashier2: cashierLoop,
      cashier3: cashierLoop,
      cashier4: cashierLoop,
      cashier5: cashierLoop,
      cleaner: cleanerLoop,
      loader: loaderLoop,
      loader2: loaderLoop,
      guard: null,
      manager: managerLoop,
      baker: food.bakerLoop,
      barista: food.baristaLoop,
      cook: food.cookLoop,
    }[member.role];
    const work = () => {
      if (loop) void loop(scene, worker, gen);
    };
    if (fresh) void walkIn(scene, worker, gen).then(work);
    else work();
  }
  // Ученик (game/apprentice.ts) — на сегодняшнее место, в своей форме.
  syncAppr(scene, gen);
  // Новеньких встретили — в следующий раз они уже свои.
  if (scene.dayOpen) scene.newHires.clear();
  // Хозяин — за своей кассой (если не занят делом).
  const home = ownerHome(scene);
  if (!scene.sellerBusy) scene.seller.setPosition(home.x, home.y).setDepth(home.y);
}

/**
 * Первый рабочий день: новенький идёт по тротуару к двери, на пороге радуется (сердечко) и проходит
 * на своё место — работать начинает, когда дошёл.
 */
export async function walkIn(scene: StoreScene, w: Worker, gen: number): Promise<void> {
  const { door } = scene.layout;
  scene.newcomers.add(w.sprite);
  await workerWalk(scene, w, door.x, scene.streetY);
  await workerWalk(scene, w, door.x, door.y - 10);
  scene.newcomers.delete(w.sprite);
  if (!scene.alive(gen)) return;
  effects.emote(scene, w.sprite, 'emo_heart');
  motion.squash(scene, w.sprite, 1.1, 0.9, 120);
  await workerWalk(scene, w, w.home.x, w.home.y);
}

export function workerHome(scene: StoreScene, role: StaffRole): { x: number; y: number } {
  const { wc, warehouse, door } = scene.layout;
  switch (role) {
    case 'cashier':
      // Сменщик — за кассой хозяина (хозяин встаёт рядом, у той же стойки).
      return scene.registers[0]?.clerk ?? reliefSpot(scene);
    case 'cashier2':
    case 'cashier3':
    case 'cashier4':
    case 'cashier5':
      return scene.registers[registerOfRole(role)]?.clerk ?? reliefSpot(scene);
    case 'cleaner':
      return { x: wc.x - 18, y: wc.spotY + 8 };
    case 'loader':
      return { x: warehouse.doorway.x + 6, y: warehouse.doorway.y - 18 };
    case 'loader2':
      // Второй грузчик ждёт выше по проходу у стены - не на плече у первого.
      return { x: warehouse.doorway.x + 6, y: warehouse.doorway.y - 36 };
    case 'guard':
      return { x: door.x + 22, y: door.y - 14 };
    case 'manager':
      // Менеджер ходит у входа, где проход свободен.
      return { x: door.x - 24, y: door.y - 30 };
    case 'baker':
      return { x: scene.layout.bakery.x + 26, y: scene.layout.bakery.y + 36 };
    case 'barista':
      return { x: scene.layout.coffee.x + 26, y: scene.layout.coffee.y + 19 };
    case 'cook': {
      // Повар — у правого края стола (доска с ножом слева от него); кухни в помещении нет (так не бывает) — у входа.
      const k = scene.layout.kitchen;
      return k ? { x: k.x + 40, y: k.y + 33 } : { x: door.x - 24, y: door.y - 30 };
    }
  }
}

/** Шаг сотрудника с учётом его скорости. */
export function workerWalk(scene: StoreScene, w: Worker, x: number, y: number): Promise<void> {
  noteWalk(scene, w, [{ x, y }]);
  return persons.walk(scene, w.sprite, x, y, STAFF_SPEED * workerPace(scene, w));
}

/** Сотрудник идёт через несколько точек одним ходом (дверь склада, пекарни) — не встаёт в каждой. */
export function workerWalkVia(scene: StoreScene, w: Worker, points: Point[]): Promise<void> {
  noteWalk(scene, w, points);
  return persons.walkVia(scene, w.sprite, points, STAFF_SPEED * workerPace(scene, w));
}

export function workerWait(scene: StoreScene, w: Worker, ms: number): Promise<void> {
  return scene.wait(ms / workerPace(scene, w));
}

/**
 * Скорость сотрудника: его навык, менеджер на смене, а у грузчика - ещё оборудование склада и размер магазина
 * (game/loader.ts: 27.11 - в «Универмаге» вдвое быстрее, иначе полки пустели к обеду при полном складе).
 */
export function workerPace(scene: StoreScene, w: Worker): number {
  const pace = fullPace(scene, w);
  // Грузчик не быстрее ×4 шага (game/loader.ts LOADER_WALK_MAX): остаток уходит в ношу (stockShelf load).
  return isLoaderRole(w.member.role) ? Math.min(pace, LOADER_WALK_MAX) : pace;
}

/** Скорость сотрудника без предела шага грузчика. */
function fullPace(scene: StoreScene, w: Worker): number {
  return workSpeed(w.member) * managerBoost(scene.state) * (isLoaderRole(w.member.role) ? loaderSpeed(scene.state) : 1);
}

/**
 * Швабра в руках у who трёт пол ms игрового времени. Звук идёт в настоящих секундах: на ×2 дело вдвое
 * короче (wait идёт по времени сцены), у шустрого уборщика — ещё в pace раз (как в workerWait).
 */
export function mopSound(scene: StoreScene, who: Phaser.GameObjects.Container, x: number, ms: number, pace = 1): void {
  stopMop(scene, who);
  scene.mops.set(who, sound.mop(x, ms / pace / scene.speed / 1000));
}

/** Швабра who стихает: дело закончили, бросили или его некому доделать; без who — все (зал перестроили). */
export function stopMop(scene: StoreScene, who?: Phaser.GameObjects.Container): void {
  for (const [owner, stop] of scene.mops) {
    if (who && owner !== who) continue;
    stop();
    scene.mops.delete(owner);
  }
}

/**
 * Менеджер обходит зал: заглядывает к полкам, а когда товар кончился и на полке, и на складе —
 * сам звонит и заказывает срочный подвоз (если хватает денег).
 * 15.11, автор: «не могу понять, чем занят менеджер». Теперь каждое его дело видно и сосчитано
 * (scene.stats.mgr → ночью в карточку, game/managerLog.ts): трубку берёт с репликой, заказ на дом
 * выносит курьеру, срочный подвоз — с ценой и экономией, а когда у касс очередь — встаёт рядом
 * с кассой и подгоняет (пузырь с репликой и звёздочка; все и так быстрее на 10% — это его «+10%» вживую).
 */
export async function managerLoop(scene: StoreScene, w: Worker, gen: number): Promise<void> {
  scene.managerOnFloor = true;
  const mgr = () => (scene.stats.mgr ??= {});
  while (scene.alive(gen)) {
    if (!scene.running) {
      await scene.wait(400);
      continue;
    }
    // Заказ на дом: принятый — собирает и выносит к двери курьеру; звонит телефон — берёт трубку сам.
    const parcel = deliveries.nextParcel(scene);
    if (parcel) {
      await deliveries.packParcel(scene, w, gen, parcel);
      if (parcel.stage === 'ready' || parcel.stage === 'riding') mgr().parcels = (mgr().parcels ?? 0) + 1;
      credit(scene, w.member.role);
      continue;
    }
    if (scene.call && scene.phone) {
      await workerWalk(scene, w, scene.phone.x - 10, scene.phone.y + 14);
      if (!scene.alive(gen)) return;
      if (scene.call) {
        persons.setFacing(w.sprite, 'up');
        scene.speak(w.sprite, 22, t('say.mgrPhone'));
        deliveries.acceptOrder(scene);
        mgr().calls = (mgr().calls ?? 0) + 1;
      }
      credit(scene, w.member.role);
      continue;
    }
    const pick = managerPick(scene.state);
    if (pick && !scene.urgentOrders.some((o) => o.id === pick)) {
      const saved = urgentSaving(scene.state, pick, MANAGER_QTY);
      if (deliveries.orderUrgentDelivery(scene, pick, MANAGER_QTY)) {
        mgr().urgent = (mgr().urgent ?? 0) + 1;
        mgr().saved = (mgr().saved ?? 0) + saved;
        scene.popup(w.sprite.x, w.sprite.y - 20, saved ? t('popup.managerOrderSaved', { icon: PRODUCTS[pick].icon, n: saved }) : t('popup.managerOrder', { icon: PRODUCTS[pick].icon }), '#fff3b0');
        credit(scene, w.member.role, 2);
      }
    }
    // Очередь у касс — подгоняет того, кто пробивает (не чаще раза в MANAGER_HURRY_MS).
    if (scene.waiting() >= 2 && scene.time.now - (scene.managerHurryAt ?? -MANAGER_HURRY_MS) > MANAGER_HURRY_MS && (await hurryTill(scene, w, gen))) continue;
    if (!scene.alive(gen)) return;
    const slot = Phaser.Utils.Array.GetRandom(scene.layout.slots.slice(0, Math.max(1, scene.state.shelves.length)));
    if (slot) {
      const stand = standFor(scene.layout, slot);
      await workerWalk(scene, w, stand.x + (slotSide(scene.layout, slot) ? 0 : Phaser.Math.Between(-12, 12)), stand.y);
    }
    await workerWait(scene, w, 2500);
  }
}

/** Менеджер подгоняет кассу не чаще, чем раз в столько мс сцены: иначе он только у касс и стоит. */
const MANAGER_HURRY_MS = 12000;

/**
 * Менеджер подходит к кассе, где сейчас пробивают (сбоку, не загораживая очередь), подгоняет репликой,
 * над ним звёздочка, касса вздрагивает (в лёгкой графике без звёздочки). false — пробивать некому, подгонять нечего.
 */
async function hurryTill(scene: StoreScene, w: Worker, gen: number): Promise<boolean> {
  const r = scene.registers.find((reg) => reg.scan) ?? scene.registers.find((reg) => reg.customer);
  if (!r) return false;
  scene.managerHurryAt = scene.time.now;
  await workerWalk(scene, w, r.clerk.x + 11, r.clerk.y + 3);
  if (!scene.alive(gen)) return true;
  persons.setFacing(w.sprite, 'left');
  // Пауза до следующего раза — от того, как подогнал, а не как пошёл к кассе.
  scene.managerHurryAt = scene.time.now;
  scene.speak(w.sprite, 22, t(`say.mgrHurry.${Math.floor(Math.random() * 3)}` as TextKey));
  motion.squash(scene, w.sprite, 1.06, 0.94, 130);
  if (!scene.lite) effects.emote(scene, w.sprite, 'emo_star');
  if (r.img?.active) motion.squash(scene, r.img, 1.05, 0.95, 110);
  await workerWait(scene, w, 1800);
  return true;
}

/**
 * Сменщик: весь день за кассой хозяина и пробивает сам всех, кто к ней подошёл. Хозяин свободен
 * для дел, а его касания кассы торопят пробивку (hurryRelief).
 */
export async function reliefLoop(scene: StoreScene, w: Worker, gen: number): Promise<void> {
  scene.reliefReady = true;
  // Хозяин, пока сменщик шёл, сам встал за кассу — уступает место и отходит к стойке.
  const clerk = scene.registers[0]?.clerk;
  if (clerk && !scene.sellerBusy && !scene.ownerScanning() && Phaser.Math.Distance.Between(scene.seller.x, scene.seller.y, clerk.x, clerk.y) <= 2) void returnSeller(scene);
  while (scene.alive(gen)) {
    const r = scene.registers[0];
    const front = r?.customer;
    if (!scene.running || !r || !front || !scene.atSpot(r) || front.serving || r.scan) {
      // Отводили в сторону (ограбление, новенький) — назад к стойке.
      if (Phaser.Math.Distance.Between(w.sprite.x, w.sprite.y, w.home.x, w.home.y) > 2) await workerWalk(scene, w, w.home.x, w.home.y);
      await scene.wait(150);
      continue;
    }
    await shoppers.scanCustomer(scene, r, front, withUpgrades(scene.state, cashierScan(w.member)), false);
    credit(scene, w.member.role);
  }
}

/** Кассир сам пробивает тех, кто подошёл к его кассе (второй кассир — ко второй). */
export async function cashierLoop(scene: StoreScene, w: Worker, gen: number, index = registerOfRole(w.member.role)): Promise<void> {
  while (scene.alive(gen)) {
    const r = scene.registers[index];
    const front = r?.customer;
    if (!scene.running || !r || !front || !scene.atSpot(r)) {
      await scene.wait(200);
      continue;
    }
    if (front.serving || r.scan) {
      await scene.wait(100);
      continue;
    }
    await shoppers.scanCustomer(scene, r, front, withUpgrades(scene.state, cashierScan(w.member)), false);
    credit(scene, w.member.role);
  }
}

/** Уборщик подбирает мусор, а когда его нет — моет туалет. */
export async function cleanerLoop(scene: StoreScene, w: Worker, gen: number): Promise<void> {
  while (scene.alive(gen)) {
    // Ведро почти полное — сначала вынести.
    if (scene.running && scene.binFill >= binCapacity(scene.state) - 1 && !scene.binBusy) {
      scene.binBusy = true;
      scene.binBy = 'cleaner';
      for (const step of building.takeOutSteps(scene, 
        () => {
          building.bagFromBin(scene);
          w.carried.setTexture('trash_bag').setVisible(true);
        },
        () => {
          w.carried.setVisible(false).setTexture('box');
          building.bagToDumpster(scene);
        },
      )) {
        await workerWalk(scene, w, step.x, step.y);
        if (!scene.alive(gen)) return;
        if (step.ms) await workerWait(scene, w, step.ms);
        // Пока завязывал мешок или бросал его в контейнер, состав мог смениться (syncStaff) — спрайта уже нет.
        if (!scene.alive(gen)) return;
        step.action?.();
      }
      continue;
    }
    const piece = scene.running ? nearestTrash(scene, w.sprite.x, w.sprite.y) : undefined;
    if (piece) {
      const kind = piece.getData('kind') as TrashKind;
      if (kind === 'trash' && building.binFull(scene)) {
        await scene.wait(300);
        continue;
      }
      scene.claimedTrash.add(piece);
      await workerWalk(scene, w, piece.x + 6, piece.y);
      if (!scene.alive(gen)) return;
      const ms = kind === 'trash' ? TRASH_CLEAN_MS : kind === 'spill' ? SPILL_MOP_MS : MOP_MS;
      if (kind !== 'trash') mopSound(scene, w.sprite, piece.x, ms, workerPace(scene, w));
      await workerWait(scene, w, ms);
      stopMop(scene, w.sprite);
      if (!scene.alive(gen)) return;
      if (!piece.active) continue;
      credit(scene, w.member.role);
      if (kind !== 'trash') {
        removeTrash(scene, piece);
        continue;
      }
      w.carried.setTexture(piece.texture.key).setVisible(true);
      removeTrash(scene, piece);
      const stand = building.binStand(scene);
      await workerWalk(scene, w, stand.x, stand.y);
      if (!scene.alive(gen)) return;
      await workerWait(scene, w, BIN_DROP_MS);
      if (!scene.alive(gen)) return;
      w.carried.setVisible(false).setTexture('box');
      building.putInBin(scene);
      continue;
    }
    if (scene.running && scene.toiletDirt >= 40) {
      await workerWalk(scene, w, scene.layout.wc.x, scene.layout.wc.spotY);
      if (!scene.alive(gen)) return;
      await workerWait(scene, w, TOILET_CLEAN_MS);
      if (!scene.alive(gen)) return;
      scene.toiletDirt = 0;
      building.refreshToilet(scene);
      effects.bubbles(scene, scene.layout.wc.x, scene.layout.wc.y);
      credit(scene, w.member.role, 2);
      continue;
    }
    // Делать нечего — натирает шваброй самое потёртое место пола (не чаще раза в POLISH_EVERY_MS).
    const worn = scene.running && scene.time.now - scene.polishedAt > POLISH_EVERY_MS ? wornFloorSpot(scene) : null;
    if (worn) {
      scene.polishedAt = scene.time.now;
      await workerWalk(scene, w, worn.x + 6, worn.y);
      if (!scene.alive(gen)) return;
      mopSound(scene, w.sprite, worn.x, MOP_MS, workerPace(scene, w));
      await workerWait(scene, w, MOP_MS);
      stopMop(scene, w.sprite);
      if (!scene.alive(gen)) return;
      effects.bubbles(scene, worn.x, worn.y);
      polishFloor(scene, worn.x, worn.y);
      continue;
    }
    if (Phaser.Math.Distance.Between(w.sprite.x, w.sprite.y, w.home.x, w.home.y) > 2) await workerWalk(scene, w, w.home.x, w.home.y);
    await scene.wait(300);
  }
}

/**
 * Самое потёртое место зала (точки мира), куда можно подойти со шваброй: не под мебелью. Потёрто
 * меньше POLISH_MIN_WEAR — натирать нечего (null).
 */
export function wornFloorSpot(scene: StoreScene): { x: number; y: number } | null {
  const wear = scene.wear;
  if (!wear || wear.level !== scene.state.level) return null;
  const { wallH } = scene.layout;
  const free = (x: number, y: number) => scene.obstacles.every((o) => x < o.x - 2 || x > o.x + o.w + 2 || y < o.y - 2 || y > o.y + o.h + 2);
  // Уборщик встаёт правее пятна (как у лужи): свободно должно быть и там, где он стоит.
  const spot = wornSpot(wear.cells, wear.grid, POLISH_MIN_WEAR, (x, y) => free(x, y + wallH) && free(x + 6, y + wallH));
  return spot && { x: spot.x, y: spot.y + wallH };
}

export function nearestTrash(scene: StoreScene, x: number, y: number): Phaser.GameObjects.Image | undefined {
  let best: Phaser.GameObjects.Image | undefined;
  let bestDist = Infinity;
  for (const piece of scene.trash) {
    if (scene.claimedTrash.has(piece)) continue;
    // Гнилое пахнет — его уборщик убирает в первую очередь.
    const d = Phaser.Math.Distance.Between(x, y, piece.x, piece.y) - 60 * ((piece.getData('rot') as number) ?? 0);
    if (d < bestDist) [best, bestDist] = [piece, d];
  }
  return best;
}

/** Кто-то пошёл со склада к полке index: другие (второй грузчик, ученик) к ней не идут, пока он не положил. */
export function claimShelf(scene: StoreScene, index: number, who: Phaser.GameObjects.Container): void {
  scene.stocking.set(index, who);
}

/** Положил (или бросил) - полка снова свободна для других. Чужую отметку (после пересадки персонала) не трогаем. */
export function releaseShelf(scene: StoreScene, index: number, who: Phaser.GameObjects.Container): void {
  if (scene.stocking.get(index) === who) scene.stocking.delete(index);
}

/** Грузчик носит товар со склада на полки, где он кончается. Грузчиков двое - каждый к своей полке. */
export async function loaderLoop(scene: StoreScene, w: Worker, gen: number): Promise<void> {
  while (scene.alive(gen)) {
    // Заказ на дом без менеджера в зале собирает грузчик: склад и так его.
    const parcel = scene.running && !scene.managerOnFloor ? deliveries.nextParcel(scene) : undefined;
    if (parcel) {
      await deliveries.packParcel(scene, w, gen, parcel);
      continue;
    }
    const index = scene.running ? shelfToFill(scene.state, scene.stocking) : -1;
    if (index < 0) {
      if (Phaser.Math.Distance.Between(w.sprite.x, w.sprite.y, w.home.x, w.home.y) > 2) await workerWalk(scene, w, w.home.x, w.home.y);
      await scene.wait(400);
      continue;
    }
    claimShelf(scene, index, w.sprite);
    try {
      const { doorway, pickup } = scene.layout.warehouse;
      const route = shelves.routeTo(scene, index);
      await workerWalkVia(scene, w, [doorway, pickup]);
      await workerWait(scene, w, PICKUP_MS);
      if (!scene.alive(gen)) return;
      w.carried.setVisible(true);
      await workerWalkVia(scene, w, [doorway, ...route]);
      await workerWait(scene, w, PLACE_MS);
      if (!scene.alive(gen)) return;
      w.carried.setVisible(false);
      stockShelf(scene, index, w.sprite, loaderLoad(fullPace(scene, w)));
      credit(scene, w.member.role);
      releaseShelf(scene, index, w.sprite);
      // От ларя на улице — обратно в зал через дверь.
      await workerWalkVia(scene, w, route.slice(0, -1).reverse());
    } finally {
      releaseShelf(scene, index, w.sprite);
    }
  }
}

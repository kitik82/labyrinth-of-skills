import { ITEMS } from '../../content/items.ts';
import type { GameState, ItemInstance, PlayerState } from '../types/index.ts';

export const INVENTORY_SIZE = 20;
export const MAX_STACK = 20;

export function createItemInstance(
  state: GameState,
  itemId: string,
  count = 1,
  quality?: number
): ItemInstance {
  return {
    uid: `it_${state.nextUid++}`,
    itemId,
    count: Math.min(MAX_STACK, Math.max(1, count)),
    quality,
    ageTurns: 0,
    spoiled: false,
  };
}

export function addItemToInventory(
  state: GameState,
  itemId: string,
  count = 1,
  quality?: number
): { added: number; leftover: number } {
  const def = ITEMS[itemId];
  if (!def) return { added: 0, leftover: count };

  const inv = state.player.inventory;
  let remaining = count;

  if (def.stackable) {
    // Fill existing compatible stacks first (for meat/hide with quality, only stack if quality within 10 or unspecified)
    for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
      const slot = inv[i];
      if (!slot || slot.itemId !== itemId || slot.spoiled) continue;
      if (quality !== undefined && slot.quality !== undefined && Math.abs(slot.quality - quality) > 10) continue;
      const space = Math.min(def.maxStack, MAX_STACK) - slot.count;
      if (space > 0) {
        const move = Math.min(space, remaining);
        if (quality !== undefined && slot.quality !== undefined) {
          slot.quality = Math.round((slot.quality * slot.count + quality * move) / (slot.count + move));
        }
        slot.count += move;
        remaining -= move;
      }
    }
  }

  // Place into empty slots
  while (remaining > 0) {
    const emptyIdx = inv.findIndex((s) => s === null);
    if (emptyIdx === -1) break;
    const move = def.stackable ? Math.min(def.maxStack, MAX_STACK, remaining) : 1;
    inv[emptyIdx] = createItemInstance(state, itemId, move, quality);
    remaining -= move;
  }

  return { added: count - remaining, leftover: remaining };
}

export function consumeItemFromInventory(player: PlayerState, slotIndex: number, count = 1): ItemInstance | null {
  const slot = player.inventory[slotIndex];
  if (!slot) return null;
  if (slot.count <= count) {
    player.inventory[slotIndex] = null;
    return slot;
  }
  slot.count -= count;
  return { ...slot, count };
}

export function consumeItemById(player: PlayerState, itemId: string, count = 1): boolean {
  let needed = count;
  for (let i = 0; i < INVENTORY_SIZE && needed > 0; i++) {
    const slot = player.inventory[i];
    if (!slot || slot.itemId !== itemId) continue;
    const take = Math.min(needed, slot.count);
    slot.count -= take;
    needed -= take;
    if (slot.count <= 0) player.inventory[i] = null;
  }
  return needed === 0;
}

export function findArrowSlot(player: PlayerState): { index: number; item: ItemInstance } | null {
  // Prefer paralysis or poison arrows when fighting boss? Better: regular first so player doesn't waste rare ones, unless only special left.
  const order = ['arrow_regular', 'arrow_poison', 'arrow_paralysis'];
  for (const id of order) {
    const idx = player.inventory.findIndex((it) => it && it.itemId === id && it.count > 0);
    if (idx >= 0) return { index: idx, item: player.inventory[idx]! };
  }
  return null;
}

export function tickSpoilage(player: PlayerState, turnsDelta = 1): number {
  let newlySpoiled = 0;
  for (const it of player.inventory) {
    if (!it || it.spoiled) continue;
    const def = ITEMS[it.itemId];
    if (!def?.spoilsAfterTurns) continue;
    it.ageTurns = (it.ageTurns ?? 0) + turnsDelta;
    if (it.ageTurns >= def.spoilsAfterTurns) {
      it.spoiled = true;
      newlySpoiled += 1;
    }
  }
  return newlySpoiled;
}

export function computeItemSellPrice(item: ItemInstance, count = item.count): number {
  const def = ITEMS[item.itemId];
  if (!def) return 0;
  let unit = def.sellPrice;
  if (item.quality !== undefined) {
    const qMult =
      item.quality < 20
        ? 0.15
        : item.quality <= 50
          ? 0.25 + (item.quality / 100) * 0.55
          : 0.5 + (item.quality / 100) * 0.8;
    unit = Math.max(1, Math.round(unit * qMult));
  }
  return unit * count;
}

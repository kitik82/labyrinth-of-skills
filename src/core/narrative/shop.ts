import { ITEMS } from '../../content/items.ts';
import type { GameState } from '../types/index.ts';

export interface ShopStockEntry {
  itemId: string;
  count: number;
  price: number;
}

export function buildDwarfShopStock(state: GameState): ShopStockEntry[] {
  const markup = state.player.shopMarkup || 1.0;
  const price = (id: string) => Math.round((ITEMS[id]?.price ?? 50) * markup);

  const list: ShopStockEntry[] =
    state.floor >= 5
      ? [
          { itemId: 'hp_potion', count: 12, price: price('hp_potion') },
          { itemId: 'plague_ward_tonic', count: 6, price: price('plague_ward_tonic') },
          { itemId: 'ashen_salve', count: 6, price: price('ashen_salve') },
          { itemId: 'calming_tonic', count: 6, price: price('calming_tonic') },
          { itemId: 'disease_cure_potion', count: 6, price: price('disease_cure_potion') },
          { itemId: 'antidote_herb', count: 10, price: price('antidote_herb') },
          { itemId: 'rage_potion', count: 4, price: price('rage_potion') },
          { itemId: 'bandage', count: 18, price: price('bandage') },
          { itemId: 'splint', count: 12, price: price('splint') },
          { itemId: 'salve', count: 12, price: price('salve') },
          { itemId: 'ration', count: 16, price: price('ration') },
          { itemId: 'oil_flask', count: 4, price: price('oil_flask') },
          { itemId: 'fire_bomb', count: 3, price: price('fire_bomb') },
          { itemId: 'arrow_regular', count: 60, price: price('arrow_regular') },
          { itemId: 'arrow_poison', count: 20, price: price('arrow_poison') },
          { itemId: 'arrow_paralysis', count: 25, price: price('arrow_paralysis') },
          { itemId: 'orc_war_spear', count: 1, price: price('orc_war_spear') },
          { itemId: 'orc_cleaver', count: 1, price: price('orc_cleaver') },
          { itemId: 'assassin_dirk', count: 1, price: price('assassin_dirk') },
          { itemId: 'crude_bow', count: 1, price: price('crude_bow') },
        ]
      : state.floor >= 4
      ? [
          { itemId: 'hp_potion', count: 10, price: price('hp_potion') },
          { itemId: 'ashen_salve', count: 6, price: price('ashen_salve') },
          { itemId: 'calming_tonic', count: 4, price: price('calming_tonic') },
          { itemId: 'disease_cure_potion', count: 5, price: price('disease_cure_potion') },
          { itemId: 'antidote_herb', count: 8, price: price('antidote_herb') },
          { itemId: 'rage_potion', count: 4, price: price('rage_potion') },
          { itemId: 'bandage', count: 16, price: price('bandage') },
          { itemId: 'splint', count: 10, price: price('splint') },
          { itemId: 'salve', count: 10, price: price('salve') },
          { itemId: 'ration', count: 14, price: price('ration') },
          { itemId: 'oil_flask', count: 4, price: price('oil_flask') },
          { itemId: 'fire_bomb', count: 3, price: price('fire_bomb') },
          { itemId: 'arrow_regular', count: 60, price: price('arrow_regular') },
          { itemId: 'arrow_poison', count: 20, price: price('arrow_poison') },
          { itemId: 'arrow_paralysis', count: 25, price: price('arrow_paralysis') },
          { itemId: 'orc_cleaver', count: 1, price: price('orc_cleaver') },
          { itemId: 'assassin_dirk', count: 1, price: price('assassin_dirk') },
          { itemId: 'iron_spear', count: 1, price: price('iron_spear') },
          { itemId: 'brawler_gloves', count: 1, price: price('brawler_gloves') },
          { itemId: 'crude_bow', count: 1, price: price('crude_bow') },
        ]
      : state.floor >= 3
      ? [
          { itemId: 'hp_potion', count: 8, price: price('hp_potion') },
          { itemId: 'calming_tonic', count: 4, price: price('calming_tonic') },
          { itemId: 'disease_cure_potion', count: 5, price: price('disease_cure_potion') },
          { itemId: 'antidote_herb', count: 8, price: price('antidote_herb') },
          { itemId: 'rage_potion', count: 3, price: price('rage_potion') },
          { itemId: 'bandage', count: 14, price: price('bandage') },
          { itemId: 'splint', count: 8, price: price('splint') },
          { itemId: 'salve', count: 10, price: price('salve') },
          { itemId: 'ration', count: 12, price: price('ration') },
          { itemId: 'oil_flask', count: 4, price: price('oil_flask') },
          { itemId: 'fire_bomb', count: 3, price: price('fire_bomb') },
          { itemId: 'arrow_regular', count: 50, price: price('arrow_regular') },
          { itemId: 'arrow_poison', count: 16, price: price('arrow_poison') },
          { itemId: 'arrow_paralysis', count: 20, price: price('arrow_paralysis') },
          { itemId: 'assassin_dirk', count: 1, price: price('assassin_dirk') },
          { itemId: 'iron_spear', count: 1, price: price('iron_spear') },
          { itemId: 'leather_jerkin', count: 1, price: price('leather_jerkin') },
          { itemId: 'brawler_gloves', count: 1, price: price('brawler_gloves') },
          { itemId: 'crude_bow', count: 1, price: price('crude_bow') },
        ]
      : state.floor >= 2
      ? [
          { itemId: 'hp_potion', count: 6, price: price('hp_potion') },
          { itemId: 'disease_cure_potion', count: 4, price: price('disease_cure_potion') },
          { itemId: 'antidote_herb', count: 6, price: price('antidote_herb') },
          { itemId: 'rage_potion', count: 3, price: price('rage_potion') },
          { itemId: 'bandage', count: 12, price: price('bandage') },
          { itemId: 'splint', count: 6, price: price('splint') },
          { itemId: 'salve', count: 8, price: price('salve') },
          { itemId: 'ration', count: 10, price: price('ration') },
          { itemId: 'oil_flask', count: 4, price: price('oil_flask') },
          { itemId: 'fire_bomb', count: 3, price: price('fire_bomb') },
          { itemId: 'arrow_regular', count: 40, price: price('arrow_regular') },
          { itemId: 'arrow_poison', count: 12, price: price('arrow_poison') },
          { itemId: 'arrow_paralysis', count: 15, price: price('arrow_paralysis') },
          { itemId: 'goblin_dagger', count: 1, price: price('goblin_dagger') },
          { itemId: 'goblin_buckler', count: 1, price: price('goblin_buckler') },
          { itemId: 'iron_spear', count: 1, price: price('iron_spear') },
          { itemId: 'leather_jerkin', count: 1, price: price('leather_jerkin') },
          { itemId: 'brawler_gloves', count: 1, price: price('brawler_gloves') },
          { itemId: 'crude_bow', count: 1, price: price('crude_bow') },
        ]
      : [
          { itemId: 'hp_potion', count: 5, price: price('hp_potion') },
          { itemId: 'disease_cure_potion', count: 4, price: price('disease_cure_potion') },
          { itemId: 'rage_potion', count: 3, price: price('rage_potion') },
          { itemId: 'bandage', count: 12, price: price('bandage') },
          { itemId: 'splint', count: 6, price: price('splint') },
          { itemId: 'salve', count: 8, price: price('salve') },
          { itemId: 'ration', count: 10, price: price('ration') },
          { itemId: 'oil_flask', count: 4, price: price('oil_flask') },
          { itemId: 'fire_bomb', count: 3, price: price('fire_bomb') },
          { itemId: 'crude_bow', count: 1, price: price('crude_bow') },
          { itemId: 'arrow_regular', count: 40, price: price('arrow_regular') },
          { itemId: 'arrow_poison', count: 10, price: price('arrow_poison') },
          { itemId: 'arrow_paralysis', count: state.player.bossDefeated ? 30 : 8, price: price('arrow_paralysis') },
          { itemId: 'wooden_shield', count: 1, price: price('wooden_shield') },
          { itemId: 'iron_spear', count: 1, price: price('iron_spear') },
          { itemId: 'leather_jerkin', count: 1, price: price('leather_jerkin') },
          { itemId: 'brawler_gloves', count: 1, price: price('brawler_gloves') },
        ];

  // Heavy tower shield available if not already gifted
  if (!state.player.dwarfGiftedShield) {
    list.push({ itemId: 'heavy_tower_shield', count: 1, price: price('heavy_tower_shield') });
  }

  return list;
}

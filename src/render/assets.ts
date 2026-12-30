/// <reference types="vite/client" />
const ASSETS_BASE = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');

export class AssetBank {
  private images = new Map<string, HTMLImageElement>();
  private listeners: Array<() => void> = [];
  public ready = false;

  public onReady(cb: () => void): () => void {
    if (this.ready) {
      cb();
      return () => {};
    }
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== cb);
    };
  }

  public async loadAll(): Promise<void> {
    const entries: Array<[string, string]> = [];
    for (let i = 0; i < 4; i++) {
      entries.push([`stone_${i}`, `${ASSETS_BASE}assets/tiles/stone_${i}.png`]);
      entries.push([`moss_${i}`, `${ASSETS_BASE}assets/tiles/moss_${i}.png`]);
      entries.push([`warren_${i}`, `${ASSETS_BASE}assets/tiles/warren_${i}.png`]);
      entries.push([`grass_${i}`, `${ASSETS_BASE}assets/tiles/grass_${i}.png`]);
      entries.push([`cobble_${i}`, `${ASSETS_BASE}assets/tiles/cobble_${i}.png`]);
      entries.push([`dirt_path_${i}`, `${ASSETS_BASE}assets/tiles/dirt_path_${i}.png`]);
      entries.push([`wall_face_${i}`, `${ASSETS_BASE}assets/tiles/wall_face_${i}.png`]);
      entries.push([`mine_floor_${i}`, `${ASSETS_BASE}assets/tiles/mine_floor_${i}.png`]);
      entries.push([`ash_floor_${i}`, `${ASSETS_BASE}assets/tiles/ash_floor_${i}.png`]);
      entries.push([`crypt_floor_${i}`, `${ASSETS_BASE}assets/tiles/crypt_floor_${i}.png`]);
      entries.push([`basalt_floor_${i}`, `${ASSETS_BASE}assets/tiles/basalt_floor_${i}.png`]);
    }
    entries.push(['wall_top_solid', `${ASSETS_BASE}assets/tiles/wall_top_solid.png`]);
    for (const w of ['wall', 'secret_wall', 'mural_wall', 'arrow_slit_wall']) {
      entries.push([`${w}_face`, `${ASSETS_BASE}assets/tiles/${w}_face.png`]);
    }
    for (let r = 0; r < 3; r++) {
      entries.push([`house_roof_${r}`, `${ASSETS_BASE}assets/tiles/house_roof_${r}.png`]);
    }
    for (const h of ['house_roof_eave', 'house_wall_plaster', 'house_wall_window', 'house_wall_door']) {
      entries.push([h, `${ASSETS_BASE}assets/tiles/${h}.png`]);
    }
    for (let v = 0; v < 2; v++) {
      entries.push([`sand_${v}`, `${ASSETS_BASE}assets/tiles/sand_${v}.png`]);
      entries.push([`bush_${v}`, `${ASSETS_BASE}assets/tiles/bush_${v}.png`]);
      entries.push([`obsidian_floor_${v}`, `${ASSETS_BASE}assets/tiles/obsidian_floor_${v}.png`]);
      entries.push([`iron_grate_floor_${v}`, `${ASSETS_BASE}assets/tiles/iron_grate_floor_${v}.png`]);
    }
    for (let f = 0; f < 3; f++) {
      entries.push([`water_shallow_${f}`, `${ASSETS_BASE}assets/tiles/water_shallow_${f}.png`]);
      entries.push([`water_deep_${f}`, `${ASSETS_BASE}assets/tiles/water_deep_${f}.png`]);
    }
    for (const k of [
      'door_wood',
      'door_iron',
      'door_shortcut',
      'door_boss',
      'stairs_down',
      'cave_mouth',
      'well',
      'pillar',
      'rubble',
      'pressure_plate',
      'spike_trap',
      'spike_trap_armed',
      'poison_vent',
      'flame_jet',
      'snare_trap',
      'lever_off',
      'lever_on',
      'chest_closed',
      'chest_open',
      'crate',
      'oil_barrel',
      'stele',
      'board_post',
      'fence_h',
      'fence_v',
      'fence_post',
      'miasma_tile',
      'goblin_barricade',
      'brazier_unlit',
      'brazier_lit',
      'altar_lakiratas',
      'arcane_rune_floor',
      'carpet_crimson',
      'war_banner',
      'dread_totem',
      'choking_ash',
      'ember_bed',
      'altar_balthazar',
      'war_drum',
      'blood_brazier',
      'smoke_cloud',
      'plague_pool',
      'anvil',
      'cage_bars',
      'decor_bones',
      'decor_rubble_small',
      'decor_moss_patch',
      'decor_flowers',
      'decor_barrel',
      'decor_ore_vein',
      'decor_mine_rail',
      'decor_tombstone',
      'decor_candles',
      'decor_cracks',
    ]) {
      entries.push([k, `${ASSETS_BASE}assets/tiles/${k}.png`]);
    }
    for (const s of [
      'hero_body',
      'hero_body_flash',
      'hero_outfits_masks',
      'hero_wanderer_male',
      'hero_wanderer_female',
      'hero_mercenary_male',
      'hero_mercenary_female',
      'hero_ranger_male',
      'hero_ranger_female',
      'hero_acolyte_male',
      'hero_acolyte_female',
      'big_rat',
      'big_rat_flash',
      'mature_rat',
      'mature_rat_flash',
      'plague_rat',
      'plague_rat_flash',
      'armored_rat',
      'armored_rat_flash',
      'alpha_rat',
      'alpha_rat_flash',
      'giant_rat_boss',
      'giant_rat_boss_flash',
      'goblin_skirmisher',
      'goblin_skirmisher_flash',
      'goblin_shield',
      'goblin_shield_flash',
      'goblin_spear',
      'goblin_spear_flash',
      'goblin_archer',
      'goblin_archer_flash',
      'goblin_drummer',
      'goblin_drummer_flash',
      'goblin_guard',
      'goblin_guard_flash',
      'goblin_shaman',
      'goblin_shaman_flash',
      'lakiratas_servant',
      'lakiratas_servant_flash',
      'goblin_assassin',
      'goblin_assassin_flash',
      'hobgoblin_crusher',
      'hobgoblin_crusher_flash',
      'goblin_mage',
      'goblin_mage_flash',
      'goblin_lord',
      'goblin_lord_flash',
      'orc_swordsman',
      'orc_swordsman_flash',
      'orc_spearman',
      'orc_spearman_flash',
      'orc_brawler',
      'orc_brawler_flash',
      'orc_elite',
      'orc_elite_flash',
      'orc_warrior_boss',
      'orc_warrior_boss_flash',
      'orc_shieldbearer',
      'orc_shieldbearer_flash',
      'orc_javelineer',
      'orc_javelineer_flash',
      'orc_blood_shaman',
      'orc_blood_shaman_flash',
      'orc_berserker',
      'orc_berserker_flash',
      'orc_honor_guard',
      'orc_honor_guard_flash',
      'orc_echo_bearer',
      'orc_echo_bearer_flash',
      'orc_chief_latran',
      'orc_chief_latran_flash',
      'balthazar_herald',
      'captive_blacksmith',
      'dwarf_king',
      'ainshar',
      'ainshar_flash',
      'broken_man',
      'dummy',
      'tree_0',
      'tree_1',
      'lantern_0',
      'lantern_1',
      'torch_0',
      'torch_1',
      'blood_1',
      'blood_2',
      'blood_3',
      'weapon_sword',
      'weapon_dagger',
      'weapon_spear',
      'weapon_shield',
      'weapon_shield_wood',
      'weapon_shield_tower',
      'weapon_bow',
      'weapon_staff',
      'weapon_wand_spirits',
      'weapon_lakiratas_sword',
      'weapon_lord_glaive',
      'weapon_heavy_greatsword',
      'weapon_orc_cleaver',
      'weapon_orc_war_spear',
      'weapon_phalanx_shield',
      'proj_arrow_reg',
      'proj_arrow_poison',
      'proj_arrow_para',
      'proj_fireball',
      'proj_arcane_bolt',
      'proj_spirit_shard',
      'proj_javelin',
      'proj_throwing_axe',
      'proj_blood_bolt',
    ]) {
      entries.push([s, `${ASSETS_BASE}assets/sprites/${s}.png`]);
    }
    for (const p of [
      'portrait_hero',
      'portrait_hero_masks',
      'portrait_hero_wanderer_male',
      'portrait_hero_wanderer_female',
      'portrait_hero_mercenary_male',
      'portrait_hero_mercenary_female',
      'portrait_hero_ranger_male',
      'portrait_hero_ranger_female',
      'portrait_hero_acolyte_male',
      'portrait_hero_acolyte_female',
      'portrait_broken_man',
      'portrait_ainshar',
      'portrait_dwarf',
      'portrait_blacksmith',
      'portrait_balthazar_herald',
    ]) {
      entries.push([p, `${ASSETS_BASE}assets/portraits/${p}.png`]);
    }
    entries.push(['title_bg', `${ASSETS_BASE}assets/ui/title_bg.jpg`]);

    await Promise.all(
      entries.map(
        ([key, url]) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = () => {
              this.images.set(key, img);
              resolve();
            };
            img.onerror = () => resolve();
            img.src = url;
          })
      )
    );
    this.ready = true;
    const cbs = [...this.listeners];
    this.listeners = [];
    for (const cb of cbs) cb();
  }

  public get(key: string): HTMLImageElement | null {
    return this.images.get(key) ?? null;
  }
}

export const assets = new AssetBank();

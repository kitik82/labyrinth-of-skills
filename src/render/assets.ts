/// <reference types="vite/client" />
export type VisualStyle = 'dark-fantasy' | 'manhwa' | 'pixel';

const ASSETS_BASE = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');

export class AssetBank {
  private themeImages = new Map<VisualStyle, Map<string, HTMLImageElement>>();
  private loadingThemes = new Map<VisualStyle, Promise<void>>();
  private listeners: Array<() => void> = [];
  private changeListeners: Array<() => void> = [];
  public theme: VisualStyle = 'dark-fantasy';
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

  public onChange(cb: () => void): () => void {
    this.changeListeners.push(cb);
    return () => {
      this.changeListeners = this.changeListeners.filter((fn) => fn !== cb);
    };
  }

  private emitReadyAndChange(): void {
    const readyCbs = [...this.listeners];
    this.listeners = [];
    for (const cb of readyCbs) cb();
    for (const cb of [...this.changeListeners]) cb();
  }

  public getPortraitUrl(name: string): string {
    return `${ASSETS_BASE}assets/themes/${this.theme}/portraits/${name}.png`;
  }

  public getTitleBgUrl(): string | null {
    return this.theme === 'pixel' ? null : `${ASSETS_BASE}assets/themes/${this.theme}/title_bg_manhwa.png`;
  }

  public async loadTheme(theme: VisualStyle): Promise<void> {
    this.theme = theme;
    if (this.themeImages.has(theme)) {
      this.ready = true;
      this.emitReadyAndChange();
      return;
    }

    let pending = this.loadingThemes.get(theme);
    if (!pending) {
      const base = `${ASSETS_BASE}assets/themes/${theme}`;
      const entries: Array<[string, string]> = [];
      for (let i = 0; i < 4; i++) {
        entries.push([`stone_${i}`, `${base}/tiles/stone_${i}.png`]);
        entries.push([`moss_${i}`, `${base}/tiles/moss_${i}.png`]);
        entries.push([`warren_${i}`, `${base}/tiles/warren_${i}.png`]);
        entries.push([`grass_${i}`, `${base}/tiles/grass_${i}.png`]);
        entries.push([`cobble_${i}`, `${base}/tiles/cobble_${i}.png`]);
        entries.push([`dirt_path_${i}`, `${base}/tiles/dirt_path_${i}.png`]);
        entries.push([`wall_face_${i}`, `${base}/tiles/wall_face_${i}.png`]);
      }
      entries.push(['wall_top_solid', `${base}/tiles/wall_top_solid.png`]);
      for (const w of ['wall', 'secret_wall', 'mural_wall', 'arrow_slit_wall', 'house_wall']) {
        entries.push([`${w}_face`, `${base}/tiles/${w}_face.png`]);
        entries.push([`${w}_cap`, `${base}/tiles/${w}_cap.png`]);
      }
      for (let r = 0; r < 3; r++) {
        entries.push([`house_roof_${r}`, `${base}/tiles/house_roof_${r}.png`]);
      }
      for (const h of ['house_roof_ridge', 'house_roof_eave', 'house_wall_plaster', 'house_wall_window', 'house_wall_door']) {
        entries.push([h, `${base}/tiles/${h}.png`]);
      }
      for (let v = 0; v < 2; v++) {
        entries.push([`sand_${v}`, `${base}/tiles/sand_${v}.png`]);
        entries.push([`bush_${v}`, `${base}/tiles/bush_${v}.png`]);
      }
      for (let f = 0; f < 3; f++) {
        entries.push([`water_shallow_${f}`, `${base}/tiles/water_shallow_${f}.png`]);
        entries.push([`water_deep_${f}`, `${base}/tiles/water_deep_${f}.png`]);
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
        'stele',
        'board_post',
        'fence_h',
        'fence_v',
        'fence_post',
      ]) {
        entries.push([k, `${base}/tiles/${k}.png`]);
      }
      for (const s of [
        'hero_body',
        'hero_body_flash',
        'big_rat',
        'big_rat_flash',
        'giant_rat_boss',
        'giant_rat_boss_flash',
        'dwarf_king',
        'ainshar',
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
        'proj_arrow_reg',
        'proj_arrow_poison',
        'proj_arrow_para',
        'proj_fireball',
      ]) {
        entries.push([s, `${base}/sprites/${s}.png`]);
      }
      for (const p of ['portrait_hero', 'portrait_broken_man', 'portrait_ainshar', 'portrait_dwarf']) {
        entries.push([p, `${base}/portraits/${p}.png`]);
      }

      const map = new Map<string, HTMLImageElement>();
      pending = Promise.all(
        entries.map(
          ([key, url]) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                map.set(key, img);
                resolve();
              };
              img.onerror = () => resolve();
              img.src = url;
            })
        )
      ).then(() => {
        this.themeImages.set(theme, map);
        this.loadingThemes.delete(theme);
        if (this.theme === theme) {
          this.ready = true;
          this.emitReadyAndChange();
        }
      });
      this.loadingThemes.set(theme, pending);
    }

    await pending;
    if (this.theme === theme && !this.ready) {
      this.ready = true;
      this.emitReadyAndChange();
    }
  }

  public async loadAll(): Promise<void> {
    return this.loadTheme(this.theme);
  }

  public get(key: string): HTMLImageElement | null {
    return this.themeImages.get(this.theme)?.get(key) ?? null;
  }
}

export const assets = new AssetBank();

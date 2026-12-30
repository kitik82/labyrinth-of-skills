import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyConfusionToPlayer,
  applyMagicDamageToPlayer,
  cloneGameState,
  createNewGame,
  dispatch,
  enterFloor,
  fireBowSpecificArrow,
  getDialogueNodeFiltered,
  getOrCreateFloorProgress,
  prepareRewoundFloorState,
} from '../src/core/engine/engine.ts';
import { addItemToInventory, computeItemSellPrice } from '../src/core/combat/inventory.ts';
import { computeDerivedStats, getActiveWeaponSkillId, getTitleBossDamageBonus, isSkillUnlocked } from '../src/core/combat/stats.ts';
import { damageBodyZone, fullyRestoreBody, getZoneSeverity } from '../src/core/combat/anatomy.ts';
import { FLOOR1_HEIGHT, FLOOR1_LANDMARKS, FLOOR1_WIDTH } from '../src/content/floors/floor01.ts';
import { FLOOR2_LANDMARKS } from '../src/content/floors/floor02.ts';
import { FLOOR3_LANDMARKS } from '../src/content/floors/floor03.ts';
import { ITEMS } from '../src/content/items.ts';
import { MONSTERS } from '../src/content/monsters.ts';
import { SKILLS } from '../src/content/skills.ts';
import { createEmptyChronicles, DEFAULT_APPEARANCE, mergeRunIntoChronicles, normalizeAppearance } from '../src/core/narrative/chronicles.ts';
import {
  computeReachedFloor,
  DEFAULT_LEADERBOARD_NAME,
  isDefaultNickname,
  upsertLeaderboardEntry,
} from '../src/core/narrative/leaderboard.ts';
import {
  isOnlineApiConfigured,
  mergeChatMessage,
  sanitizeChatHistory,
} from '../src/core/narrative/onlineApi.ts';
import { buildDwarfShopStock } from '../src/core/narrative/shop.ts';
import { addMastery, unlockSkill } from '../src/core/progression/skillEngine.ts';
import { isReachable, findPlayerPath, traceLineOfSight } from '../src/core/world/pathfinding.ts';
import { addOrRefreshStatus, hasStatus } from '../src/core/combat/statuses.ts';

describe('Core Engine & Locked Design Rules', () => {
  it('has 20 inventory slots and no Soul Ascension skill (nameless newcomer 1В)', () => {
    const s = createNewGame('true', 123, 1);
    expect(s.player.inventory.length).toBe(20);
    expect(s.player.skills['soul_ascension']).toBeUndefined();
    expect(s.player.baseStrength).toBe(10);
    expect(s.player.baseAgility).toBe(10);
    expect(s.player.baseIntelligence).toBe(10);
  });

  it('connects all 6 handcrafted Floor 1 sectors (BFS reachability)', () => {
    const s = createNewGame('true', 100, 1);
    const start = FLOOR1_LANDMARKS.villageSpawn;
    expect(isReachable(s, start.x, start.y, FLOOR1_LANDMARKS.shopDwarfPos.x, FLOOR1_LANDMARKS.shopDwarfPos.y)).toBe(true);
    expect(isReachable(s, start.x, start.y, FLOOR1_LANDMARKS.secretChestPos.x - 1, FLOOR1_LANDMARKS.secretChestPos.y)).toBe(true);
    expect(isReachable(s, start.x, start.y, FLOOR1_LANDMARKS.lifeSpringCenter.x, FLOOR1_LANDMARKS.lifeSpringCenter.y)).toBe(true);
    expect(isReachable(s, start.x, start.y, FLOOR1_LANDMARKS.muralPos.x, FLOOR1_LANDMARKS.muralPos.y + 1)).toBe(true);
    expect(isReachable(s, start.x, start.y, FLOOR1_LANDMARKS.bossSpawnPos.x, FLOOR1_LANDMARKS.bossSpawnPos.y)).toBe(true);
    expect(isReachable(s, start.x, start.y, FLOOR1_LANDMARKS.stairsDownPos.x, FLOOR1_LANDMARKS.stairsDownPos.y)).toBe(true);
  });

  it('is 100% deterministic for identical seed and commands', () => {
    const a = createNewGame('true', 7777, 1);
    const b = createNewGame('true', 7777, 1);
    const cmds = [
      { type: 'MOVE_OR_ATTACK' as const, dx: 1, dy: 0 },
      { type: 'OBSERVE' as const },
      { type: 'BLOCK' as const },
      { type: 'WAIT' as const },
    ];
    for (const c of cmds) {
      dispatch(a, c);
      dispatch(b, c);
    }
    expect(a.player.x).toBe(b.player.x);
    expect(a.player.y).toBe(b.player.y);
    expect(a.rngState).toEqual(b.rngState);
    expect(a.turn).toBe(b.turn);
  });

  it('tracks 6-zone anatomy injuries & Life Spring restores body but NOT mental fatigue', () => {
    const s = createNewGame('true', 42, 1);
    const sev = damageBodyZone(s.player, 'leftLeg', 85, 4, 50);
    expect(sev).toBe('severe');
    expect(getZoneSeverity(s.player.anatomy.leftLeg.integrity)).toBe('severe');
    s.player.mentalFatigue = 72;

    fullyRestoreBody(s.player);
    expect(s.player.anatomy.leftLeg.integrity).toBe(100);
    expect(s.player.anatomy.leftLeg.bleeding).toBe(0);
    expect(s.player.pain).toBe(0);
    expect(s.player.mentalFatigue).toBe(72); // MUST stay unchanged!
  });

  it('Iyrak Weapons Technique sums ONLY equipped slots and never backpack items', () => {
    const s = createNewGame('true', 55, 1);
    s.player.equipment.mainHand = { uid: 'w1', itemId: 'rusty_sword', count: 1 }; // +1
    s.player.equipment.offHand = { uid: 'w2', itemId: 'heavy_tower_shield', count: 1 }; // +1
    s.player.equipment.gloves = { uid: 'w3', itemId: 'brawler_gloves', count: 1 }; // +1
    s.player.equipment.ring1 = { uid: 'w4', itemId: 'faded_ring', count: 1 }; // +1
    addItemToInventory(s, 'iron_spear', 1); // +2 in BACKPACK (must NOT sum!)

    const before = computeDerivedStats(s.player);
    expect(before.iyrakActive).toBe(false);
    expect(before.attackPower).toBe(Math.floor(2 + 10 * 0.28) + 1); // only rusty sword

    unlockSkill(s, 'iyrak_weapons_technique', []);
    const after = computeDerivedStats(s.player);
    expect(after.iyrakActive).toBe(true);
    expect(after.attackPower).toBe(Math.floor(2 + 10 * 0.28) + 4); // sword+shield+gloves+ring = +4 (NOT +6!)
  });

  it('Broken Man gives Worn Wrist Guard on True Mode calm answer', () => {
    const s = createNewGame('true', 1, 1);
    const bm = s.npcs.find((n) => n.id === 'broken_man')!;
    s.player.x = bm.x;
    s.player.y = bm.y + 1;
    dispatch(s, { type: 'INTERACT', x: bm.x, y: bm.y });
    expect(s.activeDialogue?.npcId).toBe('broken_man');
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'calm_ask' });
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'take_gear_calm' });
    expect(s.player.equipment.mainHand?.itemId).toBe('rusty_sword');
    expect(s.player.equipment.armor?.itemId).toBe('worn_cloth_armor');
    expect(s.player.equipment.wristGuard?.itemId).toBe('worn_wrist_guard');
  });

  it('Secret room brick opens arrow trap corridor and chest grants Staff of Flame', () => {
    const s = createNewGame('true', 11, 1);
    const brick = FLOOR1_LANDMARKS.secretBrickPos;
    s.player.x = brick.x - 1;
    s.player.y = brick.y;
    dispatch(s, { type: 'INSPECT', x: brick.x, y: brick.y });
    expect(s.player.secretRoomDiscovered).toBe(true);
    expect(s.tiles[brick.y]![brick.x]!.walkable).toBe(true);
    expect(s.player.titles.includes('adventurer')).toBe(true);

    // Open treasure chest
    const chest = FLOOR1_LANDMARKS.secretChestPos;
    s.player.x = chest.x - 1;
    s.player.y = chest.y;
    dispatch(s, { type: 'INSPECT', x: chest.x, y: chest.y });
    expect(s.player.inventory.some((i) => i?.itemId === 'staff_of_flame')).toBe(true);

    // Toggle lever disables trap corridor
    const lever = FLOOR1_LANDMARKS.secretLeverPos;
    dispatch(s, { type: 'INSPECT', x: lever.x, y: lever.y });
    expect(s.trapCorridor.disabled).toBe(true);
  });

  it('Deep Warrens mural reveals Levinenof clue for Ainshar (non-regressor)', () => {
    const s = createNewGame('true', 12, 1);
    const mural = FLOOR1_LANDMARKS.muralPos;
    s.player.x = mural.x;
    s.player.y = mural.y + 1;
    dispatch(s, { type: 'INSPECT', x: mural.x, y: mural.y });
    expect(s.player.levinenofClueKnown).toBe(true);
    expect(s.player.muralRead).toBe(true);
  });

  it('Ainshar 35,211 trial passes on Block and grants Iyrak Technique + Faded Ring + Tarnished Ring', () => {
    const s = createNewGame('true', 13, 1);
    s.player.x = FLOOR1_LANDMARKS.lifeSpringCenter.x;
    s.player.y = FLOOR1_LANDMARKS.lifeSpringCenter.y;
    dispatch(s, { type: 'WAIT' });
    expect(s.player.lifeSpringDiscovered).toBe(true);
    expect(s.player.ainsharArrived).toBe(true);

    const ainshar = s.npcs.find((n) => n.id === 'ainshar')!;
    expect(ainshar.visible).toBe(true);
    s.player.levinenofClueKnown = true;
    s.player.x = ainshar.x - 1;
    s.player.y = ainshar.y;
    dispatch(s, { type: 'INTERACT', x: ainshar.x, y: ainshar.y });
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'answer_calm' });
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'weapon_will' });
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'stand_firm' });
    expect(s.player.ainsharTrialActive).toBe(true);

    dispatch(s, { type: 'BLOCK' });
    expect(s.player.telemetry.ainsharTrialPassed).toBe(true);
    expect(isSkillUnlocked(s.player, 'deflection')).toBe(true);

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'learn_iyrak' });
    expect(isSkillUnlocked(s.player, 'iyrak_weapons_technique')).toBe(true);
    expect(s.player.equipment.ring1?.itemId).toBe('faded_ring');

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'tell_levinenof' });
    expect(s.player.equipment.ring2?.itemId).toBe('tarnished_ring');
    expect(computeDerivedStats(s.player).maxHp).toBe(120);
  });

  it('Normal mode has no Ainshar and Dwarf trades immediately', () => {
    const s = createNewGame('normal', 14, 1);
    expect(s.player.shopUnlocked).toBe(true);
    const ainshar = s.npcs.find((n) => n.id === 'ainshar')!;
    expect(ainshar.visible).toBe(false);
    const stele = s.npcs.find((n) => n.id === 'ancient_stele')!;
    expect(stele.visible).toBe(true);
    s.player.x = FLOOR1_LANDMARKS.lifeSpringCenter.x;
    s.player.y = FLOOR1_LANDMARKS.lifeSpringCenter.y;
    dispatch(s, { type: 'WAIT' });
    expect(ainshar.visible).toBe(false);
  });

  it('Giant Rat boss enters Phase 2 Berserk below 20% HP and ignores paralysis on True Mode', () => {
    const s = createNewGame('true', 15, 1);
    const boss = s.monsters.find((m) => m.isBoss)!;
    s.player.x = boss.x - 2;
    s.player.y = boss.y;
    s.currentSector = 'boss_arena';
    boss.hp = Math.floor(boss.maxHp * 0.15);
    addOrRefreshStatus(boss.statuses, 'paralysis', 5, 1);

    dispatch(s, { type: 'WAIT' });
    expect(boss.phase).toBe(2);
    expect(boss.statuses.some((st) => st.id === 'berserk')).toBe(true);
    expect(boss.statuses.some((st) => st.id === 'paralysis')).toBe(false);

    // Shooting another paralysis arrow shouldn't stop Berserk
    addItemToInventory(s, 'arrow_paralysis', 2);
    fireBowSpecificArrow(s, 'arrow_paralysis', boss.x, boss.y);
    expect(boss.statuses.some((st) => st.id === 'paralysis')).toBe(false);
  });

  it('Life Spring dive grants Breathless & Threshold of Death on last-breath surfacing', () => {
    const s = createNewGame('true', 16, 1);
    const deep = FLOOR1_LANDMARKS.lifeSpringDiveTiles[0]!;
    s.player.x = deep.x;
    s.player.y = deep.y;
    s.currentSector = 'life_spring';

    for (let cycle = 0; cycle < 3; cycle++) {
      dispatch(s, { type: 'DIVE_ACTION', action: 'start' });
      dispatch(s, { type: 'DIVE_ACTION', action: 'endure' }); // 4
      dispatch(s, { type: 'DIVE_ACTION', action: 'endure' }); // 2
      dispatch(s, { type: 'DIVE_ACTION', action: 'surface' });
    }
    expect(isSkillUnlocked(s.player, 'breathless')).toBe(true);
    expect(isSkillUnlocked(s.player, 'threshold_of_death')).toBe(true);
  });

  it('Permadeath records stats in Chronicles cleanly', () => {
    const s = createNewGame('true', 17, 1);
    unlockSkill(s, 'block', []);
    s.isDead = true;
    s.deathCause = 'Тестовая гибель';

    const empty = createEmptyChronicles();
    empty.totalAttempts = 1;
    const merged = mergeRunIntoChronicles(empty, s);
    expect(merged.totalDeaths).toBe(1);
    expect(merged.maxFloorReached).toBe(1);
    expect(merged.discoveredSkillIds).toContain('block');
    expect(merged.deathLog[0]?.cause).toBe('Тестовая гибель');
  });

  it('Community guide publishing boosts survival rate and unlocks survivor tips', () => {
    const s = createNewGame('true', 18, 1);
    const before = s.community.survivalRate;
    s.player.lifeSpringDiscovered = true;
    dispatch(s, { type: 'PUBLISH_GUIDE', guideId: 'guide_life_spring' });
    expect(s.community.survivalRate).toBeGreaterThan(before);
    expect(s.community.oilTipUnlocked).toBe(true);
  });

  it('Dwarf flee-trial opens shop with 1.25x markup after venturing into outer corridors and returning alive without a kill', () => {
    const s = createNewGame('true', 19, 1);
    const dwarf = s.npcs.find((n) => n.id === 'lost_king_dwarf')!;
    s.player.x = dwarf.x - 1;
    s.player.y = dwarf.y;
    dispatch(s, { type: 'INTERACT', x: dwarf.x, y: dwarf.y });
    expect(s.activeDialogue?.nodeId).toBe('start_trial');
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'ok_trial' });
    expect(dwarf.flags.trialAsked).toBe(true);
    expect(s.player.shopUnlocked).toBe(false);

    // Venture past shop entrance into outer_corridors (x >= 24)
    s.player.x = 24;
    s.player.y = 50;
    dispatch(s, { type: 'WAIT' });
    expect(s.player.dwarfInitialReturned).toBe(true);

    // Return to dwarf without killing any rat -> return_fled with 1.25 markup
    s.player.x = dwarf.x - 1;
    s.player.y = dwarf.y;
    dispatch(s, { type: 'INTERACT', x: dwarf.x, y: dwarf.y });
    expect(s.activeDialogue?.nodeId).toBe('return_fled');
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'open_shop_fled' });
    expect(s.player.shopUnlocked).toBe(true);
    expect(s.player.shopMarkup).toBe(1.25);
    expect(s.activeDialogue).toBeNull();
    expect(s.activeShopNpcId).toBe('lost_king_dwarf');
  });

  it('blocks stepping onto Floor 2 stairs until Giant Rat Boss is defeated', () => {
    const s = createNewGame('true', 20, 1);
    const stairs = FLOOR1_LANDMARKS.stairsDownPos;
    s.player.x = stairs.x - 1;
    s.player.y = stairs.y;
    expect(s.player.bossDefeated).toBe(false);

    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.x).toBe(stairs.x - 1);
    expect(s.player.floor2Reached).toBe(false);

    s.player.bossDefeated = true;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.floor).toBe(2);
    expect(s.player.floor2Reached).toBe(true);
    expect(s.player.x).toBe(FLOOR2_LANDMARKS.spawnPos.x);
  });

  it('applies custom CharacterAppearance, migrates legacy profiles, and ships all outfit assets', () => {
    const defState = createNewGame('true', 21, 1);
    expect(defState.player.name).toBe(DEFAULT_APPEARANCE.name);
    expect(defState.player.appearance).toEqual(DEFAULT_APPEARANCE);
    expect(DEFAULT_APPEARANCE.outfit).toBe('wanderer');

    // Legacy appearance with non-hood hairStyle migrates to mercenary
    const legacyLong = normalizeAppearance({
      name: 'Странник',
      gender: 'male',
      hairStyle: 'long',
      hairColor: '#291c15',
      cloakColor: '#373a42',
      skinTone: '#c99672',
    });
    expect(legacyLong.outfit).toBe('mercenary');

    // Legacy appearance with hood hairStyle migrates to wanderer
    const legacyHood = normalizeAppearance({
      name: 'Странник',
      gender: 'male',
      hairStyle: 'hood',
      hairColor: '#291c15',
      cloakColor: '#373a42',
      skinTone: '#c99672',
    });
    expect(legacyHood.outfit).toBe('wanderer');

    const custom = {
      name: '  Кайра  ',
      gender: 'female' as const,
      outfit: 'acolyte' as const,
      hairColor: '#94583c',
      cloakColor: '#731424',
      skinTone: '#e3bfa1',
    };
    const customState = createNewGame('normal', 22, 1, custom);
    expect(customState.player.name).toBe('Кайра');
    expect(customState.player.appearance.gender).toBe('female');
    expect(customState.player.appearance.outfit).toBe('acolyte');
    expect(customState.player.appearance.cloakColor).toBe('#731424');
    expect(customState.player.appearance.hairColor).toBe('#94583c');
    expect(customState.player.appearance.skinTone).toBe('#e3bfa1');

    // Verify all 4 outfits x 2 genders + both semantic mask atlases exist on disk
    const outfits = ['wanderer', 'mercenary', 'ranger', 'acolyte'] as const;
    const genders = ['male', 'female'] as const;
    const spritesDir = path.resolve('public/assets/sprites');
    const portraitsDir = path.resolve('public/assets/portraits');
    expect(fs.existsSync(path.join(spritesDir, 'hero_outfits_masks.png'))).toBe(true);
    expect(fs.existsSync(path.join(portraitsDir, 'portrait_hero_masks.png'))).toBe(true);
    expect(fs.existsSync(path.resolve('public/assets/ui/title_bg.jpg'))).toBe(true);
    for (const o of outfits) {
      for (const g of genders) {
        expect(fs.existsSync(path.join(spritesDir, `hero_${o}_${g}.png`))).toBe(true);
        expect(fs.existsSync(path.join(portraitsDir, `portrait_hero_${o}_${g}.png`))).toBe(true);
      }
    }
  });

  it('triggers snare_trap (bleeding + snared), and next move wrenches free without moving', () => {
    const s = createNewGame('true', 31, 1);
    const px = 10;
    const py = 65;
    s.player.x = px;
    s.player.y = py;
    const tile = s.tiles[py]![px + 1]!;
    tile.kind = 'snare_trap';
    tile.walkable = true;
    tile.trapTriggered = false;

    const hpBefore = s.player.hp;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.x).toBe(px + 1);
    expect(s.player.hp).toBeLessThan(hpBefore);
    expect(hasStatus(s.player.statuses, 'snared')).toBe(true);
    expect(hasStatus(s.player.statuses, 'bleeding')).toBe(true);

    // Next move spends turn wrenching free instead of moving
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.x).toBe(px + 1);
    expect(hasStatus(s.player.statuses, 'snared')).toBe(false);
  });

  it('triggers spike_trap, poison_vent, and flame_jet hazards cleanly', () => {
    const s = createNewGame('true', 32, 1);
    const startX = 10;
    const startY = 65;
    s.player.x = startX;
    s.player.y = startY;

    const spike = s.tiles[startY]![startX + 1]!;
    spike.kind = 'spike_trap';
    spike.walkable = true;
    spike.trapTriggered = false;
    const hp0 = s.player.hp;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(spike.trapTriggered).toBe(true);
    expect(s.player.hp).toBeLessThan(hp0);

    const poison = s.tiles[startY]![startX + 2]!;
    poison.kind = 'poison_vent';
    poison.walkable = true;
    const hp1 = s.player.hp;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.hp).toBeLessThan(hp1);
    expect(hasStatus(s.player.statuses, 'poison')).toBe(true);

    const flame = s.tiles[startY]![startX + 3]!;
    flame.kind = 'flame_jet';
    flame.walkable = true;
    const hp2 = s.player.hp;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.hp).toBeLessThan(hp2);
    expect(hasStatus(s.player.statuses, 'burn')).toBe(true);
  });

  it('field_of_vision active skill (Eagle Eye) reveals visible traps on Floor 1', () => {
    const s = createNewGame('true', 33, 1);
    unlockSkill(s, 'field_of_vision', []);
    s.player.mp = 10;
    const trap = s.tiles[65]![11]!;
    trap.kind = 'spike_trap';
    trap.walkable = true;
    trap.inspected = false;
    trap.fog = 2;
    s.player.x = 10;
    s.player.y = 65;

    dispatch(s, { type: 'USE_SKILL', skillId: 'field_of_vision' });
    expect(trap.inspected).toBe(true);
  });

  it('spawns new rat archetypes on walkable 112x86 Floor 1 tiles and armored_rat mitigates physical damage', () => {
    const s = createNewGame('true', 34, 1);
    expect(s.width).toBe(FLOOR1_WIDTH);
    expect(s.height).toBe(FLOOR1_HEIGHT);
    expect(s.width).toBe(112);
    expect(s.height).toBe(86);

    for (const defId of ['plague_rat', 'armored_rat', 'alpha_rat'] as const) {
      expect(MONSTERS[defId]).toBeDefined();
      const spawned = s.monsters.filter((m) => m.defId === defId);
      expect(spawned.length).toBeGreaterThan(0);
      for (const m of spawned) {
        expect(s.tiles[m.y]?.[m.x]?.walkable).toBe(true);
      }
    }

    // Compare physical hit mitigation between unarmored big_rat (DEF 0) and armored_rat (DEF 3)
    const big = s.monsters.find((m) => m.defId === 'big_rat')!;
    const armored = s.monsters.find((m) => m.defId === 'armored_rat')!;
    big.x = 11;
    big.y = 65;
    big.hp = big.maxHp;
    armored.x = 9;
    armored.y = 65;
    armored.hp = armored.maxHp;
    s.player.x = 10;
    s.player.y = 65;
    s.player.baseStrength = 25;
    s.player.baseAgility = 30;
    s.player.equipment.mainHand = { uid: 't_sw', itemId: 'rusty_sword', count: 1 };

    const bigBefore = big.hp;
    const armBefore = armored.hp;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: -1, dy: 0 });
    const bigDmg = bigBefore - big.hp;
    const armDmg = armBefore - armored.hp;
    expect(bigDmg).toBeGreaterThan(0);
    expect(armDmg).toBeGreaterThan(0);
    expect(armDmg).toBeLessThan(bigDmg);
  });

  it('Dwarf recognizes pre-trial rat kill with HQ hide, gifts Tower Shield, and opens shop immediately', () => {
    const s = createNewGame('true', 35, 1);
    const dwarf = s.npcs.find((n) => n.id === 'lost_king_dwarf')!;
    expect(dwarf.flags.trialAsked).toBeFalsy();

    // Kill a rat and acquire a high-quality hide before ever speaking to the Dwarf
    s.player.telemetry.ratKills = 1;
    addItemToInventory(s, 'big_rat_hide', 1, 82);

    s.player.x = dwarf.x - 1;
    s.player.y = dwarf.y;
    dispatch(s, { type: 'INTERACT', x: dwarf.x, y: dwarf.y });
    expect(s.activeDialogue?.nodeId).toBe('start_trial');
    expect(getDialogueNodeFiltered(s)?.node.choices.some((c) => c.id === 'already_killed_rat')).toBe(true);

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'already_killed_rat' });
    expect(s.activeDialogue?.nodeId).toBe('return_killed_hq');

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'accept_gift' });
    expect(s.player.equipment.offHand?.itemId).toBe('heavy_tower_shield');
    expect(s.player.shopUnlocked).toBe(true);
    expect(s.activeDialogue).toBeNull();
    expect(s.activeShopNpcId).toBe('lost_king_dwarf');
  });

  it('Dwarf hides already_killed_rat when no kill, routes LQ kill to return_killed_lq, and opens shop immediately on both unlock and shop_ready', () => {
    const s = createNewGame('true', 36, 1);
    const dwarf = s.npcs.find((n) => n.id === 'lost_king_dwarf')!;
    s.player.x = dwarf.x - 1;
    s.player.y = dwarf.y;

    // Without rat kills, already_killed_rat must NOT appear
    dispatch(s, { type: 'INTERACT', x: dwarf.x, y: dwarf.y });
    expect(s.activeDialogue?.nodeId).toBe('start_trial');
    expect(getDialogueNodeFiltered(s)?.node.choices.some((c) => c.id === 'already_killed_rat')).toBe(false);
    dispatch(s, { type: 'CLOSE_DIALOGUE' });

    // With rat kill and no HQ hide, routes to return_killed_lq and opens shop immediately
    s.player.telemetry.ratKills = 1;
    dispatch(s, { type: 'INTERACT', x: dwarf.x, y: dwarf.y });
    expect(getDialogueNodeFiltered(s)?.node.choices.some((c) => c.id === 'already_killed_rat')).toBe(true);
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'already_killed_rat' });
    expect(s.activeDialogue?.nodeId).toBe('return_killed_lq');

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'open_shop_lq' });
    expect(s.player.shopUnlocked).toBe(true);
    expect(s.activeDialogue).toBeNull();
    expect(s.activeShopNpcId).toBe('lost_king_dwarf');

    // Close shop, re-interact -> shop_ready -> open_shop opens shop immediately in one click
    dispatch(s, { type: 'CLOSE_SHOP' });
    expect(s.activeShopNpcId).toBeNull();
    dispatch(s, { type: 'INTERACT', x: dwarf.x, y: dwarf.y });
    expect(s.activeDialogue?.nodeId).toBe('shop_ready');
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'open_shop' });
    expect(s.activeDialogue).toBeNull();
    expect(s.activeShopNpcId).toBe('lost_king_dwarf');
  });

  it('Broken Man rude branch: silent and apologize forgive and grant basic gear without wrist guard', () => {
    for (const [choiceId, expectedNode, takeId] of [
      ['rude_silent', 'rude_forgiven', 'take_gear_rude_silent'],
      ['rude_apologize', 'rude_apologized', 'take_gear_rude_apologize'],
    ] as const) {
      const s = createNewGame('true', 37, 1);
      const bm = s.npcs.find((n) => n.id === 'broken_man')!;
      s.player.x = bm.x;
      s.player.y = bm.y + 1;
      dispatch(s, { type: 'INTERACT', x: bm.x, y: bm.y });
      dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'rude_ask' });
      expect(s.activeDialogue?.nodeId).toBe('rude');

      // Closing dialogue on rude glare and re-interacting must return to rude (no Esc reset)
      dispatch(s, { type: 'CLOSE_DIALOGUE' });
      dispatch(s, { type: 'INTERACT', x: bm.x, y: bm.y });
      expect(s.activeDialogue?.nodeId).toBe('rude');

      dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId });
      expect(s.activeDialogue?.nodeId).toBe(expectedNode);

      dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: takeId });
      expect(s.player.equipment.mainHand?.itemId).toBe('rusty_sword');
      expect(s.player.equipment.armor?.itemId).toBe('worn_cloth_armor');
      expect(s.player.equipment.wristGuard).toBeNull();
      expect(bm.flags.rudePending).toBe(false);
    }
  });

  it('Broken Man rude snap-back beats player to 30 HP / 80% pain and refuses all gear permanently', () => {
    const s = createNewGame('true', 38, 1);
    const bm = s.npcs.find((n) => n.id === 'broken_man')!;
    s.player.x = bm.x;
    s.player.y = bm.y + 1;
    dispatch(s, { type: 'INTERACT', x: bm.x, y: bm.y });
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'rude_ask' });
    expect(s.activeDialogue?.nodeId).toBe('rude');

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'rude_snap_back' });
    expect(s.activeDialogue?.nodeId).toBe('rude_beaten');
    expect(s.player.hp).toBe(30);
    expect(s.player.pain).toBe(80);
    expect(s.player.equipment.mainHand).toBeNull();
    expect(s.player.equipment.armor).toBeNull();
    expect(s.player.equipment.wristGuard).toBeNull();
    expect(bm.flags.beatPlayer).toBe(true);
    expect(bm.flags.rudePending).toBe(false);

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'beaten_leave' });
    expect(s.activeDialogue).toBeNull();

    // Re-interacting opens after_beaten and still gives no gear
    dispatch(s, { type: 'INTERACT', x: bm.x, y: bm.y });
    expect(s.activeDialogue?.nodeId).toBe('after_beaten');
    expect(s.player.equipment.mainHand).toBeNull();
    expect(s.player.equipment.armor).toBeNull();
  });

  it('assigns distinct spriteKeys and existing PNG/flash assets for every rat archetype', () => {
    const ratIds = ['big_rat', 'mature_rat', 'plague_rat', 'armored_rat', 'alpha_rat', 'giant_rat_boss'] as const;
    const keys = ratIds.map((id) => MONSTERS[id]!.spriteKey);
    expect(new Set(keys).size).toBe(ratIds.length);

    const spritesDir = path.resolve(process.cwd(), 'public/assets/sprites');
    for (const key of keys) {
      expect(fs.existsSync(path.join(spritesDir, `${key}.png`))).toBe(true);
      expect(fs.existsSync(path.join(spritesDir, `${key}_flash.png`))).toBe(true);
    }
  });

  it('maintains unique case-insensitive leaderboard entries sorted by max floor', () => {
    let lb = upsertLeaderboardEntry([], 'Кайра', 1, 1000);
    lb = upsertLeaderboardEntry(lb, '  кайра  ', 3, 2000);
    expect(lb).toHaveLength(1);
    expect(lb[0]?.maxFloor).toBe(3);
    expect(lb[0]?.updatedAt).toBe(2000);

    // Lower floor never downgrades an existing higher record
    lb = upsertLeaderboardEntry(lb, 'КАЙРА', 2, 3000);
    expect(lb).toHaveLength(1);
    expect(lb[0]?.maxFloor).toBe(3);
    expect(lb[0]?.updatedAt).toBe(2000);

    // Tie-break: earliest updatedAt ranks ahead; higher floor ranks first
    lb = upsertLeaderboardEntry(lb, 'Рен', 3, 1500);
    lb = upsertLeaderboardEntry(lb, 'Ария', 5, 4000);
    expect(lb.map((e) => [e.name, e.maxFloor])).toEqual([
      ['Ария', 5],
      ['Рен', 3],
      ['кайра', 3],
    ]);

    // Default nickname detection and fallback to 'Искатель' (single row across runs)
    expect(isDefaultNickname('Искатель')).toBe(true);
    expect(isDefaultNickname('  искатель  ')).toBe(true);
    expect(isDefaultNickname('')).toBe(true);
    expect(isDefaultNickname('Кайра')).toBe(false);

    lb = upsertLeaderboardEntry(lb, null, 1, 5000);
    lb = upsertLeaderboardEntry(lb, '   ', 2, 6000);
    const defaults = lb.filter((e) => e.name === DEFAULT_LEADERBOARD_NAME);
    expect(defaults).toHaveLength(1);
    expect(defaults[0]?.maxFloor).toBe(2);

    // computeReachedFloor: 1 on Floor 1 death, 2 on Floor 1 clear / Floor 2 stairs
    const s = createNewGame('true', 44, 1);
    expect(computeReachedFloor(s)).toBe(1);
    s.isDead = true;
    expect(computeReachedFloor(s)).toBe(1);
    s.isDead = false;
    s.floorCleared = true;
    expect(computeReachedFloor(s)).toBe(2);
    s.floorCleared = false;
    s.player.floor2Reached = true;
    expect(computeReachedFloor(s)).toBe(2);
  });

  it('adds unique rat trophy drops, poison coating, and armor fortification cap', () => {
    expect(MONSTERS.plague_rat?.drops.some((d) => d.itemId === 'plague_gland')).toBe(true);
    expect(MONSTERS.armored_rat?.drops.some((d) => d.itemId === 'chitin_plate')).toBe(true);
    expect(MONSTERS.alpha_rat?.drops.some((d) => d.itemId === 'alpha_fang')).toBe(true);

    const s = createNewGame('true', 51, 1);
    const baseDef = computeDerivedStats(s.player).defense;
    addItemToInventory(s, 'plague_gland', 1);
    const glandIdx = s.player.inventory.findIndex((i) => i?.itemId === 'plague_gland');
    dispatch(s, { type: 'USE_ITEM', slotIndex: glandIdx });
    expect(s.player.weaponPoisonTurns).toBe(8);

    addItemToInventory(s, 'chitin_plate', 3);
    const pIdx = s.player.inventory.findIndex((i) => i?.itemId === 'chitin_plate');
    dispatch(s, { type: 'USE_ITEM', slotIndex: pIdx });
    dispatch(s, { type: 'USE_ITEM', slotIndex: pIdx });
    dispatch(s, { type: 'USE_ITEM', slotIndex: pIdx }); // capped at +2
    expect(s.player.armorFortifyBonus).toBe(2);
    expect(computeDerivedStats(s.player).defense).toBe(baseDef + 2);
  });

  it('disables SHOVE mechanic completely per playtest feedback', () => {
    const s = createNewGame('true', 52, 1);
    const px = 37;
    const py = 46;
    s.player.x = px;
    s.player.y = py;
    s.player.stamina = 50;
    const rat = s.monsters.find((m) => m.alive && !m.isDummy && !m.isBoss)!;
    rat.x = px + 1;
    rat.y = py;
    rat.hp = 60;
    rat.maxHp = 60;
    dispatch(s, { type: 'SHOVE', dx: 1, dy: 0 });
    expect(rat.x).toBe(px + 1);
    expect(rat.hp).toBe(60);
    expect(s.player.stamina).toBe(50);
  });

  it('toggles iron/wood doors, stuns boss on pillar charge, and exposes 3 new secret skills', () => {
    const s = createNewGame('true', 53, 1);
    // Close & reopen door_wood at shop entrance (23, 55)
    s.player.x = 23;
    s.player.y = 56;
    expect(s.tiles[55]![23]!.walkable).toBe(true);
    dispatch(s, { type: 'INTERACT', x: 23, y: 55 });
    expect(s.tiles[55]![23]!.walkable).toBe(false);
    dispatch(s, { type: 'INTERACT', x: 23, y: 55 });
    expect(s.tiles[55]![23]!.walkable).toBe(true);

    // A* player path avoids visible spike trap & LOS detects pillar obstruction
    for (let y = 44; y <= 48; y++) {
      for (let x = 35; x <= 39; x++) s.tiles[y]![x]!.fog = 2;
    }
    s.player.x = 35;
    s.player.y = 46;
    s.tiles[46]![37]!.kind = 'spike_trap';
    s.tiles[46]![37]!.walkable = true;
    const path = findPlayerPath(s, 39, 46, 20);
    expect(path.length).toBeGreaterThan(0);
    expect(path.some((pt) => pt.x === 37 && pt.y === 46)).toBe(false);

    s.tiles[46]![37]!.kind = 'pillar';
    s.tiles[46]![37]!.transparent = false;
    const los = traceLineOfSight(s, 35, 46, 39, 46);
    expect(los.blockedAt).toEqual({ x: 37, y: 46 });

    // 3 new dormant secret skills exist
    expect(SKILLS.dungeon_hearing?.dormantForDeeperFloors).toBe(true);
    expect(SKILLS.dark_adaptation?.dormantForDeeperFloors).toBe(true);
    expect(SKILLS.unarmed_grit?.dormantForDeeperFloors).toBe(true);
    unlockSkill(s, 'unarmed_grit', []);
    s.player.equipment.mainHand = null;
    expect(computeDerivedStats(s.player).attackBreakdown.some((b) => b.source === 'Упрямство безоружного')).toBe(true);
  });

  it('preserves off_balance counter window, blocks same-turn boss telegraphs, softens tower-shield block pain, and guards SHOVE/doors', () => {
    // 1. Open door_wood is transparent; closed door_wood blocks sight
    const ds = createNewGame('true', 61, 1);
    expect(ds.tiles[55]![23]!.walkable).toBe(true);
    expect(ds.tiles[55]![23]!.transparent).toBe(true);
    ds.player.x = 23;
    ds.player.y = 56;
    dispatch(ds, { type: 'INTERACT', x: 23, y: 55 });
    expect(ds.tiles[55]![23]!.walkable).toBe(false);
    expect(ds.tiles[55]![23]!.transparent).toBe(false);

    // 2. Boss high-energy turn queues telegraph without executing it on the same player turn
    const bs = createNewGame('true', 62, 1);
    const boss = bs.monsters.find((m) => m.isBoss)!;
    bs.player.x = boss.x - 1;
    bs.player.y = boss.y;
    boss.alerted = true;
    boss.inCombat = true;
    boss.telegraph = null;
    boss.energy = 300;
    const hpBefore = bs.player.hp;
    dispatch(bs, { type: 'WAIT' });
    expect(boss.telegraph).not.toBeNull();
    expect(bs.player.hp).toBe(hpBefore);

    // 3. Blocking Boss telegraph with heavy_tower_shield keeps off_balance alive for player counter turn and softens pain/loss
    const blockState = createNewGame('true', 63, 1);
    const blockBoss = blockState.monsters.find((m) => m.isBoss)!;
    blockState.player.x = blockBoss.x - 1;
    blockState.player.y = blockBoss.y;
    blockState.player.equipment.offHand = {
      uid: 'test_ts',
      itemId: 'heavy_tower_shield',
      qty: 1,
      durability: 100,
    };
    blockBoss.alerted = true;
    blockBoss.inCombat = true;
    blockBoss.telegraph = {
      kind: 'boss_cleave',
      targetX: blockState.player.x,
      targetY: blockState.player.y,
      expectedDamage: 16,
      targetZone: 'torso',
    };
    blockBoss.energy = 120;
    dispatch(blockState, { type: 'BLOCK' });
    expect(hasStatus(blockBoss.statuses, 'off_balance')).toBe(true);
    const blockedPain = blockState.player.pain;
    const blockedLoss = 100 - blockState.player.anatomy.torso.integrity;

    // Compare against unblocked identical setup
    const rawState = createNewGame('true', 63, 1);
    const rawBoss = rawState.monsters.find((m) => m.isBoss)!;
    rawState.player.x = rawBoss.x - 1;
    rawState.player.y = rawBoss.y;
    rawBoss.alerted = true;
    rawBoss.inCombat = true;
    rawBoss.telegraph = {
      kind: 'boss_cleave',
      targetX: rawState.player.x,
      targetY: rawState.player.y,
      expectedDamage: 16,
      targetZone: 'torso',
    };
    rawBoss.energy = 120;
    dispatch(rawState, { type: 'WAIT' });
    expect(blockedPain).toBeLessThan(rawState.player.pain);
    expect(blockedLoss).toBeLessThan(100 - rawState.player.anatomy.torso.integrity);

    // 4. Cashing in counter-hit on Boss clears non-paralysis off_balance
    blockBoss.telegraph = null;
    blockBoss.hp = 200;
    dispatch(blockState, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(blockBoss.hp).toBeLessThan(200);
    expect(hasStatus(blockBoss.statuses, 'off_balance')).toBe(false);

    // 4b. Killing the Boss makes surviving cave-in boss_add_* rats flee
    blockState.monsters.push({
      id: 'boss_add_test_1',
      defId: 'big_rat',
      name: 'Крыса из обвала',
      x: blockBoss.x + 1,
      y: blockBoss.y,
      homeX: blockBoss.x + 1,
      homeY: blockBoss.y,
      patrolPoints: [{ x: blockBoss.x + 1, y: blockBoss.y }],
      patrolIndex: 0,
      hp: 20,
      maxHp: 20,
      energy: 0,
      facingX: -1,
      facingY: 0,
      alive: true,
      alerted: true,
      inCombat: true,
      patternRead: 0,
      turnsFought: 0,
      hitByFireOrBomb: false,
      cleanHitsTaken: 0,
      sloppyHitsTaken: 0,
      phase: 1,
      statuses: [],
      telegraph: null,
      lastKnownPlayerX: blockState.player.x,
      lastKnownPlayerY: blockState.player.y,
      spriteKey: 'big_rat',
      sector: 'boss_arena',
      isBoss: false,
      isDummy: false,
      isNpcSpar: false,
    });
    blockBoss.hp = 1;
    addOrRefreshStatus(blockBoss.statuses, 'paralysis', 2, 1);
    dispatch(blockState, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(blockBoss.alive).toBe(false);
    expect(blockState.monsters.find((m) => m.id === 'boss_add_test_1')?.alive).toBe(false);

    // 5. SHOVE refuses to push a rat into a safe zone sector (shop)
    const ss = createNewGame('true', 64, 1);
    const rat = ss.monsters.find((m) => !m.isBoss && !m.isDummy && !m.isNpcSpar)!;
    let boundary: { px: number; py: number; rx: number; ry: number; dx: number; dy: number } | null = null;
    for (let y = 1; y < FLOOR1_HEIGHT - 1 && !boundary; y++) {
      for (let x = 1; x < FLOOR1_WIDTH - 1 && !boundary; x++) {
        const cur = ss.tiles[y]![x]!;
        if (!cur.walkable || cur.sector === 'shop' || cur.sector === 'village' || cur.sector === 'sanctuary') continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const dest = ss.tiles[y + dy]![x + dx]!;
          const back = ss.tiles[y - dy]![x - dx]!;
          if (dest.walkable && back.walkable && (dest.sector === 'shop' || dest.sector === 'village')) {
            boundary = { px: x - dx, py: y - dy, rx: x, ry: y, dx, dy };
            break;
          }
        }
      }
    }
    expect(boundary).not.toBeNull();
    ss.player.x = boundary!.px;
    ss.player.y = boundary!.py;
    ss.player.stamina = 50;
    ss.player.shoveCooldown = 0;
    rat.x = boundary!.rx;
    rat.y = boundary!.ry;
    rat.hp = 40;
    rat.alive = true;
    dispatch(ss, { type: 'SHOVE', dx: boundary!.dx, dy: boundary!.dy });
    expect(rat.x).toBe(boundary!.rx);
    expect(rat.y).toBe(boundary!.ry);
    expect(rat.hp).toBe(40);
  });

  it('sanitizes and deduplicates remote chat history and defaults to local mode without VITE_API_URL', () => {
    expect(isOnlineApiConfigured()).toBe(false);
    const cleaned = sanitizeChatHistory([
      { id: 2, author: '  Айн  ', text: 'Привет!', day: 1, turn: 5, createdAt: 200 },
      { id: 1, author: '', text: '  Первый  ', day: 0, turn: -2 },
      { id: 2, author: 'Dup', text: 'Дубликат', day: 1, turn: 6 },
      { id: 3, author: 'Empty', text: '   ' },
      null,
    ]);
    expect(cleaned.map((m) => m.id)).toEqual([1, 2]);
    expect(cleaned[0]?.author).toBe('Искатель');
    expect(cleaned[0]?.day).toBe(1);
    expect(cleaned[0]?.turn).toBe(0);

    const merged = mergeChatMessage(cleaned, { id: 3, author: 'Боб', text: 'Как дела?', day: 2, turn: 10 });
    expect(merged.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(mergeChatMessage(merged, merged[1]!).length).toBe(3);
  });

  it('prices fire bombs and oil as scarce expensive tools in the Dwarf shop', () => {
    const s = createNewGame('true', 88, 1);
    expect(ITEMS.fire_bomb!.price).toBeGreaterThanOrEqual(240);
    expect(ITEMS.oil_flask!.price).toBeGreaterThanOrEqual(90);
    const stock = buildDwarfShopStock(s);
    const bomb = stock.find((it) => it.itemId === 'fire_bomb');
    const oil = stock.find((it) => it.itemId === 'oil_flask');
    expect(bomb?.count).toBeLessThanOrEqual(3);
    expect(bomb?.price).toBe(ITEMS.fire_bomb!.price);
    expect(oil?.count).toBeLessThanOrEqual(4);
    expect(oil?.price).toBe(ITEMS.oil_flask!.price);
  });

  it('applies 3-tier boss scorch penalties for bombs/oil while keeping Staff of Flame soft and granting Clean Hunter (+1 ATK)', () => {
    const killBoss = (setup: (s: ReturnType<typeof createNewGame>, boss: ReturnType<typeof createNewGame>['monsters'][number]) => void) => {
      const s = createNewGame('true', 91, 1);
      const boss = s.monsters.find((m) => m.isBoss)!;
      s.player.x = boss.x - 1;
      s.player.y = boss.y;
      s.currentSector = 'boss_arena';
      s.player.equipment.mainHand = { uid: 'test_sw', itemId: 'rusty_sword', count: 1, durability: 100 };
      setup(s, boss);
      boss.hp = 1;
      addOrRefreshStatus(boss.statuses, 'paralysis', 2, 1);
      dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
      return { s, boss };
    };

    // 1. Clean kill: full gold, both stat potions, Clean Hunter title (+1 ATK), 500G Dwarf meat
    const clean = killBoss(() => {});
    expect(clean.s.player.bossScorchTier).toBe('clean');
    expect(clean.s.player.titles).toContain('clean_hunter');
    expect(computeDerivedStats(clean.s.player).attackBreakdown.some((b) => b.source === 'Титулы' && b.bonus === 1)).toBe(true);
    expect(clean.s.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(true);
    expect(clean.s.player.inventory.some((it) => it?.itemId === 'designated_stat_potion')).toBe(true);
    const cleanHide = clean.s.player.inventory.find((it) => it?.itemId === 'giant_rat_hide');
    expect((cleanHide?.quality ?? 0)).toBeGreaterThanOrEqual(50);

    // 2. Staff of Flame only: stays 'clean' tier (soft quality reduction only, keeps title & stat potions!)
    const staffOnly = killBoss((_s, boss) => {
      boss.staffFireDamageTaken = 60;
      boss.hitByFireOrBomb = true;
    });
    expect(staffOnly.s.player.bossScorchTier).toBe('clean');
    expect(staffOnly.s.player.titles).toContain('clean_hunter');
    expect(staffOnly.s.player.inventory.some((it) => it?.itemId === 'designated_stat_potion')).toBe(true);

    // 3. Singed (1 bomb hit): 60% gold/EXP, random potion only, NO designated potion, NO Clean Hunter, 200G Dwarf meat
    const singed = killBoss((_s, boss) => {
      boss.bombHitsTaken = 1;
      boss.bombOilDamageTaken = 18;
      boss.hitByFireOrBomb = true;
    });
    expect(singed.s.player.bossScorchTier).toBe('singed');
    expect(singed.s.player.titles).not.toContain('clean_hunter');
    expect(singed.s.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(true);
    expect(singed.s.player.inventory.some((it) => it?.itemId === 'designated_stat_potion')).toBe(false);
    expect(singed.s.player.gold).toBeLessThan(clean.s.player.gold);
    expect(
      singed.s.player.level < clean.s.player.level ||
        (singed.s.player.level === clean.s.player.level && singed.s.player.exp < clean.s.player.exp)
    ).toBe(true);
    const dwarfSinged = singed.s.npcs.find((n) => n.id === 'lost_king_dwarf')!;
    expect(dwarfSinged.x).toBe(FLOOR1_LANDMARKS.shopDwarfPos.x);
    expect(dwarfSinged.y).toBe(FLOOR1_LANDMARKS.shopDwarfPos.y);

    // 4. Charred (2+ bombs): 25% gold, 30% EXP, 0 stat potions, quality 5..15%
    const charred = killBoss((_s, boss) => {
      boss.bombHitsTaken = 2;
      boss.bombOilDamageTaken = 60;
      boss.hitByFireOrBomb = true;
    });
    expect(charred.s.player.bossScorchTier).toBe('charred');
    expect(charred.s.player.titles).not.toContain('clean_hunter');
    expect(charred.s.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(false);
    expect(charred.s.player.inventory.some((it) => it?.itemId === 'designated_stat_potion')).toBe(false);
    const charredHide = charred.s.player.inventory.find((it) => it?.itemId === 'giant_rat_hide');
    expect(charredHide?.quality).toBeGreaterThanOrEqual(5);
    expect(charredHide?.quality).toBeLessThanOrEqual(15);
    expect(charred.s.player.gold).toBeLessThan(singed.s.player.gold);
    expect(
      charred.s.player.level < singed.s.player.level ||
        (charred.s.player.level === singed.s.player.level && charred.s.player.exp < singed.s.player.exp)
    ).toBe(true);
  });

  it('reduces boss rewards when leaving boss_arena before victory or attacking from outside the doorway', () => {
    // 1. Enter boss_arena, step back onto door_boss (boss_antechamber), return and kill cleanly => reduced reward
    const s = createNewGame('true', 95, 1);
    const boss = s.monsters.find((m) => m.isBoss)!;
    s.player.x = 67;
    s.player.y = 20;
    dispatch(s, { type: 'WAIT' });
    expect(s.player.bossArenaEntered).toBe(true);
    expect(s.player.bossArenaLeft).toBeFalsy();

    // Exit to boss_antechamber (door_boss at x=65, y=20)
    s.player.x = 66;
    s.player.y = 20;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: -1, dy: 0 });
    expect(s.player.bossArenaLeft).toBe(true);

    // Return and defeat boss with zero bombs
    s.player.x = boss.x - 1;
    s.player.y = boss.y;
    s.currentSector = 'boss_arena';
    boss.hp = 1;
    addOrRefreshStatus(boss.statuses, 'paralysis', 2, 1);
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.bossScorchTier).toBe('clean');
    expect(s.player.titles).not.toContain('clean_hunter');
    expect(s.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(false);
    expect(s.player.inventory.some((it) => it?.itemId === 'designated_stat_potion')).toBe(false);
    // Dwarf stays at starting village merchant spot
    const dwarf = s.npcs.find((n) => n.id === 'lost_king_dwarf')!;
    expect(dwarf.x).toBe(FLOOR1_LANDMARKS.shopDwarfPos.x);
    expect(dwarf.y).toBe(FLOOR1_LANDMARKS.shopDwarfPos.y);

    // 2. Attacking boss from outside boss_arena (doorway snipe) also flags bossArenaLeft
    const s2 = createNewGame('true', 96, 1);
    const boss2 = s2.monsters.find((m) => m.isBoss)!;
    s2.player.x = 65;
    s2.player.y = 20;
    s2.currentSector = 'boss_antechamber';
    boss2.x = 66;
    boss2.y = 20;
    boss2.hp = 1;
    addOrRefreshStatus(boss2.statuses, 'paralysis', 2, 1);
    dispatch(s2, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s2.player.bossArenaLeft).toBe(true);
    expect(s2.player.titles).not.toContain('clean_hunter');
    expect(s2.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(false);
    expect(s2.player.inventory.some((it) => it?.itemId === 'designated_stat_potion')).toBe(false);
  });
});

describe('Floor 2 — Ochre Mines, Blacksmith, Lakiratas Altar & Relic Skills', () => {
  it('transitions seamlessly from Floor 1 to Floor 2 preserving player state', () => {
    const s = createNewGame('true', 201, 1);
    s.player.gold = 450;
    s.player.level = 3;
    s.player.hp = 88;
    s.player.bossDefeated = true;
    addItemToInventory(s, 'big_rat_hide', 3);
    addItemToInventory(s, 'plague_gland', 1);
    unlockSkill(s, 'block', []);
    s.player.titles.push('clean_hunter');

    const ok = enterFloor(s, 2, []);
    expect(ok).toBe(true);
    expect(s.floor).toBe(2);
    expect(s.currentSector).toBe('f2_entry_camp');
    expect(s.player.x).toBe(FLOOR2_LANDMARKS.spawnPos.x);
    expect(s.player.y).toBe(FLOOR2_LANDMARKS.spawnPos.y);
    expect(s.player.gold).toBe(450);
    expect(s.player.level).toBe(3);
    expect(s.player.hp).toBe(88);
    expect(s.player.inventory.some((it) => it?.itemId === 'big_rat_hide')).toBe(true);
    expect(isSkillUnlocked(s.player, 'block')).toBe(true);
    expect(s.player.titles).toContain('clean_hunter');
    expect(s.npcs.some((n) => n.id === 'captive_blacksmith')).toBe(true);
    expect(s.npcs.some((n) => n.id === 'ancient_stele')).toBe(false);
    expect(s.monsters.some((m) => m.defId === 'goblin_shaman')).toBe(true);
    expect(s.monsters.some((m) => m.defId === 'goblin_guard')).toBe(true);
    // Floor 2 has NO ghost NPC (only captive Blacksmith + starting merchant are visible; altar anchor is hidden)
    expect(s.npcs.filter((n) => n.visible).every((n) => n.id === 'captive_blacksmith' || n.id === 'lost_king_dwarf')).toBe(true);
    expect(s.npcs.some((n) => n.id === 'lost_king_dwarf' && n.visible)).toBe(true);
  });

  it('computes leaderboard floor accurately on Floor 2 death (2) and clear (3)', () => {
    const s = createNewGame('true', 202, 1);
    enterFloor(s, 2, []);
    s.isDead = true;
    expect(computeReachedFloor(s)).toBe(2);
    s.isDead = false;
    s.floorCleared = true;
    expect(computeReachedFloor(s)).toBe(3);
  });

  it('allows survival/resistance skills to unlock even when mentalFatigue > 85', () => {
    const s = createNewGame('true', 203, 1);
    s.player.mentalFatigue = 95;
    expect(unlockSkill(s, 'magic_resistance', [])).toBe(true);
    expect(unlockSkill(s, 'mental_resistance', [])).toBe(true);
    expect(isSkillUnlocked(s.player, 'magic_resistance')).toBe(true);
    expect(isSkillUnlocked(s.player, 'mental_resistance')).toBe(true);
    // Non-survival skill remains blocked at >85 fatigue
    expect(unlockSkill(s, 'archery', [])).toBe(false);
  });

  it('uses floor-scoped chest loot and locks Floor 2 secret vault chest until plates 21->22->23 are solved in order', () => {
    const s2 = createNewGame('true', 204, 1);
    enterFloor(s2, 2, []);
    const c = FLOOR2_LANDMARKS.secretChestPos;
    s2.player.x = c.x + 1;
    s2.player.y = c.y;
    // Locked before solving puzzle
    dispatch(s2, { type: 'INTERACT', x: c.x, y: c.y });
    expect(s2.tiles[c.y]![c.x]!.kind).toBe('chest_closed');
    expect(s2.player.inventory.some((it) => it?.itemId === 'wand_of_random_spirits')).toBe(false);

    // Wrong order resets (center 22 first)
    s2.player.x = 10;
    s2.player.y = 16;
    dispatch(s2, { type: 'MOVE_OR_ATTACK', dx: 0, dy: 1 }); // (10,17) zone 22
    expect(s2.player.floorProgress?.[2]?.secretPlatesPressed?.length ?? 0).toBe(0);

    // Correct order: north (10,14) -> center (10,17) -> south (10,20)
    s2.player.x = 10;
    s2.player.y = 13;
    dispatch(s2, { type: 'MOVE_OR_ATTACK', dx: 0, dy: 1 }); // (10,14) zone 21
    expect(s2.player.floorProgress?.[2]?.secretPlatesPressed?.length).toBe(1);
    s2.player.x = 10;
    s2.player.y = 16;
    dispatch(s2, { type: 'MOVE_OR_ATTACK', dx: 0, dy: 1 }); // (10,17) zone 22
    expect(s2.player.floorProgress?.[2]?.secretPlatesPressed?.length).toBe(2);
    s2.player.x = 10;
    s2.player.y = 19;
    dispatch(s2, { type: 'MOVE_OR_ATTACK', dx: 0, dy: 1 }); // (10,20) zone 23
    expect(s2.player.floorProgress?.[2]?.secretPuzzleSolved).toBe(true);

    // Now chest opens and drops wand_of_random_spirits
    s2.player.x = c.x + 1;
    s2.player.y = c.y;
    dispatch(s2, { type: 'INTERACT', x: c.x, y: c.y });
    expect(s2.player.inventory.some((it) => it?.itemId === 'wand_of_random_spirits')).toBe(true);
    expect(s2.player.inventory.some((it) => it?.itemId === 'staff_of_flame')).toBe(false);
  });

  it('keeps Floor 2 Dwarf shop stock depleted across repeated dialogues (no infinite bomb restock)', () => {
    const s = createNewGame('true', 219, 1);
    enterFloor(s, 2, []);
    s.player.gold = 2000;
    const bombsBefore = s.shopStock.find((e) => e.itemId === 'fire_bomb')!.count;
    dispatch(s, { type: 'SHOP_BUY', itemId: 'fire_bomb', count: 2 });
    expect(s.shopStock.find((e) => e.itemId === 'fire_bomb')!.count).toBe(bombsBefore - 2);

    const dwarf = s.npcs.find((n) => n.id === 'lost_king_dwarf')!;
    s.player.x = dwarf.x + 1;
    s.player.y = dwarf.y;
    dispatch(s, { type: 'INTERACT', x: dwarf.x, y: dwarf.y });
    expect(s.shopStock.find((e) => e.itemId === 'fire_bomb')!.count).toBe(bombsBefore - 2);
  });

  it('enforces per-floor boss retreat and scorch penalties on Floor 2 goblin_shaman', () => {
    const killShaman = (s: ReturnType<typeof createNewGame>) => {
      const shaman = s.monsters.find((m) => m.defId === 'goblin_shaman')!;
      s.player.baseAgility = 35;
      s.player.hp = 500;
      for (let i = 0; i < 6 && shaman.alive; i++) {
        shaman.hp = 1;
        dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
      }
      expect(shaman.alive).toBe(false);
    };

    // Fleeing Floor 1 boss must NOT penalize a clean Floor 2 shaman kill
    const sClean = createNewGame('true', 220, 1);
    sClean.player.bossArenaLeft = true;
    enterFloor(sClean, 2, []);
    const shamanC = sClean.monsters.find((m) => m.defId === 'goblin_shaman')!;
    sClean.player.x = shamanC.x - 1;
    sClean.player.y = shamanC.y;
    killShaman(sClean);
    expect(sClean.player.titles.includes('goblin_breaker')).toBe(true);
    expect(sClean.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(true);

    // Fleeing Floor 2 sanctum removes goblin_breaker title and stat potion
    const sFled = createNewGame('true', 221, 1);
    enterFloor(sFled, 2, []);
    sFled.player.floorProgress![2]!.bossArenaLeft = true;
    const shamanF = sFled.monsters.find((m) => m.defId === 'goblin_shaman')!;
    sFled.player.x = shamanF.x - 1;
    sFled.player.y = shamanF.y;
    killShaman(sFled);
    expect(sFled.player.titles.includes('goblin_breaker')).toBe(false);
    expect(sFled.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(false);

    // Attacking from outside f2_boss_sanctum doorway triggers Floor 2 retreat penalty
    const sDoor = createNewGame('true', 223, 1);
    enterFloor(sDoor, 2, []);
    const shamanD = sDoor.monsters.find((m) => m.defId === 'goblin_shaman')!;
    shamanD.x = 70;
    shamanD.y = 17;
    sDoor.player.x = 69; // doorway (buried_crypt, outside f2_boss_sanctum)
    sDoor.player.y = 17;
    killShaman(sDoor);
    expect(sDoor.player.floorProgress?.[2]?.bossArenaLeft).toBe(true);
    expect(sDoor.player.titles.includes('goblin_breaker')).toBe(false);
    expect(sDoor.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(false);

    // Charring Shaman with bombs removes goblin_breaker title and stat potion
    const sChar = createNewGame('true', 222, 1);
    enterFloor(sChar, 2, []);
    const shamanB = sChar.monsters.find((m) => m.defId === 'goblin_shaman')!;
    shamanB.bombHitsTaken = 2;
    sChar.player.x = shamanB.x - 1;
    sChar.player.y = shamanB.y;
    sChar.currentSector = 'f2_boss_sanctum';
    killShaman(sChar);
    expect(sChar.player.titles.includes('goblin_breaker')).toBe(false);
    expect(sChar.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(false);
  });

  it('deflection_ready blocks arrows completely and reduces arcane_bolt by 75%', () => {
    const s = createNewGame('true', 205, 1);
    s.player.hp = 100;
    s.player.mp = 20;
    unlockSkill(s, 'deflection', []);
    addOrRefreshStatus(s.player.statuses, 'deflection_ready', 2, 1);
    s.projectiles.push({
      id: 'p_arrow',
      kind: 'arrow_regular',
      x: s.player.x - 1,
      y: s.player.y,
      dx: 1,
      dy: 0,
      owner: 'enemy',
      damage: 14,
      stepsPerTurn: 1,
      rangeLeft: 4,
      alive: true,
    });
    dispatch(s, { type: 'WAIT' });
    expect(s.player.hp).toBe(100);
    expect(hasStatus(s.player.statuses, 'deflection_ready')).toBe(false);

    // arcane_bolt reduction
    addOrRefreshStatus(s.player.statuses, 'deflection_ready', 2, 1);
    const dmg = applyMagicDamageToPlayer(s, 20, 'Разряд', [], true);
    expect(dmg).toBe(5);
    expect(s.player.hp).toBe(95);
  });

  it('unlocks deflection in Normal mode via blocking/dodging arrows and heavy hits', () => {
    const s = createNewGame('normal', 206, 1);
    enterFloor(s, 2, []);
    expect(isSkillUnlocked(s.player, 'deflection')).toBe(false);
    s.player.x = 30;
    s.player.y = 67;
    s.currentSector = 'goblin_mines';
    s.player.telemetry.arrowsBlockedOrDodged = 5;
    s.player.telemetry.heavyHitsBlocked = 0;
    s.player.stamina = 40;
    const gob = s.monsters.find((m) => m.alive && m.role === 'shield')!;
    gob.x = s.player.x + 1;
    gob.y = s.player.y;
    gob.alerted = true;
    gob.inCombat = true;
    gob.energy = 120;
    gob.telegraph = { kind: 'claw_swipe', targetX: s.player.x, targetY: s.player.y, expectedDamage: 14 };
    dispatch(s, { type: 'BLOCK' });
    expect(isSkillUnlocked(s.player, 'deflection')).toBe(true);
  });

  it('enforces miasma hazard unless Breathless is unlocked, and braziers lift dark sector penalty', () => {
    const s = createNewGame('true', 207, 1);
    enterFloor(s, 2, []);
    const mx = 12;
    const my = 40;
    s.tiles[my]![mx]!.kind = 'miasma_tile';
    s.player.x = mx;
    s.player.y = my;
    s.currentSector = 'miasma_drift';
    const stamBefore = s.player.stamina;
    dispatch(s, { type: 'WAIT' });
    expect(s.player.stamina).toBeLessThanOrEqual(stamBefore);
    expect(hasStatus(s.player.statuses, 'miasma_choke')).toBe(true);

    // With Breathless unlocked, miasma stops hurting stamina
    unlockSkill(s, 'breathless', []);
    s.player.statuses = [];
    s.player.stamina = 50;
    dispatch(s, { type: 'WAIT' });
    expect(hasStatus(s.player.statuses, 'miasma_choke')).toBe(false);

    // Dark sector penalty vs lit brazier
    const bx = 20;
    const by = 40;
    s.tiles[by]![bx]!.kind = 'brazier_unlit';
    s.player.x = bx - 1;
    s.player.y = by;
    const fovDark = computeDerivedStats(s.player, { inDarkness: true }).fovRadius;
    const fovLit = computeDerivedStats(s.player, { inDarkness: false }).fovRadius;
    expect(fovDark).toBeLessThan(fovLit);
    dispatch(s, { type: 'INTERACT', x: bx, y: by });
    expect(s.tiles[by]![bx]!.kind).toBe('brazier_lit');
  });

  it('applies unarmed_grit bonus damage during 2-turn disarmed status', () => {
    const s = createNewGame('true', 208, 1);
    s.player.equipment.mainHand = { uid: 'w1', itemId: 'lakiratas_sword', count: 1 };
    const armedAtk = computeDerivedStats(s.player).attackPower;
    addOrRefreshStatus(s.player.statuses, 'disarmed', 2, 1);
    const disarmedNoSkill = computeDerivedStats(s.player).attackPower;
    expect(disarmedNoSkill).toBeLessThan(armedAtk);
    unlockSkill(s, 'unarmed_grit', []);
    const disarmedWithGrit = computeDerivedStats(s.player).attackPower;
    expect(disarmedWithGrit).toBe(disarmedNoSkill + 4);
  });

  it('rescues captive Blacksmith after clearing guards and crafts fixed recipes', () => {
    const s = createNewGame('true', 209, 1);
    enterFloor(s, 2, []);
    const cage = FLOOR2_LANDMARKS.cagePos;
    s.player.x = cage.x;
    s.player.y = cage.y + 1;
    // Guards still alive => blocked
    dispatch(s, { type: 'INTERACT', x: cage.x, y: cage.y });
    expect(getOrCreateFloorProgress(s.player, 2).blacksmithRescued).toBe(false);

    // Clear nearby guards
    for (const m of s.monsters) {
      if (Math.abs(m.x - cage.x) + Math.abs(m.y - cage.y) <= 5) m.alive = false;
    }
    dispatch(s, { type: 'INTERACT', x: cage.x, y: cage.y });
    expect(getOrCreateFloorProgress(s.player, 2).blacksmithRescued).toBe(true);
    const smith = s.npcs.find((n) => n.id === 'captive_blacksmith')!;
    expect(smith.x).toBe(FLOOR2_LANDMARKS.blacksmithCampPos.x);
    expect(smith.y).toBe(FLOOR2_LANDMARKS.blacksmithCampPos.y);

    // Move to camp & craft quiver of paralysis arrows
    s.player.x = FLOOR2_LANDMARKS.anvilPos.x;
    s.player.y = FLOOR2_LANDMARKS.anvilPos.y + 1;
    s.player.gold = 200;
    addItemToInventory(s, 'plague_gland', 1);
    dispatch(s, { type: 'CRAFT_RECIPE', recipeId: 'quiver_paralysis' });
    expect(s.player.gold).toBe(80);
    expect(s.player.inventory.some((it) => it?.itemId === 'arrow_paralysis' && it.count === 5)).toBe(true);
  });

  it('handles Altar of Lakiratas trial choice (normal vs ×2 awakened), flee curse, relic sword & crimson_cleave', () => {
    // 1. Flee branch (via dialogue choice -> normal trial)
    const s = createNewGame('true', 210, 1);
    enterFloor(s, 2, []);
    const altar = FLOOR2_LANDMARKS.altarPos;
    s.player.x = altar.x;
    s.player.y = altar.y + 1;
    s.currentSector = 'lakiratas_altar';
    s.player.hp = 100;
    dispatch(s, { type: 'INTERACT', x: altar.x, y: altar.y });
    expect(s.activeDialogue?.npcId).toBe('lakiratas_altar');
    expect(getOrCreateFloorProgress(s.player, 2).altarState ?? 'idle').toBe('idle');
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'trial_normal' });
    expect(getOrCreateFloorProgress(s.player, 2).altarState).toBe('fake');
    expect(s.monsters.some((m) => m.defId === 'lakiratas_servant' && m.alive)).toBe(true);

    // Step out of lakiratas_altar sector (x=75 -> x=74 goblin_mines) -> sealed + strictly 1 HP
    s.player.x = 75;
    s.player.y = 68;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: -1, dy: 0 });
    expect(getOrCreateFloorProgress(s.player, 2).altarState).toBe('sealed');
    expect(s.player.hp).toBe(1);
    expect(s.isDead).toBe(false);
    expect(s.monsters.some((m) => m.defId === 'lakiratas_servant' && m.alive)).toBe(false);

    // 2. Normal awakened victory branch
    const s2 = createNewGame('true', 211, 1);
    enterFloor(s2, 2, []);
    s2.player.x = altar.x;
    s2.player.y = altar.y + 1;
    s2.currentSector = 'lakiratas_altar';
    dispatch(s2, { type: 'INTERACT', x: altar.x, y: altar.y });
    dispatch(s2, { type: 'DIALOGUE_CHOICE', choiceId: 'trial_normal' });
    const serv = s2.monsters.find((m) => m.defId === 'lakiratas_servant' && m.alive)!;
    serv.awakened = true;
    serv.phase = 2;
    serv.hp = 1;
    s2.player.x = serv.x - 1;
    s2.player.y = serv.y;
    addOrRefreshStatus(serv.statuses, 'paralysis', 2, 1);
    dispatch(s2, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(getOrCreateFloorProgress(s2.player, 2).altarState).toBe('cleared');
    expect(s2.player.titles).toContain('lakiratas_favored');
    expect(s2.player.inventory.some((it) => it?.itemId === 'lakiratas_sword')).toBe(true);

    // 3. True Awakened (×2 stats) trial choice + relic sword + crimson_cleave weapon skill [R]
    const s3 = createNewGame('true', 212, 1);
    enterFloor(s3, 2, []);
    s3.player.x = altar.x;
    s3.player.y = altar.y + 1;
    s3.currentSector = 'lakiratas_altar';
    const strBefore = s3.player.baseStrength;
    dispatch(s3, { type: 'INTERACT', x: altar.x, y: altar.y });
    expect(s3.activeDialogue?.npcId).toBe('lakiratas_altar');
    dispatch(s3, { type: 'DIALOGUE_CHOICE', choiceId: 'trial_awakened' });
    expect(getOrCreateFloorProgress(s3.player, 2).altarState).toBe('awakened');
    const awkServ = s3.monsters.find((m) => m.defId === 'lakiratas_servant_awakened' && m.alive)!;
    expect(awkServ).toBeDefined();
    expect(awkServ.maxHp).toBe(495);
    expect(awkServ.awakened).toBe(true);
    expect(awkServ.bombWardActive).toBe(true);
    expect(awkServ.phase).toBe(2);

    // True Awakened Servant is immune to paralysis arrows
    s3.player.x = awkServ.x - 2;
    s3.player.y = awkServ.y;
    s3.player.equipment.mainHand = { uid: 'test_bow', itemId: 'crude_bow', count: 1 };
    addItemToInventory(s3, 'arrow_paralysis', 2);
    fireBowSpecificArrow(s3, awkServ.x, awkServ.y, 'arrow_paralysis');
    dispatch(s3, { type: 'WAIT' });
    expect(hasStatus(awkServ.statuses, 'paralysis')).toBe(false);
    s3.player.equipment.mainHand = null;

    // Fleeing True Awakened also seals altar & leaves 1 HP
    const s3Flee = createNewGame('true', 213, 1);
    enterFloor(s3Flee, 2, []);
    s3Flee.player.x = altar.x;
    s3Flee.player.y = altar.y + 1;
    s3Flee.currentSector = 'lakiratas_altar';
    s3Flee.player.hp = 100;
    dispatch(s3Flee, { type: 'INTERACT', x: altar.x, y: altar.y });
    dispatch(s3Flee, { type: 'DIALOGUE_CHOICE', choiceId: 'trial_awakened' });
    s3Flee.player.x = 75;
    s3Flee.player.y = 68;
    dispatch(s3Flee, { type: 'MOVE_OR_ATTACK', dx: -1, dy: 0 });
    expect(getOrCreateFloorProgress(s3Flee.player, 2).altarState).toBe('sealed');
    expect(s3Flee.player.hp).toBe(1);
    expect(s3Flee.monsters.some((m) => m.defId === 'lakiratas_servant_awakened' && m.alive)).toBe(false);

    // Defeating True Awakened grants relic sword, champion title (+15 maxHp), +2 STR & stat potion
    awkServ.hp = 1;
    s3.player.x = awkServ.x - 1;
    s3.player.y = awkServ.y;
    addOrRefreshStatus(awkServ.statuses, 'paralysis', 2, 1);
    dispatch(s3, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(getOrCreateFloorProgress(s3.player, 2).altarState).toBe('cleared');
    expect(s3.player.titles).toContain('lakiratas_champion');
    expect(s3.player.baseStrength).toBeGreaterThanOrEqual(strBefore + 2);
    expect(s3.player.inventory.some((it) => it?.itemId === 'lakiratas_relic_sword')).toBe(true);
    expect(s3.player.inventory.some((it) => it?.itemId === 'designated_stat_potion')).toBe(true);

    // Equip relic sword & verify crimson_cleave weapon skill [R] (damage, bleed, off_balance, heal)
    const relicSlot = s3.player.inventory.findIndex((it) => it?.itemId === 'lakiratas_relic_sword');
    dispatch(s3, { type: 'EQUIP_ITEM', slotIndex: relicSlot });
    expect(getActiveWeaponSkillId(s3.player)).toBe('crimson_cleave');
    const targetGob = s3.monsters.find((m) => m.alive && m.defId === 'goblin_shield')!;
    targetGob.hp = 80;
    targetGob.maxHp = 80;
    s3.player.x = targetGob.x - 1;
    s3.player.y = targetGob.y;
    s3.player.hp = 50;
    s3.player.mp = 20;
    s3.player.stamina = 40;
    dispatch(s3, { type: 'USE_WEAPON_SKILL', targetX: targetGob.x, targetY: targetGob.y });
    expect(targetGob.hp).toBeLessThan(80);
    expect(hasStatus(targetGob.statuses, 'bleeding')).toBe(true);
    expect(hasStatus(targetGob.statuses, 'off_balance')).toBe(true);
    expect(s3.player.hp).toBeGreaterThan(50);
  });

  it('activates wand_of_random_spirits via USE_WEAPON_SKILL without consuming the 3 active skill slots', () => {
    const s = createNewGame('true', 212, 1);
    enterFloor(s, 2, []);
    s.player.equipment.mainHand = { uid: 'wand1', itemId: 'wand_of_random_spirits', count: 1 };
    s.player.mp = 40;
    s.player.equippedActiveSkills = [null, null, null];
    const gob = s.monsters.find((m) => m.alive && m.role === 'skirmisher')!;
    gob.x = s.player.x + 2;
    gob.y = s.player.y;

    const seenEffects = new Set<string>();
    for (let i = 0; i < 30; i++) {
      s.player.mp = 40;
      if (s.player.skills.random_spirit_attack) s.player.skills.random_spirit_attack.cooldown = 0;
      s.projectiles = [];
      dispatch(s, { type: 'USE_WEAPON_SKILL', targetX: gob.x, targetY: gob.y });
      const pr = s.projectiles.find((p) => p.kind === 'spirit_shard');
      if (pr?.spiritEffect) seenEffects.add(pr.spiritEffect);
      // Wait for next turn not needed since we clear CD; just ensure 3 slots stayed untouched
      expect(s.player.equippedActiveSkills).toEqual([null, null, null]);
    }
    expect(seenEffects.size).toBeGreaterThanOrEqual(4);
  });

  it('advances magic_resistance & mental_resistance in active combat and unlocks Floor 3 stairs on Shaman kill', () => {
    const s = createNewGame('true', 213, 1);
    enterFloor(s, 2, []);
    s.player.hp = 200;
    for (let i = 0; i < 4; i++) applyMagicDamageToPlayer(s, 6, 'Тест чар', [], true);
    expect(isSkillUnlocked(s.player, 'magic_resistance')).toBe(true);
    for (let i = 0; i < 3; i++) applyConfusionToPlayer(s, 99, 'Тест рун', [], true);
    expect(isSkillUnlocked(s.player, 'mental_resistance')).toBe(true);

    // Shaman kill unlocks Floor 3 exit stairs & triggers victory
    const shaman = s.monsters.find((m) => m.defId === 'goblin_shaman')!;
    s.player.x = shaman.x - 1;
    s.player.y = shaman.y;
    s.currentSector = 'f2_boss_sanctum';
    shaman.hp = 1;
    addOrRefreshStatus(shaman.statuses, 'paralysis', 2, 1);
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(getOrCreateFloorProgress(s.player, 2).bossDefeated).toBe(true);
    expect(s.player.titles).toContain('goblin_breaker');

    const st = FLOOR2_LANDMARKS.stairsDownPos;
    s.player.x = st.x - 1;
    s.player.y = st.y;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.floor).toBe(3);
    expect(s.currentSector).toBe('f3_entry_camp');
    expect(computeReachedFloor(s)).toBe(3);
  });
});

describe('Playtest Polish — Anti-Grind, Disarm, Ainshar Reject, Destroy, Doors & Arrow Speed', () => {
  it('caps skill mastery per source (dummy <= 10%, enemy <= 8%) and requires diverse targets', () => {
    const s = createNewGame('true', 301, 1);
    unlockSkill(s, 'swordsmanship', []);
    s.player.skills.swordsmanship!.mastery = 0;

    for (let i = 0; i < 20; i++) {
      addMastery(s, 'swordsmanship', 5, [], 'dummy');
    }
    expect(s.player.skills.swordsmanship!.mastery).toBe(10);
    expect(s.log.filter((l) => l.text.includes('Манекен больше не даёт нового опыта')).length).toBe(1);

    for (let i = 0; i < 20; i++) {
      addMastery(s, 'swordsmanship', 5, [], 'enemy:big_rat');
    }
    expect(s.player.skills.swordsmanship!.mastery).toBe(18);

    addMastery(s, 'swordsmanship', 5, [], 'enemy:mature_rat');
    expect(s.player.skills.swordsmanship!.mastery).toBeGreaterThan(18);
    expect(s.player.skills.swordsmanship!.mastery).toBeLessThanOrEqual(20);
  });

  it('rejects player permanently on wrong Ainshar exam branch', () => {
    const s = createNewGame('true', 302, 1);
    const ainshar = s.npcs.find((n) => n.id === 'ainshar')!;
    ainshar.visible = true;
    s.player.x = ainshar.x;
    s.player.y = ainshar.y + 1;
    dispatch(s, { type: 'INTERACT', x: ainshar.x, y: ainshar.y });
    expect(s.activeDialogue?.npcId).toBe('ainshar');
    expect(s.activeDialogue?.nodeId).toBe('start');

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'answer_arrogant' });
    expect(s.activeDialogue?.nodeId).toBe('rejected_arrogant');

    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'leave' });
    expect(s.activeDialogue).toBeNull();
    expect(ainshar.visible).toBe(false);
    expect(ainshar.flags.rejected).toBe(true);
    expect(isSkillUnlocked(s.player, 'iyrak_weapons_technique')).toBe(false);
  });

  it('permanently deletes item stack via DESTROY_ITEM', () => {
    const s = createNewGame('true', 303, 1);
    addItemToInventory(s, 'hp_potion', 3);
    const slotIdx = s.player.inventory.findIndex((it) => it?.itemId === 'hp_potion');
    expect(slotIdx).toBeGreaterThanOrEqual(0);

    dispatch(s, { type: 'DESTROY_ITEM', slotIndex: slotIdx });
    expect(s.player.inventory[slotIdx]).toBeNull();
    expect(s.log.some((l) => l.text.includes('Предмет уничтожен'))).toBe(true);
  });

  it('disarms traps via DISARM_TRAP, scales duration (3 -> 2 -> 1) by trap_disarm mastery, and prevents damage', () => {
    const s = createNewGame('true', 304, 1);
    // Find a walkable floor tile outside safe zones and turn it into a spike trap
    const tx = FLOOR1_LANDMARKS.shopDwarfPos.x + 20;
    const ty = FLOOR1_LANDMARKS.shopDwarfPos.y;
    s.tiles[ty]![tx]!.kind = 'spike_trap';
    s.tiles[ty]![tx]!.walkable = true;
    s.tiles[ty]![tx]!.trapDisarmed = false;
    s.tiles[ty]![tx]!.trapTriggered = false;
    s.player.x = tx - 1;
    s.player.y = ty;
    // Keep monsters far away so turns advance cleanly
    for (const m of s.monsters) m.alive = false;

    const t0 = s.turn;
    dispatch(s, { type: 'DISARM_TRAP', x: tx, y: ty });
    expect(s.tiles[ty]![tx]!.trapDisarmed).toBe(true);
    expect(s.turn - t0).toBe(3);

    // Stepping onto disarmed trap deals 0 damage
    const hpBefore = s.player.hp;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.x).toBe(tx);
    expect(s.player.hp).toBe(hpBefore);

    // Mastery 25 -> 2 turns
    unlockSkill(s, 'trap_disarm', []);
    s.player.skills.trap_disarm!.mastery = 30;
    s.tiles[ty]![tx + 1]!.kind = 'pressure_plate';
    s.tiles[ty]![tx + 1]!.walkable = true;
    s.tiles[ty]![tx + 1]!.trapDisarmed = false;
    s.tiles[ty]![tx + 1]!.trapZone = 1;
    const t1 = s.turn;
    dispatch(s, { type: 'DISARM_TRAP', x: tx + 1, y: ty });
    expect(s.tiles[ty]![tx + 1]!.trapDisarmed).toBe(true);
    expect(s.turn - t1).toBe(2);

    // Mastery 60 -> 1 turn
    s.player.skills.trap_disarm!.mastery = 65;
    s.tiles[ty]![tx - 1]!.kind = 'poison_vent';
    s.tiles[ty]![tx - 1]!.walkable = true;
    s.tiles[ty]![tx - 1]!.trapDisarmed = false;
    const t2 = s.turn;
    dispatch(s, { type: 'DISARM_TRAP', x: tx - 1, y: ty });
    expect(s.tiles[ty]![tx - 1]!.trapDisarmed).toBe(true);
    expect(s.turn - t2).toBe(1);
  });

  it('keeps Life Spring grassy with zero sand, Floor 2 ordinary doors single & closed, and trap arrows at stepsPerTurn 2', () => {
    const s1 = createNewGame('true', 305, 1);
    let grassCount = 0;
    let sandCount = 0;
    let platePos: { x: number; y: number } | null = null;
    for (let y = 0; y < s1.height; y++) {
      for (let x = 0; x < s1.width; x++) {
        const t = s1.tiles[y]![x]!;
        if (t.sector === 'life_spring') {
          if (t.kind === 'grass') grassCount++;
          if (t.kind === 'sand') sandCount++;
        }
        if (!platePos && t.kind === 'pressure_plate' && t.trapZone && t.trapZone >= 1 && t.trapZone <= 4) {
          platePos = { x, y };
        }
      }
    }
    expect(grassCount).toBeGreaterThan(50);
    expect(sandCount).toBe(0);

    // Step on secret corridor pressure plate -> spawned arrows have stepsPerTurn === 2
    expect(platePos).not.toBeNull();
    s1.player.x = platePos!.x - 1;
    s1.player.y = platePos!.y;
    dispatch(s1, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s1.projectiles.length).toBeGreaterThan(0);
    expect(s1.projectiles.every((pr) => pr.stepsPerTurn === 2)).toBe(true);

    // Floor 2 ordinary doors are single & closed by default
    const s2 = createNewGame('true', 306, 1);
    enterFloor(s2, 2, []);
    for (let y = 1; y < s2.height - 1; y++) {
      for (let x = 1; x < s2.width - 1; x++) {
        const t = s2.tiles[y]![x]!;
        if (t.kind === 'door_wood' || t.kind === 'door_iron') {
          expect(t.walkable).toBe(false);
          expect(t.transparent).toBe(false);
          const hasAdjacentOrdinaryDoor =
            s2.tiles[y]![x + 1]!.kind === 'door_wood' ||
            s2.tiles[y]![x + 1]!.kind === 'door_iron' ||
            s2.tiles[y]![x - 1]!.kind === 'door_wood' ||
            s2.tiles[y]![x - 1]!.kind === 'door_iron' ||
            s2.tiles[y + 1]![x]!.kind === 'door_wood' ||
            s2.tiles[y + 1]![x]!.kind === 'door_iron' ||
            s2.tiles[y - 1]![x]!.kind === 'door_wood' ||
            s2.tiles[y - 1]![x]!.kind === 'door_iron';
          expect(hasAdjacentOrdinaryDoor).toBe(false);
        }
      }
    }
  });
});

describe('Map Interactivity, Micro-Hints & Anti-Grind Transparency', () => {
  it('smashes destructible goblin_barricade into walkable rubble in two bumps', () => {
    const s = createNewGame('true', 401, 1);
    enterFloor(s, 2, []);
    for (const m of s.monsters) m.alive = false;
    const tx = FLOOR2_LANDMARKS.spawnPos.x + 2;
    const ty = FLOOR2_LANDMARKS.spawnPos.y;
    s.tiles[ty]![tx]!.kind = 'goblin_barricade';
    s.tiles[ty]![tx]!.walkable = false;
    s.tiles[ty]![tx]!.transparent = true;
    s.tiles[ty]![tx]!.hp = 2;
    s.player.x = tx - 1;
    s.player.y = ty;

    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.tiles[ty]![tx]!.kind).toBe('goblin_barricade');
    expect(s.tiles[ty]![tx]!.hp).toBe(1);

    const res = dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.tiles[ty]![tx]!.kind).toBe('rubble');
    expect(s.tiles[ty]![tx]!.walkable).toBe(true);
    expect(res.events.some((e) => e.type === 'BARRICADE_BREAK')).toBe(true);
  });

  it('bursts oil_barrel into oil puddle and ignites nearby monster when hit by fire', () => {
    const s = createNewGame('true', 402, 1);
    for (const m of s.monsters) m.alive = false;
    const bx = FLOOR1_LANDMARKS.shopDwarfPos.x + 20;
    const by = FLOOR1_LANDMARKS.shopDwarfPos.y;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = s.tiles[by + dy]![bx + dx]!;
        t.kind = 'stone_floor';
        t.walkable = true;
        t.transparent = true;
        t.oil = false;
        t.fireTurns = 0;
      }
    }
    s.tiles[by]![bx]!.kind = 'oil_barrel';
    s.tiles[by]![bx]!.walkable = false;

    const testMon = s.monsters[0]!;
    testMon.alive = true;
    testMon.x = bx + 1;
    testMon.y = by;
    testMon.hp = 40;
    testMon.maxHp = 40;
    testMon.isDummy = false;

    // Non-fire bump spills oil without ignition
    s.player.x = bx - 1;
    s.player.y = by;
    const r1 = dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.tiles[by]![bx]!.kind).toBe('rubble');
    expect(s.tiles[by]![bx]!.oil).toBe(true);
    expect(r1.events.some((e) => e.type === 'BARREL_BURST')).toBe(true);

    // Fire-adjacent burst ignites oil and damages monster
    const bx2 = bx + 5;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = s.tiles[by + dy]![bx2 + dx]!;
        t.kind = 'stone_floor';
        t.walkable = true;
        t.transparent = true;
        t.oil = false;
        t.fireTurns = 0;
      }
    }
    s.tiles[by]![bx2]!.kind = 'oil_barrel';
    s.tiles[by]![bx2]!.walkable = false;
    s.tiles[by]![bx2 + 1]!.fireTurns = 2;
    testMon.x = bx2 + 1;
    testMon.y = by;
    testMon.hp = 40;
    s.player.x = bx2 - 1;
    s.player.y = by;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.tiles[by]![bx2]!.fireTurns).toBeGreaterThanOrEqual(3);
    expect(testMon.hp).toBeLessThan(40);
  });

  it('flips shortcut lever_off to lever_on and opens leverTarget door', () => {
    const s = createNewGame('true', 403, 1);
    let leverPos: { x: number; y: number } | null = null;
    for (let y = 0; y < s.height && !leverPos; y++) {
      for (let x = 0; x < s.width && !leverPos; x++) {
        const t = s.tiles[y]![x]!;
        if (t.kind === 'lever_off' && t.leverTarget) {
          leverPos = { x, y };
        }
      }
    }
    expect(leverPos).not.toBeNull();
    const leverTile = s.tiles[leverPos!.y]![leverPos!.x]!;
    const target = leverTile.leverTarget!;
    const doorTile = s.tiles[target.y]![target.x]!;
    expect(doorTile.walkable).toBe(false);

    s.player.x = leverPos!.x - 1;
    s.player.y = leverPos!.y;
    const res = dispatch(s, { type: 'INTERACT', x: leverPos!.x, y: leverPos!.y });
    expect(leverTile.kind).toBe('lever_on');
    expect(doorTile.walkable).toBe(true);
    expect(doorTile.transparent).toBe(true);
    expect(res.events.some((e) => e.sfx === 'lever_pull')).toBe(true);
  });

  it('shows trap disarm micro-hint once and logs anti-grind exhaustion once per enemy source', () => {
    const s = createNewGame('true', 404, 1);
    for (const m of s.monsters) m.alive = false;
    const tx = FLOOR1_LANDMARKS.shopDwarfPos.x + 20;
    const ty = FLOOR1_LANDMARKS.shopDwarfPos.y;
    for (const x of [tx - 2, tx - 1, tx]) {
      s.tiles[ty]![x]!.kind = 'stone_floor';
      s.tiles[ty]![x]!.walkable = true;
      s.tiles[ty]![x]!.transparent = true;
    }
    s.tiles[ty]![tx]!.kind = 'spike_trap';
    s.tiles[ty]![tx]!.walkable = true;
    s.tiles[ty]![tx]!.trapDisarmed = false;
    s.player.x = tx - 2;
    s.player.y = ty;

    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.seenHints?.hint_trap_disarm).toBe(true);
    const firstHints = s.log.filter((l) => l.text.includes('Рядом ловушка')).length;
    expect(firstHints).toBe(1);

    // Move away and back — should NOT repeat hint
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: -1, dy: 0 });
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.log.filter((l) => l.text.includes('Рядом ловушка')).length).toBe(1);

    // Anti-grind exhaustion log for enemy:big_rat
    unlockSkill(s, 'swordsmanship', []);
    s.player.skills.swordsmanship!.mastery = 0;
    for (let i = 0; i < 20; i++) {
      addMastery(s, 'swordsmanship', 5, [], 'enemy:big_rat');
    }
    expect(s.log.filter((l) => l.text.includes('больше не даёт опыта для')).length).toBe(1);
  });
});

describe('Floor 3 — Bastion of Hobgoblins', () => {
  it('transitions seamlessly from Floor 2 to Floor 3 preserving progression and Dwarf F3 shop stock', () => {
    const s = createNewGame('true', 501, 1);
    enterFloor(s, 2, []);
    s.player.gold = 900;
    s.player.level = 7;
    s.player.titles.push('goblin_breaker');
    addItemToInventory(s, 'lakiratas_sword', 1);
    unlockSkill(s, 'magic_resistance', []);

    const ok = enterFloor(s, 3, []);
    expect(ok).toBe(true);
    expect(s.floor).toBe(3);
    expect(s.currentSector).toBe('f3_entry_camp');
    expect(s.player.x).toBe(FLOOR3_LANDMARKS.spawnPos.x);
    expect(s.player.y).toBe(FLOOR3_LANDMARKS.spawnPos.y);
    expect(s.player.gold).toBe(900);
    expect(s.player.level).toBe(7);
    expect(s.player.titles).toContain('goblin_breaker');
    expect(isSkillUnlocked(s.player, 'magic_resistance')).toBe(true);
    expect(s.player.inventory.some((it) => it?.itemId === 'lakiratas_sword')).toBe(true);
    expect(s.shopStock.some((e) => e.itemId === 'calming_tonic' && e.count > 0)).toBe(true);
    expect(s.shopStock.some((e) => e.itemId === 'assassin_dirk' && e.count > 0)).toBe(true);
  });

  it('computes leaderboard floor accurately on Floor 3 death (3) and clear (4)', () => {
    const s = createNewGame('true', 502, 1);
    enterFloor(s, 3, []);
    s.isDead = true;
    expect(computeReachedFloor(s)).toBe(3);
    s.isDead = false;
    s.floorCleared = true;
    expect(computeReachedFloor(s)).toBe(4);
  });

  it('destroys war_banner and dread_totem on bump, turning them to rubble and staggering nearby enemies', () => {
    const s = createNewGame('true', 503, 1);
    enterFloor(s, 3, []);
    let bannerPos: { x: number; y: number } | null = null;
    for (let y = 0; y < s.height && !bannerPos; y++) {
      for (let x = 0; x < s.width && !bannerPos; x++) {
        if (s.tiles[y]![x]!.kind === 'war_banner') bannerPos = { x, y };
      }
    }
    expect(bannerPos).not.toBeNull();
    // Place an enemy within radius 5 and reduce banner HP so one bump breaks it
    const mon = s.monsters.find((m) => m.alive && m.sector === 'f3_barbican')!;
    mon.x = bannerPos!.x + 2;
    mon.y = bannerPos!.y;
    s.tiles[bannerPos!.y]![bannerPos!.x]!.hp = 1;
    s.player.mentalFatigue = 30;
    s.player.x = bannerPos!.x - 1;
    s.player.y = bannerPos!.y;

    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.tiles[bannerPos!.y]![bannerPos!.x]!.kind).toBe('rubble');
    expect(s.player.mentalFatigue).toBe(20);
    expect(mon.statuses.some((st) => st.id === 'off_balance')).toBe(true);
  });

  it('starts goblin_assassin stealthed and reveals it via OBSERVE', () => {
    const s = createNewGame('true', 504, 1);
    enterFloor(s, 3, []);
    const assassin = s.monsters.find((m) => m.defId === 'goblin_assassin')!;
    expect(assassin.stealthed).toBe(true);
    s.player.x = assassin.x - 3;
    s.player.y = assassin.y;
    dispatch(s, { type: 'OBSERVE' });
    expect(assassin.stealthed).toBe(false);
    expect(assassin.stealthRevealed).toBe(true);
  });

  it('runs 3-phase goblin_lord duel (1v1 start -> Phase 2 adds -> king_slayer title + 15% boss bonus)', () => {
    const s = createNewGame('true', 505, 1);
    enterFloor(s, 3, []);
    const throneAtStart = s.monsters.filter((m) => m.sector === 'f3_throne_hall');
    expect(throneAtStart.length).toBe(1);
    const lord = throneAtStart[0]!;
    expect(lord.defId).toBe('goblin_lord');

    // Move player into throne hall and drop Lord below 65% HP to trigger Phase 2 warcry + adds
    s.player.x = lord.x - 2;
    s.player.y = lord.y;
    s.currentSector = 'f3_throne_hall';
    s.player.hp = 500;
    s.player.baseAgility = 35;
    lord.hp = Math.floor(lord.maxHp * 0.6);

    dispatch(s, { type: 'WAIT' }); // queues lord_warcry
    expect(lord.phase).toBe(2);
    expect(lord.telegraph?.kind).toBe('lord_warcry');

    dispatch(s, { type: 'WAIT' }); // executes lord_warcry & summons 2 assassins from grates
    const adds = s.monsters.filter((m) => m.id.startsWith('boss_add_f3_') && m.alive);
    expect(adds.length).toBe(2);

    // Cleanly kill Lord inside f3_throne_hall
    s.player.x = lord.x - 1;
    s.player.y = lord.y;
    lord.hp = 1;
    addOrRefreshStatus(lord.statuses, 'paralysis', 2, 1);
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(lord.alive).toBe(false);
    expect(getOrCreateFloorProgress(s.player, 3).bossDefeated).toBe(true);
    expect(s.player.titles).toContain('king_slayer');
    expect(getTitleBossDamageBonus(s.player)).toBeCloseTo(0.15, 5);
    expect(s.player.inventory.some((it) => it?.itemId === 'goblin_lord_glaive')).toBe(true);
    expect(s.player.inventory.some((it) => it?.itemId === 'random_stat_potion')).toBe(true);
    expect(s.player.inventory.some((it) => it?.itemId === 'designated_stat_potion')).toBe(true);
    // Summoned adds flee when Goblin Lord falls
    expect(s.monsters.some((m) => m.id.startsWith('boss_add_f3_') && m.alive)).toBe(false);
  });

  it('opens Floor 3 hidden armory without F1 bonus and drops citadel gear', () => {
    const s = createNewGame('true', 506, 1);
    enterFloor(s, 3, []);
    const intBefore = s.player.baseIntelligence;
    const sb = FLOOR3_LANDMARKS.secretBrickPos;
    s.player.x = sb.x - 1;
    s.player.y = sb.y;
    dispatch(s, { type: 'INTERACT', x: sb.x, y: sb.y });
    expect(s.tiles[sb.y]![sb.x]!.walkable).toBe(true);
    expect(s.player.secretRoomDiscovered).toBe(false);
    expect(s.player.baseIntelligence).toBe(intBefore);
    expect(s.player.titles).not.toContain('adventurer');

    const sc = FLOOR3_LANDMARKS.secretChestPos;
    s.player.x = sc.x - 1;
    s.player.y = sc.y;
    dispatch(s, { type: 'INTERACT', x: sc.x, y: sc.y });
    expect(s.player.inventory.some((it) => it?.itemId === 'citadel_plate_vest')).toBe(true);
    expect(s.player.inventory.some((it) => it?.itemId === 'warden_talisman')).toBe(true);
    expect(s.player.inventory.find((it) => it?.itemId === 'calming_tonic')?.count).toBe(2);
  });

  it('calming_tonic reduces mentalFatigue by 40 and removes confusion', () => {
    const s = createNewGame('true', 507, 1);
    addItemToInventory(s, 'calming_tonic', 1);
    const slotIdx = s.player.inventory.findIndex((it) => it?.itemId === 'calming_tonic');
    expect(slotIdx).toBeGreaterThanOrEqual(0);
    s.player.mentalFatigue = 65;
    addOrRefreshStatus(s.player.statuses, 'confusion', 4, 1);
    dispatch(s, { type: 'USE_ITEM', slotIndex: slotIdx });
    expect(s.player.mentalFatigue).toBeLessThanOrEqual(26);
    expect(s.player.statuses.some((st) => st.id === 'confusion')).toBe(false);
  });

  it('rewinds to floor entry snapshot with full skills, gold, HP, and items intact on death', () => {
    const s = createNewGame('true', 508, 1);
    enterFloor(s, 2, []);
    s.player.gold = 777;
    s.player.hp = 120;
    unlockSkill(s, 'block', []);
    addItemToInventory(s, 'hp_potion', 2);
    const snap = cloneGameState(s);

    // Simulate losing gold, potions, moving, and dying
    s.player.gold = 0;
    s.player.inventory = s.player.inventory.map(() => null);
    s.player.x += 5;
    s.player.hp = 0;
    s.isDead = true;
    s.deathCause = 'Тестовая гибель';

    const rewound = prepareRewoundFloorState(snap, s.deathCause);
    expect(rewound.isDead).toBe(false);
    expect(rewound.deathCause).toBeNull();
    expect(rewound.floor).toBe(2);
    expect(rewound.player.x).toBe(FLOOR2_LANDMARKS.spawnPos.x);
    expect(rewound.player.y).toBe(FLOOR2_LANDMARKS.spawnPos.y);
    expect(rewound.player.gold).toBe(777);
    expect(rewound.player.hp).toBe(120);
    expect(isSkillUnlocked(rewound.player, 'block')).toBe(true);
    expect(rewound.player.inventory.find((it) => it?.itemId === 'hp_potion')?.count).toBe(2);
    expect(rewound.log[rewound.log.length - 1]?.text).toContain('ВРЕМЯ ОТКАЧЕНО');
  });
});

describe('Polish & Regression Fixes', () => {
  it('keeps Floor 3 shortcut door locked until lever pulled and prevents Throne Hall backdoor', () => {
    const s = createNewGame('true', 601, 1);
    enterFloor(s, 3, []);
    const door = s.tiles[35]![74]!;
    expect(door.kind).toBe('door_shortcut');
    expect(door.walkable).toBe(false);

    // Wall between shortcut corridor (y>=30) and Throne Hall (y<=28) must be solid
    for (let x = 65; x <= 74; x++) {
      expect(s.tiles[29]![x]!.walkable).toBe(false);
    }

    // Bumping locked door_shortcut must NOT bypass the lever
    s.player.x = 74;
    s.player.y = 36;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 0, dy: -1 });
    expect(s.tiles[35]![74]!.walkable).toBe(false);

    // Pulling lever opens shortcut door
    s.player.x = 77;
    s.player.y = 39;
    dispatch(s, { type: 'INTERACT', x: 78, y: 39 });
    expect(s.tiles[35]![74]!.walkable).toBe(true);
  });

  it('fires Floor 1 pressure plates (zones 96-99) instead of triggering Floor 2 rune errors', () => {
    const s = createNewGame('true', 602, 1);
    let p98: { x: number; y: number } | null = null;
    for (let y = 0; y < s.height && !p98; y++) {
      for (let x = 0; x < s.width && !p98; x++) {
        const t = s.tiles[y]![x]!;
        if (t.kind === 'pressure_plate' && t.trapZone && t.trapZone >= 96) p98 = { x, y };
      }
    }
    expect(p98).not.toBeNull();
    s.player.x = p98!.x - 1;
    s.player.y = p98!.y;
    s.tiles[p98!.y]![p98!.x - 1]!.walkable = true;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.log.some((l) => l.text.includes('порядок нарушен'))).toBe(false);
  });

  it('preserves Goblin Lord Phase 2 lord_warcry even when bursted below 30% HP', () => {
    const s = createNewGame('true', 603, 1);
    enterFloor(s, 3, []);
    const lord = s.monsters.find((m) => m.defId === 'goblin_lord')!;
    s.player.x = lord.x - 2;
    s.player.y = lord.y;
    s.currentSector = 'f3_throne_hall';
    s.player.hp = 500;
    lord.hp = Math.floor(lord.maxHp * 0.25);

    dispatch(s, { type: 'WAIT' }); // queues lord_warcry first before Phase 3!
    expect(lord.telegraph?.kind).toBe('lord_warcry');
    dispatch(s, { type: 'WAIT' }); // executes warcry and summons 2 assassins
    expect(lord.summonedPhase2).toBe(true);
    expect(s.monsters.filter((m) => m.id.startsWith('boss_add_f3_') && m.alive).length).toBe(2);
  });

  it('applies rage status (+4 ATK) when drinking rage_potion', () => {
    const s = createNewGame('true', 604, 1);
    const atkBefore = computeDerivedStats(s.player).attackPower;
    addItemToInventory(s, 'rage_potion', 1);
    const idx = s.player.inventory.findIndex((it) => it?.itemId === 'rage_potion');
    dispatch(s, { type: 'USE_ITEM', slotIndex: idx });
    expect(s.player.statuses.some((st) => st.id === 'rage')).toBe(true);
    expect(computeDerivedStats(s.player).attackPower).toBe(atkBefore + 4);
  });

  it('removes war_banner light on destruction, avoids fire_bomb double-hit, and validates throw range', () => {
    const s = createNewGame('true', 605, 1);
    enterFloor(s, 3, []);
    const banner = s.lights.find((l) => l.color === 'banner')!;
    expect(s.tiles[banner.y]![banner.x]!.kind).toBe('war_banner');
    addItemToInventory(s, 'fire_bomb', 2);
    const idx = s.player.inventory.findIndex((it) => it?.itemId === 'fire_bomb');

    // Out-of-range throw is rejected without consuming bomb
    s.player.x = banner.x - 10;
    s.player.y = banner.y;
    dispatch(s, { type: 'USE_ITEM', slotIndex: idx, targetX: banner.x, targetY: banner.y });
    expect(s.player.inventory[idx]?.count).toBe(2);

    // Valid throw directly on banner deals 18 (NOT 36 double-hit!), leaving 12/30 HP
    s.player.x = banner.x - 2;
    s.player.y = banner.y;
    s.tiles[banner.y]![banner.x]!.fog = 2;
    dispatch(s, { type: 'USE_ITEM', slotIndex: idx, targetX: banner.x, targetY: banner.y });
    expect(s.tiles[banner.y]![banner.x]!.kind).toBe('war_banner');
    expect(s.tiles[banner.y]![banner.x]!.hp).toBe(12);

    // Second throw destroys banner AND removes its phantom MapLight
    dispatch(s, { type: 'USE_ITEM', slotIndex: idx, targetX: banner.x, targetY: banner.y });
    expect(s.tiles[banner.y]![banner.x]!.kind).toBe('rubble');
    expect(s.lights.some((l) => l.x === banner.x && l.y === banner.y)).toBe(false);
  });

  it('matches ShopModal computeItemSellPrice to actual SHOP_SELL gold on damaged loot', () => {
    const s = createNewGame('true', 606, 1);
    s.player.inventory = s.player.inventory.map(() => null);
    addItemToInventory(s, 'giant_rat_hide', 1, 10);
    const slot = s.player.inventory[0]!;
    const expected = computeItemSellPrice(slot, 1);
    const goldBefore = s.player.gold;
    dispatch(s, { type: 'SHOP_SELL', slotIndex: 0, count: 1 });
    expect(s.player.gold - goldBefore).toBe(expected);
  });

  it('preserves active enemy telegraphs when player steps away (no opportunity attack clobber)', () => {
    const s = createNewGame('true', 607, 1);
    enterFloor(s, 3, []);
    const crusher = s.monsters.find((m) => m.defId === 'hobgoblin_crusher')!;
    s.player.x = crusher.x - 1;
    s.player.y = crusher.y;
    crusher.alerted = true;
    crusher.telegraph = { kind: 'crusher_slam', targetX: s.player.x, targetY: s.player.y, expectedDamage: 25 };
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: -1, dy: 0 });
    expect(crusher.telegraph?.kind).toBe('crusher_slam');
  });
});

describe('Floor 4 — Ashen Halls of the Orcs', () => {
  it('transitions from Floor 3 to Floor 4 preserving rescued blacksmith and F4 Dwarf stock', () => {
    const s = createNewGame('true', 701, 1);
    enterFloor(s, 3, []);
    s.player.floorProgress![2] = { bossDefeated: true, bossArenaEntered: true, bossArenaLeft: false, blacksmithRescued: true };
    s.player.floorProgress![3] = { bossDefeated: true, bossArenaEntered: true, bossArenaLeft: false };
    s.player.x = 106;
    s.player.y = 18;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.floor).toBe(4);
    expect(s.floorCleared).toBe(false);
    expect(s.shopStock.some((e) => e.itemId === 'ashen_salve')).toBe(true);
    expect(s.npcs.find((n) => n.id === 'captive_blacksmith')?.visible).toBe(true);
  });

  it('applies 9th belt slot universal ATK/DEF without Iyrak double-count and sustains on kill', () => {
    const sNorm = createNewGame('normal', 702, 1);
    const baseAtkNorm = computeDerivedStats(sNorm.player).attackPower;
    const baseDefNorm = computeDerivedStats(sNorm.player).defense;
    sNorm.player.equipment.belt = { uid: 'b1', itemId: 'fighting_spirit_belt', count: 1 };
    expect(computeDerivedStats(sNorm.player).attackPower).toBe(baseAtkNorm + 3);
    expect(computeDerivedStats(sNorm.player).defense).toBe(baseDefNorm + 3);

    const sTrue = createNewGame('true', 703, 1);
    unlockSkill(sTrue, 'iyrak_weapons_technique', []);
    const baseAtkTrue = computeDerivedStats(sTrue.player).attackPower;
    sTrue.player.equipment.belt = { uid: 'b2', itemId: 'fighting_spirit_belt', count: 1 };
    expect(computeDerivedStats(sTrue.player).attackPower).toBe(baseAtkTrue + 3);

    enterFloor(sTrue, 4, []);
    const orc = sTrue.monsters.find((m) => m.defId === 'orc_spearman')!;
    sTrue.player.hp = 50;
    sTrue.player.mp = 2;
    sTrue.player.stamina = 20;
    sTrue.player.x = orc.x - 1;
    sTrue.player.y = orc.y;
    orc.hp = 1;
    dispatch(sTrue, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(orc.alive).toBe(false);
    expect(sTrue.player.hp).toBeGreaterThanOrEqual(62);
    expect(sTrue.player.mp).toBeGreaterThanOrEqual(5);
  });

  it('unlocks f4_secret_sanctum via the 3 riddle braziers and awards two-handed greatsword + stat bonus', () => {
    const s = createNewGame('true', 704, 1);
    enterFloor(s, 4, []);
    const braziers: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        if (s.tiles[y]![x]!.kind === 'brazier_unlit') braziers.push({ x, y });
      }
    }
    expect(braziers.length).toBe(3);
    for (const b of braziers) {
      s.player.x = b.x;
      s.player.y = b.y + 1;
      dispatch(s, { type: 'INTERACT', x: b.x, y: b.y });
    }
    expect(s.player.floorProgress![4]?.secretPuzzleSolved).toBe(true);
    expect(s.tiles[17]![20]!.walkable).toBe(true);

    // Inspect inscription in f4_secret_sanctum grants +1 STR +1 AGI once
    const strBefore = s.player.baseStrength;
    const agiBefore = s.player.baseAgility;
    dispatch(s, { type: 'INTERACT', x: 11, y: 14 });
    expect(s.player.baseStrength).toBe(strBefore + 1);
    expect(s.player.baseAgility).toBe(agiBefore + 1);
    dispatch(s, { type: 'INTERACT', x: 11, y: 14 });
    expect(s.player.baseStrength).toBe(strBefore + 1);

    // Heavy Greatsword two-handed bonus when offHand is empty
    s.player.equipment.mainHand = { uid: 'gs', itemId: 'heavy_greatsword', count: 1 };
    s.player.equipment.offHand = null;
    const twoHandAtk = computeDerivedStats(s.player).attackPower;
    s.player.equipment.offHand = { uid: 'sh', itemId: 'wooden_shield', count: 1 };
    expect(computeDerivedStats(s.player).attackPower).toBe(twoHandAtk - 3);
  });

  it('breaks orc_guard with mighty_strike and triggers ember_bed knockback as trap damage (no boss scorch)', () => {
    const s = createNewGame('true', 705, 1);
    enterFloor(s, 4, []);
    unlockSkill(s, 'mighty_strike', []);
    const boss = s.monsters.find((m) => m.defId === 'orc_warrior_boss')!;
    boss.statuses.push({ id: 'orc_guard', turns: 2, intensity: 1 });
    boss.telegraph = { kind: 'orc_heavy_slash', targetX: boss.x - 1, targetY: boss.y, expectedDamage: 40 };
    s.player.x = boss.x - 1;
    s.player.y = boss.y;
    s.currentSector = 'f4_boss_arena';
    s.tiles[boss.y]![boss.x + 1]!.kind = 'ember_bed';
    s.tiles[boss.y]![boss.x + 1]!.walkable = true;
    const hpBefore = boss.hp;
    dispatch(s, { type: 'USE_SKILL', skillId: 'mighty_strike' });
    expect(boss.statuses.some((st) => st.id === 'orc_guard')).toBe(false);
    expect(boss.statuses.some((st) => st.id === 'armor_sunder')).toBe(true);
    expect(boss.hp).toBeLessThan(hpBefore - 20);
    expect(boss.bombHitsTaken ?? 0).toBe(0);
    expect(boss.bombOilDamageTaken ?? 0).toBe(0);
  });

  it('distinguishes passive vs active breathless in choking_ash', () => {
    const s = createNewGame('true', 706, 1);
    enterFloor(s, 4, []);
    unlockSkill(s, 'breathless', []);
    s.tiles[s.player.y]![s.player.x]!.kind = 'choking_ash';
    s.player.stamina = 40;
    dispatch(s, { type: 'WAIT' });
    // Passive breathless still gets ash_choke (halved drain, net regen +2 instead of +6)
    expect(s.player.statuses.some((st) => st.id === 'ash_choke')).toBe(true);
    // Activate breathless -> full immunity!
    dispatch(s, { type: 'USE_SKILL', skillId: 'breathless' });
    s.player.statuses = s.player.statuses.filter((st) => st.id !== 'ash_choke');
    dispatch(s, { type: 'WAIT' });
    expect(s.player.statuses.some((st) => st.id === 'ash_choke')).toBe(false);
  });

  it('completes Balthazar 3-wave gauntlet and awards Belt + Chosen title under No-Potion Oath', () => {
    const s = createNewGame('true', 707, 1);
    enterFloor(s, 4, []);
    s.player.x = 86;
    s.player.y = 69;
    s.currentSector = 'f4_balthazar_arena';
    const intBefore = s.player.baseIntelligence;
    dispatch(s, { type: 'INTERACT', x: 87, y: 69 });
    expect(s.player.baseIntelligence).toBe(intBefore + 1);
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'trial_oath' });
    expect(s.player.floorProgress![4]?.balthazarState).toBe('wave1');

    for (let wave = 1; wave <= 3; wave++) {
      const waveMobs = s.monsters.filter((m) => m.alive && m.isBalthazarWave);
      expect(waveMobs.length).toBeGreaterThan(0);
      for (let i = 0; i < waveMobs.length; i++) {
        const m = waveMobs[i]!;
        m.hp = 1;
        s.player.hp = 400;
        s.player.x = m.x - 1;
        s.player.y = m.y;
        dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
      }
    }
    expect(s.player.floorProgress![4]?.balthazarState).toBe('cleared');
    expect(s.player.inventory.some((it) => it?.itemId === 'fighting_spirit_belt')).toBe(true);
    expect(s.player.titles).toContain('balthazar_chosen');
  });

  it('cancels enemy melee telegraph on counter and applies sustained_combat -35% stamina discount', () => {
    const s = createNewGame('true', 708, 1);
    enterFloor(s, 4, []);
    unlockSkill(s, 'counter', []);
    unlockSkill(s, 'sustained_combat', []);
    const orc = s.monsters.find((m) => m.defId === 'orc_swordsman')!;
    s.player.x = orc.x - 1;
    s.player.y = orc.y;
    s.player.stamina = 40;
    s.player.mp = 20;
    orc.telegraph = { kind: 'orc_heavy_slash', targetX: s.player.x, targetY: s.player.y, expectedDamage: 30 };
    dispatch(s, { type: 'USE_SKILL', skillId: 'counter' });
    // 10 * 0.65 = 7 stamina cost (+6 regen on turn tick -> 39 stamina, minus any non-hit!)
    expect(orc.telegraph).toBeNull();
    expect(s.player.stamina).toBeGreaterThanOrEqual(36);
  });

  it('gates floor5_stairs until orc_warrior_boss falls and awards clean ashen_wrist_guard + ash_conqueror + maxFloor 5', () => {
    const s = createNewGame('true', 709, 1);
    enterFloor(s, 4, []);
    s.player.x = 101;
    s.player.y = 18;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.currentSector).not.toBe('floor5_stairs');

    const boss = s.monsters.find((m) => m.defId === 'orc_warrior_boss')!;
    boss.hp = 1;
    s.player.x = boss.x - 1;
    s.player.y = boss.y;
    s.currentSector = 'f4_boss_arena';
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(boss.alive).toBe(false);
    expect(s.player.titles).toContain('ash_conqueror');
    expect(s.player.inventory.some((it) => it?.itemId === 'ashen_wrist_guard')).toBe(true);

    // Step onto Floor 5 stairs -> enters Floor 5 (floorCleared resets to false)
    s.player.x = 106;
    s.player.y = 18;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.floor).toBe(5);
    expect(s.floorCleared).toBe(false);
    expect(computeReachedFloor(s)).toBe(5);
  });

  it('prevents secret wall leak before braziers lit and blocks infinite orc_spearman kiting', () => {
    const s = createNewGame('true', 710, 1);
    enterFloor(s, 4, []);
    // Inspect locked secret_wall -> MUST remain uninspected so renderer hides cracked face!
    s.player.x = 21;
    s.player.y = 17;
    dispatch(s, { type: 'INTERACT', x: 20, y: 17 });
    expect(s.tiles[17]![20]!.kind).toBe('secret_wall');
    expect(s.tiles[17]![20]!.inspected).toBe(false);

    // Spearman cannot backstep twice in a row (hopCooldown = 4)
    const sp = s.monsters.find((m) => m.defId === 'orc_spearman')!;
    sp.x = 40;
    sp.y = 45;
    sp.alerted = true;
    s.player.x = 39;
    s.player.y = 45;
    s.currentSector = 'f4_guard_hall';
    dispatch(s, { type: 'WAIT' });
    const afterFirst = { x: sp.x, y: sp.y };
    expect(sp.hopCooldown).toBeGreaterThan(0);
    s.player.x = afterFirst.x - 1;
    s.player.y = afterFirst.y;
    dispatch(s, { type: 'WAIT' });
    expect(sp.x).toBe(afterFirst.x);
    expect(sp.y).toBe(afterFirst.y);
  });

  it('blocks mighty_strike & counter while disarmed and prevents mighty_strike through walls', () => {
    const s = createNewGame('true', 711, 1);
    enterFloor(s, 4, []);
    unlockSkill(s, 'mighty_strike', []);
    unlockSkill(s, 'counter', []);
    const orc = s.monsters.find((m) => m.defId === 'orc_swordsman')!;
    s.player.x = orc.x - 1;
    s.player.y = orc.y;
    s.player.mp = 20;
    s.player.stamina = 40;
    s.player.statuses.push({ id: 'disarmed', turns: 2, intensity: 1 });
    dispatch(s, { type: 'USE_SKILL', skillId: 'mighty_strike' });
    dispatch(s, { type: 'USE_SKILL', skillId: 'counter' });
    expect(orc.hp).toBe(orc.maxHp);

    // Range-2 weapon cannot mighty_strike through a solid wall tile
    s.player.statuses = [];
    s.player.equipment.mainHand = { uid: 'g', itemId: 'goblin_lord_glaive', count: 1 };
    s.player.x = orc.x - 2;
    s.player.y = orc.y;
    s.tiles[orc.y]![orc.x - 1]!.kind = 'wall';
    s.tiles[orc.y]![orc.x - 1]!.walkable = false;
    s.tiles[orc.y]![orc.x - 1]!.transparent = false;
    dispatch(s, { type: 'USE_SKILL', skillId: 'mighty_strike' });
    expect(orc.hp).toBe(orc.maxHp);
  });
});

describe('Floor 5 Orc Stronghold', () => {
  it('carries rescued blacksmith to Floor 5 and opens dwarf shop_f5', () => {
    const s = createNewGame('true', 801, 1);
    s.player.floorProgress![2] = {
      bossDefeated: true,
      bossArenaEntered: true,
      bossArenaLeft: false,
      blacksmithRescued: true,
    };
    enterFloor(s, 5, []);
    const smith = s.npcs.find((n) => n.id === 'captive_blacksmith')!;
    expect(smith.visible).toBe(true);
    expect(smith.flags.rescued).toBe(true);

    const dwarf = s.npcs.find((n) => n.id === 'lost_king_dwarf')!;
    s.player.x = dwarf.x;
    s.player.y = dwarf.y + 1;
    dispatch(s, { type: 'INTERACT', x: dwarf.x, y: dwarf.y });
    expect(s.activeDialogue?.nodeId).toBe('shop_f5');
  });

  it('smashes war_drum, relieves mental fatigue, and triggers off_balance nearby', () => {
    const s = createNewGame('true', 802, 1);
    enterFloor(s, 5, []);
    s.player.mentalFatigue = 40;
    s.player.baseStrength = 25;
    s.player.equipment.mainHand = { uid: 'w', itemId: 'heavy_greatsword', count: 1 };
    const drumX = 45;
    const drumY = 71;
    expect(s.tiles[drumY]![drumX]!.kind).toBe('war_drum');
    const nearMob = s.monsters.find((m) => m.sector === 'f5_outer_palisade')!;
    nearMob.x = drumX + 1;
    nearMob.y = drumY;
    s.player.x = drumX - 1;
    s.player.y = drumY;
    for (let i = 0; i < 4 && s.tiles[drumY]![drumX]!.kind === 'war_drum'; i++) {
      dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    }
    expect(s.tiles[drumY]![drumX]!.kind).toBe('rubble');
    expect(s.player.mentalFatigue).toBeLessThan(40);
    expect(nearMob.statuses.some((st) => st.id === 'off_balance')).toBe(true);
  });

  it('applies smoke_cloud LOS blocking against javelineers and reduces plague_pool with disease_resistance', () => {
    const s = createNewGame('true', 803, 1);
    enterFloor(s, 5, []);
    const jav = s.monsters.find((m) => m.defId === 'orc_javelineer')!;
    s.player.x = 36;
    s.player.y = 70;
    jav.x = 40;
    jav.y = 70;
    jav.alerted = true;
    jav.telegraph = { kind: 'javelin_throw', targetX: 36, targetY: 70, expectedDamage: 24 };
    // Smoke cloud covers (37,70) and (38,70)
    expect(s.tiles[70]![37]!.kind).toBe('smoke_cloud');
    expect(s.tiles[70]![37]!.transparent).toBe(false);
    dispatch(s, { type: 'WAIT' });
    expect(s.projectiles.filter((pr) => pr.kind === 'javelin').length).toBe(0);

    // Plague pool damage halved by disease_resistance
    const baseState = createNewGame('true', 804, 1);
    enterFloor(baseState, 5, []);
    baseState.player.x = 79;
    baseState.player.y = 61;
    expect(baseState.tiles[61]![79]!.kind).toBe('plague_pool');
    const hp0 = baseState.player.hp;
    dispatch(baseState, { type: 'WAIT' });
    const dmgNoRes = hp0 - baseState.player.hp;

    const resState = createNewGame('true', 804, 1);
    enterFloor(resState, 5, []);
    unlockSkill(resState, 'disease_resistance', []);
    resState.player.x = 79;
    resState.player.y = 61;
    const hp1 = resState.player.hp;
    dispatch(resState, { type: 'WAIT' });
    const dmgWithRes = hp1 - resState.player.hp;
    expect(dmgWithRes).toBeLessThan(dmgNoRes);
    expect(dmgWithRes).toBeGreaterThan(0);

    // plague_ward_tonic cures blood_curse
    resState.player.statuses.push({ id: 'blood_curse', turns: 3, intensity: 1 });
    addItemToInventory(resState, 'plague_ward_tonic', 1);
    const slot = resState.player.inventory.findIndex((it) => it?.itemId === 'plague_ward_tonic');
    dispatch(resState, { type: 'USE_ITEM', slotIndex: slot });
    expect(resState.player.statuses.some((st) => st.id === 'blood_curse')).toBe(false);
  });

  it('seals secret chapel until Torn Banner + 2 cracked drums smashed, then reveals Balthazar Herald boon', () => {
    const s = createNewGame('true', 805, 1);
    enterFloor(s, 5, []);
    // Locked secret wall does NOT leak inspected state
    s.player.x = 21;
    s.player.y = 17;
    dispatch(s, { type: 'INTERACT', x: 20, y: 17 });
    expect(s.tiles[17]![20]!.kind).toBe('secret_wall');
    expect(s.tiles[17]![20]!.inspected).toBe(false);

    // Read torn banner at (30,39)
    s.player.x = 29;
    s.player.y = 39;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.player.floorProgress![5]!.secretBannerRead).toBe(true);
    expect(s.tiles[17]![20]!.kind).toBe('secret_wall');

    // Smash both cracked war drums (28,39) and (98,69)
    s.player.baseStrength = 35;
    s.player.equipment.mainHand = { uid: 'w', itemId: 'heavy_greatsword', count: 1 };
    for (const [dx, dy] of [[28, 39], [98, 69]] as const) {
      s.tiles[dy]![dx]!.hp = 1;
      s.player.x = dx - 1;
      s.player.y = dy;
      dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    }
    expect(s.tiles[17]![20]!.kind).toBe('basalt_floor');
    expect(s.tiles[17]![20]!.walkable).toBe(true);

    // Kill orc_echo_bearer -> Balthazar Herald appears and grants chosen boon
    s.player.titles.push('balthazar_chosen');
    const echo = s.monsters.find((m) => m.defId === 'orc_echo_bearer')!;
    echo.hp = 1;
    s.player.x = echo.x - 1;
    s.player.y = echo.y;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    const herald = s.npcs.find((n) => n.id === 'balthazar_herald')!;
    expect(herald.visible).toBe(true);
    const strBefore = s.player.baseStrength;
    const maxHpBefore = computeDerivedStats(s.player).maxHp;
    s.player.x = herald.x;
    s.player.y = herald.y + 1;
    dispatch(s, { type: 'INTERACT', x: herald.x, y: herald.y });
    expect(s.activeDialogue?.nodeId).toBe('start_chosen');
    dispatch(s, { type: 'DIALOGUE_CHOICE', choiceId: 'boon_str_chosen' });
    expect(s.player.baseStrength).toBe(strBefore + 2);
    expect(computeDerivedStats(s.player).maxHp).toBe(maxHpBefore + 10);
    expect(isSkillUnlocked(s.player, 'warlord_instinct')).toBe(true);
  });

  it('supports tactical_step at 50 TU breaking snared with sustained_combat stamina discount', () => {
    const s = createNewGame('true', 806, 1);
    enterFloor(s, 5, []);
    unlockSkill(s, 'tactical_step', []);
    unlockSkill(s, 'sustained_combat', []);
    s.player.mp = 10;
    s.player.stamina = 30;
    s.player.statuses.push({ id: 'snared', turns: 2, intensity: 1 });
    const sx = s.player.x;
    const sy = s.player.y;
    dispatch(s, { type: 'USE_SKILL', skillId: 'tactical_step', targetX: sx + 1, targetY: sy });
    expect(s.player.x).toBe(sx + 1);
    expect(s.player.statuses.some((st) => st.id === 'snared')).toBe(false);
    // 12 * 0.65 = 8 stamina cost (+6 regen on tick -> 28)
    expect(s.player.stamina).toBe(28);
  });

  it('runs Latran 3 stances, blood_brazier smash, blocked vs unblocked blood harvest, clean rewards, and floor6_stairs gate', () => {
    const s = createNewGame('true', 807, 1);
    enterFloor(s, 5, []);
    // Floor 6 stairs gated while Latran alive
    s.player.x = 101;
    s.player.y = 18;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.currentSector).not.toBe('floor6_stairs');

    const boss = s.monsters.find((m) => m.defId === 'orc_chief_latran')!;
    s.player.x = boss.x - 1;
    s.player.y = boss.y;
    s.currentSector = 'f5_blood_plateau';
    // Trigger Stance II -> spawns blood_brazier at (84, 9)
    boss.hp = Math.round(boss.maxHp * 0.6);
    dispatch(s, { type: 'WAIT' });
    expect(boss.phase).toBe(2);
    expect(s.tiles[9]![84]!.kind).toBe('blood_brazier');

    // Smash blood_brazier -> removes light & sets Latran off_balance
    s.tiles[9]![84]!.hp = 1;
    s.player.x = 83;
    s.player.y = 9;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.tiles[9]![84]!.kind).toBe('rubble');
    expect(boss.statuses.some((st) => st.id === 'off_balance')).toBe(true);

    // Stance III Blood Harvest blocked vs unblocked
    boss.phase = 3;
    boss.hp = Math.round(boss.maxHp * 0.25);
    boss.statuses = [];
    s.player.x = boss.x - 1;
    s.player.y = boss.y;
    s.player.hp = 200;
    s.player.statuses = [{ id: 'active_block', turns: 2, intensity: 1 }];
    boss.telegraph = { kind: 'orc_heavy_slash', targetX: s.player.x, targetY: s.player.y, expectedDamage: 30 };
    const hpBeforeBlocked = boss.hp;
    dispatch(s, { type: 'WAIT' });
    expect(boss.hp).toBeLessThanOrEqual(hpBeforeBlocked);

    // Unblocked hit heals Latran +10 HP
    boss.hp = Math.round(boss.maxHp * 0.25);
    s.player.x = boss.x - 1;
    s.player.y = boss.y;
    s.player.hp = 200;
    s.player.statuses = [];
    boss.telegraph = { kind: 'orc_heavy_slash', targetX: s.player.x, targetY: s.player.y, expectedDamage: 30 };
    const hpBeforeUnblocked = boss.hp;
    dispatch(s, { type: 'WAIT' });
    expect(boss.hp).toBe(hpBeforeUnblocked + 10);

    // Clean kill rewards: baltas_earring (ring1), stronghold_breaker, warlord_instinct
    boss.hp = 1;
    s.player.x = boss.x - 1;
    s.player.y = boss.y;
    s.currentSector = 'f5_blood_plateau';
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(boss.alive).toBe(false);
    expect(s.player.titles).toContain('stronghold_breaker');
    expect(isSkillUnlocked(s.player, 'warlord_instinct')).toBe(true);
    const earSlot = s.player.inventory.findIndex((it) => it?.itemId === 'baltas_earring');
    expect(earSlot).toBeGreaterThanOrEqual(0);
    dispatch(s, { type: 'EQUIP_ITEM', slotIndex: earSlot });
    expect(s.player.equipment.ring1?.itemId).toBe('baltas_earring');

    // Step onto Floor 6 stairs -> clears Floor 5 & reports maxFloor 6
    s.player.x = 106;
    s.player.y = 18;
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.floorCleared).toBe(true);
    expect(computeReachedFloor(s)).toBe(6);
  });

  it('activates threshold_of_death trap warning, discernment enemy details, and ashen_wrist_guard oil-fire mitigation', () => {
    const s = createNewGame('true', 808, 1);
    enterFloor(s, 5, []);
    unlockSkill(s, 'threshold_of_death', []);
    unlockSkill(s, 'discernment', []);
    const tx = s.player.x + 2;
    const ty = s.player.y;
    s.tiles[ty]![tx]!.kind = 'spike_trap';
    dispatch(s, { type: 'MOVE_OR_ATTACK', dx: 1, dy: 0 });
    expect(s.tiles[ty]![tx]!.inspected).toBe(true);
    expect(s.log.some((l) => l.text.includes('На пороге смерти'))).toBe(true);

    const mob = s.monsters.find((m) => m.defId === 'orc_shieldbearer')!;
    dispatch(s, { type: 'INSPECT', x: mob.x, y: mob.y });
    expect(s.log.some((l) => l.text.includes('Распознавание') && l.text.includes('Слабость:'))).toBe(true);

    // Oil fire tick halved by ashen_wrist_guard (1 dmg instead of 2)
    s.player.equipment.wristGuard = { uid: 'wg', itemId: 'ashen_wrist_guard', count: 1 };
    s.tiles[s.player.y]![s.player.x]!.fireTurns = 3;
    s.tiles[s.player.y]![s.player.x]!.fireSource = 'oil';
    const hpStart = s.player.hp;
    dispatch(s, { type: 'WAIT' });
    expect(hpStart - s.player.hp).toBe(1);
  });

  it('prevents knockback arena escapes, tactical_step stair-seal bypass, smoke projectile pierce, and bomb skipping war_drum', () => {
    const s = createNewGame('true', 809, 1);
    enterFloor(s, 5, []);
    unlockSkill(s, 'mighty_strike', []);
    unlockSkill(s, 'tactical_step', []);

    // 1. Knockback cannot push Latran onto door_boss (61,18) or out of f5_blood_plateau
    const boss = s.monsters.find((m) => m.defId === 'orc_chief_latran')!;
    boss.x = 62;
    boss.y = 18;
    s.player.x = 63;
    s.player.y = 18;
    s.player.mp = 20;
    s.player.stamina = 40;
    s.currentSector = 'f5_blood_plateau';
    dispatch(s, { type: 'USE_SKILL', skillId: 'mighty_strike' });
    expect(boss.x).toBe(62);
    expect(boss.y).toBe(18);
    expect(s.tiles[boss.y]![boss.x]!.sector).toBe('f5_blood_plateau');

    // 2. tactical_step cannot cross into sealed floor6_stairs while Latran lives
    s.player.x = 100;
    s.player.y = 18;
    s.player.mp = 20;
    s.player.stamina = 40;
    if (s.player.skills.tactical_step) s.player.skills.tactical_step.cooldown = 0;
    dispatch(s, { type: 'USE_SKILL', skillId: 'tactical_step', targetX: 101, targetY: 18 });
    expect(s.player.x).toBe(100);
    expect(s.currentSector).not.toBe('floor6_stairs');

    // 3. fire_bomb splash damages war_drum (45,71)
    const drumHp0 = s.tiles[71]![45]!.hp ?? 30;
    addItemToInventory(s, 'fire_bomb', 1);
    const bombSlot = s.player.inventory.findIndex((it) => it?.itemId === 'fire_bomb');
    s.player.x = 44;
    s.player.y = 70;
    s.currentSector = 'f5_outer_palisade';
    s.tiles[71]![44]!.fog = 2;
    s.tiles[71]![45]!.fog = 2;
    dispatch(s, { type: 'USE_ITEM', slotIndex: bombSlot, targetX: 44, targetY: 71 });
    expect(s.tiles[71]![45]!.hp ?? 30).toBeLessThan(drumHp0);

    // 4. In-flight javelin stops at opaque smoke_cloud (37,70)
    s.player.x = 35;
    s.player.y = 70;
    s.projectiles.push({
      id: 'smoke_jav',
      kind: 'javelin',
      x: 39,
      y: 70,
      dx: -1,
      dy: 0,
      owner: 'enemy',
      damage: 20,
      stepsPerTurn: 4,
      rangeLeft: 6,
      alive: true,
    });
    const hpBeforeJav = s.player.hp;
    dispatch(s, { type: 'WAIT' });
    expect(s.player.hp).toBe(hpBeforeJav);
    expect(s.projectiles.some((pr) => pr.id === 'smoke_jav')).toBe(false);
  });
});

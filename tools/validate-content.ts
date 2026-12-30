import { DIFFICULTIES } from '../src/content/difficulty.ts';
import { FLOOR1_LANDMARKS } from '../src/content/floors/floor01.ts';
import { FLOOR2_LANDMARKS } from '../src/content/floors/floor02.ts';
import { FLOOR3_LANDMARKS } from '../src/content/floors/floor03.ts';
import { FLOOR4_LANDMARKS } from '../src/content/floors/floor04.ts';
import { FLOOR5_LANDMARKS } from '../src/content/floors/floor05.ts';
import { ITEMS } from '../src/content/items.ts';
import { MONSTERS } from '../src/content/monsters.ts';
import { SKILLS } from '../src/content/skills.ts';
import { createNewGame, enterFloor } from '../src/core/engine/engine.ts';
import { DifficultyProfileSchema, ItemDefSchema, MonsterDefSchema, SkillDefSchema } from '../src/core/schemas.ts';
import { isReachable } from '../src/core/world/pathfinding.ts';

let errors = 0;

for (const [id, item] of Object.entries(ITEMS)) {
  const res = ItemDefSchema.safeParse(item);
  if (!res.success) {
    console.error(`Invalid item ${id}:`, res.error.issues);
    errors++;
  }
}

for (const [id, skill] of Object.entries(SKILLS)) {
  const res = SkillDefSchema.safeParse(skill);
  if (!res.success) {
    console.error(`Invalid skill ${id}:`, res.error.issues);
    errors++;
  }
}

for (const [id, mon] of Object.entries(MONSTERS)) {
  const res = MonsterDefSchema.safeParse(mon);
  if (!res.success) {
    console.error(`Invalid monster ${id}:`, res.error.issues);
    errors++;
  }
}

for (const [id, diff] of Object.entries(DIFFICULTIES)) {
  const res = DifficultyProfileSchema.safeParse(diff);
  if (!res.success) {
    console.error(`Invalid difficulty ${id}:`, res.error.issues);
    errors++;
  }
}

// Validate BFS connectivity across ALL 6 sectors of Floor 1
const state = createNewGame('true', 42, 1);
const start = FLOOR1_LANDMARKS.villageSpawn;
const targets: Array<[string, { x: number; y: number }]> = [
  ['Gatekeeper (Broken Man)', FLOOR1_LANDMARKS.gatekeeperPos],
  ['Cave Mouth', FLOOR1_LANDMARKS.caveMouthPos],
  ['Dwarf Merchant (Labyrinth Shop)', FLOOR1_LANDMARKS.shopDwarfPos],
  ['Shortcut Door', FLOOR1_LANDMARKS.shortcutDoorPos],
  ['Secret Brick', FLOOR1_LANDMARKS.secretBrickPos],
  ['Secret Chest (Staff of Flame, adjacent)', { x: FLOOR1_LANDMARKS.secretChestPos.x - 1, y: FLOOR1_LANDMARKS.secretChestPos.y }],
  ['Life Spring Center', FLOOR1_LANDMARKS.lifeSpringCenter],
  ['Ainshar Position', FLOOR1_LANDMARKS.ainsharPos],
  ['Deep Warrens Mural (adjacent)', { x: FLOOR1_LANDMARKS.muralPos.x, y: FLOOR1_LANDMARKS.muralPos.y + 1 }],
  ['Crimson Boss Door', FLOOR1_LANDMARKS.bossDoorPos[0]!],
  ['Giant Rat Boss Arena', FLOOR1_LANDMARKS.bossSpawnPos],
  ['Floor 2 Stairs', FLOOR1_LANDMARKS.stairsDownPos],
];

for (const [label, pt] of targets) {
  const ok = isReachable(state, start.x, start.y, pt.x, pt.y);
  if (!ok) {
    console.error(`UNREACHABLE landmark: ${label} (${pt.x}, ${pt.y})`);
    errors++;
  } else {
    console.log(`OK reachable: ${label} (${pt.x}, ${pt.y})`);
  }
}

// Validate door framing (every door MUST be enclosed N&S or W&E by solid non-walkable tiles or paired doors)
const isDoorFrameSolid = (tile: (typeof state.tiles)[number][number] | undefined): boolean =>
  !tile || !tile.walkable || tile.kind.startsWith('door_');

let doorCount = 0;
for (let y = 0; y < state.height; y++) {
  for (let x = 0; x < state.width; x++) {
    const t = state.tiles[y]![x]!;
    if (!t.kind.startsWith('door_')) continue;
    doorCount++;
    const n = state.tiles[y - 1]?.[x];
    const s = state.tiles[y + 1]?.[x];
    const w = state.tiles[y]?.[x - 1];
    const e = state.tiles[y]?.[x + 1];
    const nsFramed = isDoorFrameSolid(n) && isDoorFrameSolid(s);
    const weFramed = isDoorFrameSolid(w) && isDoorFrameSolid(e);
    if (!nsFramed && !weFramed) {
      console.error(`FLOATING/BYPASSABLE door: ${t.kind} at (${x}, ${y}) — not framed by solid walls on N&S or W&E`);
      errors++;
    } else {
      console.log(`OK door framed: ${t.kind} at (${x}, ${y}) [${nsFramed ? 'N/S' : 'W/E'}]`);
    }
  }
}

// Validate full-width pressure plate lines in secret_corridor
const secretPlateRows = [51, 48, 45, 42];
for (const ry of secretPlateRows) {
  for (let rx = 79; rx <= 81; rx++) {
    const t = state.tiles[ry]?.[rx];
    if (!t || t.kind !== 'pressure_plate') {
      console.error(`MISSING secret_corridor pressure_plate at (${rx}, ${ry}) (got ${t?.kind ?? 'OOB'})`);
      errors++;
    }
  }
}
console.log(`OK secret_corridor full-width pressure plates on rows ${secretPlateRows.join(', ')} (x=79..81).`);

// Validate new Wing A & Wing B reachability
const wingTargets: Array<[string, { x: number; y: number }]> = [
  ['Wing A: West Guard Post', { x: 39, y: 65 }],
  ['Wing A: Guard Armory', { x: 39, y: 76 }],
  ['Wing A: Arrow-Trap Hallway', { x: 51, y: 65 }],
  ['Wing A: East Guard Chamber', { x: 63, y: 65 }],
  ['Wing B: Lower Catacombs', { x: 101, y: 50 }],
  ['Wing B: Poison-Dart Choke', { x: 101, y: 42 }],
  ['Wing B: Upper Catacombs Crypt', { x: 101, y: 34 }],
  ['Wing B: Reliquary', { x: 101, y: 25 }],
];
for (const [label, pt] of wingTargets) {
  const ok = isReachable(state, start.x, start.y, pt.x, pt.y);
  if (!ok) {
    console.error(`UNREACHABLE wing area: ${label} (${pt.x}, ${pt.y})`);
    errors++;
  } else {
    console.log(`OK reachable: ${label} (${pt.x}, ${pt.y})`);
  }
}

// Validate all 4 new trap types exist on Floor 1
const requiredTraps = ['spike_trap', 'poison_vent', 'flame_jet', 'snare_trap'] as const;
const trapCounts: Record<string, number> = {
  spike_trap: 0,
  poison_vent: 0,
  flame_jet: 0,
  snare_trap: 0,
};
for (let y = 0; y < state.height; y++) {
  for (let x = 0; x < state.width; x++) {
    const k = state.tiles[y]![x]!.kind;
    if (k in trapCounts) trapCounts[k] = (trapCounts[k] ?? 0) + 1;
  }
}
for (const trap of requiredTraps) {
  if ((trapCounts[trap] ?? 0) <= 0) {
    console.error(`MISSING trap type on Floor 1: ${trap}`);
    errors++;
  } else {
    console.log(`OK trap present: ${trap} (${trapCounts[trap]} tiles)`);
  }
}

// Validate all 3 new rat archetypes are spawned on Floor 1
const requiredRats = ['plague_rat', 'armored_rat', 'alpha_rat'] as const;
const ratCounts: Record<string, number> = {
  plague_rat: 0,
  armored_rat: 0,
  alpha_rat: 0,
};
for (const mon of state.monsters) {
  if (mon.defId in ratCounts) ratCounts[mon.defId] = (ratCounts[mon.defId] ?? 0) + 1;
  const spawnTile = state.tiles[mon.y]?.[mon.x];
  if (!spawnTile || !spawnTile.walkable) {
    console.error(`INVALID monster spawn: ${mon.id} (${mon.defId}) at (${mon.x}, ${mon.y}) — tile is ${spawnTile?.kind ?? 'OOB'}`);
    errors++;
  }
  for (const pt of mon.patrolPoints) {
    const pTile = state.tiles[pt.y]?.[pt.x];
    if (!pTile || !pTile.walkable) {
      console.error(`INVALID patrol point: ${mon.id} (${mon.defId}) -> (${pt.x}, ${pt.y}) — tile is ${pTile?.kind ?? 'OOB'}`);
      errors++;
    }
  }
}
for (const rat of requiredRats) {
  if ((ratCounts[rat] ?? 0) <= 0) {
    console.error(`MISSING rat archetype spawned on Floor 1: ${rat}`);
    errors++;
  } else {
    console.log(`OK rat archetype spawned: ${rat} (${ratCounts[rat]}x)`);
  }
}
console.log(`OK validated ${state.monsters.length} monster spawns & patrol points are walkable.`);

// Validate Floor 1 Life Spring uses lush grass and ZERO sand tiles
let springGrass = 0;
let springSand = 0;
let f1DecorCount = 0;
for (let y = 0; y < state.height; y++) {
  for (let x = 0; x < state.width; x++) {
    const t = state.tiles[y]![x]!;
    if (t.decor) f1DecorCount++;
    if (t.sector === 'life_spring') {
      if (t.kind === 'grass') springGrass++;
      if (t.kind === 'sand') springSand++;
    }
  }
}
if (springGrass <= 0) {
  console.error('MISSING grass tiles in Floor 1 life_spring.');
  errors++;
}
if (springSand > 0) {
  console.error(`INVALID sand tiles in Floor 1 life_spring: found ${springSand} (expected 0).`);
  errors++;
} else {
  console.log(`OK Floor 1 life_spring: ${springGrass} grass tiles, ${springSand} sand tiles.`);
}

// Validate Floor 1 labyrinth shop merchant (lost_king_dwarf inside shop)
const f1Merchant = state.npcs.find((n) => n.id === 'lost_king_dwarf');
if (!f1Merchant) {
  console.error('MISSING lost_king_dwarf NPC on Floor 1.');
  errors++;
} else {
  const mTile = state.tiles[f1Merchant.y]?.[f1Merchant.x];
  if (!mTile || !mTile.walkable || mTile.sector !== 'shop') {
    console.error(
      `INVALID Floor 1 lost_king_dwarf placement at (${f1Merchant.x}, ${f1Merchant.y}) — sector=${mTile?.sector ?? 'OOB'}, walkable=${mTile?.walkable ?? false}`
    );
    errors++;
  } else {
    console.log(`OK Floor 1 merchant lost_king_dwarf in shop at (${f1Merchant.x}, ${f1Merchant.y}).`);
  }
}
console.log(`OK Floor 1 environmental decor: ${f1DecorCount} decorated tiles.`);

let f1BarrelCount = 0;
let f1BarricadeCount = 0;
let f1LeverOffCount = 0;
for (let y = 0; y < state.height; y++) {
  for (let x = 0; x < state.width; x++) {
    const t = state.tiles[y]![x]!;
    if (t.kind === 'oil_barrel') f1BarrelCount++;
    if (t.kind === 'goblin_barricade') f1BarricadeCount++;
    if (t.kind === 'lever_off') {
      f1LeverOffCount++;
      const isTrapLever =
        x === FLOOR1_LANDMARKS.secretLeverPos.x && y === FLOOR1_LANDMARKS.secretLeverPos.y;
      if (!isTrapLever) {
        const tgt = t.leverTarget;
        const tgtTile = tgt ? state.tiles[tgt.y]?.[tgt.x] : undefined;
        if (!tgt || !tgtTile || !tgtTile.kind.startsWith('door_')) {
          console.error(
            `INVALID Floor 1 lever_off at (${x}, ${y}): leverTarget=${tgt ? `${tgt.x},${tgt.y}` : 'none'} -> ${tgtTile?.kind ?? 'OOB'} (expected door_*)`
          );
          errors++;
        } else {
          console.log(`OK Floor 1 lever_off (${x}, ${y}) -> ${tgtTile.kind} (${tgt.x}, ${tgt.y})`);
        }
      }
    }
  }
}
console.log(
  `OK Floor 1 interactives: ${f1BarrelCount} oil_barrel, ${f1BarricadeCount} goblin_barricade, ${f1LeverOffCount} lever_off.`
);
console.log(
  `Validated ${Object.keys(ITEMS).length} items, ${Object.keys(SKILLS).length} skills, ${Object.keys(MONSTERS).length} monsters, ${targets.length} landmarks, ${doorCount} doors, ${wingTargets.length} wing zones.`
);

// --- Floor 2 Validation ---
const f2 = createNewGame('true', 42, 1);
enterFloor(f2, 2, []);
const f2Start = FLOOR2_LANDMARKS.spawnPos;
const f2Targets: Array<[string, { x: number; y: number }]> = [
  ['F2 Entry Camp Anvil (adjacent)', { x: FLOOR2_LANDMARKS.anvilPos.x, y: FLOOR2_LANDMARKS.anvilPos.y + 1 }],
  ['F2 Blacksmith Cage (adjacent)', { x: FLOOR2_LANDMARKS.cagePos.x, y: FLOOR2_LANDMARKS.cagePos.y + 1 }],
  ['F2 Miasma Chest (adjacent)', { x: FLOOR2_LANDMARKS.miasmaChestPos.x + 1, y: FLOOR2_LANDMARKS.miasmaChestPos.y }],
  ['F2 Lakiratas Altar (adjacent)', { x: FLOOR2_LANDMARKS.altarPos.x, y: FLOOR2_LANDMARKS.altarPos.y + 1 }],
  ['F2 Secret Brick (adjacent)', { x: FLOOR2_LANDMARKS.secretBrickPos.x + 1, y: FLOOR2_LANDMARKS.secretBrickPos.y }],
  ['F2 Boss Door', FLOOR2_LANDMARKS.bossDoorPos[0]!],
  ['F2 Boss Sanctum', FLOOR2_LANDMARKS.bossSpawnPos],
  ['F2 Floor 3 Stairs', FLOOR2_LANDMARKS.stairsDownPos],
];
for (const [label, pt] of f2Targets) {
  if (!isReachable(f2, f2Start.x, f2Start.y, pt.x, pt.y)) {
    console.error(`UNREACHABLE F2 landmark: ${label} (${pt.x}, ${pt.y})`);
    errors++;
  } else {
    console.log(`OK reachable: ${label} (${pt.x}, ${pt.y})`);
  }
}

let f2DoorCount = 0;
let f2SingleDoorCount = 0;
let f2DecorCount = 0;
const isF2DoorFrameSolid = (tile: (typeof f2.tiles)[number][number] | undefined): boolean =>
  !tile || !tile.walkable || tile.kind.startsWith('door_');
for (let y = 0; y < f2.height; y++) {
  for (let x = 0; x < f2.width; x++) {
    const t = f2.tiles[y]![x]!;
    if (t.decor) f2DecorCount++;
    if (!t.kind.startsWith('door_')) continue;
    f2DoorCount++;
    const nsFramed = isF2DoorFrameSolid(f2.tiles[y - 1]?.[x]) && isF2DoorFrameSolid(f2.tiles[y + 1]?.[x]);
    const weFramed = isF2DoorFrameSolid(f2.tiles[y]?.[x - 1]) && isF2DoorFrameSolid(f2.tiles[y]?.[x + 1]);
    if (!nsFramed && !weFramed) {
      console.error(`FLOATING/BYPASSABLE F2 door: ${t.kind} at (${x}, ${y})`);
      errors++;
    }
    if (t.kind === 'door_iron' || t.kind === 'door_wood') {
      f2SingleDoorCount++;
      if (t.walkable) {
        console.error(`OPEN F2 door by default: ${t.kind} at (${x}, ${y}) (expected closed)`);
        errors++;
      }
      const adjDoors = [
        f2.tiles[y - 1]?.[x],
        f2.tiles[y + 1]?.[x],
        f2.tiles[y]?.[x - 1],
        f2.tiles[y]?.[x + 1],
      ].filter((nb) => nb && (nb.kind === 'door_iron' || nb.kind === 'door_wood'));
      if (adjDoors.length > 0) {
        console.error(`DOUBLED F2 door: ${t.kind} at (${x}, ${y}) has adjacent door_iron/door_wood`);
        errors++;
      }
    }
  }
}

// Validate Floor 2 starting-camp merchant (lost_king_dwarf inside f2_entry_camp)
const f2Merchant = f2.npcs.find((n) => n.id === 'lost_king_dwarf');
if (!f2Merchant) {
  console.error('MISSING lost_king_dwarf NPC on Floor 2.');
  errors++;
} else {
  const mTile = f2.tiles[f2Merchant.y]?.[f2Merchant.x];
  if (!mTile || !mTile.walkable || mTile.sector !== 'f2_entry_camp') {
    console.error(
      `INVALID Floor 2 lost_king_dwarf placement at (${f2Merchant.x}, ${f2Merchant.y}) — sector=${mTile?.sector ?? 'OOB'}, walkable=${mTile?.walkable ?? false}`
    );
    errors++;
  } else {
    console.log(`OK Floor 2 merchant lost_king_dwarf in f2_entry_camp at (${f2Merchant.x}, ${f2Merchant.y}).`);
  }
}

for (const m of f2.monsters) {
  const mt = f2.tiles[m.y]?.[m.x];
  if (!mt || !mt.walkable) {
    console.error(`INVALID F2 monster spawn: ${m.defId} at (${m.x}, ${m.y})`);
    errors++;
  }
}
let f2BarrelCount = 0;
let f2BarricadeCount = 0;
let f2LeverOffCount = 0;
for (let y = 0; y < f2.height; y++) {
  for (let x = 0; x < f2.width; x++) {
    const t = f2.tiles[y]![x]!;
    if (t.kind === 'oil_barrel') f2BarrelCount++;
    if (t.kind === 'goblin_barricade') f2BarricadeCount++;
    if (t.kind === 'lever_off') {
      f2LeverOffCount++;
      const tgt = t.leverTarget;
      const tgtTile = tgt ? f2.tiles[tgt.y]?.[tgt.x] : undefined;
      if (!tgt || !tgtTile || !tgtTile.kind.startsWith('door_')) {
        console.error(
          `INVALID Floor 2 lever_off at (${x}, ${y}): leverTarget=${tgt ? `${tgt.x},${tgt.y}` : 'none'} -> ${tgtTile?.kind ?? 'OOB'} (expected door_*)`
        );
        errors++;
      } else {
        console.log(`OK Floor 2 lever_off (${x}, ${y}) -> ${tgtTile.kind} (${tgt.x}, ${tgt.y})`);
      }
    }
  }
}
console.log(
  `OK Floor 2 interactives: ${f2BarrelCount} oil_barrel, ${f2BarricadeCount} goblin_barricade, ${f2LeverOffCount} lever_off.`
);
console.log(
  `Validated Floor 2: ${f2.monsters.length} monsters, ${f2Targets.length} landmarks, ${f2DoorCount} framed doors (${f2SingleDoorCount} single closed iron/wood), ${f2DecorCount} decorated tiles.`
);

// --- Floor 3 Validation ---
const f3 = createNewGame('true', 42, 1);
enterFloor(f3, 3, []);
const f3Start = FLOOR3_LANDMARKS.spawnPos;
const f3Targets: Array<[string, { x: number; y: number }]> = [
  ['F3 Barbican center', { x: 42, y: 72 }],
  ['F3 Trap Gauntlet', { x: 75, y: 72 }],
  ['F3 Secret Brick (adjacent)', { x: FLOOR3_LANDMARKS.secretBrickPos.x - 1, y: FLOOR3_LANDMARKS.secretBrickPos.y }],
  ['F3 Barracks', { x: 50, y: 45 }],
  ['F3 Mid-Camp Chest (adjacent)', { x: FLOOR3_LANDMARKS.midCampChestPos.x + 1, y: FLOOR3_LANDMARKS.midCampChestPos.y }],
  ['F3 Slag Forge', { x: 40, y: 17 }],
  ['F3 Boss Door', FLOOR3_LANDMARKS.bossDoorPos[0]!],
  ['F3 Throne Hall Boss Spawn', FLOOR3_LANDMARKS.bossSpawnPos],
  ['F3 Floor 4 Stairs', FLOOR3_LANDMARKS.stairsDownPos],
];
for (const [label, pt] of f3Targets) {
  if (!isReachable(f3, f3Start.x, f3Start.y, pt.x, pt.y)) {
    console.error(`UNREACHABLE F3 landmark: ${label} (${pt.x}, ${pt.y})`);
    errors++;
  } else {
    console.log(`OK reachable: ${label} (${pt.x}, ${pt.y})`);
  }
}

let f3DoorCount = 0;
let f3SingleDoorCount = 0;
let f3DecorCount = 0;
let f3BannerCount = 0;
let f3TotemCount = 0;
let f3BarrelCount = 0;
let f3BarricadeCount = 0;
let f3LeverOffCount = 0;
const isF3DoorFrameSolid = (tile: (typeof f3.tiles)[number][number] | undefined): boolean =>
  !tile || !tile.walkable || tile.kind.startsWith('door_');
for (let y = 0; y < f3.height; y++) {
  for (let x = 0; x < f3.width; x++) {
    const t = f3.tiles[y]![x]!;
    if (t.decor) f3DecorCount++;
    if (t.kind === 'war_banner') f3BannerCount++;
    if (t.kind === 'dread_totem') f3TotemCount++;
    if (t.kind === 'oil_barrel') f3BarrelCount++;
    if (t.kind === 'goblin_barricade') f3BarricadeCount++;
    if (t.kind === 'lever_off') {
      f3LeverOffCount++;
      const tgt = t.leverTarget;
      const tgtTile = tgt ? f3.tiles[tgt.y]?.[tgt.x] : undefined;
      if (!tgt || !tgtTile || !tgtTile.kind.startsWith('door_')) {
        console.error(
          `INVALID Floor 3 lever_off at (${x}, ${y}): leverTarget=${tgt ? `${tgt.x},${tgt.y}` : 'none'} -> ${tgtTile?.kind ?? 'OOB'} (expected door_*)`
        );
        errors++;
      } else {
        console.log(`OK Floor 3 lever_off (${x}, ${y}) -> ${tgtTile.kind} (${tgt.x}, ${tgt.y})`);
      }
    }
    if (!t.kind.startsWith('door_')) continue;
    f3DoorCount++;
    const nsFramed = isF3DoorFrameSolid(f3.tiles[y - 1]?.[x]) && isF3DoorFrameSolid(f3.tiles[y + 1]?.[x]);
    const weFramed = isF3DoorFrameSolid(f3.tiles[y]?.[x - 1]) && isF3DoorFrameSolid(f3.tiles[y]?.[x + 1]);
    if (!nsFramed && !weFramed) {
      console.error(`FLOATING/BYPASSABLE F3 door: ${t.kind} at (${x}, ${y})`);
      errors++;
    }
    if (t.kind === 'door_iron' || t.kind === 'door_wood') {
      f3SingleDoorCount++;
      if (t.walkable) {
        console.error(`OPEN F3 door by default: ${t.kind} at (${x}, ${y}) (expected closed)`);
        errors++;
      }
      const adjDoors = [
        f3.tiles[y - 1]?.[x],
        f3.tiles[y + 1]?.[x],
        f3.tiles[y]?.[x - 1],
        f3.tiles[y]?.[x + 1],
      ].filter((nb) => nb && (nb.kind === 'door_iron' || nb.kind === 'door_wood'));
      if (adjDoors.length > 0) {
        console.error(`DOUBLED F3 door: ${t.kind} at (${x}, ${y}) has adjacent door_iron/door_wood`);
        errors++;
      }
    }
  }
}

const f3Merchant = f3.npcs.find((n) => n.id === 'lost_king_dwarf');
if (!f3Merchant) {
  console.error('MISSING lost_king_dwarf NPC on Floor 3.');
  errors++;
} else {
  const mTile = f3.tiles[f3Merchant.y]?.[f3Merchant.x];
  if (!mTile || !mTile.walkable || mTile.sector !== 'f3_entry_camp') {
    console.error(
      `INVALID Floor 3 lost_king_dwarf placement at (${f3Merchant.x}, ${f3Merchant.y}) — sector=${mTile?.sector ?? 'OOB'}, walkable=${mTile?.walkable ?? false}`
    );
    errors++;
  } else {
    console.log(`OK Floor 3 merchant lost_king_dwarf in f3_entry_camp at (${f3Merchant.x}, ${f3Merchant.y}).`);
  }
}

const f3ThroneMonsters = f3.monsters.filter((m) => m.sector === 'f3_throne_hall');
if (f3ThroneMonsters.length !== 1 || f3ThroneMonsters[0]!.defId !== 'goblin_lord') {
  console.error(
    `INVALID Floor 3 throne hall start: expected ONLY goblin_lord (1v1), got [${f3ThroneMonsters.map((m) => m.defId).join(', ')}]`
  );
  errors++;
} else {
  console.log('OK Floor 3 throne hall starts as 1v1 duel (goblin_lord only).');
}

// Verify Floor 3 throne hall has NO backdoor bypassing door_boss (65,17..18)
const savedBossDoors = FLOOR3_LANDMARKS.bossDoorPos.map((p) => ({
  x: p.x,
  y: p.y,
  kind: f3.tiles[p.y]![p.x]!.kind,
  walkable: f3.tiles[p.y]![p.x]!.walkable,
  transparent: f3.tiles[p.y]![p.x]!.transparent,
}));
for (const bd of FLOOR3_LANDMARKS.bossDoorPos) {
  f3.tiles[bd.y]![bd.x]!.kind = 'wall';
  f3.tiles[bd.y]![bd.x]!.walkable = false;
  f3.tiles[bd.y]![bd.x]!.transparent = false;
}
const backdoorReachable = isReachable(f3, f3Start.x, f3Start.y, FLOOR3_LANDMARKS.bossSpawnPos.x, FLOOR3_LANDMARKS.bossSpawnPos.y, true);
for (const bd of savedBossDoors) {
  f3.tiles[bd.y]![bd.x]!.kind = bd.kind;
  f3.tiles[bd.y]![bd.x]!.walkable = bd.walkable;
  f3.tiles[bd.y]![bd.x]!.transparent = bd.transparent;
}
if (backdoorReachable) {
  console.error('BACKDOOR DETECTED: f3_throne_hall is reachable without passing through door_boss!');
  errors++;
} else {
  console.log('OK Floor 3 throne hall has zero backdoor bypassing door_boss.');
}

for (const m of f3.monsters) {
  const mt = f3.tiles[m.y]?.[m.x];
  if (!mt || !mt.walkable) {
    console.error(`INVALID F3 monster spawn: ${m.defId} at (${m.x}, ${m.y})`);
    errors++;
  }
}
if (f3BannerCount <= 0 || f3TotemCount <= 0) {
  console.error(`MISSING Floor 3 tactical props: war_banner=${f3BannerCount}, dread_totem=${f3TotemCount}`);
  errors++;
}
console.log(
  `OK Floor 3 interactives: ${f3BannerCount} war_banner, ${f3TotemCount} dread_totem, ${f3BarrelCount} oil_barrel, ${f3BarricadeCount} goblin_barricade, ${f3LeverOffCount} lever_off.`
);
console.log(
  `Validated Floor 3: ${f3.monsters.length} monsters, ${f3Targets.length} landmarks, ${f3DoorCount} framed doors (${f3SingleDoorCount} single closed iron/wood), ${f3DecorCount} decorated tiles.`
);

// --- Floor 4 Validation ---
const f4 = createNewGame('true', 44, 1);
enterFloor(f4, 4, []);
const f4Start = FLOOR4_LANDMARKS.spawnPos;
const f4Targets: Array<[string, { x: number; y: number }]> = [
  ['F4 Ash Gallery', { x: 40, y: 73 }],
  ['F4 Balthazar Altar (adjacent)', { x: FLOOR4_LANDMARKS.altarPos.x - 1, y: FLOOR4_LANDMARKS.altarPos.y }],
  ['F4 Guard Hall', { x: 44, y: 47 }],
  ['F4 Mid-Camp Chest (adjacent)', { x: FLOOR4_LANDMARKS.midCampChestPos.x + 1, y: FLOOR4_LANDMARKS.midCampChestPos.y }],
  ['F4 Ember Hearth', { x: 86, y: 43 }],
  ['F4 Hearth Chest (adjacent)', { x: FLOOR4_LANDMARKS.hearthChestPos.x - 1, y: FLOOR4_LANDMARKS.hearthChestPos.y }],
  ['F4 Warlord Gate', { x: 42, y: 18 }],
  ['F4 Secret Brick (adjacent)', { x: FLOOR4_LANDMARKS.secretBrickPos.x + 1, y: FLOOR4_LANDMARKS.secretBrickPos.y }],
  ['F4 Boss Door', FLOOR4_LANDMARKS.bossDoorPos[0]!],
  ['F4 Boss Spawn', FLOOR4_LANDMARKS.bossSpawnPos],
  ['F4 Floor 5 Stairs', FLOOR4_LANDMARKS.stairsDownPos],
];
for (const [label, pt] of f4Targets) {
  if (!isReachable(f4, f4Start.x, f4Start.y, pt.x, pt.y)) {
    console.error(`UNREACHABLE F4 landmark: ${label} (${pt.x}, ${pt.y})`);
    errors++;
  } else {
    console.log(`OK reachable: ${label} (${pt.x}, ${pt.y})`);
  }
}

for (const [idx, br] of FLOOR4_LANDMARKS.secretRiddleBraziers.entries()) {
  const bt = f4.tiles[br.y]?.[br.x];
  if (!bt || bt.kind !== 'brazier_unlit') {
    console.error(`INVALID F4 riddle brazier ${idx} at (${br.x}, ${br.y}): kind=${bt?.kind ?? 'OOB'}`);
    errors++;
  }
}

let f4DoorCount = 0;
let f4SingleDoorCount = 0;
let f4DecorCount = 0;
let f4AshCount = 0;
let f4EmberCount = 0;
let f4LeverOffCount = 0;
const isF4DoorFrameSolid = (tile: (typeof f4.tiles)[number][number] | undefined): boolean =>
  !tile || !tile.walkable || tile.kind.startsWith('door_');
for (let y = 0; y < f4.height; y++) {
  for (let x = 0; x < f4.width; x++) {
    const t = f4.tiles[y]![x]!;
    if (t.decor) f4DecorCount++;
    if (t.kind === 'choking_ash') f4AshCount++;
    if (t.kind === 'ember_bed') f4EmberCount++;
    if (t.kind === 'lever_off') {
      f4LeverOffCount++;
      const tgt = t.leverTarget;
      const tgtTile = tgt ? f4.tiles[tgt.y]?.[tgt.x] : undefined;
      if (!tgt || !tgtTile || !tgtTile.kind.startsWith('door_')) {
        console.error(`INVALID F4 lever_off at (${x}, ${y})`);
        errors++;
      } else {
        console.log(`OK Floor 4 lever_off (${x}, ${y}) -> ${tgtTile.kind} (${tgt.x}, ${tgt.y})`);
      }
    }
    if (!t.kind.startsWith('door_')) continue;
    f4DoorCount++;
    const nsFramed = isF4DoorFrameSolid(f4.tiles[y - 1]?.[x]) && isF4DoorFrameSolid(f4.tiles[y + 1]?.[x]);
    const weFramed = isF4DoorFrameSolid(f4.tiles[y]?.[x - 1]) && isF4DoorFrameSolid(f4.tiles[y]?.[x + 1]);
    if (!nsFramed && !weFramed) {
      console.error(`FLOATING/BYPASSABLE F4 door: ${t.kind} at (${x}, ${y})`);
      errors++;
    }
    if (t.kind === 'door_iron' || t.kind === 'door_wood') {
      f4SingleDoorCount++;
      if (t.walkable) {
        console.error(`OPEN F4 door by default: ${t.kind} at (${x}, ${y})`);
        errors++;
      }
      const adjDoors = [
        f4.tiles[y - 1]?.[x],
        f4.tiles[y + 1]?.[x],
        f4.tiles[y]?.[x - 1],
        f4.tiles[y]?.[x + 1],
      ].filter((nb) => nb && (nb.kind === 'door_iron' || nb.kind === 'door_wood'));
      if (adjDoors.length > 0) {
        console.error(`DOUBLED F4 door: ${t.kind} at (${x}, ${y})`);
        errors++;
      }
    }
  }
}

const f4BossMonsters = f4.monsters.filter((m) => m.sector === 'f4_boss_arena');
if (f4BossMonsters.length !== 1 || f4BossMonsters[0]?.defId !== 'orc_warrior_boss') {
  console.error(`INVALID F4 boss arena spawns: ${f4BossMonsters.map((m) => m.defId).join(', ')}`);
  errors++;
} else {
  console.log('OK Floor 4 boss arena starts as honorable 1v1 duel (orc_warrior_boss only).');
}

const savedF4BossDoors = FLOOR4_LANDMARKS.bossDoorPos.map((p) => ({
  x: p.x,
  y: p.y,
  kind: f4.tiles[p.y]![p.x]!.kind,
  walkable: f4.tiles[p.y]![p.x]!.walkable,
  transparent: f4.tiles[p.y]![p.x]!.transparent,
}));
for (const bd of FLOOR4_LANDMARKS.bossDoorPos) {
  f4.tiles[bd.y]![bd.x]!.kind = 'wall';
  f4.tiles[bd.y]![bd.x]!.walkable = false;
  f4.tiles[bd.y]![bd.x]!.transparent = false;
}
const f4Backdoor = isReachable(f4, f4Start.x, f4Start.y, FLOOR4_LANDMARKS.bossSpawnPos.x, FLOOR4_LANDMARKS.bossSpawnPos.y, true);
for (const bd of savedF4BossDoors) {
  f4.tiles[bd.y]![bd.x]!.kind = bd.kind;
  f4.tiles[bd.y]![bd.x]!.walkable = bd.walkable;
  f4.tiles[bd.y]![bd.x]!.transparent = bd.transparent;
}
if (f4Backdoor) {
  console.error('BACKDOOR DETECTED: f4_boss_arena is reachable without passing through door_boss!');
  errors++;
} else {
  console.log('OK Floor 4 boss arena has zero backdoor bypassing door_boss.');
}

const f4SafeMobs = f4.monsters.filter((m) =>
  ['f4_entry_camp', 'f4_mid_camp', 'f4_balthazar_arena', 'f4_secret_sanctum', 'floor5_stairs'].includes(m.sector)
);
if (f4SafeMobs.length > 0) {
  console.error(`INVALID F4 monsters in safe/shrine sector: ${f4SafeMobs.map((m) => `${m.defId}@${m.sector}`).join(', ')}`);
  errors++;
}
for (const m of f4.monsters) {
  const mt = f4.tiles[m.y]?.[m.x];
  if (!mt || !mt.walkable) {
    console.error(`INVALID F4 monster spawn: ${m.defId} at (${m.x}, ${m.y})`);
    errors++;
  }
}
console.log(
  `OK Floor 4 hazards: ${f4AshCount} choking_ash, ${f4EmberCount} ember_bed, ${f4LeverOffCount} lever_off, ${FLOOR4_LANDMARKS.secretRiddleBraziers.length} riddle braziers.`
);
console.log(
  `Validated Floor 4: ${f4.monsters.length} monsters, ${f4Targets.length} landmarks, ${f4DoorCount} framed doors (${f4SingleDoorCount} single closed iron/wood), ${f4DecorCount} decorated tiles.`
);

// --- Floor 5 Validation ---
const f5 = createNewGame('true', 45, 1);
enterFloor(f5, 5, []);
const f5Start = FLOOR5_LANDMARKS.spawnPos;
const f5Targets: Array<[string, { x: number; y: number }]> = [
  ['F5 Outer Palisade', { x: 40, y: 73 }],
  ['F5 Blood Sanctum Chest (adjacent)', { x: FLOOR5_LANDMARKS.sanctumChestPos.x - 1, y: FLOOR5_LANDMARKS.sanctumChestPos.y }],
  ['F5 Torn Banner', FLOOR5_LANDMARKS.tornBannerPos],
  ['F5 Cracked Drum #0 (adjacent)', { x: FLOOR5_LANDMARKS.secretCrackedDrums[0]!.x, y: FLOOR5_LANDMARKS.secretCrackedDrums[0]!.y + 1 }],
  ['F5 Cracked Drum #1 (adjacent)', { x: FLOOR5_LANDMARKS.secretCrackedDrums[1]!.x - 1, y: FLOOR5_LANDMARKS.secretCrackedDrums[1]!.y }],
  ['F5 Drum Courtyard', { x: 44, y: 45 }],
  ['F5 Mid-Camp Chest (adjacent)', { x: FLOOR5_LANDMARKS.midCampChestPos.x + 1, y: FLOOR5_LANDMARKS.midCampChestPos.y }],
  ['F5 War Bastion Lever', { x: 100, y: 43 }],
  ['F5 Secret Brick (adjacent)', { x: FLOOR5_LANDMARKS.secretBrickPos.x + 1, y: FLOOR5_LANDMARKS.secretBrickPos.y }],
  ['F5 Boss Door', FLOOR5_LANDMARKS.bossDoorPos[0]!],
  ['F5 Boss Spawn', FLOOR5_LANDMARKS.bossSpawnPos],
  ['F5 Blood Brazier Spot', FLOOR5_LANDMARKS.bloodBrazierPos],
  ['F5 Floor 6 Stairs', FLOOR5_LANDMARKS.stairsDownPos],
];
for (const [label, pt] of f5Targets) {
  if (!isReachable(f5, f5Start.x, f5Start.y, pt.x, pt.y)) {
    console.error(`UNREACHABLE F5 landmark: ${label} (${pt.x}, ${pt.y})`);
    errors++;
  } else {
    console.log(`OK reachable: ${label} (${pt.x}, ${pt.y})`);
  }
}

let f5DoorCount = 0;
let f5SingleDoorCount = 0;
let f5DecorCount = 0;
let f5WarDrumCount = 0;
let f5SmokeCount = 0;
let f5PlagueCount = 0;
let f5LeverOffCount = 0;
const isF5DoorFrameSolid = (tile: (typeof f5.tiles)[number][number] | undefined): boolean =>
  !tile || !tile.walkable || tile.kind.startsWith('door_');
for (let y = 0; y < f5.height; y++) {
  for (let x = 0; x < f5.width; x++) {
    const t = f5.tiles[y]![x]!;
    if (t.decor) f5DecorCount++;
    if (t.kind === 'war_drum') {
      f5WarDrumCount++;
      if (t.hp !== 30) {
        console.error(`INVALID F5 war_drum hp at (${x}, ${y}): ${t.hp} (expected 30)`);
        errors++;
      }
    }
    if (t.kind === 'smoke_cloud') f5SmokeCount++;
    if (t.kind === 'plague_pool') f5PlagueCount++;
    if (t.kind === 'lever_off') {
      f5LeverOffCount++;
      const tgt = t.leverTarget;
      const tgtTile = tgt ? f5.tiles[tgt.y]?.[tgt.x] : undefined;
      if (!tgt || !tgtTile || !tgtTile.kind.startsWith('door_')) {
        console.error(`INVALID F5 lever_off at (${x}, ${y})`);
        errors++;
      } else {
        console.log(`OK Floor 5 lever_off (${x}, ${y}) -> ${tgtTile.kind} (${tgt.x}, ${tgt.y})`);
      }
    }
    if (!t.kind.startsWith('door_')) continue;
    f5DoorCount++;
    const nsFramed = isF5DoorFrameSolid(f5.tiles[y - 1]?.[x]) && isF5DoorFrameSolid(f5.tiles[y + 1]?.[x]);
    const weFramed = isF5DoorFrameSolid(f5.tiles[y]?.[x - 1]) && isF5DoorFrameSolid(f5.tiles[y]?.[x + 1]);
    if (!nsFramed && !weFramed) {
      console.error(`FLOATING/BYPASSABLE F5 door: ${t.kind} at (${x}, ${y})`);
      errors++;
    }
    if (t.kind === 'door_iron' || t.kind === 'door_wood') {
      f5SingleDoorCount++;
      if (t.walkable) {
        console.error(`OPEN F5 door by default: ${t.kind} at (${x}, ${y})`);
        errors++;
      }
      const adjDoors = [
        f5.tiles[y - 1]?.[x],
        f5.tiles[y + 1]?.[x],
        f5.tiles[y]?.[x - 1],
        f5.tiles[y]?.[x + 1],
      ].filter((nb) => nb && (nb.kind === 'door_iron' || nb.kind === 'door_wood'));
      if (adjDoors.length > 0) {
        console.error(`DOUBLED F5 door: ${t.kind} at (${x}, ${y})`);
        errors++;
      }
    }
  }
}

if (f5WarDrumCount !== 5) {
  console.error(`INVALID F5 war_drum count: ${f5WarDrumCount} (expected 5)`);
  errors++;
}
if (f5SmokeCount <= 0 || f5PlagueCount <= 0) {
  console.error(`MISSING F5 terrain: smoke_cloud=${f5SmokeCount}, plague_pool=${f5PlagueCount}`);
  errors++;
}

const f5BossMonsters = f5.monsters.filter((m) => m.sector === 'f5_blood_plateau');
if (f5BossMonsters.length !== 1 || f5BossMonsters[0]?.defId !== 'orc_chief_latran') {
  console.error(`INVALID F5 boss plateau spawns: ${f5BossMonsters.map((m) => m.defId).join(', ')}`);
  errors++;
} else {
  console.log('OK Floor 5 Blood Plateau starts as strictly 1v1 duel (orc_chief_latran only).');
}

const f5ChapelMonsters = f5.monsters.filter((m) => m.sector === 'f5_secret_chapel');
if (f5ChapelMonsters.length !== 1 || f5ChapelMonsters[0]?.defId !== 'orc_echo_bearer') {
  console.error(`INVALID F5 secret chapel spawns: ${f5ChapelMonsters.map((m) => m.defId).join(', ')}`);
  errors++;
} else {
  console.log('OK Floor 5 Secret Chapel has exactly 1 orc_echo_bearer.');
}

const savedF5BossDoors = FLOOR5_LANDMARKS.bossDoorPos.map((p) => ({
  x: p.x,
  y: p.y,
  kind: f5.tiles[p.y]![p.x]!.kind,
  walkable: f5.tiles[p.y]![p.x]!.walkable,
  transparent: f5.tiles[p.y]![p.x]!.transparent,
}));
for (const bd of FLOOR5_LANDMARKS.bossDoorPos) {
  f5.tiles[bd.y]![bd.x]!.kind = 'wall';
  f5.tiles[bd.y]![bd.x]!.walkable = false;
  f5.tiles[bd.y]![bd.x]!.transparent = false;
}
const f5Backdoor = isReachable(f5, f5Start.x, f5Start.y, FLOOR5_LANDMARKS.bossSpawnPos.x, FLOOR5_LANDMARKS.bossSpawnPos.y, true);
for (const bd of savedF5BossDoors) {
  f5.tiles[bd.y]![bd.x]!.kind = bd.kind;
  f5.tiles[bd.y]![bd.x]!.walkable = bd.walkable;
  f5.tiles[bd.y]![bd.x]!.transparent = bd.transparent;
}
if (f5Backdoor) {
  console.error('BACKDOOR DETECTED: f5_blood_plateau is reachable without passing through door_boss!');
  errors++;
} else {
  console.log('OK Floor 5 Blood Plateau has zero backdoor bypassing door_boss.');
}

const f5Merchant = f5.npcs.find((n) => n.id === 'lost_king_dwarf');
if (!f5Merchant || f5.tiles[f5Merchant.y]?.[f5Merchant.x]?.sector !== 'f5_entry_camp') {
  console.error('INVALID Floor 5 lost_king_dwarf placement');
  errors++;
}
const f5SafeMobs = f5.monsters.filter((m) =>
  ['f5_entry_camp', 'f5_mid_camp', 'floor6_stairs'].includes(m.sector)
);
if (f5SafeMobs.length > 0) {
  console.error(`INVALID F5 monsters in safe sector: ${f5SafeMobs.map((m) => `${m.defId}@${m.sector}`).join(', ')}`);
  errors++;
}
for (const m of f5.monsters) {
  const mt = f5.tiles[m.y]?.[m.x];
  if (!mt || !mt.walkable) {
    console.error(`INVALID F5 monster spawn: ${m.defId} at (${m.x}, ${m.y})`);
    errors++;
  }
}
const f5ChapelLeak = isReachable(f5, f5Start.x, f5Start.y, FLOOR5_LANDMARKS.secretChestPos.x, FLOOR5_LANDMARKS.secretChestPos.y, true);
if (f5ChapelLeak) {
  console.error('LEAK DETECTED: f5_secret_chapel is reachable before secret_wall opens!');
  errors++;
} else {
  console.log('OK Floor 5 Secret Chapel sealed behind secret_wall.');
}
console.log(
  `OK Floor 5 hazards/props: ${f5WarDrumCount} war_drum, ${f5SmokeCount} smoke_cloud, ${f5PlagueCount} plague_pool, ${f5LeverOffCount} lever_off.`
);
console.log(
  `Validated Floor 5: ${f5.monsters.length} monsters, ${f5Targets.length} landmarks, ${f5DoorCount} framed doors (${f5SingleDoorCount} single closed iron/wood), ${f5DecorCount} decorated tiles.`
);

if (errors > 0) {
  console.error(`FAILED with ${errors} error(s).`);
  process.exit(1);
}
console.log('ALL CONTENT & MAP CHECKS PASSED!');

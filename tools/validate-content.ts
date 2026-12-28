import { DIFFICULTIES } from '../src/content/difficulty.ts';
import { FLOOR1_LANDMARKS } from '../src/content/floors/floor01.ts';
import { ITEMS } from '../src/content/items.ts';
import { MONSTERS } from '../src/content/monsters.ts';
import { SKILLS } from '../src/content/skills.ts';
import { createNewGame } from '../src/core/engine/engine.ts';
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
  ['Dwarf Shop', FLOOR1_LANDMARKS.shopDwarfPos],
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

console.log(
  `Validated ${Object.keys(ITEMS).length} items, ${Object.keys(SKILLS).length} skills, ${Object.keys(MONSTERS).length} monsters, ${targets.length} landmarks.`
);

if (errors > 0) {
  console.error(`FAILED with ${errors} error(s).`);
  process.exit(1);
}
console.log('ALL CONTENT & MAP CHECKS PASSED!');

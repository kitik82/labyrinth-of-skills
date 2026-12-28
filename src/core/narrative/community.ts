import { COMMUNITY_GUIDES, COMMUNITY_POSTS } from '../../content/community.ts';
import type { CommunityGuideDef, CommunityPostDef, GameState } from '../types/index.ts';

export function checkGuideFlag(state: GameState, flag: string): boolean {
  const p = state.player;
  switch (flag) {
    case 'hasSeenGatekeeper':
      return !!state.npcs.find((n) => n.id === 'broken_man')?.flags.introduced;
    case 'hasKilledRat':
      return p.telemetry.ratKills >= 1;
    case 'hasTowerShield':
      return (
        p.equipment.offHand?.itemId === 'heavy_tower_shield' ||
        p.inventory.some((it) => it?.itemId === 'heavy_tower_shield')
      );
    case 'lifeSpringDiscovered':
      return p.lifeSpringDiscovered;
    case 'secretRoomDiscovered':
      return p.secretRoomDiscovered;
    case 'bossDefeated':
      return p.bossDefeated;
    case 'ainsharArrived':
      return p.ainsharArrived;
    default:
      return false;
  }
}

export function getAvailableGuides(state: GameState): CommunityGuideDef[] {
  return COMMUNITY_GUIDES.filter(
    (g) => !state.community.publishedGuideIds.includes(g.id) && checkGuideFlag(state, g.requiredFlag)
  );
}

export function getVisibleCommunityPosts(state: GameState): CommunityPostDef[] {
  return COMMUNITY_POSTS.filter((post) => {
    if (post.dayMin > state.community.day) return false;
    if (post.requiresGuideId && !state.community.publishedGuideIds.includes(post.requiresGuideId)) return false;
    if (post.requiresFlag && !checkGuideFlag(state, post.requiresFlag)) return false;
    return true;
  });
}

export function syncCommunityUnlocks(state: GameState): void {
  const visible = getVisibleCommunityPosts(state);
  let unread = 0;
  for (const post of visible) {
    if (!state.community.seenPostIds.includes(post.id)) unread++;
    if (post.unlocksOilTip) state.community.oilTipUnlocked = true;
    if (post.unlocksLevinenofHint) {
      state.community.levinenofHintUnlocked = true;
    }
  }
  state.community.unreadCount = unread;
}

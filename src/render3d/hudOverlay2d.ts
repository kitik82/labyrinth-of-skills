import { ITEMS } from '../content/items.ts';
import { getActiveWeapon } from '../core/combat/stats.ts';
import {
  getWeaponAnimStyle,
  type RealtimeState,
  type RtEnemy,
  type RtFloatingText,
  type RtInteractPrompt,
} from '../core/realtime/types.ts';
import type { NpcEntity } from '../core/types/index.ts';

interface ScreenPoint {
  x: number;
  y: number;
}

type WorldToScreenFn = (wx: number, wy: number, height?: number) => ScreenPoint;

interface StatusBadge {
  label: string;
  color: string;
  border: string;
}

const FONT_FAMILY = "'Alegreya Sans', sans-serif";
const TRAIL_HOLD_SECONDS = 0.18;
const TRAIL_DRAIN_PER_SEC = 1.45;
const SCREEN_MARGIN = 96;

const ENEMY_HEAD_HEIGHTS: Record<string, number> = {
  giant_rat_boss: 2.4,
  alpha_rat: 1.52,
  armored_rat: 1.24,
  plague_rat: 1.14,
  mature_rat: 1.16,
  big_rat: 0.96,
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function easeOutCubic(t: number): number {
  const k = 1 - clamp(t, 0, 1);
  return 1 - k * k * k;
}

function easeOutBack(t: number): number {
  const x = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function parseColorRgb(color: string): string {
  const trimmed = color.trim();
  if (/^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(trimmed)) return trimmed;
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      if (Number.isFinite(r + g + b)) return `${r}, ${g}, ${b}`;
    } else if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r + g + b)) return `${r}, ${g}, ${b}`;
    }
  }
  const m = trimmed.match(/rgba?\(([^)]+)\)/i);
  if (m && m[1]) {
    const parts = m[1].split(',').slice(0, 3).map((s) => s.trim());
    if (parts.length === 3) return parts.join(', ');
  }
  return '235, 59, 73';
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  rot: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rot + (i * Math.PI) / 5 - Math.PI * 0.5;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function getEnemyHeadHeight(e: RtEnemy): number {
  const mapped = ENEMY_HEAD_HEIGHTS[e.defId] ?? ENEMY_HEAD_HEIGHTS[e.spriteKey];
  if (mapped !== undefined) return mapped;
  if (e.isBoss) return 2.4;
  if (e.radius >= 0.55) return 1.5;
  if (e.radius >= 0.42) return 1.2;
  return 1.0;
}

function getInteractHeight(kind: RtInteractPrompt['kind']): number {
  switch (kind) {
    case 'npc':
      return 1.88;
    case 'stele':
    case 'mural':
    case 'board':
      return 1.72;
    case 'door':
    case 'secret_wall':
      return 1.55;
    case 'spring':
    case 'stairs':
      return 1.15;
    case 'chest':
    case 'lever':
    case 'note':
    case 'trap':
    case 'loot':
    default:
      return 1.25;
  }
}

function isTileFogVisible(rt: RealtimeState, wx: number, wy: number): boolean {
  const tx = Math.floor(wx);
  const ty = Math.floor(wy);
  const fog = rt.core.tiles[ty]?.[tx]?.fog ?? 0;
  return fog !== 0;
}

function isNpcFocusedByInteract(rt: RealtimeState, npc: NpcEntity): boolean {
  const ni = rt.nearestInteract;
  if (rt.paused || !ni) return false;
  if (ni.kind !== 'npc' && ni.kind !== 'stele') return false;
  return ni.entityId === npc.id || Math.hypot(ni.x - (npc.x + 0.5), ni.y - (npc.y + 0.5)) < 0.85;
}

function shouldShowNpcQuestMark(rt: RealtimeState, npc: NpcEntity): boolean {
  if (npc.id === 'ainshar') return true;
  if (npc.id === 'broken_man') return !npc.flags.gaveGear && !npc.flags.beatPlayer;
  if (npc.id === 'lost_king_dwarf') {
    return rt.core.floor === 1 && (!rt.core.player.shopUnlocked || rt.core.player.bossDefeated);
  }
  if (npc.id === 'captive_blacksmith') return !npc.flags.rescued;
  return false;
}

/**
 * Crisp transparent 2D projection overlay canvas drawn strictly on top of the WebGL2 scene.
 * Owns only transient UI interpolation state (enemy damage tails, floating text anchor origins).
 */
export class HudOverlay2D {
  private enemyTrailHp = new Map<string, number>();
  private enemyTrailHold = new Map<string, number>();
  private enemyPrevHp = new Map<string, number>();
  private liveIdsScratch = new Set<string>();
  private badgeScratch: StatusBadge[] = [];
  private floatingOriginY = new WeakMap<RtFloatingText, number>();
  private animTime = 0;
  private reticleKick = 0;
  private prevAttackCooldown = 0;

  public reset(): void {
    this.enemyTrailHp.clear();
    this.enemyTrailHold.clear();
    this.enemyPrevHp.clear();
    this.liveIdsScratch.clear();
    this.badgeScratch.length = 0;
    this.floatingOriginY = new WeakMap<RtFloatingText, number>();
    this.animTime = 0;
    this.reticleKick = 0;
    this.prevAttackCooldown = 0;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    rt: RealtimeState,
    worldToScreen: WorldToScreenFn,
    aimScreenX: number,
    aimScreenY: number,
    dt: number
  ): void {
    if (width <= 0 || height <= 0) return;

    const effDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    if (!rt.paused) {
      this.animTime += effDt;
    }

    // Track attack swing kick for crisp reticle feedback
    const cd = rt.player.attackCooldown;
    if (cd > this.prevAttackCooldown + 0.04) {
      this.reticleKick = 1;
    }
    this.prevAttackCooldown = cd;
    if (this.reticleKick > 0) {
      this.reticleKick = Math.max(0, this.reticleKick - effDt * 4.8);
    }

    // 1. Fully transparent clear every frame
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.imageSmoothingEnabled = true;

    // 2. Screen-edge vignettes, low-HP/pain pulses, flashes & parry border gleam
    this.drawVignettesAndFlashes(ctx, width, height, rt);

    // 3. Update enemy HP damage tails & draw world-space enemy overlays + detect hovered enemy
    const hoveredEnemy = this.renderEnemies(
      ctx,
      width,
      height,
      rt,
      worldToScreen,
      aimScreenX,
      aimScreenY,
      effDt
    );

    // 4. Non-selected visible NPC floating name tags & quest '!' marks
    this.renderNpcTags(ctx, width, height, rt, worldToScreen);

    // 5. Floating damage & callout texts
    this.renderFloatingTexts(ctx, width, height, rt, worldToScreen);

    // 6. Active [E] obsidian-brass interact plaque (foreground of world overlays)
    if (rt.nearestInteract && !rt.paused) {
      this.renderInteractPrompt(ctx, width, height, rt.nearestInteract, worldToScreen);
    }

    // 7. Tactical reticle crosshair at pointer (hidden when paused)
    if (!rt.paused && Number.isFinite(aimScreenX) && Number.isFinite(aimScreenY)) {
      this.renderReticle(ctx, rt, aimScreenX, aimScreenY, hoveredEnemy);
    }

    ctx.restore();
  }

  private drawVignettesAndFlashes(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    rt: RealtimeState
  ): void {
    const outerR = Math.hypot(w * 0.5, h * 0.5);
    const maxHp = Math.max(1, rt.playerMaxHpCached || 100);
    const hpRatio = rt.core.player.hp / maxHp;
    const pain = rt.core.player.pain;

    // Subtle dark framing vignette so the 3D scene breathes without muddying highlights
    const frameGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, outerR * 0.52, w * 0.5, h * 0.5, outerR * 1.04);
    frameGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    frameGrad.addColorStop(1, 'rgba(7, 6, 12, 0.28)');
    ctx.fillStyle = frameGrad;
    ctx.fillRect(0, 0, w, h);

    // Low-HP pulsing crimson radial edge vignette (double heartbeat under 30%)
    let crimsonAlpha = 0;
    if (hpRatio < 0.3) {
      const severity = clamp((0.3 - hpRatio) / 0.3, 0.2, 1);
      const beatCycle = (this.animTime * 1.42) % 1;
      const beat =
        beatCycle < 0.14
          ? Math.sin((beatCycle / 0.14) * Math.PI)
          : beatCycle > 0.2 && beatCycle < 0.34
            ? Math.sin(((beatCycle - 0.2) / 0.14) * Math.PI) * 0.7
            : 0;
      crimsonAlpha = Math.max(crimsonAlpha, (0.14 + severity * 0.14) + beat * (0.16 + severity * 0.12));
    }

    // Pain pulsing subtle dark-red edge when pain >= 65
    if (pain >= 65) {
      const painFactor = clamp((pain - 65) / 35, 0, 1);
      const slowPulse = 0.5 + 0.5 * Math.sin(this.animTime * (2.6 + painFactor * 2.2));
      const painAlpha = (0.09 + painFactor * 0.14) * (0.68 + 0.32 * slowPulse);
      crimsonAlpha = Math.min(0.56, crimsonAlpha + painAlpha);
    }

    if (crimsonAlpha > 0.005) {
      const bloodGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, outerR * 0.34, w * 0.5, h * 0.5, outerR * 1.02);
      bloodGrad.addColorStop(0, 'rgba(130, 14, 24, 0)');
      bloodGrad.addColorStop(0.68, `rgba(148, 18, 30, ${(crimsonAlpha * 0.32).toFixed(3)})`);
      bloodGrad.addColorStop(1, `rgba(168, 22, 36, ${crimsonAlpha.toFixed(3)})`);
      ctx.fillStyle = bloodGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // Golden border gleam while parry window or deflect buff is active
    const parryActive = rt.player.parryWindow > 0;
    const deflectActive = rt.player.buffDeflectTimer > 0;
    if (parryActive || deflectActive) {
      const pulse = 0.78 + 0.22 * Math.sin(this.animTime * (parryActive ? 16 : 6.5));
      const strength = parryActive ? 0.34 * pulse : 0.18 * pulse;
      const goldGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, outerR * 0.56, w * 0.5, h * 0.5, outerR * 1.04);
      goldGrad.addColorStop(0, 'rgba(247, 212, 105, 0)');
      goldGrad.addColorStop(0.75, `rgba(245, 198, 92, ${(strength * 0.35).toFixed(3)})`);
      goldGrad.addColorStop(1, `rgba(255, 222, 128, ${strength.toFixed(3)})`);
      ctx.fillStyle = goldGrad;
      ctx.fillRect(0, 0, w, h);

      // Hairline antique-gold inner screen gleam
      ctx.save();
      ctx.strokeStyle = `rgba(255, 228, 140, ${(parryActive ? 0.65 * pulse : 0.35 * pulse).toFixed(3)})`;
      ctx.lineWidth = parryActive ? 2.5 : 1.5;
      ctx.strokeRect(2.5, 2.5, w - 5, h - 5);
      ctx.restore();
    }

    // Brief full-screen radial-weighted flash (hurt crimson / parry gold / dodge cyan)
    if (rt.screenFlashAlpha > 0.005) {
      const flashAlpha = clamp(rt.screenFlashAlpha, 0, 0.38);
      const rgb = parseColorRgb(rt.screenFlashColor);
      const flashGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, outerR * 0.1, w * 0.5, h * 0.5, outerR * 1.05);
      flashGrad.addColorStop(0, `rgba(${rgb}, ${(flashAlpha * 0.34).toFixed(3)})`);
      flashGrad.addColorStop(0.65, `rgba(${rgb}, ${(flashAlpha * 0.58).toFixed(3)})`);
      flashGrad.addColorStop(1, `rgba(${rgb}, ${(flashAlpha * 0.96).toFixed(3)})`);
      ctx.fillStyle = flashGrad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private fillStatusBadges(e: RtEnemy): StatusBadge[] {
    const out = this.badgeScratch;
    out.length = 0;
    if (e.poisonTimer > 0) {
      out.push({ label: 'ЯД', color: '#78e69f', border: 'rgba(88, 207, 133, 0.78)' });
    }
    if (e.burnTimer > 0) {
      out.push({ label: 'ОЖОГ', color: '#ffad5e', border: 'rgba(255, 138, 52, 0.8)' });
    }
    if (e.bleedTimer > 0) {
      out.push({ label: 'КРОВЬ', color: '#ff7882', border: 'rgba(235, 59, 73, 0.8)' });
    }
    if (e.armorBrokenTimer > 0) {
      out.push({ label: 'ПРОЛОМ', color: '#8af4e8', border: 'rgba(124, 240, 228, 0.8)' });
    }
    return out;
  }

  private renderEnemies(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    rt: RealtimeState,
    worldToScreen: WorldToScreenFn,
    aimScreenX: number,
    aimScreenY: number,
    effDt: number
  ): boolean {
    const liveIds = this.liveIdsScratch;
    liveIds.clear();
    let anyHovered = false;
    const pointerValid = !rt.paused && Number.isFinite(aimScreenX) && Number.isFinite(aimScreenY);

    for (const e of rt.enemies) {
      if (!e.alive || e.isDummy) continue;
      liveIds.add(e.id);

      // Update decaying damage tail per enemy
      const prevHp = this.enemyPrevHp.get(e.id);
      const prevTrail = this.enemyTrailHp.get(e.id);
      if (prevTrail === undefined || e.hp >= prevTrail) {
        this.enemyTrailHp.set(e.id, e.hp);
        this.enemyTrailHold.delete(e.id);
      } else if (!rt.paused) {
        if ((prevHp !== undefined && e.hp < prevHp) || e.hitFlash > 0.08) {
          this.enemyTrailHold.set(e.id, TRAIL_HOLD_SECONDS);
        }
        const hold = Math.max(0, (this.enemyTrailHold.get(e.id) ?? 0) - effDt);
        this.enemyTrailHold.set(e.id, hold);
        if (hold <= 0) {
          const drained = Math.max(e.hp, prevTrail - e.maxHp * Math.min(1, effDt * TRAIL_DRAIN_PER_SEC));
          this.enemyTrailHp.set(e.id, drained);
        }
      }
      this.enemyPrevHp.set(e.id, e.hp);

      // Hide behind fog === 0
      if (!isTileFogVisible(rt, e.x, e.y)) continue;

      const headH = getEnemyHeadHeight(e);
      const headPt = worldToScreen(e.x, e.y, headH);
      const footPt = worldToScreen(e.x, e.y, 0);

      if (
        !Number.isFinite(headPt.x) ||
        !Number.isFinite(headPt.y) ||
        headPt.x < -1000 ||
        headPt.y < -1000 ||
        headPt.x < -SCREEN_MARGIN ||
        headPt.x > w + SCREEN_MARGIN ||
        headPt.y < -SCREEN_MARGIN ||
        headPt.y > h + SCREEN_MARGIN
      ) {
        continue;
      }

      const pxHeight = Math.max(18, Math.abs(footPt.y - headPt.y));

      // Screen-bounds hover test for crimson reticle highlight + HP bar reveal
      let hovered = false;
      if (pointerValid) {
        const midY = (footPt.y + headPt.y) * 0.52;
        const halfW = clamp(pxHeight * 0.58, 22, 68);
        const halfH = clamp(pxHeight * 0.64, 24, 76);
        if (
          Math.abs(aimScreenX - headPt.x) <= halfW &&
          Math.abs(aimScreenY - midY) <= halfH
        ) {
          hovered = true;
          anyHovered = true;
        }
      }

      const badges = this.fillStatusBadges(e);
      const isStunned = e.stunTimer > 0;
      const isWindup = e.state === 'windup';

      // Boss: suppress world nameplate & HP bar (RealtimeHud renders the top Boss bar).
      // Optionally show only stun stars / '!' windup / compact status pips cleanly above head.
      if (e.isBoss) {
        let cursorY = headPt.y - 10;
        if (badges.length > 0) {
          cursorY = this.drawStatusBadgesRow(ctx, headPt.x, cursorY, badges, true);
        }
        if (isStunned) {
          this.drawStunStars(ctx, headPt.x, cursorY - 10, 22, 6.2, 5.2);
          cursorY -= 24;
        }
        if (isWindup) {
          this.drawWindupBadge(ctx, headPt.x, cursorY - 16, true);
        }
        continue;
      }

      // Non-boss enemy HP bar shown only when damaged, alerted, hovered, stunned, winding up, or status-afflicted
      const showBar =
        e.hp < e.maxHp ||
        e.alerted ||
        hovered ||
        isStunned ||
        isWindup ||
        badges.length > 0;

      if (!showBar) continue;

      const bw = Math.round(clamp(pxHeight * 1.15, 44, 68));
      const bh = 6;
      const bx = Math.round(headPt.x - bw * 0.5);
      const by = Math.round(headPt.y - 14);
      const hpRatio = clamp(e.hp / Math.max(1, e.maxHp), 0, 1);
      const trailVal = this.enemyTrailHp.get(e.id) ?? e.hp;
      const trailRatio = clamp(trailVal / Math.max(1, e.maxHp), 0, 1);

      // Outer dark-obsidian frame + soft drop shadow
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 5;
      ctx.fillStyle = 'rgba(13, 11, 18, 0.94)';
      drawRoundedRectPath(ctx, bx - 2, by - 2, bw + 4, bh + 4, 3);
      ctx.fill();
      ctx.restore();

      // Subtle antique-brass bezel rim (brighter crimson-gold when hovered)
      ctx.strokeStyle = hovered ? 'rgba(235, 92, 96, 0.88)' : 'rgba(212, 162, 89, 0.44)';
      ctx.lineWidth = 1;
      drawRoundedRectPath(ctx, bx - 1.5, by - 1.5, bw + 3, bh + 3, 2.5);
      ctx.stroke();

      // Empty burgundy backing track
      ctx.fillStyle = '#241219';
      drawRoundedRectPath(ctx, bx, by, bw, bh, 1.5);
      ctx.fill();

      // Trailing white/gold damage bar
      if (trailRatio > hpRatio + 0.004) {
        const tw = Math.max(2, Math.round(bw * trailRatio));
        const tGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
        tGrad.addColorStop(0, '#fff7dc');
        tGrad.addColorStop(1, '#e8bc62');
        ctx.fillStyle = tGrad;
        drawRoundedRectPath(ctx, bx, by, tw, bh, 1.5);
        ctx.fill();
      }

      // Active HP fill
      if (hpRatio > 0) {
        const fw = Math.max(1, Math.round(bw * hpRatio));
        const hpGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
        if (e.offBalanceTimer > 0) {
          hpGrad.addColorStop(0, '#96f7ec');
          hpGrad.addColorStop(1, '#369e98');
        } else {
          hpGrad.addColorStop(0, '#eb4857');
          hpGrad.addColorStop(1, '#a31c2b');
        }
        ctx.fillStyle = hpGrad;
        drawRoundedRectPath(ctx, bx, by, fw, bh, 1.5);
        ctx.fill();

        // Top 1px specular sheen
        ctx.fillStyle = 'rgba(255, 246, 224, 0.28)';
        ctx.fillRect(bx + 1, by, Math.max(0, fw - 2), 1);
      }

      // Subtle quartile notch marks for tactical readability
      ctx.fillStyle = 'rgba(12, 10, 18, 0.36)';
      ctx.fillRect(bx + Math.round(bw * 0.25), by, 1, bh);
      ctx.fillRect(bx + Math.round(bw * 0.5), by, 1, bh);
      ctx.fillRect(bx + Math.round(bw * 0.75), by, 1, bh);

      // Anchor upward stack cleanly: status badges -> stun stars -> windup '!'
      let cursorY = by - 5;
      if (badges.length > 0) {
        cursorY = this.drawStatusBadgesRow(ctx, headPt.x, cursorY, badges, false);
      }
      if (isStunned) {
        this.drawStunStars(ctx, headPt.x, cursorY - 9, 13, 4.1, 4.1);
        cursorY -= 20;
      }
      if (isWindup) {
        this.drawWindupBadge(ctx, headPt.x, cursorY - 13, false);
      }
    }

    // Prune stale enemy IDs so maps never grow unboundedly
    if (this.enemyTrailHp.size > liveIds.size + 8) {
      for (const id of this.enemyTrailHp.keys()) {
        if (!liveIds.has(id)) {
          this.enemyTrailHp.delete(id);
          this.enemyTrailHold.delete(id);
          this.enemyPrevHp.delete(id);
        }
      }
    }

    return anyHovered;
  }

  private drawStatusBadgesRow(
    ctx: CanvasRenderingContext2D,
    cx: number,
    bottomY: number,
    badges: StatusBadge[],
    isBoss: boolean
  ): number {
    const fontSize = isBoss ? 11 : 9.5;
    const pillH = isBoss ? 15 : 13;
    const gap = 3;
    const padX = isBoss ? 5 : 4;

    ctx.font = `700 ${fontSize}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let totalW = 0;
    for (let i = 0; i < badges.length; i++) {
      const b = badges[i]!;
      totalW += ctx.measureText(b.label).width + padX * 2;
      if (i > 0) totalW += gap;
    }

    let x = cx - totalW * 0.5;
    const y = Math.round(bottomY - pillH);

    for (let i = 0; i < badges.length; i++) {
      const b = badges[i]!;
      const pw = Math.round(ctx.measureText(b.label).width + padX * 2);
      ctx.fillStyle = 'rgba(13, 11, 18, 0.9)';
      drawRoundedRectPath(ctx, x, y, pw, pillH, 3);
      ctx.fill();
      ctx.strokeStyle = b.border;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = b.color;
      ctx.fillText(b.label, x + pw * 0.5, y + pillH * 0.5 + 0.5);
      x += pw + gap;
    }

    return y - 4;
  }

  private drawStunStars(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    starR: number
  ): void {
    // Faint orbital shimmer ring
    ctx.save();
    ctx.strokeStyle = 'rgba(247, 212, 105, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 3; i++) {
      const ang = this.animTime * 5.2 + (i * Math.PI * 2) / 3;
      const sx = cx + Math.cos(ang) * rx;
      const sy = cy + Math.sin(ang) * ry;
      const depthScale = 0.85 + 0.22 * (Math.sin(ang) * 0.5 + 0.5);
      const rOuter = starR * depthScale;
      const rInner = rOuter * 0.45;
      const spin = this.animTime * 3.4 + i;

      drawFivePointStar(ctx, sx, sy, rOuter, rInner, spin);
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#120f17';
      ctx.stroke();
      ctx.fillStyle = '#ffe57a';
      ctx.fill();
    }
    ctx.restore();
  }

  private drawWindupBadge(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    isBoss: boolean
  ): void {
    const pulse = 1 + Math.sin(this.animTime * 20) * 0.14;
    const size = (isBoss ? 12 : 9.5) * pulse;

    ctx.save();
    ctx.translate(cx, cy);

    // Subtle crimson outer pulse halo
    ctx.shadowColor = 'rgba(235, 59, 73, 0.82)';
    ctx.shadowBlur = 10;

    // Sharp obsidian-crimson diamond crest
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.85, 0);
    ctx.lineTo(0, size);
    ctx.lineTo(-size * 0.85, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(26, 8, 12, 0.94)';
    ctx.fill();
    ctx.strokeStyle = '#ff4d5c';
    ctx.lineWidth = isBoss ? 2 : 1.6;
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.font = `700 ${Math.round(isBoss ? 16 : 13)}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe6e8';
    ctx.fillText('!', 0, 0.5);
    ctx.restore();
  }

  private renderNpcTags(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    rt: RealtimeState,
    worldToScreen: WorldToScreenFn
  ): void {
    const px = rt.player.x;
    const py = rt.player.y;

    for (const npc of rt.core.npcs) {
      if (!npc.visible) continue;
      if (!isTileFogVisible(rt, npc.x + 0.5, npc.y + 0.5)) continue;

      // Hide duplicate name tag and '!' for the NPC currently showing the [E] plaque
      if (isNpcFocusedByInteract(rt, npc)) continue;

      const dist = Math.hypot(npc.x + 0.5 - px, npc.y + 0.5 - py);
      const showQuest = shouldShowNpcQuestMark(rt, npc) && dist <= 11.5;
      const showName = dist <= 5.4;
      if (!showQuest && !showName) continue;

      const anchor = worldToScreen(npc.x + 0.5, npc.y + 0.5, 1.9);
      if (
        !Number.isFinite(anchor.x) ||
        !Number.isFinite(anchor.y) ||
        anchor.x < -1000 ||
        anchor.y < -1000 ||
        anchor.x < -SCREEN_MARGIN ||
        anchor.x > w + SCREEN_MARGIN ||
        anchor.y < -SCREEN_MARGIN ||
        anchor.y > h + SCREEN_MARGIN
      ) {
        continue;
      }

      let nextY = anchor.y;

      if (showName) {
        const nameAlpha = dist <= 3.8 ? 1 : clamp(1 - (dist - 3.8) / 1.6, 0, 1);
        ctx.save();
        ctx.globalAlpha = nameAlpha;
        ctx.font = `600 13px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const textW = ctx.measureText(npc.name).width;
        const padX = 9;
        const pw = Math.round(textW + padX * 2);
        const ph = 22;
        const bx = Math.round(anchor.x - pw * 0.5);
        const by = Math.round(nextY - ph);

        ctx.fillStyle = 'rgba(14, 12, 20, 0.82)';
        drawRoundedRectPath(ctx, bx, by, pw, ph, 5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(212, 162, 89, 0.48)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#f2dfb3';
        ctx.fillText(npc.name, anchor.x, by + ph * 0.5 + 0.5);
        ctx.restore();
        nextY = by - 8;
      }

      if (showQuest) {
        const questAlpha = dist <= 9.0 ? 1 : clamp(1 - (dist - 9.0) / 2.5, 0, 1);
        const bob = Math.sin(this.animTime * 4.1 + npc.x * 0.9) * 3.5;
        const qy = nextY - 8 + bob;

        ctx.save();
        ctx.globalAlpha = questAlpha;
        ctx.shadowColor = 'rgba(247, 212, 105, 0.65)';
        ctx.shadowBlur = 9;
        ctx.font = `700 20px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#120f17';
        ctx.strokeText('!', anchor.x, qy);
        ctx.fillStyle = '#ffdf75';
        ctx.fillText('!', anchor.x, qy);
        ctx.restore();
      }
    }
  }

  private renderFloatingTexts(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    rt: RealtimeState,
    worldToScreen: WorldToScreenFn
  ): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    const placed: Array<{ x: number; y: number }> = [];

    for (const ft of rt.floatingTexts) {
      // Cache spawn ground-Y so 2D engine's upward vy drift maps to true 3D +Y height rise
      let originY = this.floatingOriginY.get(ft);
      if (originY === undefined) {
        originY = ft.y;
        this.floatingOriginY.set(ft, originY);
      }

      const maxLife = Math.max(0.01, ft.maxLife);
      const p = clamp(1 - ft.life / maxLife, 0, 1);
      const riseOffset = easeOutCubic(p) * 1.15;
      const pt = worldToScreen(ft.x, originY, 1.35 + riseOffset);

      if (
        !Number.isFinite(pt.x) ||
        !Number.isFinite(pt.y) ||
        pt.x < -1000 ||
        pt.y < -1000 ||
        pt.x < -140 ||
        pt.x > w + 140 ||
        pt.y < -60 ||
        pt.y > h + 60
      ) {
        continue;
      }

      let drawY = pt.y;
      for (let i = 0; i < placed.length; i++) {
        const prev = placed[i]!;
        if (Math.abs(pt.x - prev.x) < 82 && Math.abs(drawY - prev.y) < 22) {
          drawY = Math.min(drawY, prev.y - 22);
        }
      }
      placed.push({ x: pt.x, y: drawY });

      const isCrit = ft.scale >= 1.18;
      const pop = p < 0.16 ? easeOutBack(p / 0.16) : isCrit && p < 0.34 ? 1 + (0.34 - p) * 0.4 : 1;
      const alpha = p < 0.62 ? 1 : clamp(1 - (p - 0.62) / 0.38, 0, 1);
      const fontSize = Math.max(13, Math.round(16 * ft.scale * pop));

      ctx.globalAlpha = alpha;
      ctx.font = `700 ${fontSize}px ${FONT_FAMILY}`;
      ctx.lineWidth = Math.max(3.2, fontSize * 0.24);
      ctx.strokeStyle = '#0e0b13';
      ctx.strokeText(ft.text, pt.x, drawY);

      if (isCrit) {
        ctx.shadowColor = 'rgba(255, 224, 130, 0.55)';
        ctx.shadowBlur = 8;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, pt.x, drawY);
      ctx.shadowBlur = 0;
    }

    ctx.restore();
  }

  private renderInteractPrompt(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    prompt: RtInteractPrompt,
    worldToScreen: WorldToScreenFn
  ): void {
    const anchor = worldToScreen(prompt.x, prompt.y, getInteractHeight(prompt.kind));
    if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y) || anchor.x < -1000 || anchor.y < -1000) return;

    const bob = Math.sin(this.animTime * 4.2) * 2.2;
    const hasProgress = prompt.progress !== undefined && prompt.progress > 0;
    const hasSub = Boolean(prompt.sublabel);

    const labelFont = 15;
    const subFont = 12;
    ctx.save();
    ctx.font = `700 ${labelFont}px ${FONT_FAMILY}`;
    const labelW = ctx.measureText(prompt.label).width;
    let subW = 0;
    if (prompt.sublabel) {
      ctx.font = `500 ${subFont}px ${FONT_FAMILY}`;
      subW = ctx.measureText(prompt.sublabel).width;
    }

    const keySize = 24;
    const padX = 10;
    const gap = 9;
    const textColW = Math.max(labelW, subW);
    const pillW = Math.round(padX * 2 + keySize + gap + textColW + 2);
    const progressExtra = hasProgress ? 7 : 0;
    const contentH = hasSub ? labelFont + subFont + 13 : Math.max(keySize, labelFont) + 12;
    const pillH = Math.round(contentH + progressExtra);

    const cx = clamp(anchor.x, pillW * 0.5 + 12, Math.max(pillW * 0.5 + 12, w - pillW * 0.5 - 12));
    const anchorY = clamp(anchor.y + bob, pillH + 16, Math.max(pillH + 16, h - 18));
    const bx = Math.round(cx - pillW * 0.5);
    const by = Math.round(anchorY - pillH);

    // Dark-obsidian plaque body with soft antique-brass ambient shadow
    ctx.save();
    ctx.shadowColor = hasProgress ? 'rgba(245, 200, 91, 0.4)' : 'rgba(212, 162, 89, 0.3)';
    ctx.shadowBlur = 12;
    const bodyGrad = ctx.createLinearGradient(bx, by, bx, by + pillH);
    bodyGrad.addColorStop(0, 'rgba(23, 19, 30, 0.94)');
    bodyGrad.addColorStop(1, 'rgba(13, 11, 18, 0.94)');
    ctx.fillStyle = bodyGrad;
    drawRoundedRectPath(ctx, bx, by, pillW, pillH, 7);
    ctx.fill();
    ctx.restore();

    // Subtle upper parchment sheen inside plaque
    ctx.fillStyle = 'rgba(255, 240, 204, 0.055)';
    drawRoundedRectPath(ctx, bx + 1.5, by + 1.5, pillW - 3, Math.max(6, pillH * 0.42), 5.5);
    ctx.fill();

    // Antique-brass frame
    const borderCol = hasProgress ? '#e8bd5e' : '#c9984e';
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.4;
    drawRoundedRectPath(ctx, bx, by, pillW, pillH, 7);
    ctx.stroke();

    // Pointer chevron underneath plaque
    const tipX = clamp(anchor.x, bx + 14, bx + pillW - 14);
    ctx.fillStyle = 'rgba(13, 11, 18, 0.94)';
    ctx.beginPath();
    ctx.moveTo(tipX - 6, by + pillH - 0.5);
    ctx.lineTo(tipX + 6, by + pillH - 0.5);
    ctx.lineTo(tipX, by + pillH + 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(tipX - 5.5, by + pillH);
    ctx.lineTo(tipX, by + pillH + 5.8);
    ctx.lineTo(tipX + 5.5, by + pillH);
    ctx.stroke();

    // Crisp beveled [E] keycap chip
    const kx = bx + padX;
    const ky = Math.round(by + (contentH - keySize) * 0.5);
    const kGrad = ctx.createLinearGradient(kx, ky, kx, ky + keySize);
    kGrad.addColorStop(0, '#3f3228');
    kGrad.addColorStop(1, '#1d171c');
    ctx.fillStyle = kGrad;
    drawRoundedRectPath(ctx, kx, ky, keySize, keySize, 4.5);
    ctx.fill();
    ctx.strokeStyle = '#dfb062';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 240, 200, 0.14)';
    ctx.fillRect(kx + 3, ky + 1.5, keySize - 6, 1.5);

    ctx.font = `700 14px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff1c9';
    ctx.fillText('E', kx + keySize * 0.5, ky + keySize * 0.5 + 0.5);

    // Label & optional sublabel
    const tx = kx + keySize + gap;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (prompt.sublabel) {
      ctx.font = `700 ${labelFont}px ${FONT_FAMILY}`;
      ctx.fillStyle = '#f6eed9';
      ctx.fillText(prompt.label, tx, by + Math.round(labelFont * 0.5 + 6));
      ctx.font = `500 ${subFont}px ${FONT_FAMILY}`;
      ctx.fillStyle = '#c2b9a5';
      ctx.fillText(prompt.sublabel, tx, by + Math.round(labelFont + subFont * 0.5 + 8));
    } else {
      ctx.font = `700 ${labelFont}px ${FONT_FAMILY}`;
      ctx.fillStyle = '#f6eed9';
      ctx.fillText(prompt.label, tx, by + Math.round(contentH * 0.5) + 0.5);
    }

    // Sleek brass-gold hold progress bar (trap disarm, etc.)
    if (hasProgress && prompt.progress !== undefined) {
      const prg = clamp(prompt.progress, 0, 1);
      const barX = bx + 6;
      const barY = by + pillH - 6.5;
      const barW = pillW - 12;
      const barH = 3.5;

      ctx.fillStyle = 'rgba(28, 22, 16, 0.95)';
      drawRoundedRectPath(ctx, barX, barY, barW, barH, 1.5);
      ctx.fill();

      const fillW = Math.max(2, Math.round(barW * prg));
      const pGrad = ctx.createLinearGradient(barX, barY, barX + fillW, barY);
      pGrad.addColorStop(0, '#a8742a');
      pGrad.addColorStop(0.65, '#f2c357');
      pGrad.addColorStop(1, '#fff1b5');
      ctx.fillStyle = pGrad;
      drawRoundedRectPath(ctx, barX, barY, fillW, barH, 1.5);
      ctx.fill();

      // Leading glowing spark dot
      ctx.fillStyle = '#fff9d6';
      ctx.beginPath();
      ctx.arc(barX + fillW, barY + barH * 0.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderReticle(
    ctx: CanvasRenderingContext2D,
    rt: RealtimeState,
    aimX: number,
    aimY: number,
    onEnemy: boolean
  ): void {
    const activeItem = getActiveWeapon(rt.core.player);
    const activeDef = activeItem ? ITEMS[activeItem.itemId] : null;
    const style = getWeaponAnimStyle(activeDef);
    const isRanged = style === 'bow' || style === 'staff';
    const isStaff = style === 'staff';

    const cdRatio =
      rt.player.attackCooldownMax > 0.01
        ? clamp(rt.player.attackCooldown / rt.player.attackCooldownMax, 0, 1)
        : 0;
    const spread = cdRatio * 4.5 + this.reticleKick * 3.8;

    const mainCol = onEnemy
      ? '#eb3b49'
      : isStaff
        ? '#e8d7a8'
        : isRanged
          ? '#efe4cc'
          : '#d8aa5c';
    const coreCol = onEnemy
      ? '#ff9ea6'
      : isStaff
        ? '#9cf4ec'
        : '#fff4d4';
    const glowCol = onEnemy
      ? 'rgba(235, 59, 73, 0.58)'
      : isStaff
        ? 'rgba(130, 232, 222, 0.42)'
        : 'rgba(216, 170, 92, 0.42)';

    ctx.save();
    ctx.translate(aimX, aimY);
    ctx.shadowColor = glowCol;
    ctx.shadowBlur = onEnemy ? 8 : 5;

    if (isRanged) {
      // Bow / Staff: crisp circular precision ring + 4 cardinal chevron ticks
      const r = (onEnemy ? 9.5 : 10.5) + spread * 0.65;
      const tickLen = isStaff ? 4.5 : 5.5;

      ctx.strokeStyle = 'rgba(12, 10, 18, 0.88)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = mainCol;
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      const rot = onEnemy ? Math.PI * 0.25 : 0;
      for (let i = 0; i < 4; i++) {
        const a = rot + (i * Math.PI) / 2;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        ctx.strokeStyle = 'rgba(12, 10, 18, 0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cos * (r - 2.2), sin * (r - 2.2));
        ctx.lineTo(cos * (r + tickLen), sin * (r + tickLen));
        ctx.stroke();

        ctx.strokeStyle = mainCol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cos * (r - 2.2), sin * (r - 2.2));
        ctx.lineTo(cos * (r + tickLen), sin * (r + tickLen));
        ctx.stroke();
      }
    } else {
      // Melee: sharp obsidian-outlined brass/ivory aiming diamond + subtle corner ticks
      const d = (onEnemy ? 8.2 : 9.2) + spread * 0.58;
      const tickOuter = d + 5.2;

      ctx.beginPath();
      ctx.moveTo(0, -d);
      ctx.lineTo(d, 0);
      ctx.lineTo(0, d);
      ctx.lineTo(-d, 0);
      ctx.closePath();

      ctx.strokeStyle = 'rgba(12, 10, 18, 0.9)';
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.strokeStyle = mainCol;
      ctx.lineWidth = 1.45;
      ctx.stroke();

      // 4 crisp axis spikes extending off diamond points
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        ctx.strokeStyle = 'rgba(12, 10, 18, 0.88)';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(cos * (d + 0.8), sin * (d + 0.8));
        ctx.lineTo(cos * tickOuter, sin * tickOuter);
        ctx.stroke();

        ctx.strokeStyle = mainCol;
        ctx.lineWidth = 1.35;
        ctx.beginPath();
        ctx.moveTo(cos * (d + 0.8), sin * (d + 0.8));
        ctx.lineTo(cos * tickOuter, sin * tickOuter);
        ctx.stroke();
      }
    }

    // Center precision pip
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0e0b13';
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = coreCol;
    ctx.beginPath();
    ctx.arc(0, 0, 1.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

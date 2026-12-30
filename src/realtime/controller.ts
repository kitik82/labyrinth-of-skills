import { createEmptyInput, type RealtimeInput } from '../core/realtime/types.ts';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

/**
 * Ravenswatch-style PC input controller.
 * Tracks held keys, edge-triggered action queues, mouse buttons and screen cursor position.
 */
export class RealtimeInputController {
  private readonly canvas: HTMLCanvasElement;
  private readonly keys = new Set<string>();

  private mouseX = 0;
  private mouseY = 0;
  private attackHeld = false;
  private attackPressed = false;
  private heavyPressed = false;
  private dashPressed = false;
  private blockPressed = false;
  private interactPressed = false;
  private observePressed = false;
  private weaponSkillPressed = false;
  private swapPressed = false;
  private skillPressed: [boolean, boolean, boolean] = [false, false, false];

  private paused = false;
  private attached = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const rect = canvas.getBoundingClientRect();
    this.mouseX = rect.width > 0 ? rect.width * 0.5 : window.innerWidth * 0.5;
    this.mouseY = rect.height > 0 ? rect.height * 0.5 : window.innerHeight * 0.5;
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove, { passive: true });
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('pagehide', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas.addEventListener('mousedown', this.onCanvasMouseDown);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('pagehide', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas.removeEventListener('mousedown', this.onCanvasMouseDown);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.reset();
  }

  setPaused(paused: boolean): void {
    if (paused !== this.paused) {
      this.reset();
    }
    this.paused = paused;
  }

  reset(): void {
    this.keys.clear();
    this.attackHeld = false;
    this.attackPressed = false;
    this.heavyPressed = false;
    this.dashPressed = false;
    this.blockPressed = false;
    this.interactPressed = false;
    this.observePressed = false;
    this.weaponSkillPressed = false;
    this.swapPressed = false;
    this.skillPressed = [false, false, false];
  }

  getMouseScreen(): { x: number; y: number } {
    return { x: this.mouseX, y: this.mouseY };
  }

  sample(screenToWorld: (sx: number, sy: number) => { x: number; y: number }): RealtimeInput {
    const aim = screenToWorld(this.mouseX, this.mouseY);

    if (this.paused) {
      const empty = createEmptyInput();
      empty.aimWorldX = aim.x;
      empty.aimWorldY = aim.y;
      return empty;
    }

    let moveX = 0;
    let moveY = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveY -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveY += 1;

    if (moveX !== 0 && moveY !== 0) {
      const inv = 1 / Math.SQRT2;
      moveX *= inv;
      moveY *= inv;
    }

    const blockHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const interactHeld = this.keys.has('KeyE');

    const snapshot: RealtimeInput = {
      moveX,
      moveY,
      aimWorldX: aim.x,
      aimWorldY: aim.y,
      attackHeld: this.attackHeld,
      attackPressed: this.attackPressed,
      heavyPressed: this.heavyPressed,
      dashPressed: this.dashPressed,
      blockHeld,
      blockPressed: this.blockPressed,
      interactPressed: this.interactPressed,
      interactHeld,
      observePressed: this.observePressed,
      weaponSkillPressed: this.weaponSkillPressed,
      swapPressed: this.swapPressed,
      skillPressed: [this.skillPressed[0], this.skillPressed[1], this.skillPressed[2]],
    };

    // Consume single-frame edges
    this.attackPressed = false;
    this.heavyPressed = false;
    this.dashPressed = false;
    this.blockPressed = false;
    this.interactPressed = false;
    this.observePressed = false;
    this.weaponSkillPressed = false;
    this.swapPressed = false;
    this.skillPressed[0] = false;
    this.skillPressed[1] = false;
    this.skillPressed[2] = false;

    return snapshot;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.paused || isEditableTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code;
    if (!code) return;

    if (
      code === 'Space' ||
      code === 'Tab' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    const isFresh = !e.repeat && !this.keys.has(code);
    this.keys.add(code);

    if (!isFresh) return;

    switch (code) {
      case 'Space':
        this.dashPressed = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.blockPressed = true;
        break;
      case 'KeyE':
        this.interactPressed = true;
        break;
      case 'KeyF':
        this.observePressed = true;
        break;
      case 'KeyR':
        this.weaponSkillPressed = true;
        break;
      case 'KeyQ':
      case 'Tab':
        this.swapPressed = true;
        break;
      case 'Digit1':
        this.skillPressed[0] = true;
        break;
      case 'Digit2':
        this.skillPressed[1] = true;
        break;
      case 'Digit3':
        this.skillPressed[2] = true;
        break;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.mouseX = e.clientX - rect.left;
    this.mouseY = e.clientY - rect.top;
  };

  private readonly onCanvasMouseDown = (e: MouseEvent): void => {
    if (this.paused) return;
    const rect = this.canvas.getBoundingClientRect();
    this.mouseX = e.clientX - rect.left;
    this.mouseY = e.clientY - rect.top;

    if (e.button === 0) {
      this.attackHeld = true;
      this.attackPressed = true;
    } else if (e.button === 2) {
      e.preventDefault();
      this.heavyPressed = true;
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.attackHeld = false;
    }
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onWindowBlur = (): void => {
    this.reset();
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.reset();
    }
  };
}

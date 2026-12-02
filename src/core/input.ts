// Keyboard and mouse state for the game. One place reads the browser's events; everything else asks here.
export class Input {
  keys = new Set<string>();
  pressed = new Set<string>(); // keys that went down since the last endFrame()
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  buttons = new Set<number>();
  clicked = new Set<number>();
  locked = false;
  /** When false, mouse look is ignored (menus, the clipboard). */
  lookEnabled = true;

  constructor(private element: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code) || (e.code.startsWith('Key') && !e.metaKey && !e.ctrlKey && this.locked)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    element.addEventListener('mousedown', (e) => {
      this.buttons.add(e.button);
      this.clicked.add(e.button);
    });
    addEventListener('mouseup', (e) => this.buttons.delete(e.button));
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    element.addEventListener('wheel', (e) => {
      this.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === element;
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }

  onLockChange: ((locked: boolean) => void) | null = null;

  lock() {
    const p = this.element.requestPointerLock?.() as unknown as Promise<void> | undefined;
    if (p && p.catch) p.catch(() => {});
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  down(code: string): boolean { return this.keys.has(code); }
  hit(code: string): boolean { return this.pressed.has(code); }
  hitMouse(button: number): boolean { return this.clicked.has(button); }

  endFrame() {
    this.pressed.clear();
    this.clicked.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }
}

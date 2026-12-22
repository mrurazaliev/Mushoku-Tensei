import { setHud } from '../ui/store';

/** Keyboard, pointer-lock mouse (with an unlocked fallback for sandboxed frames) and touch. */
export class Input {
  keys = new Set<string>();
  dx = 0; dy = 0;
  jump = false; dash = false;
  /** touch: keeps running after a dash until the stick is released */
  sprint = false;
  cast = false; focusTap = false; rebuild = false;
  select = -1; wheel = 0;
  stick = { x: 0, y: 0 };
  locked = false; lockFailed = false; active = false;
  /** cursor in -1..1 when the pointer can't be captured; drives edge turning */
  edge = { x: 0, y: 0 };
  onToggleHelp?: () => void; onMute?: () => void; onQuality?: () => void;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (!this.active || e.metaKey || e.ctrlKey) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && e.code !== 'Tab') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') this.jump = true;
      if (e.code.startsWith('Shift')) this.dash = true;
      if (e.code === 'KeyQ') this.focusTap = true;
      if (e.code === 'KeyR') this.rebuild = true;
      if (e.code === 'KeyH') this.onToggleHelp?.();
      if (e.code === 'KeyM') this.onMute?.();
      if (e.code === 'KeyG') this.onQuality?.();
      const n = /^(Digit|Numpad)([1-6])$/.exec(e.code);
      if (n) this.select = +n[2] - 1;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      e.preventDefault(); window.focus();
      if (!this.locked && !this.lockFailed) { this.capture(); if (e.button === 0) return; }
      if (e.button === 0) this.cast = true;
      if (e.button === 2) this.focusTap = true;
    });
    addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (this.locked) { this.dx += Math.max(-250, Math.min(250, e.movementX)); this.dy += Math.max(-250, Math.min(250, e.movementY)); }
      else if (this.lockFailed) { this.dx += e.movementX * 1.25; this.dy += e.movementY * 1.25; this.edge.x = (e.clientX / innerWidth) * 2 - 1; this.edge.y = (e.clientY / innerHeight) * 2 - 1; }
    });
    document.addEventListener('mouseleave', () => { this.edge.x = this.edge.y = 0; });
    el.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (this.locked) this.lockFailed = false;
      setHud({ captured: this.locked || this.lockFailed });
    });
    document.addEventListener('pointerlockerror', () => this.fail());
    this.touch(el);
  }
  private fail() { this.lockFailed = true; setHud({ captured: true }); }
  capture() {
    if (!this.el.requestPointerLock) return this.fail();
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      // Chrome rejects re-locks for ~1s after Escape; only a sandbox refusal is permanent.
      p?.catch?.((e: DOMException) => { if (e.name !== 'SecurityError' || /sandbox|document/i.test(e.message)) if (!/user.*exit|exited/i.test(e.message)) this.fail(); });
    } catch { this.fail(); }
  }
  release() { if (this.locked) document.exitPointerLock(); }

  private touch(el: HTMLElement) {
    let move = -1, look = -1, ox = 0, oy = 0, lx = 0, ly = 0;
    el.addEventListener('touchstart', (e) => {
      if (!this.active) return;
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.clientX < innerWidth * 0.42 && move < 0) { move = t.identifier; ox = t.clientX; oy = t.clientY; }
        else if (look < 0) { look = t.identifier; lx = t.clientX; ly = t.clientY; }
      }
    }, { passive: false });
    el.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === move) { const x = (t.clientX - ox) / 55, y = (t.clientY - oy) / 55, l = Math.max(1, Math.hypot(x, y)); this.stick.x = x / l; this.stick.y = y / l; }
        if (t.identifier === look) { this.dx += (t.clientX - lx) * 2.4; this.dy += (t.clientY - ly) * 2.4; lx = t.clientX; ly = t.clientY; }
      }
    }, { passive: false });
    const up = (e: TouchEvent) => { for (const t of Array.from(e.changedTouches)) { if (t.identifier === move) { move = -1; this.sprint = false; this.stick.x = this.stick.y = 0; } if (t.identifier === look) look = -1; } };
    el.addEventListener('touchend', up); el.addEventListener('touchcancel', up);
  }
  endFrame() { this.dx = this.dy = this.wheel = 0; this.jump = this.dash = this.cast = this.focusTap = this.rebuild = false; this.select = -1; }
}

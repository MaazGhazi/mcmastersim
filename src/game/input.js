/** Keyboard, mouse and touch → a per-frame input snapshot. */
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.look = { dx: 0, dy: 0 };
    this.wheel = 0;
    this.dragging = false;
    this.enabled = true;
    this.touch = { active: false, x: 0, y: 0, id: null, lookId: null, lx: 0, ly: 0 };
    this.stick = { x: 0, y: 0 };
    this.sensitivity = 1;
    this.invertY = false;
    this.pointerLocked = false;

    const isTyping = (e) => {
      const t = e.target;
      return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    };
    addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      const k = keyName(e);
      if (!this.down.has(k)) this.pressed.add(k);
      this.down.add(k);
      if (this.enabled && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(k)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.down.delete(keyName(e)));
    addEventListener('blur', () => this.down.clear());

    let last = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.dragging = true;
      last = [e.clientX, e.clientY];
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      if (this.pointerLocked) {
        this.look.dx += e.movementX;
        this.look.dy += e.movementY;
        return;
      }
      if (!this.dragging || !last) return;
      this.look.dx += e.clientX - last[0];
      this.look.dy += e.clientY - last[1];
      last = [e.clientX, e.clientY];
    });
    const end = (e) => {
      if (e.pointerType === 'touch') return;
      this.dragging = false;
      last = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      this.wheel += Math.sign(e.deltaY) * Math.min(3, Math.abs(e.deltaY) / 60 + 0.5);
      e.preventDefault();
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => (this.pointerLocked = document.pointerLockElement === canvas));

    // touch: left half = joystick, right half = look
    canvas.addEventListener('touchstart', (e) => {
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * 0.45 && this.touch.id === null) {
          this.touch.id = t.identifier;
          this.touch.x = t.clientX;
          this.touch.y = t.clientY;
          this.touch.active = true;
          this.onStick?.(t.clientX, t.clientY, 0, 0, true);
        } else if (this.touch.lookId === null) {
          this.touch.lookId = t.identifier;
          this.touch.lx = t.clientX;
          this.touch.ly = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.id) {
          const dx = t.clientX - this.touch.x, dy = t.clientY - this.touch.y;
          const r = 55, l = Math.hypot(dx, dy), k = l > r ? r / l : 1;
          this.stick.x = (dx * k) / r;
          this.stick.y = (dy * k) / r;
          this.onStick?.(this.touch.x, this.touch.y, dx * k, dy * k, true);
        } else if (t.identifier === this.touch.lookId) {
          this.look.dx += (t.clientX - this.touch.lx) * 1.6;
          this.look.dy += (t.clientY - this.touch.ly) * 1.6;
          this.touch.lx = t.clientX;
          this.touch.ly = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const tend = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.id) {
          this.touch.id = null;
          this.touch.active = false;
          this.stick.x = this.stick.y = 0;
          this.onStick?.(0, 0, 0, 0, false);
        } else if (t.identifier === this.touch.lookId) this.touch.lookId = null;
      }
    };
    canvas.addEventListener('touchend', tend);
    canvas.addEventListener('touchcancel', tend);
  }

  /** Movement axis: x = strafe right, z = forward. */
  axis() {
    let x = 0, z = 0;
    if (!this.enabled) return { x, z };
    if (this.down.has('KeyW') || this.down.has('ArrowUp')) z += 1;
    if (this.down.has('KeyS') || this.down.has('ArrowDown')) z -= 1;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) x += 1;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) x -= 1;
    x += this.stick.x;
    z -= this.stick.y;
    const l = Math.hypot(x, z);
    if (l > 1) (x /= l), (z /= l);
    return { x, z };
  }

  held(k) {
    return this.enabled && this.down.has(k);
  }
  hit(k) {
    return this.pressed.has(k);
  }
  press(k) {
    this.pressed.add(k);
  }
  takeLook() {
    const s = this.sensitivity;
    const out = { dx: this.look.dx * s, dy: this.look.dy * s * (this.invertY ? -1 : 1) };
    this.look.dx = this.look.dy = 0;
    if (!this.enabled) out.dx = out.dy = 0;
    return out;
  }
  takeWheel() {
    const w = this.wheel;
    this.wheel = 0;
    return this.enabled ? w : 0;
  }
  endFrame() {
    this.pressed.clear();
  }
}

function keyName(e) {
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') return 'Shift';
  return e.code || e.key;
}

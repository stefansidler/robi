import { describe, expect, it } from 'vitest';
import { createInput, INPUT_TUNING, joystickRadius, type InputDeps } from '../../src/input';
import type { Intent, V2 } from '../../src/sim/types';

// --------------------------------------------------------------------------------------------
// A tiny DOM: just enough EventTarget / element / window / document for the input layer. Vitest
// runs in plain node here (no jsdom), and a hand-rolled target lets the tests count every
// add/remove call and replay the DOM's capture / target / bubble dispatch order.
// --------------------------------------------------------------------------------------------

type Init = Record<string, unknown>;

interface FakeEvent {
  type: string;
  target: FakeNode;
  cancelable: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
  [key: string]: unknown;
}

type Handler = (event: FakeEvent) => void;

interface Registration {
  type: string;
  handler: Handler;
  capture: boolean;
  passive: boolean | undefined;
}

class FakeNode {
  parent: FakeNode | null = null;
  registrations: Registration[] = [];
  addCalls = 0;
  removeCalls = 0;

  addEventListener(
    type: string,
    handler: Handler,
    options?: boolean | AddEventListenerOptions,
  ): void {
    this.addCalls++;
    const capture = typeof options === 'boolean' ? options : options?.capture === true;
    const passive = typeof options === 'object' ? options.passive : undefined;
    // Like the real DOM, registering the same (type, handler, capture) twice is a no-op.
    const exists = this.registrations.some(
      (r) => r.type === type && r.handler === handler && r.capture === capture,
    );
    if (!exists) this.registrations.push({ type, handler, capture, passive });
  }

  removeEventListener(
    type: string,
    handler: Handler,
    options?: boolean | EventListenerOptions,
  ): void {
    this.removeCalls++;
    const capture = typeof options === 'boolean' ? options : options?.capture === true;
    // Like the real DOM, a removal only matches when the capture flag is the same as on add.
    const index = this.registrations.findIndex(
      (r) => r.type === type && r.handler === handler && r.capture === capture,
    );
    if (index >= 0) this.registrations.splice(index, 1);
  }
}

class FakeStyle {
  private readonly values = new Map<string, { value: string; priority: string }>();

  setProperty(name: string, value: string, priority = ''): void {
    this.values.set(name, { value, priority });
  }

  getPropertyValue(name: string): string {
    return this.values.get(name)?.value ?? '';
  }

  getPropertyPriority(name: string): string {
    return this.values.get(name)?.priority ?? '';
  }

  removeProperty(name: string): string {
    const previous = this.getPropertyValue(name);
    this.values.delete(name);
    return previous;
  }
}

class FakeWindow extends FakeNode {
  innerWidth = 1024;
  innerHeight = 768;
  navigator: { getGamepads?: () => unknown } | undefined = undefined;
}

class FakeDocument extends FakeNode {
  visibilityState: 'visible' | 'hidden' = 'visible';
  defaultView: FakeWindow | null;

  constructor(win: FakeWindow) {
    super();
    this.defaultView = win;
    this.parent = win;
  }
}

class FakeElement extends FakeNode {
  readonly style = new FakeStyle();
  readonly captured = new Set<number>();
  readonly ownerDocument: FakeDocument;
  throwOnCapture = false;
  tagName = 'CANVAS';
  isContentEditable = false;

  constructor(doc: FakeDocument) {
    super();
    this.ownerDocument = doc;
    this.parent = doc;
  }

  setPointerCapture(id: number): void {
    if (this.throwOnCapture) throw new Error('NotFoundError');
    this.captured.add(id);
  }

  hasPointerCapture(id: number): boolean {
    return this.captured.has(id);
  }

  releasePointerCapture(id: number): void {
    this.captured.delete(id);
  }
}

/** Dispatches like the DOM: capture phase top-down, the target itself, then bubbling back up. */
function fire(
  target: FakeNode,
  type: string,
  init: Init = {},
  options: { bubbles?: boolean; cancelable?: boolean } = {},
): FakeEvent {
  const event: FakeEvent = {
    type,
    target,
    cancelable: options.cancelable ?? true,
    defaultPrevented: false,
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    },
    ...init,
  };
  const path: FakeNode[] = [];
  for (let node: FakeNode | null = target; node; node = node.parent) path.push(node);
  const run = (node: FakeNode, capture: boolean): void => {
    for (const r of [...node.registrations]) {
      if (r.type === type && r.capture === capture) r.handler(event);
    }
  };
  for (let i = path.length - 1; i > 0; i--) run(path[i], true);
  run(path[0], true);
  run(path[0], false);
  if (options.bubbles ?? true) for (let i = 1; i < path.length; i++) run(path[i], false);
  return event;
}

// --- gamepads ---------------------------------------------------------------------------------

interface FakePad {
  connected: boolean;
  mapping: string;
  axes: number[];
  buttons: Array<{ pressed: boolean; value: number; touched: boolean }>;
}

function makePad(init: Partial<FakePad> = {}): FakePad {
  return {
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
    ...init,
  };
}

const A = 0;
const DPAD_UP = 12;
const DPAD_DOWN = 13;
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;

function press(pad: FakePad, index: number, down = true): void {
  pad.buttons[index].pressed = down;
  pad.buttons[index].value = down ? 1 : 0;
}

// --- the rig ----------------------------------------------------------------------------------

/** Client (500, 400) is world (0, 0); 100 px per world unit; screen-down = +z like the real camera. */
const ORIGIN_X = 500;
const ORIGIN_Z = 400;
const PX_PER_UNIT = 100;

interface Pos {
  clientX: number;
  clientY: number;
}

/** Client position of a world offset from the origin. */
const at = (wx: number, wz: number): Pos => ({
  clientX: ORIGIN_X + wx * PX_PER_UNIT,
  clientY: ORIGIN_Z + wz * PX_PER_UNIT,
});

interface Who {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
}

const MOUSE: Who = { pointerId: 1, pointerType: 'mouse', isPrimary: true };
const TOUCH: Who = { pointerId: 2, pointerType: 'touch', isPrimary: true };
const TOUCH_B: Who = { pointerId: 3, pointerType: 'touch', isPrimary: false };
const PEN: Who = { pointerId: 4, pointerType: 'pen', isPrimary: true };

interface RigOptions {
  deps?: Partial<InputDeps>;
  pads?: Array<FakePad | null>;
  navigator?: FakeWindow['navigator'];
  viewport?: { width: number; height: number };
  /** Runs before createInput, to prepare the page. */
  setup?: (parts: { win: FakeWindow; doc: FakeDocument; el: FakeElement }) => void;
}

function makeRig(options: RigOptions = {}) {
  const win = new FakeWindow();
  const doc = new FakeDocument(win);
  const el = new FakeElement(doc);
  if (options.viewport) {
    win.innerWidth = options.viewport.width;
    win.innerHeight = options.viewport.height;
  }
  win.navigator = options.navigator;
  options.setup?.({ win, doc, el });

  const world = {
    robot: { x: 0, z: 0 } as V2,
    radius: 0.5,
    offsetX: 0,
    offsetZ: 0,
    ground: 'ok' as 'ok' | 'null' | 'nan',
  };
  const pads: Array<FakePad | null> = options.pads ?? [];
  const clock = { now: 1000 };
  const log: string[] = [];
  const reads = { pads: 0 };
  // A reused object, like a real view should hand out: the input layer must not hold on to it.
  const ground: V2 = { x: 0, z: 0 };

  const input = createInput({
    target: el as unknown as HTMLElement,
    screenToGround(clientX, clientY) {
      if (world.ground === 'null') return null;
      const nan = world.ground === 'nan';
      ground.x = nan ? NaN : (clientX - ORIGIN_X) / PX_PER_UNIT + world.offsetX;
      ground.z = nan ? NaN : (clientY - ORIGIN_Z) / PX_PER_UNIT + world.offsetZ;
      return ground;
    },
    robotPosition: () => world.robot,
    robotRadius: () => world.radius,
    onBeep: () => void log.push('beep'),
    onFirstGesture: () => void log.push('gesture'),
    getGamepads: () => {
      reads.pads++;
      return pads as unknown as ArrayLike<Gamepad | null>;
    },
    now: () => clock.now,
    ...options.deps,
  });

  const pointer = (type: string, who: Who, where: Pos, extra: Init, on: FakeNode): FakeEvent =>
    fire(on, type, {
      ...who,
      ...where,
      button: 0,
      buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
      ...extra,
    });

  return {
    win,
    doc,
    el,
    input,
    world,
    pads,
    clock,
    log,
    reads,
    count: (name: string): number => log.filter((entry) => entry === name).length,
    advance: (ms: number): void => {
      clock.now += ms;
    },
    /** A copy: poll() itself returns one reused object. */
    poll: (): Intent => {
      const i = input.poll();
      return { dirX: i.dirX, dirZ: i.dirZ, magnitude: i.magnitude };
    },
    down: (who: Who, where: Pos, extra: Init = {}, on: FakeNode = el) =>
      pointer('pointerdown', who, where, extra, on),
    move: (who: Who, where: Pos, extra: Init = {}, on: FakeNode = el) =>
      pointer('pointermove', who, where, extra, on),
    up: (who: Who, where: Pos = at(0, 0), extra: Init = {}, on: FakeNode = el) =>
      pointer('pointerup', who, where, extra, on),
    cancel: (who: Who, where: Pos = at(0, 0), extra: Init = {}, on: FakeNode = el) =>
      pointer('pointercancel', who, where, extra, on),
    keyDown: (code: string, extra: Init = {}, on: FakeNode = el) =>
      fire(on, 'keydown', { code, repeat: false, ...extra }),
    keyUp: (code: string, extra: Init = {}, on: FakeNode = el) =>
      fire(on, 'keyup', { code, ...extra }),
  };
}

type Rig = ReturnType<typeof makeRig>;

const IDLE: Intent = { dirX: 0, dirZ: 0, magnitude: 0 };

/** Exactly (0, 0, 0): also rules out -0, which toEqual would not tolerate but is easy to miss. */
function expectIdle(i: Intent): void {
  expect(i).toEqual(IDLE);
  expect(Object.is(i.dirX, 0) && Object.is(i.dirZ, 0) && Object.is(i.magnitude, 0)).toBe(true);
}

function expectIntent(i: Intent, dirX: number, dirZ: number, magnitude: number): void {
  expect(i.dirX).toBeCloseTo(dirX, 6);
  expect(i.dirZ).toBeCloseTo(dirZ, 6);
  expect(i.magnitude).toBeCloseTo(magnitude, 6);
}

describe('chase-camera steering', () => {
  it('keeps a held key steady during a camera turn and uses the new view on the next press', () => {
    let yaw = Math.PI / 2;
    const r = makeRig({ deps: { steeringYaw: () => yaw } });
    r.keyDown('ArrowUp');
    expectIntent(r.poll(), -1, 0, 1);
    yaw = Math.PI;
    expectIntent(r.poll(), -1, 0, 1);
    r.keyUp('ArrowUp');
    expectIdle(r.poll());
    r.keyDown('ArrowUp');
    expectIntent(r.poll(), 0, 1, 1);
  });

  it('rotates stick directions but never rotates a picked ground point a second time', () => {
    const pad = makePad({ axes: [0, -1] });
    const r = makeRig({ deps: { steeringYaw: () => Math.PI / 2 }, pads: [pad] });
    expectIntent(r.poll(), -1, 0, 1);
    r.down(TOUCH, at(3, 0));
    expectIntent(r.poll(), 1, 0, 1);
    r.input.setStyle('joystick');
    r.down(TOUCH, at(0, 0));
    r.move(TOUCH, at(0, -2));
    expectIntent(r.poll(), -1, 0, 1);
  });
});

// --------------------------------------------------------------------------------------------

describe('pointer, follow style', () => {
  it('drives toward the finger while it is held and stops when it lifts', () => {
    const r = makeRig();
    expectIdle(r.poll());

    r.down(TOUCH, at(2, 0));
    const east = r.poll();
    expect(east.dirX).toBeCloseTo(1);
    expect(east.dirZ).toBeCloseTo(0);
    expect(east.magnitude).toBeGreaterThan(0.3);
    expect(east.magnitude).toBeLessThan(1);

    r.move(TOUCH, at(0, -3)); // screen-up is -z
    expectIntent(r.poll(), 0, -1, 1);
    r.move(TOUCH, at(-3, 3)); // down-left on screen
    expectIntent(r.poll(), -Math.SQRT1_2, Math.SQRT1_2, 1);

    r.up(TOUCH);
    expectIdle(r.poll());
  });

  it('does not drive while the finger is inside the deadzone around the robot', () => {
    const r = makeRig();
    r.down(TOUCH, at(2, 0));
    r.move(TOUCH, at(0.3, 0.2));
    expectIdle(r.poll());
  });

  it('uses the robot radius it is given for the deadzone, and falls back to a default', () => {
    const r = makeRig();
    r.down(TOUCH, at(2, 0));
    r.move(TOUCH, at(0.45, 0));
    expect(r.poll().magnitude).toBeGreaterThan(0);
    r.world.radius = 0.62; // the mower is bigger, and so is its deadzone
    expectIdle(r.poll());
    r.world.radius = NaN;
    expect(r.poll().magnitude).toBeGreaterThan(0);

    const withoutRadius = makeRig({ deps: { robotRadius: undefined } });
    withoutRadius.down(TOUCH, at(2, 0));
    withoutRadius.move(TOUCH, at(0.45, 0));
    expect(withoutRadius.poll().magnitude).toBeGreaterThan(0);
  });

  it('recomputes the ground target from the stored client position on every poll', () => {
    const r = makeRig();
    r.down(TOUCH, at(2, 0));
    expect(r.poll().dirZ).toBeCloseTo(0);

    // The camera pans while the finger stands still: the same pixel now points elsewhere.
    r.world.offsetZ = -3;
    const panned = r.poll();
    expect(panned.dirX).toBeGreaterThan(0.4);
    expect(panned.dirZ).toBeLessThan(-0.4);

    // The robot arrives at the finger and stops, without a single pointer event.
    r.world.robot = { x: 2, z: -3 };
    expectIdle(r.poll());
    r.world.robot = { x: 2, z: 0 };
    expect(r.poll().dirZ).toBeLessThan(-0.9);
  });

  it('keeps following when move and up events bypass the element (no pointer capture available)', () => {
    const r = makeRig();
    r.down(TOUCH, at(2, 0));
    r.move(TOUCH, at(0, 3), {}, r.doc);
    expectIntent(r.poll(), 0, 1, 1);
    r.up(TOUCH, at(0, 3), {}, r.doc);
    expectIdle(r.poll());
  });

  it('stops instead of driving towards NaN when the ground under the finger is unknown', () => {
    const r = makeRig();
    r.down(TOUCH, at(2, 0));
    r.world.ground = 'null';
    expectIdle(r.poll());
    r.world.ground = 'nan';
    expectIdle(r.poll());
    r.world.ground = 'ok';
    expect(r.poll().magnitude).toBeGreaterThan(0);

    const noGround = makeRig();
    noGround.world.ground = 'null';
    noGround.down(TOUCH, at(0, 0)); // cannot even tell whether this pokes the robot
    expect(noGround.count('beep')).toBe(0);
    expectIdle(noGround.poll());
    noGround.world.ground = 'ok';
    noGround.move(TOUCH, at(2, 0));
    expect(noGround.poll().magnitude).toBeGreaterThan(0);
  });

  it('requests pointer capture, releases it again, and survives a pointer that cannot be captured', () => {
    const r = makeRig();
    r.down(TOUCH, at(2, 0));
    expect(r.el.captured.has(TOUCH.pointerId)).toBe(true);
    r.up(TOUCH);
    expect(r.el.captured.size).toBe(0);

    const uncapturable = makeRig();
    uncapturable.el.throwOnCapture = true;
    expect(() => uncapturable.down(TOUCH, at(2, 0))).not.toThrow();
    expect(uncapturable.poll().magnitude).toBeGreaterThan(0);
  });

  describe('poking the robot', () => {
    it('beeps when a pointerdown lands on the robot and does not drive until the finger leaves it', () => {
      const r = makeRig();
      r.down(TOUCH, at(0.2, 0));
      expect(r.count('beep')).toBe(1);
      expectIdle(r.poll());

      r.move(TOUCH, at(2, 0));
      const east = r.poll();
      expect(east.dirX).toBeCloseTo(1);
      expect(east.magnitude).toBeGreaterThan(0);
      expect(r.count('beep')).toBe(1);

      // Coming back is just steering to a point next to the robot, not another poke.
      r.move(TOUCH, at(0.2, 0));
      expectIdle(r.poll());
      expect(r.count('beep')).toBe(1);
    });

    it('does not drive from the edge of the robot either: the poke zone is wider than the deadzone', () => {
      const r = makeRig();
      r.down(TOUCH, at(0.5, 0)); // outside the 0.4 deadzone, inside the 0.55 poke zone
      expect(r.count('beep')).toBe(1);
      expectIdle(r.poll());
    });

    it('does not beep for a press next to the robot', () => {
      const r = makeRig();
      r.down(TOUCH, at(1.2, 0));
      expect(r.count('beep')).toBe(0);
      expect(r.poll().magnitude).toBeGreaterThan(0);
    });

    it('rate limits the beep', () => {
      const r = makeRig();
      r.down(TOUCH, at(0, 0));
      r.up(TOUCH);
      r.advance(INPUT_TUNING.beepCooldownMs / 2);
      r.down(TOUCH, at(0, 0));
      expect(r.count('beep')).toBe(1);
      r.up(TOUCH);
      r.advance(INPUT_TUNING.beepCooldownMs * 2);
      r.down(TOUCH, at(0, 0));
      expect(r.count('beep')).toBe(2);
    });

    it('does not poke while the input is disabled', () => {
      const r = makeRig();
      r.input.setEnabled(false);
      r.down(TOUCH, at(0, 0));
      expect(r.count('beep')).toBe(0);
    });
  });

  describe('which pointer counts', () => {
    it('only follows the first (primary) touch: extra fingers can neither steer nor stop it', () => {
      const r = makeRig();
      r.down(TOUCH, at(2, 0));
      r.down(TOUCH_B, at(-2, 0));
      expect(r.poll().dirX).toBeCloseTo(1);
      r.move(TOUCH_B, at(-3, 0));
      expect(r.poll().dirX).toBeCloseTo(1);
      r.up(TOUCH_B);
      r.cancel(TOUCH_B);
      expect(r.poll().dirX).toBeCloseTo(1);
      expect(r.el.captured.has(TOUCH_B.pointerId)).toBe(false);

      r.up(TOUCH);
      expectIdle(r.poll());
    });

    it('ignores a pen or mouse that appears while a finger is steering', () => {
      const r = makeRig();
      r.down(TOUCH, at(2, 0));
      r.down(PEN, at(-2, 0));
      r.down(MOUSE, at(0, 2));
      expect(r.poll().dirX).toBeCloseTo(1);
    });

    it('lets only the primary mouse button steer', () => {
      const r = makeRig();
      r.down(MOUSE, at(2, 0), { button: 2, buttons: 2 });
      expectIdle(r.poll());
      r.down(MOUSE, at(2, 0), { button: 1, buttons: 4 });
      expectIdle(r.poll());
      r.down(MOUSE, at(2, 0));
      expect(r.poll().magnitude).toBeGreaterThan(0);
    });

    it('lets a new pointer of the same kind replace one whose pointerup was never seen', () => {
      const r = makeRig();
      r.down(TOUCH, at(2, 0));
      r.down({ ...TOUCH, pointerId: 9 }, at(-2, 0));
      expect(r.poll().dirX).toBeCloseTo(-1);
      r.move(TOUCH, at(3, 0)); // the old one is dead
      expect(r.poll().dirX).toBeCloseTo(-1);
      expect(r.el.captured.has(TOUCH.pointerId)).toBe(false);
    });

    it('stops a mouse drag when the button was let go outside the page and only a move arrives', () => {
      const r = makeRig();
      r.down(MOUSE, at(2, 0));
      r.move(MOUSE, at(3, 0), { buttons: 1 });
      expectIntent(r.poll(), 1, 0, 1);
      r.move(MOUSE, at(3, 0), { buttons: 3 }); // another button joined in: still dragging
      expect(r.poll().magnitude).toBeGreaterThan(0);
      r.move(MOUSE, at(3, 0), { buttons: 0 });
      expectIdle(r.poll());
    });

    it('ignores pointerdowns that land on other elements, such as a HUD button', () => {
      const r = makeRig();
      const hud = new FakeElement(r.doc);
      r.down(MOUSE, at(2, 0), {}, hud);
      expectIdle(r.poll());
    });
  });

  describe('letting go', () => {
    it.each<[string, (r: Rig) => void]>([
      ['pointerup', (r) => void r.up(TOUCH)],
      ['pointercancel', (r) => void r.cancel(TOUCH)],
      ['lostpointercapture', (r) => void fire(r.el, 'lostpointercapture', { ...TOUCH })],
      ['window blur', (r) => void fire(r.win, 'blur')],
      [
        'the page being hidden',
        (r) => {
          r.doc.visibilityState = 'hidden';
          fire(r.doc, 'visibilitychange');
        },
      ],
    ])('stops the robot at once on %s', (_name, letGo) => {
      const r = makeRig();
      r.down(TOUCH, at(3, 0));
      expectIntent(r.poll(), 1, 0, 1);
      letGo(r);
      expectIdle(r.poll());
      r.move(TOUCH, at(3, 0)); // a stray move from the dead pointer changes nothing
      expectIdle(r.poll());
    });

    it('keeps steering when the page becomes visible again or another pointer ends', () => {
      const r = makeRig();
      r.down(TOUCH, at(3, 0));
      fire(r.doc, 'visibilitychange');
      r.up(PEN);
      r.cancel(MOUSE);
      expectIntent(r.poll(), 1, 0, 1);
    });
  });

  describe('enabling and disabling', () => {
    it('ignores pointers while disabled and steers again once enabled', () => {
      const r = makeRig();
      r.input.setEnabled(false);
      r.down(TOUCH, at(2, 0));
      expectIdle(r.poll());
      expect(r.el.captured.size).toBe(0);
      r.input.setEnabled(true);
      expectIdle(r.poll());
      r.down(TOUCH, at(2, 0));
      expect(r.poll().magnitude).toBeGreaterThan(0);
    });

    it('releases a drag at once when disabled, and a finger that stayed down does not resume it', () => {
      const r = makeRig();
      r.down(TOUCH, at(2, 0));
      r.input.setEnabled(false);
      expectIdle(r.poll());
      expect(r.el.captured.size).toBe(0);
      r.input.setEnabled(true);
      r.move(TOUCH, at(3, 0));
      expectIdle(r.poll());
    });
  });
});

describe('pointer, joystick style', () => {
  const stick = (options?: RigOptions): Rig => {
    const r = makeRig(options);
    r.input.setStyle('joystick');
    return r;
  };
  const at300 = { clientX: 300, clientY: 300 };

  it('anchors the stick where the finger lands and steers by the drag, screen-relative', () => {
    const r = stick();
    r.down(TOUCH, at300);
    expectIdle(r.poll());
    expect(r.input.joystick).toMatchObject({
      active: true,
      anchorX: 300,
      anchorY: 300,
      knobX: 300,
      knobY: 300,
    });

    r.move(TOUCH, { clientX: 300, clientY: 340 }); // dragging down the screen is +z
    const down = r.poll();
    expect(down.dirX).toBeCloseTo(0);
    expect(down.dirZ).toBeCloseTo(1);
    expect(down.magnitude).toBeGreaterThan(0.1);
    expect(down.magnitude).toBeLessThan(1);
    expect(r.input.joystick).toMatchObject({ knobX: 300, knobY: 340 });

    r.move(TOUCH, { clientX: 260, clientY: 300 });
    expect(r.poll().dirX).toBeCloseTo(-1);
    r.move(TOUCH, { clientX: 300, clientY: 260 });
    expect(r.poll().dirZ).toBeCloseTo(-1);

    r.up(TOUCH);
    expectIdle(r.poll());
    expect(r.input.joystick.active).toBe(false);
  });

  it('clamps the knob to the radius and reaches full speed there', () => {
    const r = stick();
    r.down(TOUCH, at300);
    r.move(TOUCH, { clientX: 800, clientY: 300 });
    expectIntent(r.poll(), 1, 0, 1);
    const radius = joystickRadius(1024, 768);
    expect(r.input.joystick.radius).toBeCloseTo(radius);
    expect(r.input.joystick.knobX).toBeCloseTo(300 + radius);
    expect(r.input.joystick.knobY).toBeCloseTo(300);
  });

  it('is a stable view object that the UI can keep a reference to', () => {
    const r = stick();
    const view = r.input.joystick;
    r.down(TOUCH, at300);
    r.poll();
    expect(r.input.joystick).toBe(view);
    expect(view.active).toBe(true);
  });

  it('scales the radius with the viewport', () => {
    const phone = stick({ viewport: { width: 400, height: 300 } });
    const tablet = stick({ viewport: { width: 1600, height: 1200 } });
    for (const r of [phone, tablet]) {
      r.down(TOUCH, at300);
      r.poll();
    }
    expect(phone.input.joystick.radius).toBeLessThan(tablet.input.joystick.radius);
  });

  it('needs neither the ground projection nor the robot, and never pokes', () => {
    const r = stick();
    r.world.ground = 'null';
    r.down(TOUCH, at(0, 0)); // right where the robot is on screen
    r.move(TOUCH, { clientX: ORIGIN_X + 60, clientY: ORIGIN_Z });
    expect(r.count('beep')).toBe(0);
    expect(r.poll().dirX).toBeCloseTo(1);
  });

  it('lets go of the touch when the style changes, so a drag never switches meaning half way', () => {
    const r = stick();
    r.down(TOUCH, at300);
    r.move(TOUCH, { clientX: 360, clientY: 300 });
    expect(r.poll().magnitude).toBeGreaterThan(0);
    r.input.setStyle('follow');
    expect(r.input.joystick.active).toBe(false);
    expectIdle(r.poll());
    r.move(TOUCH, at(2, 0));
    expectIdle(r.poll());
    r.input.setStyle('follow'); // same style again: nothing to do
    r.down(TOUCH, at(2, 0));
    expect(r.poll().magnitude).toBeGreaterThan(0);
  });
});

describe('keyboard', () => {
  it.each<[string, number, number]>([
    ['ArrowUp', 0, -1],
    ['KeyW', 0, -1],
    ['ArrowDown', 0, 1],
    ['KeyS', 0, 1],
    ['ArrowLeft', -1, 0],
    ['KeyA', -1, 0],
    ['ArrowRight', 1, 0],
    ['KeyD', 1, 0],
  ])('%s steers screen-relative at full speed and stops on release', (code, dirX, dirZ) => {
    const r = makeRig();
    r.keyDown(code);
    expectIntent(r.poll(), dirX, dirZ, 1);
    r.keyUp(code);
    expectIdle(r.poll());
  });

  it('normalises diagonals', () => {
    const r = makeRig();
    r.keyDown('ArrowUp');
    r.keyDown('ArrowRight');
    expectIntent(r.poll(), Math.SQRT1_2, -Math.SQRT1_2, 1);
    r.keyDown('KeyS'); // down cancels up: only right is left
    expectIntent(r.poll(), 1, 0, 1);
  });

  it('lets opposite keys cancel, and the remaining key takes over when one is released', () => {
    const r = makeRig();
    r.keyDown('ArrowLeft');
    r.keyDown('ArrowRight');
    expectIdle(r.poll());
    r.keyUp('ArrowRight');
    expectIntent(r.poll(), -1, 0, 1);
    r.keyDown('KeyD'); // WASD cancels an arrow just the same
    expectIdle(r.poll());
  });

  it('merges arrows and WASD instead of adding them up', () => {
    const r = makeRig();
    r.keyDown('ArrowLeft');
    r.keyDown('KeyA');
    expectIntent(r.poll(), -1, 0, 1);
    r.keyUp('ArrowLeft');
    expectIntent(r.poll(), -1, 0, 1);
    r.keyUp('KeyA');
    expectIdle(r.poll());
    r.keyDown('ArrowUp');
    r.keyDown('KeyD');
    expectIntent(r.poll(), Math.SQRT1_2, -Math.SQRT1_2, 1);
  });

  it('keeps steering through auto-repeat keydowns', () => {
    const r = makeRig();
    r.keyDown('ArrowDown');
    r.keyDown('ArrowDown', { repeat: true });
    r.keyDown('ArrowDown', { repeat: true });
    expectIntent(r.poll(), 0, 1, 1);
    r.keyUp('ArrowDown');
    expectIdle(r.poll());
  });

  describe('beep', () => {
    it('beeps once per press of Space, Enter or NumpadEnter, and does not steer', () => {
      const r = makeRig();
      for (const code of ['Space', 'Enter', 'NumpadEnter']) {
        r.keyDown(code);
        expectIdle(r.poll());
        r.keyUp(code);
        r.advance(INPUT_TUNING.beepCooldownMs * 2);
      }
      expect(r.count('beep')).toBe(3);
    });

    it('ignores auto-repeat while a beep key is held', () => {
      const r = makeRig();
      r.keyDown('Space');
      for (let i = 0; i < 5; i++) {
        r.advance(INPUT_TUNING.beepCooldownMs * 2);
        r.keyDown('Space', { repeat: true });
      }
      expect(r.count('beep')).toBe(1);
    });

    it('rate limits quick successive presses', () => {
      const r = makeRig();
      r.keyDown('Space');
      r.keyUp('Space');
      r.advance(INPUT_TUNING.beepCooldownMs / 2);
      r.keyDown('Enter');
      expect(r.count('beep')).toBe(1);
      r.advance(INPUT_TUNING.beepCooldownMs);
      r.keyDown('Enter', { repeat: false });
      expect(r.count('beep')).toBe(2);
    });
  });

  describe('no stuck keys', () => {
    it('forgets held keys on window blur', () => {
      const r = makeRig();
      r.keyDown('ArrowUp');
      r.keyDown('KeyD');
      fire(r.win, 'blur');
      expectIdle(r.poll());
      r.keyUp('ArrowUp'); // the keyup that arrives later changes nothing
      expectIdle(r.poll());
      r.keyDown('ArrowUp');
      expectIntent(r.poll(), 0, -1, 1);
    });

    it('forgets held keys when the page is hidden, but not when it becomes visible', () => {
      const r = makeRig();
      r.keyDown('ArrowLeft');
      fire(r.doc, 'visibilitychange');
      expectIntent(r.poll(), -1, 0, 1);
      r.doc.visibilityState = 'hidden';
      fire(r.doc, 'visibilitychange');
      expectIdle(r.poll());
    });

    it('a keyup always releases, whatever modifiers are down by then', () => {
      const r = makeRig();
      r.keyDown('ArrowUp');
      r.keyUp('ArrowUp', { ctrlKey: true, shiftKey: true });
      expectIdle(r.poll());
    });

    it('lets go of everything when Meta goes down, because macOS then swallows the keyups', () => {
      const r = makeRig();
      r.keyDown('ArrowUp');
      r.keyDown('MetaLeft', { metaKey: true });
      expectIdle(r.poll());
    });
  });

  describe('browser defaults', () => {
    it('swallows arrows, Space and Enter while enabled, so the page cannot scroll or "click" a focused button', () => {
      const r = makeRig();
      for (const code of [
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Space',
        'Enter',
        'NumpadEnter',
      ]) {
        expect(r.keyDown(code).defaultPrevented, code).toBe(true);
        expect(r.keyDown(code, { repeat: true }).defaultPrevented, `${code} repeat`).toBe(true);
      }
    });

    it('leaves every other key alone (WASD, Tab, Escape, shortcuts)', () => {
      const r = makeRig();
      for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Tab', 'Escape', 'KeyF', 'F5']) {
        expect(r.keyDown(code).defaultPrevented, code).toBe(false);
      }
    });

    it('swallows the keyup of a swallowed key too (Firefox clicks a focused button on keyup)', () => {
      const r = makeRig();
      r.keyDown('Space');
      expect(r.keyUp('Space').defaultPrevented).toBe(true);
      expect(r.keyUp('KeyW').defaultPrevented).toBe(false);
    });

    it('ignores browser shortcuts: ctrl, alt or meta held means the key is not ours', () => {
      const r = makeRig();
      for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) {
        const e = r.keyDown('ArrowLeft', { [modifier]: true });
        expect(e.defaultPrevented, modifier).toBe(false);
        expectIdle(r.poll());
        r.keyDown('Space', { [modifier]: true });
      }
      expect(r.count('beep')).toBe(0);
      r.keyDown('ArrowLeft', { shiftKey: true }); // shift is not a shortcut modifier
      expectIntent(r.poll(), -1, 0, 1);
    });

    it('stays out of the way while the user types in a form field', () => {
      const r = makeRig();
      for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
        const field = new FakeElement(r.doc);
        field.tagName = tagName;
        expect(r.keyDown('ArrowLeft', {}, field).defaultPrevented, tagName).toBe(false);
        expect(r.keyDown('Space', {}, field).defaultPrevented, tagName).toBe(false);
      }
      const editable = new FakeElement(r.doc);
      editable.tagName = 'DIV';
      editable.isContentEditable = true;
      expect(r.keyDown('Enter', {}, editable).defaultPrevented).toBe(false);
      expectIdle(r.poll());
      expect(r.count('beep')).toBe(0);
    });
  });

  describe('enabling and disabling', () => {
    it('releases held keys when disabled, stops swallowing keys and stays silent', () => {
      const r = makeRig();
      r.keyDown('ArrowUp');
      r.input.setEnabled(false);
      expectIdle(r.poll());

      expect(r.keyDown('ArrowDown').defaultPrevented).toBe(false);
      expect(r.keyDown('Space').defaultPrevented).toBe(false);
      expect(r.keyDown('Enter').defaultPrevented).toBe(false);
      expectIdle(r.poll());
      expect(r.count('beep')).toBe(0);
      expect(r.keyUp('Space').defaultPrevented).toBe(false);
    });

    it('forgets keys held across the pause, but a key that is pressed (or repeats) steers again', () => {
      const r = makeRig();
      r.keyDown('ArrowUp');
      r.input.setEnabled(false);
      r.input.setEnabled(true);
      expectIdle(r.poll());
      r.keyDown('ArrowUp', { repeat: true });
      expectIntent(r.poll(), 0, -1, 1);
    });

    it('does not carry a swallowed key over a pause', () => {
      const r = makeRig();
      r.keyDown('Space');
      r.input.setEnabled(false);
      r.input.setEnabled(true);
      expect(r.keyUp('Space').defaultPrevented).toBe(false);
    });
  });
});

describe('gamepad', () => {
  const padRig = (pad: FakePad | null = makePad()): { r: Rig; pad: FakePad } => {
    const real = pad ?? makePad();
    const r = makeRig({ pads: [real] });
    return { r, pad: real };
  };

  it('is idle without pads', () => {
    expectIdle(makeRig().poll());
    expectIdle(makeRig({ pads: [null, null] }).poll());
  });

  it('steers with the left stick: radial deadzone, magnitude rescaled to start at 0', () => {
    const { r, pad } = padRig();
    pad.axes = [0.15, 0.1]; // inside the radial deadzone although neither axis is tiny
    expectIdle(r.poll());
    pad.axes = [0.6, 0];
    expectIntent(r.poll(), 1, 0, 0.5);
    pad.axes = [0, -1]; // stick up is screen-up is -z
    expectIntent(r.poll(), 0, -1, 1);
    pad.axes = [-1, 1];
    expectIntent(r.poll(), -Math.SQRT1_2, Math.SQRT1_2, 1);
    pad.axes = [Number.NaN, 0.9]; // a broken axis counts as centred
    expect(r.poll().dirX).toBeCloseTo(0);
  });

  it('steers with the d-pad, which wins over the stick and normalises diagonals', () => {
    const { r, pad } = padRig();
    press(pad, DPAD_UP);
    expectIntent(r.poll(), 0, -1, 1);
    press(pad, DPAD_RIGHT);
    expectIntent(r.poll(), Math.SQRT1_2, -Math.SQRT1_2, 1);
    press(pad, DPAD_UP, false);
    pad.axes = [-1, 0];
    expectIntent(r.poll(), 1, 0, 1);
    press(pad, DPAD_RIGHT, false);
    press(pad, DPAD_LEFT);
    press(pad, DPAD_DOWN);
    expectIntent(r.poll(), -Math.SQRT1_2, Math.SQRT1_2, 1);
    press(pad, DPAD_LEFT, false);
    press(pad, DPAD_DOWN, false);
    pad.axes = [0, 0];
    expectIdle(r.poll());
  });

  it('beeps once per press of A, on the rising edge only', () => {
    const { r, pad } = padRig();
    press(pad, A);
    expectIdle(r.poll()); // A does not steer
    r.poll();
    r.poll();
    expect(r.count('beep')).toBe(1);
    press(pad, A, false);
    r.poll();
    r.advance(INPUT_TUNING.beepCooldownMs * 2);
    press(pad, A);
    r.poll();
    expect(r.count('beep')).toBe(2);
  });

  it('ignores disconnected, missing and non-standard pads', () => {
    const { r, pad } = padRig(makePad({ axes: [1, 0] }));
    press(pad, A);
    expect(r.poll().magnitude).toBeGreaterThan(0);
    r.advance(INPUT_TUNING.beepCooldownMs * 2);

    const beepsBefore = r.count('beep');
    pad.connected = false;
    press(pad, A, false);
    press(pad, A);
    expectIdle(r.poll());
    pad.connected = true;
    pad.mapping = '';
    press(pad, A, false);
    press(pad, A);
    expectIdle(r.poll());
    expect(r.count('beep')).toBe(beepsBefore);

    r.pads.length = 0;
    r.pads.push(null);
    expectIdle(r.poll());
  });

  it('lets the pad that is pushed hardest steer when several are connected', () => {
    const r = makeRig({
      pads: [makePad({ axes: [0.5, 0] }), null, makePad({ axes: [-1, 0] })],
    });
    expectIntent(r.poll(), -1, 0, 1);
  });

  it('does not beep for a button that was already down when the game started', () => {
    const pad = makePad();
    press(pad, A);
    const r = makeRig({ pads: [pad] });
    r.poll();
    r.poll();
    expect(r.count('beep')).toBe(0);
    expect(r.count('gesture')).toBe(0);
    press(pad, A, false);
    r.poll();
    press(pad, A);
    r.poll();
    expect(r.count('beep')).toBe(1);
  });

  it('is not read while disabled, and a button pressed in the meantime does not beep on return', () => {
    const { r, pad } = padRig();
    r.poll();
    r.input.setEnabled(false);
    const reads = r.reads.pads;
    press(pad, A);
    expectIdle(r.poll());
    expect(r.reads.pads).toBe(reads);
    expect(r.count('beep')).toBe(0);
    r.input.setEnabled(true);
    r.poll();
    expect(r.count('beep')).toBe(0);
  });

  it('survives a Gamepad API that throws, and does not ask again every frame', () => {
    let calls = 0;
    const r = makeRig({
      deps: {
        getGamepads: () => {
          calls++;
          throw new Error('SecurityError');
        },
      },
    });
    for (let i = 0; i < 20; i++) expectIdle(r.poll());
    expect(calls).toBe(1);
    r.advance(INPUT_TUNING.gamepad.retryAfterErrorMs + 1);
    expectIdle(r.poll());
    expect(calls).toBe(2);
  });

  it('works without any Gamepad API, and finds navigator.getGamepads when none is injected', () => {
    for (const navigator of [undefined, {}]) {
      const r = makeRig({ deps: { getGamepads: undefined }, navigator });
      expect(() => r.poll()).not.toThrow();
      expectIdle(r.poll());
    }

    const pad = makePad({ axes: [0, 1] });
    const r = makeRig({
      deps: { getGamepads: undefined },
      navigator: { getGamepads: () => [pad] },
    });
    expectIntent(r.poll(), 0, 1, 1);
  });
});

describe('arbitration between devices', () => {
  it('is exactly idle when no device is active', () => {
    const r = makeRig();
    expectIdle(r.poll());
    r.keyDown('ArrowUp');
    r.keyUp('ArrowUp');
    expectIdle(r.poll());
  });

  it('lets the most recently active device steer, and hands back when it stops', () => {
    const r = makeRig();
    r.down(TOUCH, at(2, 0));
    expect(r.poll().dirX).toBeCloseTo(1);
    r.keyDown('ArrowLeft');
    expectIntent(r.poll(), -1, 0, 1);
    r.keyUp('ArrowLeft');
    expect(r.poll().dirX).toBeCloseTo(1); // the finger is still down
    r.up(TOUCH);
    expectIdle(r.poll());
  });

  it('works the other way round: a finger put down after a held key takes over', () => {
    const r = makeRig();
    r.keyDown('ArrowDown');
    expectIntent(r.poll(), 0, 1, 1);
    r.down(TOUCH, at(2, 0));
    expect(r.poll().dirX).toBeCloseTo(1);
    r.up(TOUCH);
    expectIntent(r.poll(), 0, 1, 1);
    r.keyUp('ArrowDown');
    expectIdle(r.poll());
  });

  it('lets a pad stick take over from a key, and the key come back after the stick is released', () => {
    const pad = makePad();
    const r = makeRig({ pads: [pad] });
    r.keyDown('ArrowUp');
    expectIntent(r.poll(), 0, -1, 1);
    pad.axes = [1, 0];
    expectIntent(r.poll(), 1, 0, 1);
    pad.axes = [0, 0];
    expectIntent(r.poll(), 0, -1, 1);
  });

  it('does not let a finger resting on the robot steal the wheel from the keyboard', () => {
    const r = makeRig();
    r.keyDown('ArrowRight');
    expectIntent(r.poll(), 1, 0, 1);
    r.down(TOUCH, at(0.1, 0)); // a poke: beeps, but gives no steering input
    expect(r.count('beep')).toBe(1);
    expectIntent(r.poll(), 1, 0, 1);
  });

  it('forgets every device on blur', () => {
    const pad = makePad();
    const r = makeRig({ pads: [pad] });
    r.keyDown('ArrowRight');
    r.down(TOUCH, at(0, 2));
    r.poll();
    fire(r.win, 'blur');
    pad.axes = [0, 0];
    expectIdle(r.poll());
  });
});

describe('first gesture', () => {
  it('fires once, however many gestures follow', () => {
    const r = makeRig();
    r.down(MOUSE, at(2, 0));
    r.keyDown('ArrowUp');
    r.down(MOUSE, at(2, 0));
    r.up(TOUCH);
    expect(r.count('gesture')).toBe(1);
  });

  it('fires on a mouse pointerdown, even on a HUD element and even while disabled', () => {
    const r = makeRig();
    r.input.setEnabled(false);
    const hudButton = new FakeElement(r.doc);
    r.down(MOUSE, at(2, 0), {}, hudButton);
    expect(r.count('gesture')).toBe(1);
  });

  it('waits for the finger to lift on touch and pen: a touch pointerdown does not unlock audio', () => {
    for (const who of [TOUCH, PEN]) {
      const r = makeRig();
      r.down(who, at(2, 0));
      r.move(who, at(3, 0));
      expect(r.count('gesture')).toBe(0);
      r.up(who);
      expect(r.count('gesture')).toBe(1);
    }
    const cancelled = makeRig();
    cancelled.down(TOUCH, at(2, 0));
    cancelled.cancel(TOUCH);
    expect(cancelled.count('gesture')).toBe(0);
  });

  it('fires on a keydown, but not for Escape or for browser shortcuts', () => {
    const r = makeRig();
    r.keyDown('Escape');
    r.keyDown('KeyA', { ctrlKey: true });
    r.keyDown('KeyA', { metaKey: true });
    r.keyDown('KeyA', { altKey: true });
    expect(r.count('gesture')).toBe(0);
    r.keyDown('Tab');
    expect(r.count('gesture')).toBe(1);

    const disabled = makeRig();
    disabled.input.setEnabled(false);
    disabled.keyDown('Space');
    expect(disabled.count('gesture')).toBe(1);
  });

  it('fires on a gamepad button press, but not on stick movement', () => {
    const pad = makePad();
    const r = makeRig({ pads: [pad] });
    pad.axes = [1, 1];
    r.poll();
    expect(r.count('gesture')).toBe(0);
    press(pad, 3);
    r.poll();
    r.poll();
    expect(r.count('gesture')).toBe(1);
  });

  it('is reported before the beep it comes with, so audio can unlock in time', () => {
    const space = makeRig();
    space.keyDown('Space');
    expect(space.log).toEqual(['gesture', 'beep']);

    const poke = makeRig();
    poke.down(MOUSE, at(0, 0));
    expect(poke.log).toEqual(['gesture', 'beep']);
  });
});

describe('page hygiene on the game element', () => {
  const styleOf = (r: Rig, property: string): string => r.el.style.getPropertyValue(property);

  it('locks down touch gestures, text selection and long-press callouts', () => {
    const r = makeRig();
    expect(styleOf(r, 'touch-action')).toBe('none');
    expect(styleOf(r, 'user-select')).toBe('none');
    expect(styleOf(r, '-webkit-user-select')).toBe('none');
    expect(styleOf(r, '-webkit-touch-callout')).toBe('none');
  });

  it('blocks the context menu, dragging, selecting and pinch gestures', () => {
    const r = makeRig();
    for (const type of ['contextmenu', 'dragstart', 'selectstart']) {
      expect(fire(r.el, type).defaultPrevented, type).toBe(true);
    }
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      expect(fire(r.doc, type).defaultPrevented, type).toBe(true);
    }
  });

  it('registers its touch listeners as non-passive, or preventDefault would be ignored on iOS', () => {
    const r = makeRig();
    for (const type of ['touchstart', 'touchmove', 'touchend']) {
      const registered = r.el.registrations.filter((registration) => registration.type === type);
      expect(registered.length, type).toBeGreaterThan(0);
      for (const registration of registered) expect(registration.passive, type).toBe(false);
    }
    for (const type of ['gesturestart', 'gesturechange']) {
      const registered = r.doc.registrations.filter((registration) => registration.type === type);
      for (const registration of registered) expect(registration.passive, type).toBe(false);
    }
  });

  it('stops scrolling and rubber-banding by cancelling touchmove, and pinching by cancelling a second finger', () => {
    const r = makeRig();
    expect(fire(r.el, 'touchmove', { touches: [{}] }).defaultPrevented).toBe(true);
    expect(fire(r.el, 'touchmove', {}, { cancelable: false }).defaultPrevented).toBe(false);
    expect(fire(r.el, 'touchstart', { touches: [{}] }).defaultPrevented).toBe(false);
    expect(fire(r.el, 'touchstart', { touches: [{}, {}] }).defaultPrevented).toBe(true);
  });

  it('cancels the second tap of a double tap, but not taps that are further apart', () => {
    const r = makeRig();
    expect(fire(r.el, 'touchend').defaultPrevented).toBe(false);
    r.advance(INPUT_TUNING.touch.doubleTapGuardMs / 2);
    expect(fire(r.el, 'touchend').defaultPrevented).toBe(true);
    r.advance(INPUT_TUNING.touch.doubleTapGuardMs * 2);
    expect(fire(r.el, 'touchend').defaultPrevented).toBe(false);
  });
});

describe('dispose', () => {
  const nodesOf = (r: Rig): FakeNode[] => [r.win, r.doc, r.el];
  const live = (r: Rig): number => nodesOf(r).reduce((n, node) => n + node.registrations.length, 0);
  const adds = (r: Rig): number => nodesOf(r).reduce((n, node) => n + node.addCalls, 0);
  const removes = (r: Rig): number => nodesOf(r).reduce((n, node) => n + node.removeCalls, 0);

  it('removes every listener it added, with the same options it added them with', () => {
    const r = makeRig();
    expect(live(r)).toBeGreaterThan(0);
    r.down(TOUCH, at(2, 0)); // a drag in progress holds pointer capture too
    r.keyDown('ArrowUp');
    r.input.dispose();
    expect(live(r)).toBe(0);
    expect(removes(r)).toBe(adds(r));
    expect(r.el.captured.size).toBe(0);
  });

  it('restores the inline styles the element had before', () => {
    const r = makeRig({
      setup: ({ el }) => {
        el.style.setProperty('touch-action', 'pan-y', 'important');
        el.style.setProperty('cursor', 'pointer');
      },
    });
    expect(r.el.style.getPropertyValue('touch-action')).toBe('none');
    r.input.dispose();
    expect(r.el.style.getPropertyValue('touch-action')).toBe('pan-y');
    expect(r.el.style.getPropertyPriority('touch-action')).toBe('important');
    expect(r.el.style.getPropertyValue('cursor')).toBe('pointer');
    for (const property of ['user-select', '-webkit-user-select', '-webkit-touch-callout']) {
      expect(r.el.style.getPropertyValue(property), property).toBe('');
    }
  });

  it('stops reacting to everything, and the joystick view goes inactive', () => {
    const pad = makePad();
    const r = makeRig({ pads: [pad] });
    r.input.setStyle('joystick');
    r.down(TOUCH, { clientX: 300, clientY: 300 });
    r.poll();
    expect(r.input.joystick.active).toBe(true);
    r.input.dispose();
    expect(r.input.joystick.active).toBe(false);

    expect(r.keyDown('ArrowUp').defaultPrevented).toBe(false);
    r.down(MOUSE, at(2, 0));
    pad.axes = [1, 0];
    press(pad, A);
    expectIdle(r.poll());
    expect(r.count('beep')).toBe(0);
    r.input.setEnabled(true);
    r.input.setStyle('follow');
    expectIdle(r.poll());
  });

  it('is safe to call twice', () => {
    const r = makeRig();
    r.input.dispose();
    const removed = removes(r);
    expect(() => r.input.dispose()).not.toThrow();
    expect(removes(r)).toBe(removed);
  });

  it('refuses an element that is not attached to a window, without attaching anything', () => {
    const win = new FakeWindow();
    const doc = new FakeDocument(win);
    doc.defaultView = null;
    const el = new FakeElement(doc);
    expect(() =>
      createInput({
        target: el as unknown as HTMLElement,
        screenToGround: () => null,
        robotPosition: () => ({ x: 0, z: 0 }),
        onBeep: () => undefined,
      }),
    ).toThrow();
    expect(el.registrations).toHaveLength(0);
    expect(el.style.getPropertyValue('touch-action')).toBe('');
  });
});

describe('poll()', () => {
  it('returns the same object every time, so a frame never allocates', () => {
    const r = makeRig();
    const first = r.input.poll();
    r.keyDown('ArrowUp');
    expect(r.input.poll()).toBe(first);
    r.up(TOUCH);
    r.input.setEnabled(false);
    expect(r.input.poll()).toBe(first);
  });

  it('works with only the required dependencies (real clock, no pads, default radius)', () => {
    const r = makeRig({
      deps: {
        robotRadius: undefined,
        onFirstGesture: undefined,
        getGamepads: undefined,
        now: undefined,
      },
    });
    r.keyDown('Space');
    expect(r.count('beep')).toBe(1);
    r.down(TOUCH, at(2, 0));
    expect(r.poll().magnitude).toBeGreaterThan(0);
  });

  it('always hands the sim exactly zero or a unit direction with 0 < magnitude <= 1, whatever the devices do', () => {
    // Mulberry32: a small seeded generator, so a failure is reproducible.
    let seed = 20240607;
    const rand = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];

    const pad = makePad();
    const r = makeRig({ pads: [pad] });
    const codes = [
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'Space',
      'Enter',
      'Tab',
    ];
    const everyone = [MOUSE, TOUCH, TOUCH_B, PEN];
    const place = (): Pos =>
      rand() < 0.3
        ? { clientX: ORIGIN_X + (rand() - 0.5) * 120, clientY: ORIGIN_Z + (rand() - 0.5) * 120 }
        : { clientX: rand() * 1000, clientY: rand() * 800 };

    const returned = r.input.poll();
    const violations: string[] = [];
    for (let step = 0; step < 3000; step++) {
      const action = Math.floor(rand() * 16);
      switch (action) {
        case 0:
          r.keyDown(pick(codes), { repeat: rand() < 0.3, ctrlKey: rand() < 0.05 });
          break;
        case 1:
          r.keyUp(pick(codes));
          break;
        case 2:
          r.down(pick(everyone), place(), { button: rand() < 0.9 ? 0 : 2 });
          break;
        case 3:
          r.move(pick(everyone), place(), { buttons: rand() < 0.9 ? 1 : 0 });
          break;
        case 4:
          r.up(pick(everyone));
          break;
        case 5:
          r.cancel(pick(everyone));
          break;
        case 6:
          fire(r.win, 'blur');
          break;
        case 7:
          r.doc.visibilityState = rand() < 0.5 ? 'hidden' : 'visible';
          fire(r.doc, 'visibilitychange');
          break;
        case 8:
          pad.axes = [rand() * 2 - 1, rand() < 0.05 ? NaN : rand() * 2 - 1, 0, 0];
          break;
        case 9:
          press(pad, pick([A, 3, DPAD_UP, DPAD_DOWN, DPAD_LEFT, DPAD_RIGHT]), rand() < 0.5);
          break;
        case 10:
          r.input.setEnabled(rand() < 0.8);
          break;
        case 11:
          r.input.setStyle(rand() < 0.5 ? 'follow' : 'joystick');
          break;
        case 12:
          r.world.ground = pick(['ok', 'ok', 'ok', 'null', 'nan'] as const);
          break;
        case 13:
          r.advance(rand() * 300);
          break;
        case 14:
          r.world.robot = { x: (rand() - 0.5) * 4, z: (rand() - 0.5) * 4 };
          break;
        default:
          r.world.offsetX = (rand() - 0.5) * 6;
          r.world.offsetZ = (rand() - 0.5) * 6;
      }

      const i = r.input.poll();
      const where = `step ${step} (action ${action})`;
      if (i !== returned) violations.push(`${where}: poll() returned a new object`);
      if (![i.dirX, i.dirZ, i.magnitude].every(Number.isFinite)) {
        violations.push(`${where}: non-finite ${JSON.stringify(i)}`);
      } else if (i.magnitude === 0) {
        if (!Object.is(i.dirX, 0) || !Object.is(i.dirZ, 0)) {
          violations.push(`${where}: idle with a direction ${JSON.stringify(i)}`);
        }
      } else if (
        i.magnitude < 0 ||
        i.magnitude > 1 ||
        Math.abs(Math.hypot(i.dirX, i.dirZ) - 1) > 1e-9
      ) {
        violations.push(
          `${where}: not a unit direction with magnitude in (0, 1] ${JSON.stringify(i)}`,
        );
      }
      const j = r.input.joystick;
      if (j.active && Math.hypot(j.knobX - j.anchorX, j.knobY - j.anchorY) > j.radius + 1e-9) {
        violations.push(`${where}: knob outside the joystick radius`);
      }
    }
    expect(violations).toEqual([]);
  });
});

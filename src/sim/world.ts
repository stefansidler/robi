import { Battery } from './battery';
import { Collector } from './collect';
import { BumpGate, Collision } from './collision';
import { steer } from './controller';
import { HintTracker } from './hints';
import type { HintContext } from './hints';
import { angleDiff, wrapAngle } from './math';
import { Mower } from './mow';
import { PathFollower } from './nav';
import {
  createParkCurve,
  createUndockPlan,
  planUndock,
  sampleParkCurve,
  sampleUndock,
} from './parking';
import { Stations } from './station';
import { TUNING, robotTuning } from './tuning';
import type { RobotTuning } from './tuning';
import type {
  BatteryMode,
  Intent,
  IWorld,
  Phase,
  SimEvent,
  SimLevel,
  StationSpec,
  WorldOptions,
  WorldSnapshot,
} from './types';

const dt = TUNING.dt;
const isPlayer = (phase: Phase): boolean => phase === 'driving' || phase === 'goHome';

export class World implements IWorld {
  readonly snapshot: WorldSnapshot;
  private readonly rt: RobotTuning;
  private readonly collision: Collision;
  private readonly bumps = new BumpGate();
  private readonly collector: Collector;
  private readonly mower: Mower | null;
  private readonly hints: HintTracker;
  private readonly battery: Battery;
  private readonly stations: Stations;
  private dock: StationSpec;
  private waitingAtSpawn = true;
  private readonly parkCurve = createParkCurve();
  private readonly reverse = createUndockPlan();
  private follower: PathFollower | null = null;
  private readonly player: Intent = { dirX: 0, dirZ: 0, magnitude: 0 };
  private readonly hintContext: HintContext = {
    step: 0,
    phase: 'driving',
    idleSeconds: 0,
    x: 0,
    z: 0,
    home: null,
    stationHint: false,
  };
  private ticks = 0;
  private phaseStart = 0;
  private idleTicks = 0;
  private note = 0;
  private events: SimEvent[] = [];
  private readonly emit = (event: SimEvent): void => {
    this.events.push(event);
  };

  constructor(
    readonly level: SimLevel,
    options: WorldOptions = {},
  ) {
    this.dock = level.stations[0];
    if (!this.dock) throw new Error(`Level ${level.id} needs a starting station`);
    const { x, z, heading } = this.dock.park;
    this.rt = robotTuning(level.robot);
    this.collision = new Collision(level);
    this.collector = new Collector(level);
    this.mower = level.objective === 'mow' ? new Mower(level) : null;
    this.hints = new HintTracker(this.collector, this.mower);
    this.battery = new Battery(
      options.batteryMode ?? TUNING.battery.defaultMode,
      level.batteryStart ?? 1,
      this.emit,
    );
    this.stations = new Stations(level, this.rt.radius);
    this.snapshot = {
      time: 0,
      phase: 'driving',
      phaseTime: 0,
      rescueStage: null,
      robot: {
        x,
        z,
        heading: wrapAngle(heading),
        prevX: x,
        prevZ: z,
        prevHeading: wrapAngle(heading),
        speed: 0,
        turnRate: 0,
        radius: this.rt.radius,
      },
      battery: this.battery.status,
      station: this.stations.info,
      hint: this.hints.hint,
      progress: {
        collected: 0,
        total: this.collector.total,
        coverage: 0,
        objectiveDone: false,
        stars: 0,
        starsTotal: level.stars.length,
      },
      collectibles: this.collector.items,
      stars: this.collector.stars,
      mow: this.mower?.mask ?? null,
    };
    if (this.battery.status.state === 'empty') this.startRescue();
    this.refresh(true);
  }

  setIntent(intent: Intent): void {
    Object.assign(this.player, intent);
  }

  beep(): void {
    this.emit({ type: 'beep', note: this.note++ });
  }

  drainEvents(): SimEvent[] {
    const batch = this.events;
    this.events = [];
    return batch;
  }

  setBatteryMode(mode: BatteryMode): void {
    this.battery.setMode(mode);
    if (mode === 'off') {
      if (this.snapshot.phase === 'rescue') this.returnControl();
      if (this.snapshot.phase === 'charging') this.startUndock();
    }
    this.refresh();
  }

  readonly debug = {
    setBattery: (level: number): void => {
      if (!Number.isFinite(level)) return;
      this.battery.setLevel(level);
      if (this.battery.status.state === 'empty' && isPlayer(this.snapshot.phase))
        this.startRescue();
      else if (this.battery.status.state !== 'empty' && this.snapshot.phase === 'rescue')
        this.returnControl();
      this.refresh(true);
    },
    teleport: (x: number, z: number, heading?: number): void => {
      const r = this.snapshot.robot;
      this.returnControl();
      this.waitingAtSpawn = false;
      r.x = x;
      r.z = z;
      this.collision.move(r, 0, 0, r.radius, dt);
      r.prevX = r.x;
      r.prevZ = r.z;
      r.prevHeading = r.heading = wrapAngle(heading ?? r.heading);
      r.speed = r.turnRate = 0;
      if (this.battery.status.state === 'empty') this.startRescue();
      this.refresh(true);
    },
  };

  step(): void {
    const s = this.snapshot;
    const r = s.robot;
    const phase = s.phase;
    s.time = ++this.ticks * dt;
    s.phaseTime = (this.ticks - this.phaseStart) * dt;
    r.prevX = r.x;
    r.prevZ = r.z;
    r.prevHeading = r.heading;

    let arrived = false;
    switch (phase) {
      case 'driving':
      case 'goHome':
        if (this.waitingAtSpawn) {
          if (
            this.player.magnitude >= TUNING.controller.deadZone &&
            (this.player.dirX || this.player.dirZ)
          )
            this.startUndock();
        } else {
          this.move(
            this.player,
            s.battery.state === 'veryLow' ? TUNING.battery.veryLowSpeedScale : 1,
          );
          this.battery.drive(Math.hypot(r.x - r.prevX, r.z - r.prevZ) / (this.rt.maxSpeed * dt));
        }
        break;
      case 'parking': {
        arrived = sampleParkCurve(this.parkCurve, s.phaseTime, r);
        // A very short curve or reversing tangent can face the other way mid-curve.
        // The chassis still turns continuously, finishing its alignment on the pad if necessary.
        const error = angleDiff(r.prevHeading, r.heading);
        const turn = Math.sign(error) * Math.min(Math.abs(error), this.rt.turnRate * dt);
        if (turn !== error) {
          r.heading = wrapAngle(r.prevHeading + turn);
          r.speed =
            ((r.x - r.prevX) * Math.sin(r.heading) + (r.z - r.prevZ) * Math.cos(r.heading)) / dt;
          arrived = false;
        }
        r.turnRate = arrived ? 0 : turn / dt;
        break;
      }
      case 'charging':
        this.battery.charge(s.phaseTime);
        break;
      case 'undocking':
        arrived = sampleUndock(this.reverse, s.phaseTime, r);
        break;
      case 'rescue':
        this.stepRescue();
        break;
      case 'celebrate':
        break;
    }

    this.progress(isPlayer(phase) && !this.waitingAtSpawn && s.phase !== 'undocking');
    this.stations.update(r, this.canCapture());
    if (isPlayer(s.phase)) {
      if (s.battery.state === 'empty') this.startRescue();
      else if (s.phase === phase && this.canCapture() && !this.waitingAtSpawn) this.tryPark(false);
    } else if (s.phase === 'rescue' && s.rescueStage === 'rolling') {
      this.tryPark(true);
    } else if (phase === 'parking' && arrived) {
      if (s.progress.objectiveDone) this.celebrate();
      else if (s.battery.mode === 'off') this.startUndock();
      else {
        this.enter('charging');
        this.battery.startCharge();
        this.emit({ type: 'chargeStart', stationId: this.dock.id });
      }
    } else if (phase === 'charging') {
      if (s.progress.objectiveDone) this.celebrate();
      else if (s.phaseTime >= this.battery.chargeDuration + TUNING.station.fullPauseSeconds)
        this.startUndock();
    } else if (phase === 'undocking' && arrived) {
      this.returnControl();
    }
    if (s.phase !== phase) this.stations.update(r, this.canCapture());
    this.updateHint();
  }

  private canCapture(): boolean {
    const s = this.snapshot;
    return (
      isPlayer(s.phase) &&
      (s.progress.objectiveDone ||
        (s.battery.mode !== 'off' && s.battery.level < TUNING.battery.captureBelow))
    );
  }

  private refresh(force = false): void {
    this.stations.update(this.snapshot.robot, this.canCapture(), force);
    this.updateHint();
  }

  private updateHint(): void {
    const s = this.snapshot;
    const h = this.hintContext;
    h.step = this.ticks;
    h.phase = s.phase;
    h.idleSeconds = this.idleTicks * dt;
    h.x = s.robot.x;
    h.z = s.robot.z;
    h.home = this.stations.hintTarget;
    h.stationHint = isPlayer(s.phase) && s.battery.state !== 'good';
    this.hints.update(h);
  }

  private progress(idleClockRuns: boolean): void {
    const s = this.snapshot;
    const r = s.robot;
    if (idleClockRuns) this.idleTicks++;
    const picked = this.collector.update(
      r.x,
      r.z,
      r.radius,
      this.idleTicks * dt,
      s.time,
      this.emit,
    );
    let cut = 0;
    if (this.mower) {
      if (!s.progress.objectiveDone && !this.waitingAtSpawn && s.rescueStage !== 'asleep') {
        cut = this.mower.stamp(r.prevX, r.prevZ, r.x, r.z, this.emit);
      }
      this.mower.stepSweep(this.emit);
      s.progress.coverage = this.mower.coverage;
    }
    if (picked || cut) this.idleTicks = 0;
    s.progress.collected = this.collector.collected;
    s.progress.stars = this.collector.starsCollected;
    if (
      !s.progress.objectiveDone &&
      (this.mower
        ? this.mower.coverage >= this.mower.finishAt
        : this.collector.collected === this.collector.total)
    ) {
      s.progress.objectiveDone = true;
      this.mower?.startSweep(r.x, r.z);
      this.emit({ type: 'objectiveDone' });
      if (s.phase === 'driving') this.enter('goHome');
    }
  }

  private move(intent: Intent, speedScale: number): void {
    const r = this.snapshot.robot;
    steer(r, intent, this.rt, speedScale);
    const ds = r.speed * dt;
    const hit = this.collision.move(
      r,
      Math.sin(r.heading) * ds,
      Math.cos(r.heading) * ds,
      r.radius,
      dt,
    );
    const c = this.collision.contact;
    const strength = this.bumps.update(hit, c.closing, this.rt.maxSpeed, this.snapshot.time);
    if (strength) this.emit({ type: 'bump', x: c.x, z: c.z, strength });
    if (hit) r.speed -= c.closing * (1 - Math.exp(-dt / TUNING.collision.stallBleedSeconds));
  }

  private enter(phase: Phase): void {
    this.snapshot.phase = phase;
    this.phaseStart = this.ticks;
    this.snapshot.phaseTime = 0;
    this.snapshot.rescueStage = null;
  }

  private startRescue(): void {
    this.enter('rescue');
    this.snapshot.rescueStage = 'asleep';
    this.snapshot.robot.speed = this.snapshot.robot.turnRate = 0;
    this.waitingAtSpawn = false;
    this.follower = null;
    this.emit({ type: 'rescueStart' });
  }

  private stepRescue(): void {
    const s = this.snapshot;
    if (s.rescueStage === 'asleep') {
      if (s.phaseTime < TUNING.rescue.asleepSeconds) return;
      s.rescueStage = 'rolling';
      this.emit({ type: 'rescueRolling' });
    }
    const r = s.robot;
    if (!this.follower || this.follower.stuck || this.follower.done) {
      const path = this.stations.rescuePath(r);
      if (!path) return;
      this.follower = new PathFollower(path, {
        robot: this.level.robot,
        speedRatio: TUNING.rescue.speedScale,
      });
    }
    this.move(this.follower.update(r.x, r.z, r.heading, r.speed), 1);
  }

  private tryPark(rescue: boolean): void {
    const dock = this.stations.capture(this.snapshot.robot, rescue, this.parkCurve);
    if (!dock) return;
    this.dock = dock;
    this.follower = null;
    this.enter('parking');
    this.emit({ type: 'parkStart', stationId: dock.id });
  }

  private startUndock(): void {
    const r = this.snapshot.robot;
    this.battery.status.charging = false;
    this.waitingAtSpawn = false;
    r.turnRate = 0;
    planUndock(this.dock, r.x, r.z, r.heading, undefined, this.reverse);
    this.enter('undocking');
    this.emit({ type: 'undockStart' });
  }

  private returnControl(): void {
    this.follower = null;
    this.battery.status.charging = false;
    this.enter(this.snapshot.progress.objectiveDone ? 'goHome' : 'driving');
  }

  private celebrate(): void {
    this.battery.status.charging = false;
    this.enter('celebrate');
    this.emit({ type: 'docked', stationId: this.dock.id });
  }
}

export function createWorld(level: SimLevel, options?: WorldOptions): IWorld {
  return new World(level, options);
}

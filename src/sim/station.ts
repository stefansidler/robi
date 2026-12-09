import { headingFromDir } from './math';
import {
  buildNavGrid,
  cellCenter,
  cellIndex,
  followRadius,
  headingToward,
  lineOfSight,
  nearestWalkableIndex,
  pathToStation,
  reachableJoin,
  stationField,
} from './nav';
import type { NavGrid } from './nav';
import { planClearParkCurve } from './parking';
import type { ParkCurve } from './parking';
import { TUNING } from './tuning';
import type { RobotState, SimLevel, StationInfo, StationSpec, V2 } from './types';

interface Routes {
  grid: NavGrid;
  fields: Float32Array[];
}

export class Stations {
  readonly info: StationInfo = { id: '', x: 0, z: 0, distance: 0, arrow: 0, armed: false };
  readonly hintTarget: V2 = { x: 0, z: 0 };
  private readonly normal: Routes;
  private precise: Routes | null = null;
  private routes: Routes;
  private readonly released: boolean[];
  private selected = 0;
  private lastCell = -1;

  constructor(
    private readonly level: SimLevel,
    private readonly radius: number,
  ) {
    this.routes = this.normal = this.routesFor(buildNavGrid(level, followRadius(radius)));
    this.released = level.stations.map((_, i) => i !== 0);
  }

  private routesFor(grid: NavGrid): Routes {
    return { grid, fields: this.level.stations.map((st) => stationField(grid, [st])) };
  }

  private preciseRoutes(): Routes {
    // A player can fit into gaps that the follower's extra comfort margin disconnects.
    // Build the physical-clearance field only if we actually enter such a pocket.
    return (this.precise ??= this.routesFor(
      buildNavGrid(this.level, this.radius, {
        cell: this.normal.grid.cell / 2,
        margin: 0,
      }),
    ));
  }

  update(r: RobotState, canCapture: boolean, force = false): void {
    let routes = this.normal;
    let near = nearestWalkableIndex(routes.grid, r.x, r.z);
    if (near < 0 || !routes.fields.some((f) => Number.isFinite(f[near]))) {
      routes = this.preciseRoutes();
      near = nearestWalkableIndex(routes.grid, r.x, r.z);
    }
    const cell = cellIndex(routes.grid, r.x, r.z);
    let best = 0;
    let bestCost = Infinity;
    let bestDistance = Infinity;
    for (let i = 0; i < this.level.stations.length; i++) {
      const p = this.level.stations[i].park;
      const distance = Math.hypot(p.x - r.x, p.z - r.z);
      if (distance > TUNING.station.approachRadius) this.released[i] = true;
      const cost = near < 0 ? Infinity : routes.fields[i][near];
      if (cost < bestCost || (cost === bestCost && distance < bestDistance)) {
        bestCost = cost;
        bestDistance = distance;
        best = i;
      }
    }
    const dock = this.level.stations[best];
    const p = dock.park;
    if (cell !== this.lastCell || best !== this.selected || routes !== this.routes || force) {
      this.lastCell = cell;
      const wp = this.hintTarget;
      wp.x = p.x;
      wp.z = p.z;
      if (!lineOfSight(routes.grid, r.x, r.z, p.x, p.z, this.radius)) {
        headingToward(routes.grid, routes.fields[best], r.x, r.z, Infinity, wp);
      }
    }
    this.selected = best;
    this.routes = routes;
    const info = this.info;
    info.id = dock.id;
    info.x = p.x;
    info.z = p.z;
    info.distance = bestDistance;
    info.armed = canCapture && this.released[best];
    info.arrow = headingFromDir(this.hintTarget.x - r.x, this.hintTarget.z - r.z);
  }

  capture(r: RobotState, rescue: boolean, out: ParkCurve): StationSpec | null {
    for (let i = 0; i < this.level.stations.length; i++) {
      if (!this.released[i] && !rescue) continue;
      const dock = this.level.stations[i];
      const p = dock.park;
      const x = r.x - p.x;
      const z = r.z - p.z;
      if (Math.hypot(x, z) > TUNING.station.approachRadius) continue;
      if (x * Math.sin(p.heading) + z * Math.cos(p.heading) > TUNING.station.openSideSlack)
        continue;
      if (
        !planClearParkCurve(
          r.x,
          r.z,
          r.heading,
          r.speed,
          p,
          this.level.colliders,
          this.radius,
          this.level.bounds,
          out,
        )
      )
        continue;
      this.released[i] = false;
      return dock;
    }
    return null;
  }

  rescuePath(r: RobotState): V2[] | null {
    const path = this.routeFrom(this.routes, r);
    return path || (this.routes === this.normal ? this.routeFrom(this.preciseRoutes(), r) : null);
  }

  private routeFrom(routes: Routes, r: RobotState): V2[] | null {
    const dock = this.level.stations[this.selected];
    const field = routes.fields[this.selected];
    const grid = routes.grid;
    const start = reachableJoin(grid, field, r, this.radius);
    if (start < 0) return null;
    const path = pathToStation(grid, field, cellCenter(grid, start), [dock]);
    if (path) path.unshift({ x: r.x, z: r.z });
    return path;
  }
}

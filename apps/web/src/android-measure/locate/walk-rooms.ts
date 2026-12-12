import { toHome, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import {
  firstIntersection,
  resolvedRoom,
  trajectoryRoom,
  type TrajectoryMap,
} from './trajectory-map';
import { separation, type WalkingPose } from './trajectory-views';

const DOOR_EVIDENCE_MS = 1_500;
const ROOM_SETTLE_MS = 240;
const DOOR_TRAVEL_M = 0.22;

export type RoomReason = 'boundary' | 'disagreement' | 'outside' | 'transition';

interface RoomState {
  room: string | null;
  lastRoom?: string;
  roomReason?: RoomReason;
}

export class WalkRooms {
  private confirmed = -1;
  private candidate: { room: number; since: number } | null = null;
  private previous: WalkingPose | null = null;
  private crossing: WalkingPose | null = null;

  constructor(private readonly map: TrajectoryMap) {}

  clear() {
    this.confirmed = -1;
    this.candidate = this.previous = this.crossing = null;
  }

  private doorCrossed(pose: WalkingPose, plan: PlanTransform, point: PlanPoint) {
    const previous = this.previous;
    this.previous = pose;
    if (
      !previous ||
      previous.t >= pose.t ||
      pose.t - previous.t > 400 ||
      separation(previous, pose) < 0.005
    )
      return;
    const from = toHome(plan, previous.x, 0, previous.z);
    if (firstIntersection(from, point, this.map.openCrossings, 1) <= 1) this.crossing = pose;
  }

  private uncertain(roomReason: RoomReason): RoomState {
    const lastRoom = this.map.names[this.confirmed];
    return { room: null, ...(lastRoom !== undefined && { lastRoom }), roomReason };
  }

  observe(
    pose: WalkingPose,
    plan: PlanTransform,
    point: PlanPoint,
    alternatives: PlanPoint[],
  ): RoomState {
    this.doorCrossed(pose, plan, point);
    const room = trajectoryRoom(this.map, point);
    const name = this.map.names[room];
    if (!name) {
      this.candidate = null;
      return this.uncertain('outside');
    }

    if (alternatives.some((other) => trajectoryRoom(this.map, other) !== room)) {
      this.candidate = null;
      return this.uncertain('disagreement');
    }

    const inset = [point, ...alternatives].every((other) => resolvedRoom(this.map, other) === room);
    const crossing =
      this.crossing && pose.t - this.crossing.t <= DOOR_EVIDENCE_MS ? this.crossing : null;
    if (room === this.confirmed) {
      this.candidate = null;
      return crossing && !inset ? this.uncertain('transition') : { room: name };
    }

    this.candidate = this.candidate?.room === room ? this.candidate : { room, since: pose.t };
    const passedDoor = crossing && separation(crossing, pose) >= DOOR_TRAVEL_M;
    const stable = pose.t - this.candidate.since >= ROOM_SETTLE_MS;
    if ((inset || passedDoor) && (this.confirmed < 0 ? inset : stable)) {
      this.confirmed = room;
      this.crossing = null;
      return { room: name };
    }
    return this.uncertain(crossing || inset ? 'transition' : 'boundary');
  }
}

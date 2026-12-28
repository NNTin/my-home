import {
  AGENT_SLOTS,
  type AgentSlot,
  LIVE_LIFECYCLE,
  type LiveAgent,
  type LiveLease,
  type LiveLeaseRequest,
  type LivePose,
  type LivePublish,
  type LivePublished,
} from '@my-home/shared/live';

export interface Shown {
  readonly agent: LiveAgent;
  readonly pose: LivePose;
}

export interface LiveWriter {
  lease(body: LiveLeaseRequest): Promise<LiveLease>;
  publish(leaseId: string, secret: string, body: LivePublish): Promise<LivePublished>;
  release(leaseId: string, secret: string): Promise<void>;
}

interface Held {
  readonly leaseId: string;
  readonly secret: string;
  readonly entityIds: readonly string[];
  readonly expiryMs: number;
  seq: number;
  acceptedAt: number;
}

const SLOTS = Array.from({ length: AGENT_SLOTS }, (_, i) => i + 1);
const same = (a: Shown | undefined, b: Shown | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

export class AgentLease {
  private held: Held | undefined;
  private sent = new Map<AgentSlot, Shown>();
  private wanted = new Map<AgentSlot, Shown>();

  constructor(
    private readonly writer: LiveWriter,
    private readonly now: () => number,
  ) {}

  show(wanted: ReadonlyMap<AgentSlot, Shown>): void {
    this.wanted = new Map(wanted);
  }

  get leaseId(): string | undefined {
    return this.held?.leaseId;
  }

  async sync(): Promise<'leased' | 'changed' | 'keepalive'> {
    const held = this.held;
    if (held && this.now() - held.acceptedAt >= held.expiryMs) {
      this.held = undefined;
      await this.writer.release(held.leaseId, held.secret).catch(() => {});
    }
    if (!this.held) return this.take();
    const current = this.held;
    const wanted = new Map(this.wanted);
    const poses = SLOTS.flatMap((slot) => {
      const shown = wanted.get(slot);
      return shown && !same(shown, this.sent.get(slot))
        ? [{ entityId: this.entityOf(current, slot), pose: shown.pose, agent: shown.agent }]
        : [];
    });
    const hide = SLOTS.filter((slot) => this.sent.has(slot) && !wanted.has(slot)).map((slot) =>
      this.entityOf(current, slot),
    );
    current.seq += 1;
    const sentAt = this.now();
    const answer = await this.writer.publish(current.leaseId, current.secret, {
      seq: current.seq,
      poses,
      ...(hide.length > 0 && { hide }),
    });
    if (answer.outcome === 'expired') {
      this.held = undefined;
      return this.take();
    }
    if (answer.outcome === 'accepted') {
      current.acceptedAt = sentAt;
      this.sent = wanted;
    }
    return poses.length > 0 || hide.length > 0 ? 'changed' : 'keepalive';
  }

  async stop(): Promise<void> {
    const held = this.held;
    this.held = undefined;
    this.sent.clear();
    if (held) await this.writer.release(held.leaseId, held.secret);
  }

  private entityOf(held: Held, slot: AgentSlot): string {
    const id = held.entityIds[slot - 1];
    if (!id) throw new Error(`the lease has no entity for slot ${slot}`);
    return id;
  }

  private async take(): Promise<'leased'> {
    const wanted = new Map(this.wanted);
    const sentAt = this.now();
    const lease = await this.writer.lease({
      entities: SLOTS.map((slot) => {
        const shown = wanted.get(slot);
        return {
          category: 'agent',
          source: 'agent-activity',
          ...(shown && { pose: shown.pose, agent: shown.agent }),
        };
      }),
    });
    if (lease.entityIds.length !== AGENT_SLOTS)
      throw new Error(`the lease holds ${lease.entityIds.length} entities, not ${AGENT_SLOTS}`);
    this.held = {
      leaseId: lease.leaseId,
      secret: lease.secret,
      entityIds: lease.entityIds,
      expiryMs: Math.min(lease.expiryMs, LIVE_LIFECYCLE.expiryMs),
      seq: -1,
      acceptedAt: sentAt,
    };
    this.sent = wanted;
    return 'leased';
  }
}

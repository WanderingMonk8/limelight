import type { LimelightEvents } from '../types/events';
import type { LumiverseEventBusLike } from '../types/stage';

type Handler<T> = (payload: T) => void;

/**
 * Typed event bus wrapper around Lumiverse's `ctx.events` (or a standalone local bus).
 */
export class EventBus {
  private readonly hostBus: LumiverseEventBusLike | null;
  private readonly localListeners = new Map<string, Set<Handler<unknown>>>();
  private readonly hostUnsubscribers: Array<() => void> = [];

  constructor(hostBus?: LumiverseEventBusLike) {
    this.hostBus = hostBus ?? null;
  }

  on<K extends keyof LimelightEvents>(event: K, handler: Handler<LimelightEvents[K]>): () => void {
    const key = event as string;
    const wrapped = handler as Handler<unknown>;

    let set = this.localListeners.get(key);
    if (!set) {
      set = new Set();
      this.localListeners.set(key, set);
    }
    set.add(wrapped);

    let unsubHost: (() => void) | undefined;
    if (this.hostBus) {
      const maybeUnsub = this.hostBus.on(key, wrapped);
      if (typeof maybeUnsub === 'function') {
        unsubHost = maybeUnsub;
        this.hostUnsubscribers.push(maybeUnsub);
      } else if (this.hostBus.off) {
        const host = this.hostBus;
        unsubHost = () => host.off?.(key, wrapped);
        this.hostUnsubscribers.push(unsubHost);
      }
    }

    return () => {
      this.localListeners.get(key)?.delete(wrapped);
      if (unsubHost) {
        unsubHost();
        const idx = this.hostUnsubscribers.indexOf(unsubHost);
        if (idx >= 0) this.hostUnsubscribers.splice(idx, 1);
      }
    };
  }

  emit<K extends keyof LimelightEvents>(event: K, payload: LimelightEvents[K]): void {
    const key = event as string;
    if (this.hostBus) {
      this.hostBus.emit(key, payload);
      return;
    }

    const set = this.localListeners.get(key);
    if (!set) return;
    for (const handler of Array.from(set)) {
      handler(payload);
    }
  }

  dispose(): void {
    for (const unsub of this.hostUnsubscribers) {
      unsub();
    }
    this.hostUnsubscribers.length = 0;
    this.localListeners.clear();
  }
}

import { API_BASE } from "./api";

export type StreamState = "connected" | "reconnecting" | "offline";

type EventCallback = (event: string, data: unknown) => void;
type StateCallback = (state: StreamState) => void;

const WATCHED_EVENTS = [
  "log",
  "bridge.message",
  "driver.starting",
  "driver.started",
  "driver.crashed",
  "driver.stopped",
  "driver.abandoned",
  "driver.status",
  "health_changed",
  "plugin.loaded",
  "plugin.enabled",
  "plugin.disabled",
  "plugin.error",
];

class LiveStreamClient {
  private es: EventSource | null = null;
  private state: StreamState = "offline";
  private retryDelay = 1500;
  private retryTimer: number | null = null;
  private active = false;
  private eventListeners = new Set<EventCallback>();
  private stateListeners = new Set<StateCallback>();

  start(): void {
    if (this.active && this.es) return;
    this.active = true;
    this.connect();
  }

  stop(): void {
    this.active = false;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.es?.close();
    this.es = null;
    this.setState("offline");
  }

  getState(): StreamState {
    return this.state;
  }

  onEvent(cb: EventCallback): () => void {
    this.eventListeners.add(cb);
    return () => {
      this.eventListeners.delete(cb);
    };
  }

  onState(cb: StateCallback): () => void {
    this.stateListeners.add(cb);
    cb(this.state);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  private setState(next: StreamState): void {
    if (this.state === next) return;
    this.state = next;
    this.stateListeners.forEach((cb) => cb(next));
  }

  private connect(): void {
    if (!this.active) return;
    this.es?.close();

    const es = new EventSource(`${API_BASE}/stream`, { withCredentials: true });
    this.es = es;

    es.addEventListener("connected", () => {
      this.retryDelay = 1500;
      this.setState("connected");
    });

    for (const evName of WATCHED_EVENTS) {
      es.addEventListener(evName, (ev: Event) => {
        const msg = ev as MessageEvent;
        let data: unknown = null;
        try {
          data = JSON.parse(msg.data);
        } catch {
          data = msg.data;
        }
        this.eventListeners.forEach((cb) => cb(evName, data));
      });
    }

    es.onerror = () => {
      es.close();
      this.es = null;
      if (!this.active) return;
      this.setState("reconnecting");
      const delay = this.retryDelay;
      this.retryDelay = Math.min(this.retryDelay * 1.6, 12000);
      this.retryTimer = window.setTimeout(() => this.connect(), delay);
    };
  }
}

export const liveStream = new LiveStreamClient();

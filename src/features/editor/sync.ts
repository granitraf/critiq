/**
 * Autosave. Collects log items from the recorder and sends them to the
 * server in small batches, in order, one request at a time.
 *
 * There is no "save document" call: the server rebuilds the document from
 * these items.
 *
 * Nothing typed is ever thrown away. Until the server confirms an item it
 * is held here and in the local backup (backup.ts). If the connection
 * fails, the same batch is sent again until it gets through. If the server
 * will not take a batch at all, sending stops and the editor is locked,
 * because the browser's copy no longer matches the server's; the text stays
 * on screen and in the backup.
 */
import type { LogItem } from "@/features/provenance/protocol";
import type { Backup, BackupStore, PendingBatch } from "./backup";

export type SyncStatus = {
  /**
   * saved / saving: all is well.
   * offline: could not reach the server; trying again.
   * conflict / rejected: the server will not take the pending edits.
   * closed: a timed piece has ended; there is nothing more to send.
   */
  state: "saved" | "saving" | "offline" | "conflict" | "rejected" | "closed";
  message?: string;
};

const DEBOUNCE_MS = 800;
const MAX_WAIT_MS = 3000;
const MAX_ITEMS = 2000;
/** Browsers only keep a request alive past page close if it is small. */
const KEEPALIVE_LIMIT = 60_000;
/** How long after a keystroke the backup is written. */
const BACKUP_DELAY_MS = 250;
const FIRST_RETRY_MS = 1500;
const MAX_RETRY_MS = 15_000;

const newBatchId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export type SyncOptions = {
  /** Where the local backup is kept. Without one, nothing is backed up (tests of other things). */
  store?: BackupStore;
  /** The text on screen right now, for the backup. */
  getText?: () => string;
  /** Unsent work found in the backup when the document was opened. */
  pending?: { sending: PendingBatch | null; queue: LogItem[] };
  fetch?: typeof fetch;
};

export class SyncClient {
  private queue: LogItem[] = [];
  private sending: PendingBatch | null = null;
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private backupTimer: ReturnType<typeof setTimeout> | undefined;
  private firstQueuedAt = 0;
  private retryMs = FIRST_RETRY_MS;
  private snapshot: SyncStatus = { state: "saved" };
  private listeners = new Set<() => void>();
  private waiters: (() => void)[] = [];
  private store: BackupStore | undefined;
  private getText: () => string;
  private doFetch: typeof fetch;

  constructor(
    private documentId: string,
    private version: number,
    options: SyncOptions = {},
  ) {
    this.store = options.store;
    this.getText = options.getText ?? (() => "");
    this.doFetch = options.fetch ?? ((...args) => fetch(...args));
    if (options.pending && (options.pending.sending || options.pending.queue.length > 0)) {
      this.sending = options.pending.sending;
      this.queue = [...options.pending.queue];
      this.snapshot = { state: "saving" };
    }
  }

  /** Call once the editor is ready. Sends anything carried over from the backup. */
  start(getText?: () => string) {
    if (getText) this.getText = getText;
    if (this.hasPending && !this.stopped) void this.flush();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;

  /** The server will not take the pending edits. */
  get halted() {
    return this.snapshot.state === "conflict" || this.snapshot.state === "rejected";
  }
  /** Nothing more will be sent: halted, or the piece has ended. */
  get stopped() {
    return this.halted || this.snapshot.state === "closed";
  }
  get hasPending() {
    return this.queue.length > 0 || this.sending !== null;
  }
  /** Everything not yet confirmed by the server, oldest first. */
  get pendingItems(): LogItem[] {
    return [...(this.sending?.items ?? []), ...this.queue];
  }

  private setStatus(next: SyncStatus) {
    if (next.state === this.snapshot.state && next.message === this.snapshot.message) return;
    this.snapshot = next;
    this.listeners.forEach((l) => l());
  }

  push = (item: LogItem) => {
    if (this.stopped) return;
    if (this.queue.length === 0) this.firstQueuedAt = Date.now();
    this.queue.push(item);
    if (item.kind === "tx" && this.snapshot.state === "saved") this.setStatus({ state: "saving" });
    this.backupSoon();
    clearTimeout(this.timer);
    const wait = Math.max(0, Math.min(DEBOUNCE_MS, MAX_WAIT_MS - (Date.now() - this.firstQueuedAt)));
    this.timer = setTimeout(() => void this.flush(), wait);
  };

  /** Send whatever is queued right now. Resolves when nothing is left to send. */
  flushNow = (): Promise<void> =>
    new Promise((resolve) => {
      this.backupNow();
      if (!this.hasPending || this.stopped) return resolve();
      this.waiters.push(resolve);
      clearTimeout(this.timer);
      void this.flush();
    });

  // --- the local backup -----------------------------------------------------

  private backupSoon() {
    if (!this.store || this.backupTimer) return;
    this.backupTimer = setTimeout(() => this.backupNow(), BACKUP_DELAY_MS);
  }

  /** Write the backup now: on a timer after typing, and whenever the page is about to go away. */
  backupNow = () => {
    clearTimeout(this.backupTimer);
    this.backupTimer = undefined;
    if (!this.store) return;
    if (!this.hasPending) {
      // Everything is on the server. The backup has done its job.
      this.store.clear(this.documentId);
      return;
    }
    const s = this.snapshot;
    const backup: Backup = {
      v: 1,
      documentId: this.documentId,
      version: this.version,
      sending: this.sending,
      queue: this.queue,
      text: this.getText(),
      refused: s.state === "conflict" || s.state === "rejected" || s.state === "closed" ? { state: s.state, message: s.message ?? "" } : null,
      savedAt: Date.now(),
    };
    this.store.write(backup);
  };

  // --- sending --------------------------------------------------------------

  private settle() {
    const waiters = this.waiters;
    this.waiters = [];
    waiters.forEach((w) => w());
  }

  /**
   * Stop sending. What was typed is kept: on screen, here, and in the
   * backup, marked as refused so that it is shown to the writer the next
   * time the document is opened.
   */
  private stop(state: "conflict" | "rejected" | "closed", message: string) {
    clearTimeout(this.timer);
    this.setStatus({ state, message });
    this.backupNow();
    this.settle();
  }

  /** The server says the document has moved on. Find out whether that was our own batch arriving. */
  private async arrivedAfterAll(): Promise<boolean> {
    if (!this.sending) return false;
    try {
      const res = await this.doFetch(`/api/documents/${this.documentId}`, { cache: "no-store" });
      if (!res.ok) return false;
      const doc = (await res.json()) as { version: number; lastBatchId: string | null };
      if (doc.lastBatchId !== this.sending.batchId) return false;
      this.version = doc.version;
      this.sending = null;
      return true;
    } catch {
      return false;
    }
  }

  private retryLater() {
    this.setStatus({ state: "offline" });
    this.backupNow();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
  }

  private async flush(): Promise<void> {
    if (this.busy || this.stopped) return;
    if (!this.sending) {
      if (this.queue.length === 0) return this.settle();
      this.sending = { batchId: newBatchId(), items: this.queue.splice(0, MAX_ITEMS) };
    }
    this.busy = true;
    const body = JSON.stringify({ batchId: this.sending.batchId, version: this.version, items: this.sending.items });
    try {
      const res = await this.doFetch(`/api/documents/${this.documentId}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        keepalive: body.length < KEEPALIVE_LIMIT,
      });
      if (res.ok) {
        const reply = (await res.json()) as { version: number; closed?: boolean };
        this.busy = false;
        this.version = reply.version;
        this.sending = null;
        this.retryMs = FIRST_RETRY_MS;
        if (reply.closed) return this.stop("closed", "Time is up.");
        if (this.queue.length > 0) {
          this.backupNow();
          return void this.flush();
        }
        this.setStatus({ state: "saved" });
        this.backupNow();
        return this.settle();
      }
      if (res.status === 409) {
        // Usually our own batch that did arrive, with the reply lost on the way back.
        const ours = await this.arrivedAfterAll();
        this.busy = false;
        if (ours) {
          this.retryMs = FIRST_RETRY_MS;
          if (this.queue.length > 0) return void this.flush();
          this.setStatus({ state: "saved" });
          this.backupNow();
          return this.settle();
        }
        return this.stop("conflict", "This piece was changed somewhere else, probably in another tab.");
      }
      if (res.status === 423) {
        this.busy = false;
        return this.stop("closed", "Time is up.");
      }
      if (res.status === 400 || res.status === 404 || res.status === 422) {
        const info = (await res.json().catch(() => ({}))) as { message?: string };
        this.busy = false;
        return this.stop("rejected", info.message ?? "The server refused the last edit.");
      }
      throw new Error(`Unexpected response ${res.status}`);
    } catch {
      // Network trouble, or the server having a bad moment: keep the same
      // batch (same id, so it is never applied twice) and try again shortly.
      this.busy = false;
      this.retryLater();
    }
  }
}

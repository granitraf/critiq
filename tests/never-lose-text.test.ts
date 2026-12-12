/**
 * Nothing typed may ever be lost. These tests break the connection, make the
 * server refuse, lose replies and close the page, and check each time that
 * the writing is still held: in the sync client, in the local backup, and on
 * the way back to the server when it can be sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Fragment, Slice } from "@tiptap/pm/model";
import { ReplaceStep } from "@tiptap/pm/transform";
import { docText, memoryBackupStore, openWithBackup, restoreBackup, type Backup } from "@/features/editor/backup";
import { SyncClient } from "@/features/editor/sync";
import type { Batch, LogItem, TxItem } from "@/features/provenance/protocol";
import type { DocJSON } from "@/features/provenance/schema";
import { doc, p, schema, typed } from "./helpers";

const ID = "doc-1";
const T0 = 1_800_000_000_000;

const json = (text: string) => doc(text ? p(typed(text)) : p()).toJSON() as DocJSON;

/** The log items for typing `text` one key at a time after `before`, in a one-paragraph document. */
function keys(before: string, text: string, t = T0): TxItem[] {
  return [...text].map((ch, i) => ({
    kind: "tx" as const,
    t: t + i * 150,
    origin: "input" as const,
    steps: [new ReplaceStep(1 + before.length + i, 1 + before.length + i, new Slice(Fragment.from(schema.text(ch)), 0, 0)).toJSON()],
  }));
}

type Reply = { status: number; body?: unknown } | "network-error";

/** A stand-in for the network: answers each request with the next scripted reply. */
function fakeNetwork(script: Reply[], documentState: () => unknown = () => ({})) {
  const sent: Batch[] = [];
  const lookups: string[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") {
      lookups.push(String(url));
      return new Response(JSON.stringify(documentState()), { status: 200 });
    }
    sent.push(JSON.parse(String(init.body)) as Batch);
    const reply = script.shift() ?? { status: 200, body: { version: 999 } };
    if (reply === "network-error") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, sent, lookups };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
});

const settle = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("a lost connection", () => {
  it("sends the same batch again until it gets through, and never drops a key", async () => {
    const net = fakeNetwork(["network-error", "network-error", { status: 200, body: { version: 5 } }]);
    const store = memoryBackupStore();
    const sync = new SyncClient(ID, 0, { store, fetch: net.fetch, getText: () => "Hello" });
    const items = keys("", "Hello");
    items.forEach(sync.push);

    await settle(800);
    expect(net.sent).toHaveLength(1);
    expect(sync.getSnapshot().state).toBe("offline");
    expect(sync.pendingItems).toEqual(items);
    expect(sync.halted).toBe(false);

    await settle(1500);
    expect(net.sent).toHaveLength(2);
    expect(sync.getSnapshot().state).toBe("offline");

    await settle(3000);
    expect(net.sent).toHaveLength(3);
    expect(sync.getSnapshot().state).toBe("saved");
    expect(sync.hasPending).toBe(false);

    // The same batch each time: same id (so the server can never apply it twice) and the same items.
    expect(new Set(net.sent.map((b) => b.batchId)).size).toBe(1);
    for (const batch of net.sent) expect(batch.items).toEqual(items);
  });

  it("treats a server error the same way", async () => {
    const net = fakeNetwork([{ status: 500 }, { status: 502 }, { status: 200, body: { version: 1 } }]);
    const sync = new SyncClient(ID, 0, { fetch: net.fetch });
    keys("", "Hi").forEach(sync.push);
    await settle(800 + 1500 + 3000);
    expect(net.sent).toHaveLength(3);
    expect(new Set(net.sent.map((b) => b.batchId)).size).toBe(1);
    expect(sync.getSnapshot().state).toBe("saved");
  });

  it("keeps taking keystrokes while offline and sends them, in order, once it is back", async () => {
    const net = fakeNetwork(["network-error", { status: 200, body: { version: 1 } }, { status: 200, body: { version: 2 } }]);
    const sync = new SyncClient(ID, 0, { fetch: net.fetch });
    const first = keys("", "Hel");
    const second = keys("Hel", "lo", T0 + 1000);
    first.forEach(sync.push);
    await settle(800);
    // Still offline: the writer carries on.
    second.forEach(sync.push);
    expect(sync.pendingItems).toEqual([...first, ...second]);
    await settle(20_000);
    expect(sync.getSnapshot().state).toBe("saved");
    const delivered = [net.sent[1], net.sent[2]].flatMap((b) => b.items);
    expect(delivered).toEqual([...first, ...second]);
    expect(net.sent[2].version).toBe(1);
  });

  it("keeps a copy in the browser while the server cannot be reached", async () => {
    const net = fakeNetwork(["network-error", "network-error", "network-error"]);
    const store = memoryBackupStore();
    const sync = new SyncClient(ID, 3, { store, fetch: net.fetch, getText: () => "Hello" });
    const items = keys("", "Hello");
    items.forEach(sync.push);

    // Written a quarter of a second after the first key, before anything is sent.
    await settle(250);
    expect(net.sent).toHaveLength(0);
    expect(store.read(ID)).toMatchObject({ version: 3, sending: null, queue: items, text: "Hello", refused: null });

    await settle(800);
    const backup = store.read(ID)!;
    expect(backup.sending?.items).toEqual(items);
    expect(backup.sending?.batchId).toBe(net.sent[0].batchId);
    expect(backup.text).toBe("Hello");
  });

  it("clears the backup only when everything is on the server", async () => {
    const net = fakeNetwork([{ status: 200, body: { version: 1 } }]);
    const store = memoryBackupStore();
    const sync = new SyncClient(ID, 0, { store, fetch: net.fetch, getText: () => "Hi" });
    keys("", "Hi").forEach(sync.push);
    await settle(300);
    expect(store.read(ID)).not.toBeNull();
    await settle(800);
    expect(sync.getSnapshot().state).toBe("saved");
    expect(store.read(ID)).toBeNull();
  });

  it("finishing while offline waits for the connection instead of giving up", async () => {
    // The timer has run out with the connection down: the editor locks and asks for everything to be sent.
    const net = fakeNetwork(["network-error", "network-error", { status: 200, body: { version: 1, closed: false } }]);
    const store = memoryBackupStore();
    const sync = new SyncClient(ID, 0, { store, fetch: net.fetch, getText: () => "Hello" });
    const items = keys("", "Hello");
    items.forEach(sync.push);
    let flushed = false;
    void sync.flushNow().then(() => (flushed = true));

    await settle(100);
    expect(flushed).toBe(false);
    expect(store.read(ID)?.text).toBe("Hello");

    await settle(10_000);
    expect(flushed).toBe(true);
    expect(net.sent.at(-1)!.items).toEqual(items);
    expect(sync.hasPending).toBe(false);
  });
});

describe("a reply that never arrived", () => {
  it("recognises its own batch on the server and carries on", async () => {
    let batchOnServer: string | null = null;
    const net = fakeNetwork([{ status: 409 }, { status: 200, body: { version: 8 } }], () => ({ version: 7, lastBatchId: batchOnServer }));
    const sync = new SyncClient(ID, 6, { fetch: net.fetch });
    const first = keys("", "Hel");
    first.forEach(sync.push);
    // The first attempt reached the server but its answer was lost; this is the retry being told "you are behind".
    const original = net.fetch as unknown as ReturnType<typeof vi.fn>;
    original.mockImplementationOnce(async (_url: unknown, init: RequestInit) => {
      batchOnServer = (JSON.parse(String(init.body)) as Batch).batchId;
      throw new TypeError("Failed to fetch");
    });
    await settle(800);
    expect(sync.getSnapshot().state).toBe("offline");

    const second = keys("Hel", "lo", T0 + 2000);
    second.forEach(sync.push);
    await settle(5000);

    expect(net.lookups).toEqual([`/api/documents/${ID}`]);
    expect(sync.getSnapshot().state).toBe("saved");
    expect(sync.halted).toBe(false);
    // The next batch was sent against the version the server reported, with only the new keys in it.
    expect(net.sent.at(-1)).toMatchObject({ version: 7, items: second });
  });

  it("stops, keeping everything, when the document really was changed somewhere else", async () => {
    const net = fakeNetwork([{ status: 409 }], () => ({ version: 12, lastBatchId: "someone-elses-batch" }));
    const store = memoryBackupStore();
    const sync = new SyncClient(ID, 6, { store, fetch: net.fetch, getText: () => "Hello there" });
    const items = keys("", "Hello");
    items.forEach(sync.push);
    await settle(800);

    expect(sync.getSnapshot().state).toBe("conflict");
    expect(sync.halted).toBe(true);
    expect(sync.pendingItems).toEqual(items);
    expect(store.read(ID)).toMatchObject({ text: "Hello there", refused: { state: "conflict" } });
    // It does not keep hammering the server.
    await settle(60_000);
    expect(net.sent).toHaveLength(1);
  });
});

describe("a refusal from the server", () => {
  it.each([400, 404, 422])("keeps the text and the unsent keys after a %i", async (status) => {
    const net = fakeNetwork([{ status, body: { message: "Typed text arrived faster than a person can type." } }]);
    const store = memoryBackupStore();
    const sync = new SyncClient(ID, 2, { store, fetch: net.fetch, getText: () => "All of my words" });
    const items = keys("", "words");
    items.forEach(sync.push);
    await settle(800);

    expect(sync.getSnapshot()).toEqual({ state: "rejected", message: "Typed text arrived faster than a person can type." });
    expect(sync.pendingItems).toEqual(items);
    const backup = store.read(ID)!;
    expect(backup.text).toBe("All of my words");
    expect(backup.sending?.items).toEqual(items);
    expect(backup.refused?.state).toBe("rejected");

    await settle(60_000);
    expect(net.sent).toHaveLength(1);
  });

  it("an error never empties the backup, however many times the page tries to save it", async () => {
    const net = fakeNetwork([{ status: 422, body: {} }]);
    const store = memoryBackupStore();
    const sync = new SyncClient(ID, 0, { store, fetch: net.fetch, getText: () => "Still here" });
    keys("", "x").forEach(sync.push);
    await settle(800);
    for (let i = 0; i < 5; i++) sync.backupNow();
    await sync.flushNow();
    expect(store.read(ID)?.text).toBe("Still here");
  });
});

describe("the end of a timed piece", () => {
  it("stops sending when the server says the time is up, and keeps what it holds", async () => {
    const net = fakeNetwork([{ status: 423, body: { error: "closed" } }]);
    const store = memoryBackupStore();
    const sync = new SyncClient(ID, 4, { store, fetch: net.fetch, getText: () => "One last line" });
    const items = keys("", "line");
    items.forEach(sync.push);
    await settle(800);

    expect(sync.getSnapshot().state).toBe("closed");
    // Closed is not an error: the editor finishes the piece rather than showing a warning.
    expect(sync.halted).toBe(false);
    expect(sync.stopped).toBe(true);
    expect(sync.pendingItems).toEqual(items);
    expect(store.read(ID)).toMatchObject({ text: "One last line", refused: { state: "closed" } });
  });

  it("stops when the server took the batch but cut it off at the deadline", async () => {
    const net = fakeNetwork([{ status: 200, body: { version: 9, closed: true } }]);
    const sync = new SyncClient(ID, 8, { fetch: net.fetch });
    keys("", "end").forEach(sync.push);
    let flushed = false;
    void sync.flushNow().then(() => (flushed = true));
    await settle(50);
    expect(sync.getSnapshot().state).toBe("closed");
    expect(flushed).toBe(true);
    // Nothing more is taken once the piece has ended.
    keys("end", "!").forEach(sync.push);
    await settle(5000);
    expect(net.sent).toHaveLength(1);
  });
});

describe("opening a document that has a backup", () => {
  const server = (text: string, version: number, lastBatchId: string | null = null) => ({ content: json(text), version, lastBatchId });
  const backup = (over: Partial<Backup>): Backup => ({
    v: 1,
    documentId: ID,
    version: 3,
    sending: null,
    queue: [],
    text: "",
    refused: null,
    savedAt: T0,
    ...over,
  });

  it("does nothing when there is no backup", () => {
    expect(restoreBackup(server("Hello", 3), null)).toEqual({ kind: "none" });
  });

  it("puts unsent typing back, key for key, so it still counts as typed", () => {
    const queue = keys("Hello", " world");
    const restore = restoreBackup(server("Hello", 3), backup({ queue, text: "Hello world" }));
    if (restore.kind !== "resume") throw new Error(`expected resume, got ${restore.kind}`);
    expect(docText(restore.content)).toBe("Hello world");
    // The very same items, with their original times: not a paste of the text.
    expect(restore.queue).toEqual(queue);
    expect(restore.sending).toBeNull();
  });

  it("puts back a batch that was sent but never confirmed, under the same id", () => {
    const sending = { batchId: "batch-0001", items: keys("Hello", " wor") };
    const queue = keys("Hello wor", "ld", T0 + 5000);
    const restore = restoreBackup(server("Hello", 3), backup({ sending, queue, text: "Hello world" }));
    if (restore.kind !== "resume") throw new Error(`expected resume, got ${restore.kind}`);
    expect(docText(restore.content)).toBe("Hello world");
    expect(restore.sending).toEqual(sending);
  });

  it("does not apply a batch twice when it had reached the server after all", () => {
    const sending = { batchId: "batch-0001", items: keys("Hello", " wor") };
    const queue = keys("Hello wor", "ld", T0 + 5000);
    const restore = restoreBackup(server("Hello wor", 4, "batch-0001"), backup({ sending, queue, text: "Hello world" }));
    if (restore.kind !== "resume") throw new Error(`expected resume, got ${restore.kind}`);
    expect(docText(restore.content)).toBe("Hello world");
    expect(restore.sending).toBeNull();
    expect(restore.queue).toEqual(queue);
  });

  it("needs nothing more when the unconfirmed batch was all there was", () => {
    const sending = { batchId: "batch-0001", items: keys("Hello", " world") };
    expect(restoreBackup(server("Hello world", 4, "batch-0001"), backup({ sending, text: "Hello world" }))).toEqual({ kind: "none" });
  });

  it("sets the text aside when the document was changed somewhere else", () => {
    const restore = restoreBackup(server("Something else entirely", 9), backup({ queue: keys("Hello", " world"), text: "Hello world" }));
    expect(restore).toEqual({ kind: "kept", text: "Hello world", reason: "changed-elsewhere" });
  });

  it("sets the text aside when the server had refused it", () => {
    const restore = restoreBackup(
      server("Hello", 3),
      backup({ queue: keys("Hello", " world"), text: "Hello world", refused: { state: "rejected", message: "no" } }),
    );
    expect(restore).toEqual({ kind: "kept", text: "Hello world", reason: "refused" });
  });

  it("sets the text aside when the unsent keys do not fit the document", () => {
    const restore = restoreBackup(server("Hi", 3), backup({ queue: keys("Hello there, this is long", "!"), text: "Hello there, this is long!" }));
    expect(restore).toEqual({ kind: "kept", text: "Hello there, this is long!", reason: "does-not-fit" });
  });

  it("does not make a fuss when the server already has exactly this text", () => {
    const refused = backup({ queue: keys("Hell", "o"), text: "Hello", refused: { state: "closed", message: "Time is up." } });
    expect(restoreBackup(server("Hello", 4), refused)).toEqual({ kind: "none" });
  });

  it("hands the editor the restored document and the items to send", () => {
    const store = memoryBackupStore();
    const queue = keys("Hello", " world");
    store.write(backup({ queue, text: "Hello world" }));
    const opened = openWithBackup(store, ID, server("Hello", 3), T0 + 60_000);
    expect(docText(opened.content)).toBe("Hello world");
    expect(opened.pending).toEqual({ sending: null, queue });
    expect(opened.kept).toBeNull();
    // The backup stays until the server has confirmed the items.
    expect(store.read(ID)).not.toBeNull();
  });

  it("keeps set-aside text where later saving cannot overwrite it, and adds to it rather than replacing it", () => {
    const store = memoryBackupStore();
    store.write(backup({ queue: keys("Hello", " world"), text: "Hello world", refused: { state: "rejected", message: "no" } }));
    const first = openWithBackup(store, ID, server("Hello", 3), T0 + 1000);
    expect(first.content).toEqual(json("Hello"));
    expect(first.pending).toBeNull();
    expect(first.kept?.text).toBe("Hello world");
    expect(store.read(ID)).toBeNull();

    // Opened again with nothing new: the kept text is still offered.
    expect(openWithBackup(store, ID, server("Hello", 3), T0 + 2000).kept?.text).toBe("Hello world");

    // A second refusal later on is added underneath.
    store.write(backup({ version: 3, text: "Hello again", refused: { state: "conflict", message: "elsewhere" } }));
    const third = openWithBackup(store, ID, server("Hello", 3), T0 + 3000);
    expect(third.kept?.text).toBe("Hello world\n\nHello again");

    store.clearKept(ID);
    expect(openWithBackup(store, ID, server("Hello", 3), T0 + 4000).kept).toBeNull();
  });
});

describe("closing the page with unsent writing, and coming back", () => {
  /** A pretend server: applies each batch once, by id, and counts what it was given. */
  function pretendServer() {
    const state = { version: 0, lastBatchId: null as string | null, items: [] as LogItem[], online: false };
    const fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      if (!state.online) throw new TypeError("Failed to fetch");
      if (!init?.method || init.method === "GET") return new Response(JSON.stringify({ version: state.version, lastBatchId: state.lastBatchId }));
      const batch = JSON.parse(String(init.body)) as Batch;
      if (batch.batchId === state.lastBatchId) return new Response(JSON.stringify({ version: state.version }));
      if (batch.version !== state.version) return new Response("{}", { status: 409 });
      state.items.push(...batch.items);
      state.version++;
      state.lastBatchId = batch.batchId;
      return new Response(JSON.stringify({ version: state.version }));
    }) as typeof globalThis.fetch;
    return { state, fetch };
  }

  it("delivers every key exactly once", async () => {
    const server = pretendServer();
    const store = memoryBackupStore();
    const items = keys("", "Typed on a train, in a tunnel.");

    // First sitting: no connection at all.
    const before = new SyncClient(ID, 0, { store, fetch: server.fetch, getText: () => "Typed on a train, in a tunnel." });
    items.forEach(before.push);
    await settle(4000);
    expect(before.getSnapshot().state).toBe("offline");
    before.backupNow(); // the page is closed
    vi.clearAllTimers();

    // Second sitting: the connection is back.
    server.state.online = true;
    const opened = openWithBackup(store, ID, { content: json(""), version: 0, lastBatchId: null }, T0 + 600_000);
    expect(docText(opened.content)).toBe("Typed on a train, in a tunnel.");
    const after = new SyncClient(ID, 0, { store, fetch: server.fetch, pending: opened.pending ?? undefined });
    after.start(() => docText(opened.content));
    await settle(1000);

    expect(after.getSnapshot().state).toBe("saved");
    expect(server.state.items).toEqual(items);
    expect(store.read(ID)).toBeNull();
  });

  it("does not send a batch twice when it had arrived just before the page closed", async () => {
    const server = pretendServer();
    const store = memoryBackupStore();
    const items = keys("", "Almost lost");
    server.state.online = true;

    // The batch arrives, but the page is closed before the reply is read: the backup still lists it as unsent.
    const before = new SyncClient(ID, 0, { store, fetch: server.fetch, getText: () => "Almost lost" });
    items.forEach(before.push);
    await settle(300);
    const stale = store.read(ID)!;
    await settle(800);
    expect(server.state.items).toEqual(items);
    store.write({ ...stale, sending: { batchId: server.state.lastBatchId!, items }, queue: [] });

    const opened = openWithBackup(store, ID, { content: json("Almost lost"), version: 1, lastBatchId: server.state.lastBatchId }, T0 + 60_000);
    expect(opened.pending).toBeNull();
    expect(opened.kept).toBeNull();
    expect(docText(opened.content)).toBe("Almost lost");
    expect(server.state.items).toEqual(items);
  });
});

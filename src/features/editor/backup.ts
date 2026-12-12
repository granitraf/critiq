/**
 * The local backup: what has been typed in this browser and not yet
 * confirmed by the server, kept in the browser's own storage so that a
 * crash, a closed tab, a dead connection or a refused save can never lose
 * it.
 *
 * It holds two things: the unsent log items (so the writing can be sent
 * again, keystroke for keystroke, and still count as typed), and the plain
 * text as it stood on screen (so that, whatever else happens, the words can
 * be read and copied).
 */
import { Node as PMNode } from "@tiptap/pm/model";
import { Step } from "@tiptap/pm/transform";
import type { LogItem } from "@/features/provenance/protocol";
import { schema, type DocJSON } from "@/features/provenance/schema";

export type PendingBatch = { batchId: string; items: LogItem[] };

export type Backup = {
  v: 1;
  documentId: string;
  /** The last version the server confirmed to this browser. */
  version: number;
  /** A batch that was sent but never confirmed. It keeps its id, so it cannot be applied twice. */
  sending: PendingBatch | null;
  /** Items not yet sent. */
  queue: LogItem[];
  /** The whole text as it stood on screen. */
  text: string;
  /** Set when the server would not take the pending items, so sending them again is pointless. */
  refused: { state: "conflict" | "rejected" | "closed"; message: string } | null;
  savedAt: number;
};

/**
 * Writing that could not go back into the log. It is set aside under its own
 * name, where later saving cannot overwrite it, until the writer discards it.
 */
export type Kept = { documentId: string; text: string; savedAt: number };

/** Somewhere to keep a backup. The browser's localStorage in the app; a plain object in tests. */
export type BackupStore = {
  read(documentId: string): Backup | null;
  write(backup: Backup): void;
  clear(documentId: string): void;
  readKept(documentId: string): Kept | null;
  writeKept(kept: Kept): void;
  clearKept(documentId: string): void;
};

const key = (documentId: string) => `critiq:backup:${documentId}`;
const keptKey = (documentId: string) => `critiq:kept:${documentId}`;

export function browserBackupStore(): BackupStore {
  const storage = () => {
    try {
      return window.localStorage;
    } catch {
      return null; // storage switched off, or private mode refusing it
    }
  };
  return {
    read(documentId) {
      try {
        const raw = storage()?.getItem(key(documentId));
        const parsed = raw ? (JSON.parse(raw) as Backup) : null;
        return parsed && parsed.v === 1 && parsed.documentId === documentId ? parsed : null;
      } catch {
        return null;
      }
    },
    write(backup) {
      try {
        storage()?.setItem(key(backup.documentId), JSON.stringify(backup));
      } catch {
        // Storage is full. Drop the item-by-item log and keep the words, which are small.
        try {
          storage()?.setItem(
            key(backup.documentId),
            JSON.stringify({
              ...backup,
              sending: null,
              queue: [],
              refused: backup.refused ?? { state: "rejected", message: "The backup was too large to keep in full." },
            }),
          );
        } catch {
          // Nothing more can be done from here.
        }
      }
    },
    clear(documentId) {
      try {
        storage()?.removeItem(key(documentId));
      } catch {
        // ignore
      }
    },
    readKept(documentId) {
      try {
        const raw = storage()?.getItem(keptKey(documentId));
        return raw ? (JSON.parse(raw) as Kept) : null;
      } catch {
        return null;
      }
    },
    writeKept(kept) {
      try {
        storage()?.setItem(keptKey(kept.documentId), JSON.stringify(kept));
      } catch {
        // ignore
      }
    },
    clearKept(documentId) {
      try {
        storage()?.removeItem(keptKey(documentId));
      } catch {
        // ignore
      }
    },
  };
}

export function memoryBackupStore(): BackupStore & { all: Map<string, Backup>; kept: Map<string, Kept> } {
  const all = new Map<string, Backup>();
  const kept = new Map<string, Kept>();
  return {
    all,
    kept,
    readKept: (documentId) => kept.get(documentId) ?? null,
    writeKept: (k) => void kept.set(k.documentId, { ...k }),
    clearKept: (documentId) => void kept.delete(documentId),
    read: (documentId) => all.get(documentId) ?? null,
    // Stored as text, as a browser would, so nothing is shared by accident.
    write: (backup) => void all.set(backup.documentId, JSON.parse(JSON.stringify(backup)) as Backup),
    clear: (documentId) => void all.delete(documentId),
  };
}

export const hasPending = (backup: Backup) => backup.sending !== null || backup.queue.length > 0;

export type Restore =
  /** Nothing was left over. */
  | { kind: "none" }
  /**
   * Unsent writing that fits the server's copy: here is the document with it
   * put back, and the items to send, exactly as they were first recorded.
   */
  | { kind: "resume"; content: DocJSON; sending: PendingBatch | null; queue: LogItem[] }
  /** Writing that cannot go back into the log. It is kept, to be read and copied. */
  | { kind: "kept"; text: string; reason: "refused" | "changed-elsewhere" | "does-not-fit" };

/** The plain text of a document, one block to a line. */
export function docText(content: DocJSON): string {
  const doc = PMNode.fromJSON(schema, content);
  return doc.textBetween(0, doc.content.size, "\n", " ");
}

/**
 * Decide what to do with a backup when a document is opened. `server` is the
 * document as the server has it now.
 */
export function restoreBackup(server: { content: DocJSON; version: number; lastBatchId: string | null }, backup: Backup | null): Restore {
  if (!backup) return { kind: "none" };
  const serverText = docText(server.content).trim();
  const keep = (reason: "refused" | "changed-elsewhere" | "does-not-fit"): Restore =>
    backup.text.trim() === "" || backup.text.trim() === serverText ? { kind: "none" } : { kind: "kept", text: backup.text, reason };

  if (backup.refused) return keep("refused");
  if (!hasPending(backup)) return { kind: "none" };

  let sending = backup.sending;
  if (sending && server.lastBatchId === sending.batchId) {
    // The batch did arrive; only the reply was lost. What is left is the queue.
    sending = null;
  } else if (server.version !== backup.version) {
    return keep("changed-elsewhere");
  }

  let doc: PMNode;
  try {
    doc = PMNode.fromJSON(schema, server.content);
    for (const item of [...(sending?.items ?? []), ...backup.queue]) {
      if (item.kind !== "tx") continue;
      for (const json of item.steps) {
        const result = Step.fromJSON(schema, json).apply(doc);
        if (result.failed || !result.doc) throw new Error(result.failed ?? "step failed");
        doc = result.doc;
      }
    }
    doc.check();
  } catch {
    return keep("does-not-fit");
  }
  if (!sending && backup.queue.length === 0) return { kind: "none" };
  return { kind: "resume", content: doc.toJSON() as DocJSON, sending, queue: backup.queue };
}

/**
 * Open a document: fit any backup to the server's copy, and set aside
 * whatever cannot be fitted so that nothing overwrites it. Returns what the
 * editor should start from.
 */
export function openWithBackup(
  store: BackupStore,
  documentId: string,
  server: { content: DocJSON; version: number; lastBatchId: string | null },
  now: number,
): { content: DocJSON; pending: { sending: PendingBatch | null; queue: LogItem[] } | null; kept: Kept | null } {
  const restore = restoreBackup(server, store.read(documentId));
  let kept = store.readKept(documentId);
  if (restore.kind === "kept") {
    kept = { documentId, text: kept ? `${kept.text}\n\n${restore.text}` : restore.text, savedAt: now };
    store.writeKept(kept);
  }
  // The backup itself has been dealt with either way: carried on, set aside, or not needed.
  if (restore.kind !== "resume") store.clear(documentId);
  return restore.kind === "resume"
    ? { content: restore.content, pending: { sending: restore.sending, queue: restore.queue }, kept }
    : { content: server.content, pending: null, kept };
}

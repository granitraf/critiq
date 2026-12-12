/**
 * All database access for documents and their event logs. Server only.
 */
import { nanoid } from "nanoid";
import { db } from "@/server/db";
import { applyItems, docFromJSON, RuleViolation } from "@/features/provenance/server/apply";
import type { Batch, EventType, LoggedEvent } from "@/features/provenance/protocol";
import { buildReport, type Report } from "@/features/provenance/report";
import { countText, type Flat } from "@/features/provenance/rules";
import { EMPTY_DOC, type DocJSON } from "@/features/provenance/schema";
import { gateBatch } from "@/features/game/clock";

export const MAX_TITLE_LENGTH = 120;
const OPENING_LENGTH = 420;

export type DocumentSummary = {
  id: string;
  title: string;
  updatedAt: Date;
  chars: number;
  words: number;
  pastedPct: number;
  /** The first few lines of text, for previews. */
  opening: string;
  /** All of the text, lines joined by newlines (for the archive's web of shared words). */
  text: string;
  /** Set when the piece belongs to the daily game. */
  photoId: string | null;
  gameDay: string | null;
  /** For a timed piece: its score once completed, or null while it is open. Undefined for an untimed one. */
  score?: number | null;
};

export async function listDocuments(ownerId: string): Promise<DocumentSummary[]> {
  const rows = await db.document.findMany({
    where: { ownerId },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      updatedAt: true,
      content: true,
      photoId: true,
      gameDay: true,
      challenge: { select: { score: true, completedAt: true } },
    },
  });
  return rows.map((row) => {
    const doc = docFromJSON(JSON.parse(row.content));
    const count = countText(doc);
    const chars = count.typed + count.pasted;
    const text = doc.textBetween(0, doc.content.size, "\n");
    return {
      id: row.id,
      title: row.title,
      updatedAt: row.updatedAt,
      chars,
      words: countWords(doc),
      pastedPct: chars ? (count.pasted / chars) * 100 : 0,
      opening: text.slice(0, OPENING_LENGTH),
      text,
      photoId: row.photoId,
      gameDay: row.gameDay,
      score: row.challenge ? (row.challenge.completedAt ? row.challenge.score : null) : undefined,
    };
  });
}

export async function createDocument(ownerId: string) {
  return db.document.create({
    data: { ownerId, content: JSON.stringify(EMPTY_DOC), shareId: nanoid(16) },
  });
}

/**
 * The person's piece for a game day, created on first call. There is only
 * ever one per person per day (the database enforces it), so pressing
 * "start" twice, or in two tabs, lands on the same piece. A new piece is a
 * timed challenge of `durationMs`; its clock starts with the first edit.
 */
export async function getOrCreateDailyDocument(ownerId: string, gameDay: string, photoId: string, durationMs: number) {
  const existing = await db.document.findUnique({ where: { ownerId_gameDay: { ownerId, gameDay } } });
  if (existing) return existing;
  try {
    return await db.document.create({
      data: {
        ownerId,
        gameDay,
        photoId,
        content: JSON.stringify(EMPTY_DOC),
        shareId: nanoid(16),
        challenge: { create: { ownerId, gameDay, photoId, durationMs } },
      },
    });
  } catch (err) {
    // Lost a race with another request: the other one made it.
    const made = await db.document.findUnique({ where: { ownerId_gameDay: { ownerId, gameDay } } });
    if (made) return made;
    throw err;
  }
}

export async function getDailyDocument(ownerId: string, gameDay: string) {
  return db.document.findUnique({ where: { ownerId_gameDay: { ownerId, gameDay } }, include: { challenge: true } });
}

export async function getDocument(id: string) {
  return db.document.findUnique({ where: { id } });
}

export async function getDocumentByShareId(shareId: string) {
  return db.document.findUnique({ where: { shareId } });
}

/** Change the title. It is not part of the writing log. */
export async function updateDocumentSettings(id: string, changes: { title?: string }) {
  const data: { title?: string } = {};
  if (changes.title !== undefined) data.title = changes.title.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_LENGTH);
  return db.document.update({ where: { id }, data });
}

export type AppendResult =
  /** `closed`: a timed piece has reached its deadline; nothing more will be accepted. */
  | { ok: true; version: number; closed?: boolean }
  | { ok: false; status: 404 }
  /** A timed piece that is finished, or past its deadline. Not an error: there is simply no more writing. */
  | { ok: false; status: 423 }
  | { ok: false; status: 409; version: number }
  | { ok: false; status: 422; code: string; message: string };

class VersionConflict extends Error {}

/**
 * Validate a batch of log items against the stored document and, if every
 * rule holds, append the events and store the resulting document in one
 * database transaction. This is the only way a document's content changes.
 */
export async function appendBatch(documentId: string, ownerId: string, batch: Batch): Promise<AppendResult> {
  try {
    return await db.$transaction(async (tx): Promise<AppendResult> => {
      const doc = await tx.document.findUnique({ where: { id: documentId } });
      if (!doc || doc.ownerId !== ownerId) return { ok: false, status: 404 };
      // A retry of a batch we already stored: answer as before, change nothing.
      if (doc.lastBatchId === batch.batchId) return { ok: true, version: doc.version };
      if (doc.version !== batch.version) return { ok: false, status: 409, version: doc.version };

      // A timed piece: the server's clock decides what is still let in.
      const now = Date.now();
      let items = batch.items;
      let closed = false;
      const challenge = await tx.challenge.findUnique({ where: { documentId } });
      if (challenge) {
        const gate = gateBatch(
          {
            durationMs: challenge.durationMs,
            startedAt: challenge.startedAt?.getTime() ?? null,
            clientStartedAt: challenge.clientStartedAt?.getTime() ?? null,
            completedAt: challenge.completedAt?.getTime() ?? null,
          },
          batch.items,
          now,
        );
        if (gate.verdict === "closed") return { ok: false, status: 423 };
        items = gate.items;
        closed = gate.closed;
        if (gate.start || (gate.late && !challenge.late)) {
          await tx.challenge.update({
            where: { id: challenge.id },
            data: {
              ...(gate.start
                ? {
                    startedAt: new Date(gate.start.startedAt),
                    deadlineAt: new Date(gate.start.startedAt + challenge.durationMs),
                    clientStartedAt: new Date(gate.start.clientStartedAt),
                  }
                : {}),
              ...(gate.late ? { late: true } : {}),
            },
          });
        }
      }

      const last = await tx.event.findFirst({
        where: { documentId },
        orderBy: { seq: "desc" },
        select: { clientTime: true },
      });
      const { state, events } = applyItems(
        {
          doc: docFromJSON(JSON.parse(doc.content)),
          clipboard: doc.clipboard ? (JSON.parse(doc.clipboard) as Flat) : null,
          lastTime: last ? last.clientTime.getTime() : 0,
        },
        items,
        now,
      );

      await tx.event.createMany({
        data: events.map((event, i) => ({
          documentId,
          seq: doc.version + i,
          type: event.type,
          clientTime: new Date(event.t),
          payload: JSON.stringify(event.payload),
        })),
      });
      const version = doc.version + events.length;
      const updated = await tx.document.updateMany({
        where: { id: documentId, version: doc.version },
        data: {
          content: JSON.stringify(state.doc.toJSON()),
          clipboard: state.clipboard ? JSON.stringify(state.clipboard) : null,
          version,
          lastBatchId: batch.batchId,
          updatedAt: new Date(),
        },
      });
      if (updated.count !== 1) throw new VersionConflict();
      return { ok: true, version, closed };
    });
  } catch (err) {
    if (err instanceof RuleViolation) return { ok: false, status: 422, code: err.code, message: err.message };
    if (err instanceof VersionConflict) {
      const doc = await db.document.findUnique({ where: { id: documentId }, select: { version: true } });
      return { ok: false, status: 409, version: doc?.version ?? 0 };
    }
    throw err;
  }
}

export async function loadEvents(documentId: string): Promise<LoggedEvent[]> {
  const rows = await db.event.findMany({
    where: { documentId },
    orderBy: { seq: "asc" },
    select: { seq: true, type: true, clientTime: true, payload: true },
  });
  return rows.map((row) => ({
    seq: row.seq,
    type: row.type as EventType,
    t: row.clientTime.getTime(),
    payload: JSON.parse(row.payload) as Record<string, unknown>,
  }));
}

export async function getReport(doc: { id: string; content: string }): Promise<Report> {
  const events = await loadEvents(doc.id);
  return buildReport(events, countText(docFromJSON(JSON.parse(doc.content))));
}

/** Words in a document, counted the way the editor's toolbar counts them. */
export function countWords(doc: ReturnType<typeof docFromJSON>): number {
  const text = doc.textBetween(0, doc.content.size, " ").trim();
  return text ? text.split(/\s+/).length : 0;
}

export const wordsInContent = (content: string) => countWords(docFromJSON(JSON.parse(content)));

export function parseContent(content: string): DocJSON {
  return JSON.parse(content) as DocJSON;
}

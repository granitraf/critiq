import { cookies, headers } from "next/headers";
import { cache } from "react";
import { auth } from "./auth";
import { db } from "./db";
import { isWriterId, newWriterId, WRITER_COOKIE } from "./writer";

/**
 * Before writer cookies, everyone was this one user. Its pieces go to the
 * first browser that turns up afterwards (on a machine that was only ever
 * used by one person, that is its owner), and then the user is removed.
 */
const LEGACY_USER_ID = "local-user";
let legacySettled = false;

/**
 * Who is asking. The single place that decides it; every caller checks
 * document ownership against the writer returned here.
 *
 * Signed in: the writer linked to the account. The first time an account is
 * seen it takes over this browser's writer, pieces and all, so everything
 * written before making the account is kept. Signing in somewhere that
 * already has pieces of its own brings those over to the account too.
 *
 * Not signed in: the writer named by this browser's cookie (src/proxy.ts
 * makes sure there is one).
 *
 * Asked once per request however many parts of the page want it.
 */
export const getCurrentUser = cache(async () => {
  const browserId = (await cookies()).get(WRITER_COOKIE)?.value;
  if (!isWriterId(browserId)) throw new Error("This request has no writer cookie. Check that src/proxy.ts runs for this path.");
  if (!legacySettled) await claimLegacyPieces(browserId);

  const session = await getSession();
  if (session) return writerForAccount(session.user, browserId);
  return db.user.upsert({ where: { id: browserId }, update: {}, create: { id: browserId, name: "Writer" } });
});

/** The signed-in account, if there is one. */
export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

async function writerForAccount(account: { id: string; name: string }, browserId: string) {
  const linked = await db.user.findUnique({ where: { authUserId: account.id } });
  if (linked) {
    if (linked.id !== browserId) await bringOver(browserId, linked.id);
    return linked;
  }

  // A new account: this browser's writer becomes its writer, unless that
  // writer already belongs to a different account.
  const browser = await db.user.upsert({ where: { id: browserId }, update: {}, create: { id: browserId, name: "Writer" } });
  if (browser.authUserId === null) {
    const claimed = await db.user
      .updateMany({ where: { id: browser.id, authUserId: null }, data: { authUserId: account.id, name: account.name } })
      .catch(() => null);
    if (claimed?.count) return { ...browser, authUserId: account.id, name: account.name };
  }
  try {
    return await db.user.create({ data: { id: newWriterId(), name: account.name, authUserId: account.id } });
  } catch {
    // Another request linked a writer to this account at the same moment.
    return db.user.findUniqueOrThrow({ where: { authUserId: account.id } });
  }
}

/**
 * Moves the pieces this browser wrote without an account over to the
 * account's writer. A piece for a game day the account already has a piece
 * for stays where it is (one piece per person per day).
 */
async function bringOver(fromId: string, toId: string) {
  const from = await db.user.findUnique({ where: { id: fromId }, select: { authUserId: true, documents: { select: { id: true, gameDay: true } } } });
  if (!from || from.authUserId !== null || from.documents.length === 0) return;
  const taken = new Set((await db.document.findMany({ where: { ownerId: toId, gameDay: { not: null } }, select: { gameDay: true } })).map((d) => d.gameDay));
  const ids = from.documents.filter((d) => d.gameDay === null || !taken.has(d.gameDay)).map((d) => d.id);
  if (ids.length === 0) return;
  await db
    .$transaction([
      db.document.updateMany({ where: { id: { in: ids }, ownerId: fromId }, data: { ownerId: toId } }),
      db.challenge.updateMany({ where: { documentId: { in: ids }, ownerId: fromId }, data: { ownerId: toId } }),
    ])
    .catch((err) => console.error("Could not bring this browser's pieces over to the account:", err));
}

async function claimLegacyPieces(ownerId: string) {
  try {
    const legacy = await db.user.findUnique({ where: { id: LEGACY_USER_ID }, select: { id: true } });
    if (legacy) {
      await db.user.upsert({ where: { id: ownerId }, update: {}, create: { id: ownerId, name: "Writer" } });
      await db.$transaction([
        db.document.updateMany({ where: { ownerId: LEGACY_USER_ID }, data: { ownerId } }),
        db.challenge.updateMany({ where: { ownerId: LEGACY_USER_ID }, data: { ownerId } }),
        db.user.delete({ where: { id: LEGACY_USER_ID } }),
      ]);
    }
  } catch (err) {
    // Another request claimed them at the same moment. Nothing is lost either way.
    if (await db.user.findUnique({ where: { id: LEGACY_USER_ID }, select: { id: true } })) {
      console.error("Could not hand over the pieces written before writer cookies:", err);
      return;
    }
  }
  legacySettled = true;
}

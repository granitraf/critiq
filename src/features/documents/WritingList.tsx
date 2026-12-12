import Image from "next/image";
import Link from "next/link";
import { formatGameDay, getPhoto, thumbSrc } from "@/features/game/daily";
import { formatPercent, formatShortDay, plural } from "@/lib/format";
import type { DocumentSummary } from "./store";

/** Where a piece opens: its results once it has a score, otherwise the editor. */
export const pieceHref = (doc: Pick<DocumentSummary, "id" | "score">) => (typeof doc.score === "number" ? `/d/${doc.id}/results` : `/d/${doc.id}`);

/** A piece's title, or what to call it without one. */
export const pieceTitle = (doc: Pick<DocumentSummary, "title" | "gameDay">) => doc.title || (doc.gameDay ? "Untitled piece" : "Untitled");

/** "Sat 12 Dec": the game day it was written for, or the day a blank page was last changed. */
export const pieceDay = (doc: Pick<DocumentSummary, "gameDay" | "updatedAt">) =>
  doc.gameDay ? formatGameDay(doc.gameDay).replace(/ \d{4}$/, "") : formatShortDay(doc.updatedAt);

/**
 * One row per piece: the title in bold, its photo the size of the text, then
 * the day, the words and how much was typed, in grey. Pointed at, a row lifts
 * onto white with a drop shadow. Used on the home page and in the archive.
 */
export function WritingList({ docs, className = "" }: { docs: DocumentSummary[]; className?: string }) {
  return (
    <ul className={`writing-list ${className}`}>
      {docs.map((doc) => {
        const photo = getPhoto(doc.photoId);
        return (
          <li key={doc.id}>
            <Link href={pieceHref(doc)} className="writing-row">
              <span className="writing-title">{pieceTitle(doc)}</span>
              {photo ? <Image src={thumbSrc(photo)} alt="" width={360} height={240} unoptimized className="writing-thumb" /> : null}
              <span className="writing-meta">
                {pieceDay(doc)}
                {doc.chars > 0 ? (
                  <>
                    <span aria-hidden> &middot; </span>
                    {plural(doc.words, "word")}
                    <span aria-hidden> &middot; </span>
                    {formatPercent(100 - doc.pastedPct)} typed
                  </>
                ) : (
                  <>
                    <span aria-hidden> &middot; </span>
                    empty
                  </>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

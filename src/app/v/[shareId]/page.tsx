import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Brand } from "@/features/brand/Brand";
import { Heading } from "@/features/brand/Type";
import { DocRenderer } from "@/features/documents/DocRenderer";
import { getDocumentByShareId, getReport, parseContent } from "@/features/documents/store";
import { formatGameDay, getPhoto } from "@/features/game/daily";
import { Photo } from "@/features/game/Photo";
import { ReportView } from "@/features/provenance/ReportView";
import { formatDateTime, formatPercent } from "@/lib/format";

type Props = { params: Promise<{ shareId: string }> };

/** The public, read-only page: final text, how it was written, and a replay. */
export default function SharedPage({ params }: Props) {
  return (
    <div className="min-h-screen pb-24">
      <Suspense fallback={<p className="mx-auto max-w-[44rem] px-5 pt-24 text-ink-faint">Opening…</p>}>
        <Shared params={params} />
      </Suspense>
    </div>
  );
}

async function Shared({ params }: Props) {
  const { shareId } = await params;
  const doc = await getDocumentByShareId(shareId);
  if (!doc) notFound();
  const report = await getReport(doc);
  const hasPasted = report.chars.pasted > 0;
  const photo = getPhoto(doc.photoId);

  return (
    <>
      <header className="mx-auto flex max-w-[68rem] items-center justify-between gap-3 px-5 py-4">
        <Link href="/" aria-label="critiq front page">
          <Brand size="sm" />
        </Link>
        <p className="label">Read-only</p>
      </header>

      <div className="mx-auto grid max-w-[68rem] gap-12 px-5 pt-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-16 lg:pt-10">
        <article className="min-w-0 lg:max-w-[44rem]">
          {photo ? <Photo photo={photo} alt="The photograph this piece is about" priority className="mb-8" /> : null}
          <h1 className="doc-title text-[2rem] sm:text-[2.5rem]">{doc.title || "Untitled"}</h1>
          <p className="mt-3 font-[family-name:var(--font-ui)] text-[0.84rem] text-ink-faint">
            {photo && doc.gameDay ? `Written about the photo of ${formatGameDay(doc.gameDay)}` : "Written in critiq"} · last edited{" "}
            {formatDateTime(doc.updatedAt)}
            {report.chars.total > 0 ? ` · ${formatPercent(report.chars.typedPct)} typed` : ""}
          </p>
          {hasPasted ? (
            <p className="mt-2 font-[family-name:var(--font-ui)] text-[0.84rem] text-ink-soft">
              Text <span className="pasted-swatch">highlighted like this</span> was pasted in, not typed.
            </p>
          ) : null}
          <div className="mt-9">
            {report.chars.total > 0 ? <DocRenderer doc={parseContent(doc.content)} /> : <p className="text-ink-faint">This document is empty.</p>}
          </div>
        </article>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <p className="label">The record</p>
          <Heading size="lg" className="mt-1.5">
            How this was written
          </Heading>
          <span className="rule rule-heavy mt-3" aria-hidden />
          <Link href={`/v/${shareId}/replay`} className="btn mt-5 w-full">
            <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
              <path d="M6 4.300v11.400a.800.800 0 001.220.680l9.100-5.700a.800.800 0 000-1.360l-9.100-5.700A.800.800 0 006 4.300z" />
            </svg>
            Watch it being written
          </Link>
          <div className="mt-7">
            <ReportView report={report} />
          </div>
          <p className="mt-6 text-[0.78rem] leading-[1.5] text-ink-faint">
            These figures come from a keystroke-level log kept on the critiq server while the document was written. The log records typing, pasting and window
            focus. It cannot see what the writer was looking at.
          </p>
        </aside>
      </div>
    </>
  );
}

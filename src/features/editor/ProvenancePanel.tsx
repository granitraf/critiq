"use client";

import { useCallback, useEffect, useState } from "react";
import type { Report } from "@/features/provenance/report";
import { ReportView } from "@/features/provenance/ReportView";
import { Heading } from "@/features/brand/Type";

/**
 * Slide-over panel with the live provenance report for the open document.
 * It saves any unsent edits first, so the numbers match what is on screen.
 */
export function ProvenancePanel({ documentId, flush, onClose }: { documentId: string; flush: () => Promise<void>; onClose: () => void }) {
  const [report, setReport] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      await flush();
      const res = await fetch(`/api/documents/${documentId}/report`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setReport((await res.json()) as Report);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [documentId, flush]);

  useEffect(() => {
    // Fetch-on-open: state is only set after the awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label="Provenance report">
      <button type="button" className="absolute inset-0 cursor-default bg-ink/25" aria-label="Close report" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-md flex-col border-l-2 border-ink bg-paper">
        <header className="px-5 pt-5 pb-1 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="label">The record</p>
              <Heading size="md" className="mt-1.5">
                How this was written
              </Heading>
            </div>
            <div className="-mr-2 flex items-center">
              <button type="button" className="quiet-btn" onClick={() => void load()} disabled={loading}>
                {loading ? "Checking…" : "Refresh"}
              </button>
              <button type="button" className="quiet-btn" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
          <span className="rule rule-heavy mt-3" aria-hidden />
        </header>
        <div className="flex-1 overflow-y-auto px-5 pt-4 pb-10 sm:px-6">
          {failed ? (
            <p className="text-warn">Could not load the report. Check your connection and press Refresh.</p>
          ) : report ? (
            <ReportView report={report} />
          ) : (
            <p className="text-ink-faint">Reading the writing log…</p>
          )}
        </div>
      </aside>
    </div>
  );
}

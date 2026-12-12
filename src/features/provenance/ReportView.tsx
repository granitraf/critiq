import { Heading } from "@/features/brand/Type";
import type { Report } from "./report";
import type { ProcessVerdict } from "./score";
import { formatDuration, formatNumber, formatPercent, plural } from "@/lib/format";

/**
 * The provenance summary. Plain presentational component: it renders the
 * same in the editor's side panel and on the public page. Laid out like a
 * ledger (ruled rows).
 */

const VERDICT: Record<ProcessVerdict, { label: string; tone: string }> = {
  organic: { label: "Looks composed", tone: "text-good" },
  mixed: { label: "Mixed signals", tone: "text-ink" },
  "transcription-like": { label: "Looks transcribed", tone: "text-warn" },
  insufficient: { label: "Not enough typing yet", tone: "text-ink-faint" },
};

function Row({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b-2 border-line py-2.5">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="text-right">
        <span className="font-bold tabular-nums">{value}</span>
        {detail ? <span className="block text-[0.78rem] text-ink-faint">{detail}</span> : null}
      </dd>
    </div>
  );
}

export function ReportView({ report }: { report: Report }) {
  const { chars, time, pastes, focus, edits, process } = report;
  const verdict = VERDICT[process.verdict];
  const empty = chars.total === 0;

  return (
    <div>
      {/* Typed vs pasted */}
      <section aria-label="Typed versus pasted">
        <div className="flex items-end justify-between gap-3">
          <Heading as="p" size="lg" className="min-w-0 flex-1">
            {empty ? "Nothing written yet" : `${formatPercent(chars.typedPct)} typed`}
          </Heading>
          {!empty ? <p className="shrink-0 pb-1.5 text-ink-soft">{formatPercent(chars.pastedPct)} pasted</p> : null}
        </div>
        <div
          className="bar mt-2"
          role="img"
          aria-label={`${formatPercent(chars.typedPct)} of the final text was typed, ${formatPercent(chars.pastedPct)} was pasted`}
        >
          <div className="bar-typed" style={{ width: `${chars.typedPct}%` }} />
          <div className="bar-pasted" style={{ width: `${chars.pastedPct}%` }} />
        </div>
        <p className="mt-2.5 text-[0.8rem] text-ink-faint">
          {formatNumber(chars.typed)} typed and {formatNumber(chars.pasted)} pasted characters in the final text.
        </p>
      </section>

      {/* The numbers */}
      <dl className="mt-5 border-t-2 border-line">
        <Row label="Active writing time" value={formatDuration(time.activeMs)} detail={time.sessions > 1 ? `over ${time.sessions} sittings` : undefined} />
        <Row
          label="Pastes"
          value={formatNumber(pastes.count)}
          detail={pastes.count ? `${formatNumber(pastes.chars)} characters, largest ${formatNumber(pastes.largest)}` : undefined}
        />
        <Row label="Left the window" value={plural(focus.leaves, "time")} detail={focus.leaves ? `${formatDuration(focus.awayMs)} away in total` : undefined} />
        <Row label="Deletions" value={formatNumber(edits.deletions)} detail={`${formatNumber(edits.deletedChars)} characters removed`} />
        <Row label="Revisions" value={formatNumber(edits.revisions)} detail="returns to earlier text" />
        <Row label="Undo / redo" value={`${formatNumber(edits.undos)} / ${formatNumber(edits.redos)}`} detail={plural(edits.cursorJumps, "cursor jump")} />
      </dl>

      {/* Process score */}
      <section className="mt-8" aria-label="Process score">
        <span className="rule" aria-hidden />
        <div className="mt-4 flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="label">Process score</p>
            <Heading as="p" size="md" className={`mt-1 ${verdict.tone}`}>
              {verdict.label}
            </Heading>
          </div>
          <p className="flex shrink-0 items-baseline gap-1.5">
            <span className="head head-xl tabular-nums">{process.score === null ? "–" : process.score}</span>
            <span className="text-[0.84rem] text-ink-faint">/ 100</span>
          </p>
        </div>
        <p className="mt-2 leading-[1.5] text-ink-soft">{process.summary}</p>
        {process.warnings.map((warning) => (
          <p key={warning} className="mt-2 leading-[1.5] text-warn">
            {warning}
          </p>
        ))}
        <ul className="mt-5 space-y-3.5">
          {process.signals.map((signal) => (
            <li key={signal.id}>
              <div className="flex items-baseline justify-between gap-3 text-[0.86rem]">
                {signal.label}
                <span className="shrink-0 tabular-nums text-ink-faint">
                  {signal.points} / {signal.max}
                </span>
              </div>
              <div className="mt-1.5 h-1 bg-line">
                <div className="h-full bg-ink" style={{ width: `${(signal.points / signal.max) * 100}%` }} />
              </div>
              <p className="mt-1 text-[0.78rem] text-ink-faint">{signal.value}</p>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-[0.78rem] leading-[1.5] text-ink-faint">
          The score measures how the text was typed: pauses, deletions and going back count as signs of composing. It is a hint, not proof.
        </p>
      </section>
    </div>
  );
}

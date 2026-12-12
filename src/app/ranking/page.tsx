import { redirect } from "next/navigation";
import { Heading } from "@/features/brand/Type";
import { RANKING_BINS, RANKING_PIECES, spread, standing } from "@/features/ranking/ranking";
import { latestScores, writerAverages } from "@/features/ranking/ranking.server";
import { SiteShell } from "@/features/site/SiteNav";
import { plural } from "@/lib/format";
import { getCurrentUser, getSession } from "@/server/current-user";

export const metadata = { title: "Ranking · critiq" };

export default function RankingPage() {
  return (
    <SiteShell current="ranking">
      <Ranking />
    </SiteShell>
  );
}

/**
 * Where the writer stands: their average score over their latest pieces, and
 * that average marked on the spread of every writer's. For accounts only.
 */
async function Ranking() {
  if (!(await getSession())) redirect("/account");
  // Everyone's averages are asked for at the same time as who is reading, not after.
  const reader = getCurrentUser();
  const [writer, all, scores] = await Promise.all([reader, writerAverages(), reader.then((w) => latestScores(w.id))]);
  const mine = all.find((w) => w.ownerId === writer.id);
  const averages = all.map((w) => w.average);
  const bars = spread(averages);
  const tallest = Math.max(1, ...bars);
  const place = mine ? standing(mine.average, averages) : null;

  return (
    <>
      <p className="label">Ranking</p>
      <Heading as="h1" size="xl" className="mt-2">
        {mine ? "Where you stand" : "Not ranked yet"}
      </Heading>
      <span className="rule rule-heavy mt-4" aria-hidden />

      {mine && place ? (
        <div className="ranking mt-8">
          <div>
            <p className="label">Your average · last {mine.pieces === 1 ? "piece" : `${mine.pieces} pieces`}</p>
            <p className="ranking-score">
              <b>{mine.average.toFixed(2)}</b>
              <span> / 100</span>
            </p>
            <p className="ranking-place">
              {place.writers === 1
                ? "You are the first writer on the ranking."
                : `No. ${place.place} of ${place.writers} writers${place.aheadOfPct === null ? "" : ` · ahead of ${Math.round(place.aheadOfPct)}%`}`}
            </p>
          </div>
          <div className="ranking-chart" role="img" aria-label={`The spread of every writer’s average score, with yours at ${mine.average.toFixed(2)}`}>
            {bars.map((count, i) => (
              <i key={i} style={{ height: `${(count / tallest) * 100}%` }} data-empty={count === 0 || undefined} />
            ))}
            <span className="ranking-you" style={{ left: `${mine.average}%` }}>
              <em>You</em>
            </span>
            <div className="ranking-axis" aria-hidden>
              <span>0</span>
              <span>50</span>
              <span>100</span>
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-8 text-ink-soft">Finish today&rsquo;s photo and your score puts you on the ranking.</p>
      )}

      {scores.length > 0 ? (
        <section className="mt-16" aria-labelledby="scores-heading">
          <Heading id="scores-heading" size="lg">
            Your last {scores.length === 1 ? "score" : `${scores.length} scores`}
          </Heading>
          <span className="rule mt-3" aria-hidden />
          <ol className="ranking-scores mt-6">
            {scores.map((s) => (
              <li key={s.gameDay}>
                <b>{s.score}</b>
                <span>{s.gameDay.slice(5).replace("-", "/")}</span>
              </li>
            ))}
          </ol>
          {scores.length < RANKING_PIECES ? (
            <p className="fine mt-4">
              The average is taken over your latest {RANKING_PIECES} pieces. {plural(RANKING_PIECES - scores.length, "more piece")} and it is a full one.
            </p>
          ) : (
            <p className="fine mt-4">Each new piece pushes the oldest of the {RANKING_PIECES} out, so the average follows how you are writing now.</p>
          )}
        </section>
      ) : null}

      <p className="fine mt-12">
        Everyone&rsquo;s average is taken over their latest {RANKING_PIECES} finished pieces, in {RANKING_BINS} bars from 0 to 100. Pieces finished after the
        deadline are left out.
      </p>
    </>
  );
}

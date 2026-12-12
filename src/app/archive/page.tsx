import { redirect } from "next/navigation";
import { Suspense } from "react";
import { archiveViews } from "@/features/archive/Archive";
import { ArchiveViews, ViewTabsLoading } from "@/features/archive/ArchiveViews";
import { Heading } from "@/features/brand/Type";
import { listDocuments } from "@/features/documents/store";
import { getToday } from "@/features/game/today";
import { SiteShell } from "@/features/site/SiteNav";
import { getCurrentUser, getSession } from "@/server/current-user";

export const metadata = { title: "Archive · critiq" };

export default function ArchivePage() {
  return (
    <SiteShell current="archive">
      <p className="label">Archive</p>
      <Heading as="h1" size="xl" className="mt-2">
        Everything you have written
      </Heading>
      <span className="rule rule-heavy mt-4" aria-hidden />
      <Suspense
        fallback={
          <>
            <ViewTabsLoading />
            <div className="mt-5 h-40 bg-paper-deep" aria-busy="true" aria-label="Loading your writing" />
          </>
        }
      >
        <YourArchive />
      </Suspense>
    </SiteShell>
  );
}

/** Everything the writer has written, viewed as a list, a square, a web or a calendar. For accounts only. */
async function YourArchive() {
  if (!(await getSession())) redirect("/account");
  const [docs, today] = await Promise.all([getCurrentUser().then((writer) => listDocuments(writer.id)), getToday()]);
  return <ArchiveViews views={archiveViews(docs, today.key)} />;
}

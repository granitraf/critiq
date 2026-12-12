import { redirect } from "next/navigation";
import { Archive, toView, ViewTabs } from "@/features/archive/Archive";
import { Heading } from "@/features/brand/Type";
import { listDocuments } from "@/features/documents/store";
import { SiteShell } from "@/features/site/SiteNav";
import { getCurrentUser, getSession } from "@/server/current-user";

export const metadata = { title: "Archive · critiq" };

type Search = Promise<{ view?: string }>;

export default function ArchivePage({ searchParams }: { searchParams: Search }) {
  return (
    <SiteShell current="archive">
      <YourArchive searchParams={searchParams} />
    </SiteShell>
  );
}

/** Everything the writer has written, viewed as a list, a square, a web or a calendar. For accounts only. */
async function YourArchive({ searchParams }: { searchParams: Search }) {
  if (!(await getSession())) redirect("/account");
  const [docs, search] = await Promise.all([listDocuments((await getCurrentUser()).id), searchParams]);
  const view = toView(search.view);
  return (
    <>
      <p className="label">Archive</p>
      <Heading as="h1" size="xl" className="mt-2">
        Everything you have written
      </Heading>
      <span className="rule rule-heavy mt-4" aria-hidden />
      <ViewTabs current={view} />
      <Archive docs={docs} view={view} />
    </>
  );
}

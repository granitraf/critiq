"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toView, viewHref, VIEWS, type ViewId } from "./views";

/**
 * The archive's tabs and whichever view is showing. All four views arrive
 * drawn, so changing between them is immediate and asks the server nothing;
 * the address is kept in step so a view can still be linked to.
 */
export function ArchiveViews({ views }: { views: Record<ViewId, React.ReactNode> }) {
  const [view, setView] = useState<ViewId>(toView(useSearchParams().get("view")));
  return (
    <>
      <nav className="view-tabs" aria-label="Ways to view your writing">
        {VIEWS.map(({ id, label }) => (
          <a
            key={id}
            href={viewHref(id)}
            aria-current={id === view ? "page" : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              setView(id);
              window.history.replaceState(null, "", viewHref(id));
            }}
          >
            {label}
          </a>
        ))}
      </nav>
      {views[view]}
    </>
  );
}

/** The tabs alone, while the pieces are being fetched. */
export function ViewTabsLoading() {
  return (
    <nav className="view-tabs" aria-label="Ways to view your writing">
      {VIEWS.map(({ id, label }) => (
        <a key={id} href={viewHref(id)}>
          {label}
        </a>
      ))}
    </nav>
  );
}

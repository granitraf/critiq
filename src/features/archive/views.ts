/** The ways an archive can be looked at. The one showing is in the address (?view=web), so each can be linked to. */
export const VIEWS = [
  { id: "list", label: "List" },
  { id: "square", label: "Square" },
  { id: "web", label: "Web" },
  { id: "calendar", label: "Calendar" },
] as const;

export type ViewId = (typeof VIEWS)[number]["id"];

export const toView = (value: string | null | undefined): ViewId => VIEWS.find((v) => v.id === value)?.id ?? "list";

export const viewHref = (view: ViewId) => (view === "list" ? "/archive" : `/archive?view=${view}`);

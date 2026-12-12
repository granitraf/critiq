"use client";

import { useFormStatus } from "react-dom";

/** A form's button that says so, and cannot be pressed again, while its action runs. */
export function PendingButton({
  children,
  busy,
  className = "btn btn-sm",
  disabled = false,
}: {
  children: React.ReactNode;
  busy: string;
  className?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={disabled || pending}>
      {pending ? busy : children}
    </button>
  );
}

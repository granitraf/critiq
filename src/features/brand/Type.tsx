import type { ElementType, ReactNode } from "react";

/**
 * Interface type: plain Helvetica Neue, set large and tightly tracked. The
 * classes are explained in globals.css.
 */

/** A header. `size` picks the type size. */
export function Heading({
  as: Tag = "h2",
  size = "md",
  className = "",
  id,
  children,
}: {
  as?: ElementType;
  size?: "xl" | "lg" | "md" | "sm";
  className?: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <Tag id={id} className={`head head-${size} ${className}`}>
      {children}
    </Tag>
  );
}

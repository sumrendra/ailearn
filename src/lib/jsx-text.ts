import { isValidElement, type ReactNode } from "react";

/** Reads topic content (JSX) as data, for the search index and the interview page. */
export const kids = (n: ReactNode): ReactNode => (isValidElement<{ children?: ReactNode }>(n) ? n.props.children : null);

export function textOf(n: ReactNode): string {
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(textOf).join("");
  return isValidElement(n) ? textOf(kids(n)) : "";
}

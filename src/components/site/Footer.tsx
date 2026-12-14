import type { ReactNode } from "react";

export function Footer({ children }: { children?: ReactNode }) {
  return (
    <footer style={{ padding: "40px 0 56px", color: "var(--muted)", fontSize: 13, borderTop: "1px solid var(--line)" }}>
      <div className="wrap">{children ?? "AILearn · No account needed."}</div>
    </footer>
  );
}

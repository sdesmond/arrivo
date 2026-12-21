"use client";

interface RailPanelProps {
  header: string;
  meta?: string;
  children: React.ReactNode;
}

export function RailPanel({ header, meta, children }: RailPanelProps) {
  return (
    <div
      className="rounded-[10px] overflow-hidden mb-3"
      style={{ border: "1px solid var(--line)", background: "var(--bg)" }}
    >
      <div
        className="flex items-center justify-between px-4 py-2.5"
        style={{ borderBottom: "1px solid var(--line)", background: "var(--surface)" }}
      >
        <span style={{ fontSize: "var(--fs-13)", fontWeight: "var(--fw-semibold)", color: "var(--fg)" }}>{header}</span>
        {meta && (
          <span
            style={{
              fontFamily: "var(--font-mono-family, ui-monospace)",
              fontSize: "var(--fs-9-5)",
              fontWeight: "var(--fw-medium)",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--fg-3)",
            }}
          >
            {meta}
          </span>
        )}
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

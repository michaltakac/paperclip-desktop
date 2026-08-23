import type { ReactNode } from "react";
import type { PillVariant } from "../lib/status";

export function Card({
  title,
  hint,
  action,
  children,
  className = "",
}: {
  title?: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`card ${className}`}>
      {(title || action) && (
        <div className="card__head">
          <div>
            {title && <div className="card__title">{title}</div>}
            {hint && <div className="card__hint">{hint}</div>}
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

export function Pill({
  variant = "muted",
  children,
  dot = false,
}: {
  variant?: PillVariant;
  children: ReactNode;
  dot?: boolean;
}) {
  return (
    <span className={`pill pill--${variant}`}>
      {dot && <span className="dot" style={{ background: "currentColor" }} />}
      {children}
    </span>
  );
}

export function StatCard({
  label,
  value,
  sub,
  dotColor,
  accent,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  dotColor?: string;
  accent?: string;
}) {
  return (
    <div className="stat">
      <div className="stat__label">
        {dotColor && <span className="stat__dot" style={{ background: dotColor }} />}
        {label}
      </div>
      <div className="stat__value" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
      {sub && <div className="stat__sub">{sub}</div>}
    </div>
  );
}

export function BarRow({
  label,
  value,
  max,
  display,
  color = "linear-gradient(90deg, var(--accent), #b08bff)",
  leading,
}: {
  label: string;
  value: number;
  max: number;
  display: string;
  color?: string;
  leading?: ReactNode;
}) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="barrow">
      <div className="barrow__label">
        {leading}
        {label}
      </div>
      <div className="barrow__track">
        <div className="barrow__fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <div className="barrow__value">{display}</div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="center-fill" style={{ flexDirection: "column", gap: 14 }}>
      <div className="spinner spinner--lg" />
      <div className="faint" style={{ fontSize: 13 }}>
        {label}
      </div>
    </div>
  );
}

export function Avatar({ name, color, size = 32 }: { name: string; color: string; size?: number }) {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        display: "grid",
        placeItems: "center",
        fontWeight: 700,
        fontSize: size * 0.4,
        color: "#fff",
        background: `linear-gradient(135deg, ${color}, ${color}aa)`,
        flexShrink: 0,
      }}
    >
      {letters || "?"}
    </div>
  );
}

// Reusable HUD panel chrome: corner brackets, a draggable title bar, and
// collapse / close controls. Pure presentation — position is owned by the page.

import { useRef, useState, type ReactNode } from "react";

interface HudPanelProps {
  title: string;
  x: number;
  y: number;
  width: number;
  /** Stage element used to clamp dragging within bounds. */
  boundsRef: React.RefObject<HTMLElement | null>;
  onMove: (x: number, y: number) => void;
  onClose: () => void;
  children: ReactNode;
}

export function HudPanel({ title, x, y, width, boundsRef, onMove, onClose, children }: HudPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const grabRef = useRef<{ dx: number; dy: number } | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    grabRef.current = { dx: e.clientX - x, dy: e.clientY - y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const grab = grabRef.current;
    const bounds = boundsRef.current;
    const panel = panelRef.current;
    if (!grab) return;
    let nx = e.clientX - grab.dx;
    let ny = e.clientY - grab.dy;
    if (bounds && panel) {
      nx = Math.max(0, Math.min(nx, bounds.clientWidth - panel.offsetWidth));
      ny = Math.max(0, Math.min(ny, bounds.clientHeight - 44)); // keep the bar grabbable
    }
    onMove(nx, ny);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    grabRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  return (
    <section ref={panelRef} className="hud-panel" style={{ left: x, top: y, width }}>
      <span className="hud-panel__bracket tl" />
      <span className="hud-panel__bracket tr" />
      <span className="hud-panel__bracket bl" />
      <span className="hud-panel__bracket br" />
      <header
        className="hud-panel__bar"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <span className="hud-panel__title">{title}</span>
        <div className="hud-panel__actions">
          <button title={collapsed ? "Expand" : "Collapse"} onClick={() => setCollapsed((c) => !c)}>
            {collapsed ? "+" : "–"}
          </button>
          <button title="Hide panel" onClick={onClose}>
            ×
          </button>
        </div>
      </header>
      {!collapsed && <div className="hud-panel__body">{children}</div>}
    </section>
  );
}

// Bottom control dock: toggle panels on/off, cycle the color theme, reset layout.

import { IconRefresh } from "../components/icons";
import type { HudTheme, PanelDef, PanelState } from "./usePanelLayout";

export function HudDock({
  defs,
  panels,
  theme,
  onToggle,
  onCycleTheme,
  onReset,
}: {
  defs: PanelDef[];
  panels: Record<string, PanelState>;
  theme: HudTheme;
  onToggle: (id: string) => void;
  onCycleTheme: () => void;
  onReset: () => void;
}) {
  return (
    <div className="hud-dock">
      <span className="hud-dock__label">PANELS</span>
      {defs.map((def) => (
        <button
          key={def.id}
          className={`hud-dock__btn ${panels[def.id]?.visible ? "on" : ""}`}
          onClick={() => onToggle(def.id)}
          title={`${panels[def.id]?.visible ? "Hide" : "Show"} ${def.title}`}
        >
          <span className="hud-dock__dot" />
          {def.title}
        </button>
      ))}
      <span className="hud-dock__sep" />
      <button className="hud-dock__btn" onClick={onCycleTheme} title="Cycle color theme">
        <span className="hud-dock__swatch" />
        {theme.toUpperCase()}
      </button>
      <button className="hud-dock__btn" onClick={onReset} title="Reset layout">
        <IconRefresh size={13} />
        RESET
      </button>
    </div>
  );
}

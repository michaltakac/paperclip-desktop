// Drives the HUD: per-panel visibility + position (stored as 0..1 ratios so the
// layout survives window resizes) and the active color theme. Persisted locally.

import { useCallback, useEffect, useState } from "react";

export type HudTheme = "cyan" | "amber" | "green";
export const HUD_THEMES: HudTheme[] = ["cyan", "amber", "green"];

/** Globe / Three.js accent per theme (CSS owns the rest via [data-theme]). */
export const THEME_HEX: Record<HudTheme, string> = {
  cyan: "#36d6ff",
  amber: "#ffb24d",
  green: "#43f5a0",
};

export interface PanelDef {
  id: string;
  title: string;
  /** Panel width in px (height is content-driven). */
  width: number;
  /** Default left/top edge as a fraction of the stage (0..1). */
  defaultXr: number;
  defaultYr: number;
  defaultVisible?: boolean;
}

export interface PanelState {
  xr: number;
  yr: number;
  visible: boolean;
}

interface PersistShape {
  panels: Record<string, PanelState>;
  theme: HudTheme;
}

const STORAGE_KEY = "hud:layout:v1";

function defaultsFor(defs: PanelDef[]): Record<string, PanelState> {
  const out: Record<string, PanelState> = {};
  for (const d of defs) {
    out[d.id] = { xr: d.defaultXr, yr: d.defaultYr, visible: d.defaultVisible ?? true };
  }
  return out;
}

function load(defs: PanelDef[]): PersistShape {
  const base: PersistShape = { panels: defaultsFor(defs), theme: "cyan" };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<PersistShape>;
    return {
      theme: parsed.theme && HUD_THEMES.includes(parsed.theme) ? parsed.theme : base.theme,
      // Keep only known panels; fall back to defaults for ones added since.
      panels: Object.fromEntries(
        defs.map((d) => [d.id, parsed.panels?.[d.id] ?? base.panels[d.id]]),
      ),
    };
  } catch {
    return base;
  }
}

/**
 * `defs` must be referentially stable (declare it at module scope).
 */
export function usePanelLayout(defs: PanelDef[]) {
  const [panels, setPanels] = useState<Record<string, PanelState>>(() => load(defs).panels);
  const [theme, setTheme] = useState<HudTheme>(() => load(defs).theme);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ panels, theme } satisfies PersistShape));
    } catch {
      /* ignore quota / private mode */
    }
  }, [panels, theme]);

  const setPosition = useCallback((id: string, xr: number, yr: number) => {
    setPanels((prev) => ({ ...prev, [id]: { ...prev[id], xr, yr } }));
  }, []);

  const toggle = useCallback((id: string) => {
    setPanels((prev) => ({ ...prev, [id]: { ...prev[id], visible: !prev[id].visible } }));
  }, []);

  const reset = useCallback(() => {
    setPanels(defaultsFor(defs));
    setTheme("cyan");
  }, [defs]);

  const cycleTheme = useCallback(() => {
    setTheme((t) => HUD_THEMES[(HUD_THEMES.indexOf(t) + 1) % HUD_THEMES.length]);
  }, []);

  return { panels, theme, setPosition, toggle, reset, cycleTheme };
}

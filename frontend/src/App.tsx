import { useState, useEffect, useMemo, useRef, useCallback, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { useWebSocket, type Telegram, type ConnectionStateEvent } from './hooks/useWebSocket';
import { parseViewUrl } from './utils/viewUrl';
import {
  isEmbedded,
  loadWorkspace,
  saveWorkspace,
  parseMonitorSearch,
  applyWorkspaceUrl,
  buildMonitorSearch,
  sameWorkspaceApartFromLayout,
  workspaceFromSearch,
  DEFAULT_WORKSPACE,
  type WorkspaceState,
  type WorkspaceView,
} from './utils/workspaceState';
import {
  loadUiState,
  saveUiState,
  DEFAULT_UI_STATE,
} from './utils/uiState';
import { DeviceStatusOverlay } from './components/DeviceStatusOverlay';
import { TelegramTable, type SortConfig, type SortKey, type ListGotoRequest } from './components/TelegramTable';
import { expandWithDeltaContext } from './utils/deltaContextExpansion';
import { activeQuickFilter } from './utils/quickFilter';
import { anchorKey } from './utils/anchorKey';
import { readSortConfigPref, writeSortConfigPref, toggleSortLevel, sortTelegrams } from './utils/sortConfig';
import { LayoutDashboard, History, Settings, Play, Pause, Download, Trash2, SlidersHorizontal, LineChart, BarChart2, Building2, Database, AlertTriangle, Sun, Moon, Monitor, FolderInput, Send, Sparkles, Clock, List, Plus, X } from 'lucide-react';
import { getPref, setPref } from './utils/prefs';
import { getLabel, getFileName } from './utils/labels';
import { useTheme } from './hooks/useTheme';
import { apiUrl, wsUrl } from './utils/basePath';
import { HistoryLoader } from './components/HistoryLoader';
import { useTelegramCache } from './hooks/useTelegramCache';
import { rangeToMs } from './utils/historyLoad';
import { HistorySearch } from './components/HistorySearch';
import { ImportExportView } from './components/ImportExportView';
import { Visualizer } from './components/Visualizer';
import { FilterPanel } from './components/FilterPanel';
import { ResizablePane } from './components/ResizablePane';
import { ProjectUploadWizard } from './components/ProjectUploadWizard';
import { KeysUploadWizard } from './components/KeysUploadWizard';
import { LastSeenOverlay } from './components/LastSeenOverlay';
import { StatisticsOverlay } from './components/StatisticsOverlay';
import { BuildingOverlay, type DeviceNode } from './components/BuildingOverlay';
import { DatabaseOverlay } from './components/DatabaseOverlay';
import {
  WriteToBusPanel,
  type CtrlSendRequest,
  type SendPanelTopRowHint,
} from './components/WriteToBusPanel';
import { DptCatalogProvider } from './components/DptCatalogContext';
import { UpdateNotification } from './components/UpdateNotification';
import { LegacyTimestampBanner } from './components/LegacyTimestampBanner';
import { LoginScreen } from './components/LoginScreen';
import { AuthSettings } from './components/AuthSettings';
import { useAuthStatus, loginRequired } from './hooks/useAuthStatus';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import {
  DEFAULT_FILTERS,
  countFilterOptions,
  effectiveDeltaContext,
  hasActiveFilters,
  enabledFilters,
  pruneDisabled,
  countSelections,
  matchesTelegram,
  type ActiveFilters,
  type FilterOptions,
} from './types/filters';

declare const __APP_VERSION__: string;

// Remembers the latest version the user already dismissed, so the popup shows
// once per new release rather than on every load.
const DISMISSED_UPDATE_PREF = 'dismissed_update_version';

const EMPTY_FILTER_OPTIONS: FilterOptions = { sources: [], targets: [], types: [], dpts: [], ga_group_names: {}, pa_line_names: {} };

// Monitor-internal panels (#374). Building/Statistics are workspace tabs now.
// 'list' is the default every panel's close (X) returns to.
type MainPanel = 'list' | 'visualizer' | 'lastseen';

const MAIN_PANELS: { id: MainPanel; label: string; icon: typeof List }[] = [
  { id: 'list', label: 'Telegram List', icon: List },
  { id: 'visualizer', label: 'Visualization', icon: LineChart },
  { id: 'lastseen', label: 'Last Seen Values', icon: Clock },
];

// Segmented switch across the five main panels, marking the active one (#374).
const PanelSwitch = ({ active, onChange }: { active: MainPanel; onChange: (p: MainPanel) => void }) => (
  <div
    role="tablist"
    aria-label="Main panel"
    style={{
      display: 'flex', alignItems: 'center', gap: '0.15rem',
      padding: '0.2rem', borderRadius: '8px',
      background: 'var(--bg-subtle)', border: '1px solid var(--border-color)',
    }}
  >
    {MAIN_PANELS.map(({ id, label, icon: Icon }) => {
      const isActive = id === active;
      return (
        <button
          key={id}
          role="tab"
          aria-selected={isActive}
          onClick={() => onChange(id)}
          title={label}
          className="icon-button"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '0.4rem', borderRadius: '6px',
            background: isActive ? 'rgba(99,102,241,0.15)' : 'transparent',
            color: isActive ? 'var(--accent-primary)' : 'var(--text-dim)',
          }}
        >
          <Icon size={18} />
        </button>
      );
    })}
  </div>
);

/** Fixed workspace tabs (monitors are dynamic instances). */
type FixedWorkspaceTab = 'settings' | 'building' | 'statistics' | 'send';

type WorkspaceSelection =
  | { kind: 'fixed'; id: FixedWorkspaceTab }
  | { kind: 'monitor'; id: string };

const PRIMARY_MONITOR_ID = 'm1';

function selectionKey(sel: WorkspaceSelection): string {
  return sel.kind === 'monitor' ? `monitor:${sel.id}` : sel.id;
}

function monitorLabel(index: number): string {
  return index === 0 ? 'Monitor' : `Monitor ${index + 1}`;
}

/** Sections inside the workspace Settings tab (ex-NavDropdown entries). */
type SettingsSection = 'settings' | 'import' | 'database';

const SETTINGS_SECTIONS: {
  id: SettingsSection;
  label: string;
  icon: typeof Settings;
}[] = [
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'import', label: 'Import / Export', icon: FolderInput },
  { id: 'database', label: 'Database Maintenance', icon: Database },
];

/** Fixed tab strip order before dynamic monitors + add. */
const FIXED_WORKSPACE_TABS: {
  id: FixedWorkspaceTab;
  label: string;
  icon?: typeof Settings;
}[] = [
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'building', label: 'Building', icon: Building2 },
  { id: 'statistics', label: 'Statistics', icon: BarChart2 },
  { id: 'send', label: 'Send / read telegrams', icon: Send },
];

/** Continuous card-silhouette focus path: panel + tab ear, open only under the tab. */
const buildWorkspaceFocusPath = (
  w: number,
  h: number,
  tabLeft: number,
  tabRight: number,
  tabTop: number,
  seamY: number,
  radius = 8,
): string => {
  const inset = 0.5;
  const x0 = inset;
  const y0 = inset;
  const x1 = Math.max(inset, w - inset);
  const y1 = Math.max(inset, h - inset);
  const l = Math.min(Math.max(tabLeft, x0), x1);
  const r = Math.min(Math.max(tabRight, x0), x1);
  const top = Math.min(Math.max(tabTop, y0), seamY);
  const seam = Math.min(Math.max(seamY, top), y1);
  const rad = Math.min(radius, Math.max(0, (r - l) / 2), Math.max(0, seam - top));
  // Clockwise outer silhouette; no segment across the tab bottom (l→r at seam).
  return [
    `M ${x0} ${seam}`,
    `L ${l} ${seam}`,
    `L ${l} ${top + rad}`,
    `Q ${l} ${top} ${l + rad} ${top}`,
    `L ${r - rad} ${top}`,
    `Q ${r} ${top} ${r} ${top + rad}`,
    `L ${r} ${seam}`,
    `L ${x1} ${seam}`,
    `L ${x1} ${y1}`,
    `L ${x0} ${y1}`,
    'Z',
  ].join(' ');
};

const WorkspaceControl = ({
  active,
  onSelect,
  children,
  showSend = false,
  monitorTabs,
  onAddMonitor,
  onCloseMonitor,
}: {
  active: WorkspaceSelection;
  onSelect: (sel: WorkspaceSelection) => void;
  children: ReactNode;
  /** When false, the Send tab is hidden (write not enabled). */
  showSend?: boolean;
  monitorTabs: { id: string }[];
  /** Returns the new monitor id. */
  onAddMonitor: () => string;
  onCloseMonitor: (id: string) => void;
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const tabpanelRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  // After window-frame resize/blur, block ring repaint until a tab is focused again.
  const suppressFocusRingRef = useRef(false);
  // Seam cutout under the connected tab (tablist border when not focused).
  const [seamCut, setSeamCut] = useState<{ left: number; width: number } | null>(null);
  // Single SVG path for the focus silhouette (no corner gaps from pieced borders).
  const [focusRing, setFocusRing] = useState<{
    w: number;
    h: number;
    d: string;
  } | null>(null);

  const fixedTabs = showSend
    ? FIXED_WORKSPACE_TABS
    : FIXED_WORKSPACE_TABS.filter((t) => t.id !== 'send');
  const activeKey = selectionKey(active);
  const tabCount = fixedTabs.length + monitorTabs.length + 1; // + add

  type TabNavItem =
    | { key: string; kind: 'fixed'; id: FixedWorkspaceTab }
    | { key: string; kind: 'monitor'; id: string }
    | { key: 'add'; kind: 'add' };

  const navItems = useMemo((): TabNavItem[] => {
    const items: TabNavItem[] = fixedTabs.map((t) => ({
      key: t.id,
      kind: 'fixed' as const,
      id: t.id,
    }));
    for (const m of monitorTabs) {
      items.push({ key: `monitor:${m.id}`, kind: 'monitor', id: m.id });
    }
    items.push({ key: 'add', kind: 'add' });
    return items;
  }, [fixedTabs, monitorTabs]);

  const updateChromeMetrics = useCallback(() => {
    const root = rootRef.current;
    if (!root) {
      setSeamCut(null);
      setFocusRing(null);
      return;
    }
    const rootRect = root.getBoundingClientRect();
    const w = rootRect.width;
    const h = rootRect.height;

    const selectedEl = tabRefs.current[activeKey] ?? null;
    if (selectedEl) {
      const selRect = selectedEl.getBoundingClientRect();
      setSeamCut({
        left: Math.max(0, Math.round(selRect.left - rootRect.left)),
        width: Math.round(selRect.width),
      });
    } else {
      setSeamCut(null);
    }

    // Window chrome (resize/titlebar) can leave the tab as activeElement while the
    // document/window is inactive — never paint the silhouette then.
    if (suppressFocusRingRef.current || !document.hasFocus()) {
      setFocusRing(null);
      return;
    }

    // "+" is not a content tab — no SVG silhouette; glyph CSS owns its focus frame.
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && root.contains(activeEl) && activeEl.closest('.ws-tab-add')) {
      setFocusRing(null);
      return;
    }

    // During mousedown, focus moves before the panel switch (mouseup/click).
    const focusedEl = (
      activeEl?.classList.contains('ws-tab') && !activeEl.classList.contains('ws-tab-add')
        ? activeEl
        : null
    ) as HTMLElement | null;
    if (!focusedEl || !root.contains(focusedEl)) {
      setFocusRing(null);
      return;
    }
    const tabRect = focusedEl.getBoundingClientRect();
    const tabLeft = tabRect.left - rootRect.left;
    const tabWidth = tabRect.width;
    const tabTop = tabRect.top - rootRect.top;
    const seamY = tabRect.bottom - rootRect.top;
    setFocusRing({
      w,
      h,
      d: buildWorkspaceFocusPath(w, h, tabLeft, tabLeft + tabWidth, tabTop, seamY),
    });
  }, [activeKey]);

  const dropTabFocusRing = useCallback(() => {
    suppressFocusRingRef.current = true;
    setFocusRing(null);
    const el = document.activeElement;
    if (
      el instanceof HTMLElement
      && el.classList.contains('ws-tab')
      && !el.classList.contains('ws-tab-add')
    ) {
      el.blur();
    }
  }, []);

  const focusTabKey = useCallback((key: string) => {
    tabRefs.current[key]?.focus();
  }, []);

  const activateNavItem = useCallback((item: TabNavItem) => {
    if (item.kind === 'fixed') {
      onSelect({ kind: 'fixed', id: item.id });
    } else if (item.kind === 'monitor') {
      onSelect({ kind: 'monitor', id: item.id });
    }
    requestAnimationFrame(() => {
      focusTabKey(item.key);
      updateChromeMetrics();
    });
  }, [onSelect, focusTabKey, updateChromeMetrics]);

  const focusFirstInPanel = useCallback(() => {
    const panel = tabpanelRef.current;
    if (!panel) return;
    const candidates = panel.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    for (const el of candidates) {
      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      el.focus();
      return;
    }
  }, []);

  const onTablistKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Close affordance has its own keys; don't treat it as tab navigation.
    if (target.closest('.ws-tab-close')) return;
    const tabBtn = target.closest('.ws-tab') as HTMLElement | null;
    if (!tabBtn || !tabBtn.classList.contains('ws-tab')) return;

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const currentKey = tabBtn.classList.contains('ws-tab-add')
        ? 'add'
        : (Object.entries(tabRefs.current).find(([, el]) => el === tabBtn)?.[0] ?? activeKey);
      const idx = navItems.findIndex((item) => item.key === currentKey);
      if (idx < 0) return;
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const next = navItems[(idx + delta + navItems.length) % navItems.length];
      if (!next) return;
      if (next.kind === 'add') {
        setFocusRing(null);
        focusTabKey('add');
        requestAnimationFrame(updateChromeMetrics);
        return;
      }
      activateNavItem(next);
      return;
    }

    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      setFocusRing(null);
      focusFirstInPanel();
      requestAnimationFrame(updateChromeMetrics);
      return;
    }

    // Delete removes a closable monitor tab (extras only — the first monitor stays).
    if (e.key === 'Delete' && !tabBtn.classList.contains('ws-tab-add')) {
      const currentKey = Object.entries(tabRefs.current).find(([, el]) => el === tabBtn)?.[0] ?? activeKey;
      const navIdx = navItems.findIndex((n) => n.key === currentKey);
      const item = navIdx >= 0 ? navItems[navIdx] : undefined;
      if (!item || item.kind !== 'monitor') return;
      const monitorIdx = monitorTabs.findIndex((m) => m.id === item.id);
      if (monitorIdx <= 0) return;
      e.preventDefault();
      const focusAfter = navItems[navIdx - 1];
      onCloseMonitor(item.id);
      requestAnimationFrame(() => {
        if (focusAfter && focusAfter.kind !== 'add') activateNavItem(focusAfter);
        updateChromeMetrics();
      });
    }
  }, [
    navItems,
    activeKey,
    monitorTabs,
    activateNavItem,
    focusFirstInPanel,
    onCloseMonitor,
    updateChromeMetrics,
  ]);

  const selectFixed = useCallback((id: FixedWorkspaceTab) => {
    onSelect({ kind: 'fixed', id });
    requestAnimationFrame(updateChromeMetrics);
  }, [onSelect, updateChromeMetrics]);

  const selectMonitor = useCallback((id: string) => {
    onSelect({ kind: 'monitor', id });
    requestAnimationFrame(updateChromeMetrics);
  }, [onSelect, updateChromeMetrics]);

  useEffect(() => {
    updateChromeMetrics();
    const root = rootRef.current;
    if (!root) return;
    const ro = new ResizeObserver(() => updateChromeMetrics());
    ro.observe(root);
    // Viewport resize (window frame drag): drop tab focus — browsers often keep
    // activeElement on the tab while the silhouette should disappear.
    const onWindowResize = () => {
      dropTabFocusRing();
      updateChromeMetrics();
    };
    const onWindowBlur = () => {
      dropTabFocusRing();
    };
    const onWindowFocus = () => {
      updateChromeMetrics();
    };
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [updateChromeMetrics, dropTabFocusRing]);

  // Clicks on non-focusable panel chrome leave the tab focused — force blur so the ring drops.
  useEffect(() => {
    const isContentTab = (el: EventTarget | null): el is HTMLElement =>
      el instanceof HTMLElement
      && el.classList.contains('ws-tab')
      && !el.classList.contains('ws-tab-add');

    const onPointerDown = (e: PointerEvent) => {
      const focused = document.activeElement;
      if (!isContentTab(focused)) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const hitTab = target.closest('.ws-tab');
      if (hitTab && !hitTab.classList.contains('ws-tab-add')) return;
      dropTabFocusRing();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [dropTabFocusRing]);

  const cutLeft = seamCut?.left ?? 0;
  const cutWidth = seamCut?.width ?? 0;
  const tabFocused = focusRing != null;
  let zCursor = tabCount;

  return (
  <div
    ref={rootRef}
    data-workspace-control
    data-tab-focused={tabFocused ? 'true' : undefined}
    onFocusCapture={(e) => {
      const t = e.target;
      if (
        t instanceof HTMLElement
        && t.classList.contains('ws-tab')
        && !t.classList.contains('ws-tab-add')
      ) {
        suppressFocusRingRef.current = false;
      }
      updateChromeMetrics();
    }}
    onBlurCapture={(e) => {
      const leaving = e.target;
      // Any content-tab blur hides the ring immediately; focus on another
      // content tab rebuilds it via onFocusCapture / metrics rAF.
      if (
        leaving instanceof HTMLElement
        && leaving.classList.contains('ws-tab')
        && !leaving.classList.contains('ws-tab-add')
      ) {
        setFocusRing(null);
      }
      requestAnimationFrame(updateChromeMetrics);
    }}
    style={{
      position: 'relative',
      flex: 1,
      minHeight: 0,
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      ['--ws-cut-left' as string]: `${cutLeft}px`,
      ['--ws-cut-width' as string]: `${cutWidth}px`,
    }}
  >
    <style>{`
      [data-workspace-control] {
        /* Opaque stack so chrome matches whether it sits on panel or page. */
        --ws-chrome-bg:
          linear-gradient(
            color-mix(in srgb, var(--bg-subtle) 70%, transparent),
            color-mix(in srgb, var(--bg-subtle) 70%, transparent)
          ),
          var(--bg-dark);
        /* Selected tab / send-panel header fill. */
        --ws-tab-selected-bg:
          linear-gradient(var(--bg-panel), var(--bg-panel)),
          var(--bg-dark);
      }
      [data-workspace-control] .ws-tablist {
        position: relative;
        z-index: 1;
        display: flex;
        align-items: flex-end;
        flex-shrink: 0;
        padding: 0;
        background: var(--ws-chrome-bg);
        border-bottom: none;
      }
      [data-workspace-control] .ws-tabs-main {
        display: flex;
        align-items: flex-end;
        gap: 0;
        padding-top: 0.35rem;
        padding-left: 0.3rem;
        padding-right: 0.3rem;
        min-width: 0;
      }
      [data-workspace-control] .ws-brand {
        position: absolute;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        display: flex;
        align-items: center;
        gap: 0.5rem;
        pointer-events: none;
        z-index: 0;
      }
      [data-workspace-control] .ws-brand img {
        width: 18px;
        height: 18px;
      }
      [data-workspace-control] .ws-brand h1 {
        margin: 0;
        font-size: 1rem;
        font-weight: 700;
        letter-spacing: -0.02em;
        white-space: nowrap;
        line-height: 1.2;
        color: var(--text-main);
      }
      [data-workspace-control] .ws-tablist::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 1px;
        pointer-events: none;
        background:
          linear-gradient(var(--border-color), var(--border-color))
            0 0 / var(--ws-cut-left, 0px) 1px no-repeat,
          linear-gradient(var(--border-color), var(--border-color))
            calc(var(--ws-cut-left, 0px) + var(--ws-cut-width, 0px)) 0 /
            calc(100% - var(--ws-cut-left, 0px) - var(--ws-cut-width, 0px)) 1px no-repeat;
      }
      [data-workspace-control][data-tab-focused] .ws-tablist::after {
        opacity: 0;
      }
      [data-workspace-control] .ws-tab {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.25rem;
        margin-bottom: -1px;
        padding: 0.35rem 0.85rem 0.4rem;
        border: 1px solid var(--border-color);
        border-bottom-color: transparent;
        border-radius: 8px 8px 0 0;
        background:
          linear-gradient(
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%),
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%)
          ),
          var(--bg-dark);
        color: var(--text-dim);
        font-size: 0.82rem;
        font-weight: 600;
        cursor: pointer;
        z-index: var(--ws-tab-z, 0);
      }
      [data-workspace-control] .ws-tab.ws-tab-icon {
        /* Wide enough that only the opaque ears overlap, not the icons. */
        padding: 0.35rem 0.95rem;
        min-width: 2.75rem;
      }
      [data-workspace-control] .ws-tab.ws-tab-monitor {
        padding: 0.35rem 0.55rem 0.4rem 0.85rem;
        min-width: 0;
      }
      [data-workspace-control] .ws-tab + .ws-tab {
        margin-left: -0.35rem;
      }
      [data-workspace-control] .ws-tab:hover {
        color: var(--text-main);
      }
      [data-workspace-control] .ws-tab[aria-selected="true"] {
        z-index: 100;
        background: var(--ws-tab-selected-bg);
        border-bottom-color: transparent;
        color: var(--accent-primary);
      }
      [data-workspace-control]:has(.ws-tab:not(.ws-tab-add):focus:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:focus),
      [data-workspace-control]:has(.ws-tab:not(.ws-tab-add):active:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:active) {
        z-index: var(--ws-tab-z, 0);
        color: var(--text-dim);
        background:
          linear-gradient(
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%),
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%)
          ),
          var(--bg-dark);
      }
      /* Focus ring is the SVG silhouette — no per-side borders (avoids corner gaps). */
      [data-workspace-control] .ws-tab:not(.ws-tab-add):focus,
      [data-workspace-control] .ws-tab:not(.ws-tab-add):focus-visible,
      [data-workspace-control] .ws-tab:not(.ws-tab-add):active {
        outline: none;
        z-index: 101;
        background:
          linear-gradient(var(--bg-panel), var(--bg-panel)),
          var(--bg-dark);
        border-color: transparent;
        border-bottom-color: transparent;
        box-shadow: none;
        color: var(--text-main);
      }
      [data-workspace-control] .ws-tab[aria-selected="true"]:focus,
      [data-workspace-control] .ws-tab[aria-selected="true"]:focus-visible,
      [data-workspace-control] .ws-tab[aria-selected="true"]:active {
        color: var(--accent-primary);
        border-color: transparent;
        border-bottom-color: transparent;
      }
      [data-workspace-control] .ws-tab[aria-selected="true"]::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: -3px;
        height: 4px;
        pointer-events: none;
        background:
          linear-gradient(var(--bg-panel), var(--bg-panel)),
          var(--bg-dark);
      }
      [data-workspace-control]:has(.ws-tab:not(.ws-tab-add):focus:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:focus)::after,
      [data-workspace-control]:has(.ws-tab:not(.ws-tab-add):active:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:active)::after {
        content: none;
      }
      /* "+" keeps idle tab chrome; focus frames the glyph only (no SVG silhouette). */
      [data-workspace-control] .ws-tab-add:focus,
      [data-workspace-control] .ws-tab-add:focus-visible {
        outline: none;
        box-shadow: none;
        color: var(--text-main);
        border-color: var(--border-color);
        border-bottom-color: transparent;
        background:
          linear-gradient(
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%),
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%)
          ),
          var(--bg-dark);
      }
      [data-workspace-control] .ws-tab-add-glyph {
        display: inline-flex;
        line-height: 0;
        border-radius: 3px;
      }
      [data-workspace-control] .ws-tab-add:focus .ws-tab-add-glyph,
      [data-workspace-control] .ws-tab-add:focus-visible .ws-tab-add-glyph {
        outline: 1px solid var(--focus-ring);
        outline-offset: 3px;
      }
      [data-workspace-control] .ws-tab-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin: 0;
        padding: 0.05rem;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: inherit;
        cursor: pointer;
        opacity: 0.55;
        line-height: 0;
      }
      [data-workspace-control] .ws-tab-close:hover {
        opacity: 1;
        background: color-mix(in srgb, var(--text-main) 12%, transparent);
      }
      [data-workspace-control] .ws-tabpanel {
        position: relative;
        z-index: 0;
        background:
          linear-gradient(var(--bg-panel), var(--bg-panel)),
          var(--bg-dark);
      }
      [data-workspace-control] .ws-focus-ring {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        z-index: 5;
        overflow: visible;
      }
      [data-workspace-control] .ws-focus-ring path {
        fill: none;
        stroke: var(--focus-ring);
        stroke-width: 1;
        stroke-linejoin: round;
        stroke-linecap: square;
        vector-effect: non-scaling-stroke;
      }
    `}</style>
    <div className="ws-tablist">
      <div
        className="ws-tabs-main"
        role="tablist"
        aria-label="Workspace"
        onKeyDown={onTablistKeyDown}
      >
        {fixedTabs.map(({ id, label, icon: Icon }) => {
          const z = zCursor--;
          const selected = active.kind === 'fixed' && active.id === id;
          return (
          <button
            key={id}
            ref={(el) => { tabRefs.current[id] = el; }}
            type="button"
            role="tab"
            className={`ws-tab${Icon ? ' ws-tab-icon' : ''}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            aria-label={label}
            title={label}
            style={{
              ['--ws-tab-z' as string]: z,
            }}
            onClick={() => selectFixed(id)}
          >
            {Icon ? <Icon size={16} strokeWidth={2.25} aria-hidden /> : label}
          </button>
          );
        })}
        {monitorTabs.map(({ id }, index) => {
          const z = zCursor--;
          const label = monitorLabel(index);
          const selected = active.kind === 'monitor' && active.id === id;
          const closable = index > 0;
          const key = `monitor:${id}`;
          return (
          <button
            key={key}
            ref={(el) => { tabRefs.current[key] = el; }}
            type="button"
            role="tab"
            className={`ws-tab${closable ? ' ws-tab-monitor' : ' ws-tab-icon'}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            aria-label={label}
            title={label}
            style={{
              ['--ws-tab-z' as string]: z,
            }}
            onClick={() => selectMonitor(id)}
          >
            <LayoutDashboard size={16} strokeWidth={2.25} aria-hidden />
            {closable && <span>{label}</span>}
            {closable && (
              <span
                role="button"
                tabIndex={-1}
                className="ws-tab-close"
                title="Close monitor tab"
                aria-label={`Close ${label}`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onCloseMonitor(id);
                }}
                onMouseDown={(e) => {
                  // Keep focus on the tab strip; don't steal selection mid-click.
                  e.preventDefault();
                  e.stopPropagation();
                }}
              >
                <X size={12} strokeWidth={2.5} aria-hidden />
              </span>
            )}
          </button>
          );
        })}
        <button
          type="button"
          ref={(el) => { tabRefs.current.add = el; }}
          className="ws-tab ws-tab-icon ws-tab-add"
          tabIndex={-1}
          aria-label="Add monitor tab"
          title="Add monitor tab"
          style={{
            ['--ws-tab-z' as string]: zCursor--,
          }}
          onClick={() => {
            const id = onAddMonitor();
            requestAnimationFrame(() => {
              focusTabKey(`monitor:${id}`);
              updateChromeMetrics();
            });
          }}
        >
          <span className="ws-tab-add-glyph">
            <Plus size={16} strokeWidth={2.25} aria-hidden />
          </span>
        </button>
      </div>
      <div className="ws-brand">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" />
        <h1>Spectrum KNX</h1>
      </div>
    </div>
    {focusRing && (
      <svg
        className="ws-focus-ring"
        width={focusRing.w}
        height={focusRing.h}
        viewBox={`0 0 ${focusRing.w} ${focusRing.h}`}
        aria-hidden
      >
        <path d={focusRing.d} />
      </svg>
    )}
    <div
      ref={tabpanelRef}
      className="ws-tabpanel"
      role="tabpanel"
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {children}
    </div>
  </div>
  );
};

// Stable identity so passing "no flags" doesn't churn memo deps (#319).
const EMPTY_KEY_SET: ReadonlySet<string> = new Set();

/**
 * Settings-screen timestamp: locale date + time. ETS records its own
 * last-modified string, which is not always parseable — show it verbatim
 * rather than "Invalid Date" (#425).
 */
const formatSettingsDate = (value?: string | null): string | null => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
};

function App() {
  const [theme, setTheme] = useTheme();
  // A view shared via URL (#150) starts on the History tab with its filters applied.
  const [initialView] = useState(() => parseViewUrl(window.location.search));
  // Workspace restore (#211): a shared viz link wins; otherwise the HA
  // dashboard iframe restores from localStorage and a regular tab from the
  // view=monitor URL it maintains below.
  const [initialWorkspace] = useState(() =>
    initialView ? null : isEmbedded() ? loadWorkspace() : parseMonitorSearch(window.location.search),
  );
  const [initialUiState] = useState(() => loadUiState() ?? DEFAULT_UI_STATE);
  const [quickFilterOpen, setQuickFilterOpen] = useState(initialUiState.quickFilter.open);
  const [quickFilterEnabled, setQuickFilterEnabled] = useState(initialUiState.quickFilter.enabled);
  const [quickPatterns, setQuickPatterns] = useState(initialUiState.quickFilter.patterns);
  const [listFollow, setListFollow] = useState(initialUiState.listFollow);
  const [listAnchorKey, setListAnchorKey] = useState<string | null>(initialUiState.listAnchorKey);
  const [infoBarOpen, setInfoBarOpen] = useState(initialUiState.infoBarOpen);
  const [zoomRange, setZoomRange] = useState<[number, number] | null>(initialUiState.zoomRange);
  const [statsSearch, setStatsSearch] = useState(initialUiState.statsSearch);
  const [buildingSearch, setBuildingSearch] = useState(initialUiState.buildingSearch);
  const [lastSeenLimit, setLastSeenLimit] = useState(initialUiState.lastSeenLimit);
  const [lastSeenLive, setLastSeenLive] = useState(initialUiState.lastSeenLive);
  const [lastSeenSearch, setLastSeenSearch] = useState(initialUiState.lastSeenSearch);
  // Master enable/disable of the filter set (#370): when off the list shows all
  // telegrams while activeFilters is preserved.
  const [filtersEnabled, setFiltersEnabled] = useState(initialUiState.filtersEnabled);
  const [activeTab, setActiveTab] = useState<'live' | 'history' | 'import'>(
    initialView ? 'history' : initialWorkspace?.tab ?? 'live',
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(
    initialWorkspace?.view === 'database' ? 'database' : 'settings',
  );
  const [isFilterOpen, setIsFilterOpen] = useState(initialWorkspace?.filterOpen ?? true);
  // The active main panel within Group Monitor (#374). Replaces the former
  // isVisualizerOpen/isLastSeenOpen/isStatisticsOpen/isBuildingOpen booleans with
  // one selector so exactly one panel is active and every close returns to 'list'.
  const [activePanel, setActivePanel] = useState<MainPanel>(() => {
    const view = initialWorkspace?.view;
    if (view === 'visualizer' || view === 'lastseen') return view;
    return 'list';
  });
  const isVisualizerOpen = activePanel === 'visualizer';
  const isLastSeenOpen = activePanel === 'lastseen';
  const [monitorTabs, setMonitorTabs] = useState<{ id: string }[]>([{ id: PRIMARY_MONITOR_ID }]);
  const monitorSeqRef = useRef(1);
  const [workspaceSel, setWorkspaceSel] = useState<WorkspaceSelection>(() => {
    if (initialWorkspace?.view === 'database') return { kind: 'fixed', id: 'settings' };
    if (initialWorkspace?.view === 'building') return { kind: 'fixed', id: 'building' };
    if (initialWorkspace?.view === 'statistics') return { kind: 'fixed', id: 'statistics' };
    return { kind: 'monitor', id: PRIMARY_MONITOR_ID };
  });
  const goMonitor = useCallback((id?: string) => {
    setWorkspaceSel({
      kind: 'monitor',
      id: id ?? PRIMARY_MONITOR_ID,
    });
  }, []);
  const addMonitorTab = useCallback(() => {
    monitorSeqRef.current += 1;
    const id = `m${monitorSeqRef.current}`;
    setMonitorTabs((tabs) => [...tabs, { id }]);
    setWorkspaceSel({ kind: 'monitor', id });
    return id;
  }, []);
  const closeMonitorTab = useCallback((id: string) => {
    setMonitorTabs((tabs) => {
      if (tabs.length <= 1 || tabs[0]?.id === id) return tabs;
      const next = tabs.filter((t) => t.id !== id);
      setWorkspaceSel((sel) => {
        if (sel.kind === 'monitor' && sel.id === id) {
          return { kind: 'monitor', id: next[0]?.id ?? PRIMARY_MONITOR_ID };
        }
        return sel;
      });
      return next;
    });
  }, []);
  const [lastSeenAddresses, setLastSeenAddresses] = useState<string[]>(initialWorkspace?.lastSeenAddresses ?? []);
  const [lastSeenMode, setLastSeenMode] = useState<'ga' | 'pa'>(initialWorkspace?.lastSeenMode ?? 'ga');
  const [statusDevice, setStatusDevice] = useState<DeviceNode | null>(null);
  const [latestTelegram, setLatestTelegram] = useState<Telegram | null>(null);
  const [isDatabaseOpen, setIsDatabaseOpen] = useState(initialWorkspace?.view === 'database');

  const openWorkspaceSettings = useCallback((section: SettingsSection = 'settings') => {
    setSettingsSection(section);
    setWorkspaceSel({ kind: 'fixed', id: 'settings' });
    setIsSettingsOpen(false);
    setIsDatabaseOpen(section === 'database');
    setActiveTab('live');
  }, []);

  /** Top send-panel row hint for TT send-icon blue (cleared when leaving Send tab). */
  const [sendPanelTopHint, setSendPanelTopHint] = useState<SendPanelTopRowHint | null>(null);
  /** Ctrl-click send-icon request consumed by WriteToBusPanel (clear or insert top row). */
  const [ctrlSendRequest, setCtrlSendRequest] = useState<CtrlSendRequest | null>(null);
  const ctrlSendNonceRef = useRef(0);
  const [backendVersion, setBackendVersion] = useState<string>('loading...');
  const [projectStatus, setProjectStatus] = useState<{
    upload_feature_active: boolean;
    upload_writable: boolean;
    project_loaded: boolean;
    upload_required: boolean;
  } | null>(null);
  const [isUploadWizardOpen, setIsUploadWizardOpen] = useState(false);
  const [isKeysWizardOpen, setIsKeysWizardOpen] = useState(false);
  const [knxkeysStatus, setKnxkeysStatus] = useState<{ upload_feature_active: boolean; knxkeys_found: boolean } | null>(null);
  const { status: authStatus, reload: reloadAuth } = useAuthStatus();
  const updateInfo = useUpdateCheck();
  const [isUpdateOpen, setIsUpdateOpen] = useState(false);
  const [updateClosed, setUpdateClosed] = useState(false);
  // Version the user has already been shown, read once at mount. Kept in state
  // (not re-read) so persisting "seen" below doesn't retract the popup mid-view.
  const [seenUpdateVersion] = useState(() => getPref(DISMISSED_UPDATE_PREF));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [serverConfig, setServerConfig] = useState<any>(null);
  const writeEnabled = !!serverConfig?.status?.write_enabled;
  const isSendOpen = workspaceSel.kind === 'fixed' && workspaceSel.id === 'send' && writeEnabled;
  const isMonitorOpen = workspaceSel.kind === 'monitor';
  const fixedTab = workspaceSel.kind === 'fixed' ? workspaceSel.id : null;

  useEffect(() => {
    if (!writeEnabled && workspaceSel.kind === 'fixed' && workspaceSel.id === 'send') {
      goMonitor();
      setSendPanelTopHint(null);
      setCtrlSendRequest(null);
    }
  }, [writeEnabled, workspaceSel, goMonitor]);

  // ── Settings & Persistence ──────────────────────────────────────────────────
  const [loadLimit, setLoadLimit] = useState(Number(getPref('loadLimit') || 100000));
  const [visibleColumns, setVisibleColumns] = useState<{ [key: string]: boolean }>(() => {
    try {
      const cookie = getPref('visibleColumns');
      if (cookie) return JSON.parse(cookie);
    } catch {
      // Ignore cookie parsing errors
    }
    return {
      time: true, delta: true, source: true, sourceName: true,
      target: true, targetName: true, type: true, dpt: true, data: true, value: true,
    };
  });
  const [rateMode, setRateMode] = useState<'s' | 'm' | 'h'>((getPref('rateMode') as 's' | 'm' | 'h') || 's');
  // Restore the browser telegram cache (and fill the gap from the backend) on
  // startup. On by default; when off the view starts empty and shows only live
  // telegrams and manual history loads (#246).
  const [restoreOnStartup, setRestoreOnStartup] = useState(() => getPref('restoreOnStartup') !== 'false');

  const [isHistoryLoaderOpen, setIsHistoryLoaderOpen] = useState(false);
  const [selectedVisualizationTargets, setSelectedVisualizationTargets] = useState<string[]>(
    initialView?.plot ?? initialWorkspace?.plot ?? [],
  );

  // ── Live State ──────────────────────────────────────────────────────────────
  // Buffer + IndexedDB cache + coverage bookkeeping (#246): cached telegrams
  // reappear instantly after a reload and only the gaps are fetched (#211).
  const {
    telegrams: liveTelegrams,
    addLive,
    setConnected: setCacheConnected,
    setPaused: setCachePaused,
    pausedCount,
    loadRange,
    isLoading: isHistoryLoading,
    loadError: historyLoadError,
    clear: clearTelegrams,
  } = useTelegramCache(loadLimit, restoreOnStartup);
  const [isPaused, setIsPaused] = useState(false);

  // ── Rate Estimation ─────────────────────────────────────────────────────────
  const [busRate, setBusRate] = useState(0);
  const arrivalTimesRef = useRef<number[]>([]);

  // ── Filter State ────────────────────────────────────────────────────────────
  const [filterOptions, setFilterOptions] = useState<FilterOptions>(EMPTY_FILTER_OPTIONS);
  const [activeFilters, setActiveFilters] = useState<ActiveFilters>(
    initialView?.filters ?? initialWorkspace?.filters ?? DEFAULT_FILTERS,
  );

  // The Visualization is independent of the main filter (#361): editing the
  // filter changes only the telegram list, never the plotted target selection.
  const handleFiltersChange = useCallback((newFilters: ActiveFilters | ((prev: ActiveFilters) => ActiveFilters)) => {
    // Every change passes through here, so a removed entry also loses its
    // switched-off marker (#437) and cannot come back switched off later.
    setActiveFilters(prev => pruneDisabled(typeof newFilters === 'function' ? newFilters(prev) : newFilters));
  }, []);
  // The filters in effect: selections minus the ones switched off (#437).
  const appliedFilters = useMemo(() => enabledFilters(activeFilters), [activeFilters]);

  const refreshServerConfig = useCallback(() => {
    fetch(apiUrl('/api/server/config'))
      .then(r => r.json())
      .then(data => setServerConfig(data))
      .catch(err => console.error("Failed to load server config", err));
  }, []);

  // Load filter options from backend on mount
  useEffect(() => {
    fetch(apiUrl('/api/filter-options'))
      .then(r => r.json())
      .then(data => setFilterOptions({
        sources: data.sources || [],
        targets: data.targets || [],
        types: data.types || ['Write', 'Read', 'Response'],
        dpts: data.dpts || [],
        ga_group_names: data.ga_group_names || {},
        pa_line_names: data.pa_line_names || {},
      }))
      .catch(() => {
        // Fallback: populate only the static types
        setFilterOptions(prev => ({ ...prev, types: ['Write', 'Read', 'Response'] }));
      });

    // Load backend version
    fetch(apiUrl('/api/version'))
      .then(r => r.json())
      .then(data => setBackendVersion(data.version || 'unknown'))
      .catch(() => setBackendVersion('error'));

    // Load project status
    fetch(apiUrl('/api/project/status'))
      .then(r => r.json())
      .then(data => {
        setProjectStatus(data);
        if (data.upload_required) {
          setIsUploadWizardOpen(true);
        }
      })
      .catch(err => console.error("Failed to check project status", err));

    // Load knxkeys status
    fetch(apiUrl('/api/knxkeys/status'))
      .then(r => r.json())
      .then(data => setKnxkeysStatus(data))
      .catch(err => console.error("Failed to check knxkeys status", err));

    // Load server config
    refreshServerConfig();
  }, [refreshServerConfig]);

  // A new release the user hasn't been shown yet (seenUpdateVersion is frozen
  // at mount, so it stays true for the session once detected). Auto-shows once;
  // updateClosed hides it after the user dismisses it, the chip can reopen it.
  const hasNewUpdate =
    !!updateInfo?.update_available && !!updateInfo.latest && updateInfo.latest !== seenUpdateVersion;
  const showUpdate = isUpdateOpen || (hasNewUpdate && !updateClosed);

  // Persist "seen" as soon as a new release is detected, so the popup appears
  // only once across reloads even if the user navigates away without closing it.
  useEffect(() => {
    if (hasNewUpdate && updateInfo?.latest) {
      setPref(DISMISSED_UPDATE_PREF, updateInfo.latest);
    }
  }, [hasNewUpdate, updateInfo?.latest]);

  // ── WebSocket ───────────────────────────────────────────────────────────────
  const handleTelegram = useCallback((t: Telegram) => {
    // Track the newest telegram even while paused — the device status view (#153)
    // stays live independently of the table.
    setLatestTelegram(t);
    const now = Date.now();
    arrivalTimesRef.current.push(now);
    const oneHourAgo = now - 3_600_000;
    while (arrivalTimesRef.current.length > 0 && arrivalTimesRef.current[0] < oneHourAgo) {
      arrivalTimesRef.current.shift();
    }

    // The cache keeps ingesting while paused; only the snapshot is frozen, so
    // nothing is lost and resume simply reveals what arrived in between.
    addLive(t);
  }, [addLive]);

  const handleConnectionState = useCallback((e: ConnectionStateEvent) => {
    // Flip the badge immediately, then refetch for authoritative state
    // (write_enabled depends on the connection and is recomputed server-side).
    setServerConfig((prev: { status?: { connected?: boolean; write_enabled?: boolean } } | null) => prev
      ? {
          ...prev,
          status: {
            ...prev.status,
            connected: e.connected,
            write_enabled: prev.status?.write_enabled && e.connected,
          },
        }
      : prev);
    refreshServerConfig();
  }, [refreshServerConfig]);

  // Companion mode: Home Assistant's store still holds pre-UTC timestamps
  // (#462). Only Home Assistant can convert it, so keep asking until it has.
  const legacyTimestamps = serverConfig?.status?.legacy_timestamps === true;
  useEffect(() => {
    if (!legacyTimestamps) return;
    const id = window.setInterval(refreshServerConfig, 60_000);
    return () => window.clearInterval(id);
  }, [legacyTimestamps, refreshServerConfig]);

  const wsEndpoint = wsUrl('/ws/telegrams');
  const { isConnected } = useWebSocket(wsEndpoint, handleTelegram, handleConnectionState);

  // Mirror the WS state into the cache so offline windows become coverage
  // gaps that are automatically re-fetched on reconnect.
  useEffect(() => {
    setCacheConnected(isConnected);
  }, [isConnected, setCacheConnected]);

  // ── Persist settings ────────────────────────────────────────────────────────
  useEffect(() => {
    setPref('loadLimit', loadLimit.toString());
    setPref('visibleColumns', JSON.stringify(visibleColumns));
    setPref('rateMode', rateMode);
    setPref('restoreOnStartup', String(restoreOnStartup));
  }, [loadLimit, visibleColumns, rateMode, restoreOnStartup]);

  // ── Persist workspace (#211) ────────────────────────────────────────────────
  // What the address bar currently says, in normalised form, and how the next
  // write goes: the first one after load only tidies the URL the app was
  // opened with, so it must not add a history entry.
  const syncedSearchRef = useRef(buildMonitorSearch(initialWorkspace ?? DEFAULT_WORKSPACE));
  const urlWriteModeRef = useRef<'push' | 'replace'>('replace');
  const workspaceView: WorkspaceView = isDatabaseOpen
    ? 'database'
    : fixedTab === 'building'
      ? 'building'
      : fixedTab === 'statistics'
        ? 'statistics'
        : activePanel === 'list'
          ? 'none'
          : activePanel;
  useEffect(() => {
    // A shared viz link owns the URL for this session; don't overwrite it or
    // persist its transient state as the workspace.
    if (initialView) return;
    const workspace: WorkspaceState = {
      tab: activeTab,
      view: workspaceView,
      filterOpen: isFilterOpen,
      filters: activeFilters,
      plot: selectedVisualizationTargets,
      lastSeenAddresses,
      lastSeenMode,
    };
    const handle = setTimeout(() => {
      if (isEmbedded()) {
        saveWorkspace(workspace);
        return;
      }
      // Each settled change becomes one browser-history entry, so Back and
      // Forward step through filters, panels and tabs. The debounce
      // folds a multi-part change (e.g. "visualize this GA": targets + panel)
      // into a single step.
      const search = buildMonitorSearch(workspace);
      const first = urlWriteModeRef.current === 'replace';
      urlWriteModeRef.current = 'push';
      if (search === syncedSearchRef.current) return;
      // Showing or hiding the filter pane is layout, not a place to go back to.
      const layoutOnly = sameWorkspaceApartFromLayout(search, syncedSearchRef.current);
      syncedSearchRef.current = search;
      applyWorkspaceUrl(workspace, first || layoutOnly ? 'replace' : 'push');
    }, 500);
    return () => clearTimeout(handle);
  }, [initialView, activeTab, workspaceView, isFilterOpen, activeFilters, selectedVisualizationTargets, lastSeenAddresses, lastSeenMode]);

  // ── Browser Back / Forward ───────────────────────────────────────────
  // The address bar is the source of truth for the entry navigated to: parse
  // it and put the app into that workspace. Recording it as already synced
  // keeps the effect above from pushing it again, which would cut off the
  // forward history.
  useEffect(() => {
    if (initialView || isEmbedded()) return;
    const onPopState = () => {
      const ws = workspaceFromSearch(window.location.search);
      syncedSearchRef.current = buildMonitorSearch(ws);
      setActiveTab(ws.tab === 'import' ? 'live' : ws.tab);
      setIsDatabaseOpen(ws.view === 'database');
      if (ws.view === 'visualizer' || ws.view === 'lastseen') {
        setActivePanel(ws.view);
      } else {
        setActivePanel('list');
      }
      if (ws.view === 'database') {
        setWorkspaceSel({ kind: 'fixed', id: 'settings' });
        setSettingsSection('database');
      } else if (ws.view === 'building') {
        setWorkspaceSel({ kind: 'fixed', id: 'building' });
        setSettingsSection('settings');
      } else if (ws.view === 'statistics') {
        setWorkspaceSel({ kind: 'fixed', id: 'statistics' });
        setSettingsSection('settings');
      } else {
        goMonitor();
        setSettingsSection('settings');
      }
      if (ws.view !== 'building') setStatusDevice(null);
      setIsFilterOpen(ws.filterOpen);
      setActiveFilters(ws.filters);
      setSelectedVisualizationTargets(ws.plot);
      setLastSeenAddresses(ws.lastSeenAddresses);
      setLastSeenMode(ws.lastSeenMode);
      // An overlay left open would hide the workspace just navigated to.
      setIsSettingsOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initialView]);

  // ── Persist UI Session State (#341) ──────────────────────────────────────────
  useEffect(() => {
    const handle = setTimeout(() => {
      saveUiState({
        quickFilter: {
          open: quickFilterOpen,
          enabled: quickFilterEnabled,
          patterns: quickPatterns,
        },
        listFollow,
        listAnchorKey,
        infoBarOpen,
        zoomRange,
        statsSearch,
        buildingSearch,
        lastSeenLimit,
        lastSeenLive,
        lastSeenSearch,
        filtersEnabled,
      });
    }, 500);
    return () => clearTimeout(handle);
  }, [
    quickFilterOpen,
    quickFilterEnabled,
    quickPatterns,
    listFollow,
    listAnchorKey,
    infoBarOpen,
    zoomRange,
    statsSearch,
    buildingSearch,
    lastSeenLimit,
    lastSeenLive,
    lastSeenSearch,
    filtersEnabled,
  ]);

  // ── Rate Calculation Loop ───────────────────────────────────────────────────
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      let windowMs = 5000;
      if (rateMode === 'm') windowMs = 60_000;
      if (rateMode === 'h') windowMs = 3_600_000;
      const cutoff = now - windowMs;
      const count = arrivalTimesRef.current.filter(t => t > cutoff).length;
      if (rateMode === 's') setBusRate(count / (windowMs / 1000));
      else setBusRate(count);
    }, 1000);
    return () => clearInterval(interval);
  }, [rateMode]);

  // ── Pause / Resume ──────────────────────────────────────────────────────────
  const togglePause = () => {
    const next = !isPaused;
    setCachePaused(next);
    setIsPaused(next);
  };

  const toggleColumn = (col: string) =>
    setVisibleColumns(prev => ({ ...prev, [col]: !prev[col] }));

  // ── Telegram list marks (#310) ──────────────────────────────────────────────
  // Lifted above the conditionally-rendered panels so marked rows survive
  // main-panel navigation. Keyed by the table's anchorKey identity.
  const [markedTelegramKeys, setMarkedTelegramKeys] = useState<string[]>([]);
  const [lastMarkedTelegramKey, setLastMarkedTelegramKey] = useState<string | null>(null);
  // Write-to-bus "go to": center this telegram in the list. The table marks it
  // only when the current filters still show that exact telegram.
  const listGotoSeq = useRef(0);
  const [listGoto, setListGoto] = useState<ListGotoRequest | null>(null);

  // ── Per-message Time-Delta-Context flags (#319) ─────────────────────────────
  // Same lifting rationale as marks; each flagged telegram always anchors a
  // context window around itself regardless of the active filters.
  const [flaggedTelegramKeys, setFlaggedTelegramKeys] = useState<string[]>([]);
  // Global "all" state: every filter match anchors a window. Off, only the
  // flagged telegrams do.
  const [contextForAllMatches, setContextForAllMatches] = useState(true);

  // ── Sorting (#311: multi-level, ctrl/cmd-click adds a level) ─────────────────
  const [sortConfig, setSortConfig] = useState<SortConfig>(readSortConfigPref);
  const handleSort = (key: SortKey, opts?: { additive?: boolean }) => {
    setSortConfig(prev => {
      const next = toggleSortLevel(prev, key, !!opts?.additive);
      writeSortConfigPref(next);
      return next;
    });
  };

  const handleQuickFilter = (key: 'sources' | 'targets' | 'types' | 'dpts', value: string | number) => {
    handleFiltersChange(prev => {
      const current = prev[key] as (string | number)[];
      const isPresent = current.includes(value as never);
      return {
        ...prev,
        [key]: isPresent ? current.filter(v => v !== value) : [...current, value]
      };
    });
    setIsFilterOpen(true);
  };

  const handleQuickVisualize = (targetAddress: string) => {
    setSelectedVisualizationTargets(prev =>
      prev.includes(targetAddress) ? prev : [...prev, targetAddress]
    );
    setActivePanel('visualizer');
    setIsDatabaseOpen(false);
  };

  // Add a function's/device's/comm-object's group addresses to the visualization
  // selection (union, like handleFilterGAs) and open the visualizer (#307).
  const handleVisualizeGAs = useCallback((addresses: string[]) => {
    setSelectedVisualizationTargets(prev => [...new Set([...prev, ...addresses])]);
    setActivePanel('visualizer');
    setIsDatabaseOpen(false);
  }, []);

  // Click a time/dot on a visualization chart: close the panel, land on the
  // telegram nearest that timestamp with live-follow paused, and auto-flag it
  // as a Time-Delta-Context anchor so its context window opens around it (#308).
  const handleChartTimeClick = useCallback((ms: number) => {
    if (liveTelegrams.length === 0) return;
    let nearest = liveTelegrams[0];
    let bestDiff = Infinity;
    for (const t of liveTelegrams) {
      const diff = Math.abs(new Date(t.timestamp).getTime() - ms);
      if (diff < bestDiff) { bestDiff = diff; nearest = t; }
    }
    const key = anchorKey(nearest);
    setFlaggedTelegramKeys(prev => prev.includes(key) ? prev : [...prev, key]);
    setListFollow(false);
    setListAnchorKey(key);
    setActivePanel('list');
  }, [liveTelegrams]);

  // Last value in a write row: open the telegram list and center that telegram.
  // Marking happens in the table, and only if the telegram is not filtered out.
  const handleGotoTelegram = useCallback((telegram: Telegram) => {
    setListFollow(false);
    // Drop a restored anchor so mounting the list does not pin a different row
    // after this jump. The table captures a new anchor once it has centered.
    setListAnchorKey(null);
    setIsDatabaseOpen(false);
    setActivePanel('list');
    listGotoSeq.current += 1;
    setListGoto({ id: listGotoSeq.current, telegram });
  }, []);

  const handleAltSend = useCallback(() => {
    setWorkspaceSel((sel) => (
      sel.kind === 'fixed' && sel.id === 'send'
        ? { kind: 'monitor', id: PRIMARY_MONITOR_ID }
        : { kind: 'fixed', id: 'send' }
    ));
  }, []);

  const handleCtrlSend = useCallback((info: {
    address: string;
    name?: string | null;
    dptMain?: number | null;
    dptSub?: number | null;
  }) => {
    setWorkspaceSel({ kind: 'fixed', id: 'send' });
    ctrlSendNonceRef.current += 1;
    setCtrlSendRequest({ ...info, nonce: ctrlSendNonceRef.current });
  }, []);

  const handleCtrlSendHandled = useCallback(() => {
    setCtrlSendRequest(null);
  }, []);

  const handleSendPanelTopHintChange = useCallback((hint: SendPanelTopRowHint | null) => {
    setSendPanelTopHint(hint);
  }, []);

  const handleQuickLastSeen = useCallback((address: string | string[], mode: 'ga' | 'pa') => {
    setLastSeenAddresses(Array.isArray(address) ? address : [address]);
    setLastSeenMode(mode);
    setActivePanel('lastseen');
    setIsDatabaseOpen(false);
  }, []);

  // Add all of a KO's connected group addresses to the target filter (union).
  const handleFilterGAs = useCallback((addresses: string[]) => {
    handleFiltersChange(prev => ({
      ...prev,
      targets: [...new Set([...prev.targets, ...addresses])],
    }));
    setIsFilterOpen(true);
  }, [handleFiltersChange]);

  // Click a GA name in a chart legend: add it to the target filter, make sure
  // filtering is on and show the newest telegrams in the list (#521).
  const handleShowGaTelegrams = useCallback((address: string) => {
    handleFilterGAs([address]);
    setFiltersEnabled(true);
    setListFollow(true);
    setActivePanel('list');
  }, [handleFilterGAs]);

  // Time-Delta-Context window, now edited from the telegram list's DELTA TIME
  // quick-filter cell rather than the filter pane (#309, #371).
  const handleDeltaContextChange = useCallback((deltaBeforeMs: number, deltaAfterMs: number) => {
    handleFiltersChange(prev => ({ ...prev, deltaBeforeMs, deltaAfterMs }));
  }, [handleFiltersChange]);

  // Toggles the window on/off without losing the entered values (#318).
  const handleDeltaContextEnabledChange = useCallback((deltaContextEnabled: boolean) => {
    handleFiltersChange(prev => ({ ...prev, deltaContextEnabled }));
  }, [handleFiltersChange]);

  const sortedLiveTelegrams = useMemo(
    () => sortTelegrams(liveTelegrams, sortConfig),
    [liveTelegrams, sortConfig]
  );

  // ── In-memory filtering (live view) ────────────────────────────────────────
  const deltaExpandedLive = useMemo(() => {
    const f = appliedFilters;
    // Master toggle off (#370): show everything, keep the filter set intact.
    const noFilter =
      !filtersEnabled ||
      (f.sources.length === 0 &&
      f.targets.length === 0 &&
      f.types.length === 0 &&
      f.directions.length === 0 &&
      f.dpts.length === 0);

    // Quick-filter matches anchor the context like main-filter matches (#520).
    const quick = activeQuickFilter(quickFilterOpen, quickFilterEnabled, quickPatterns);
    const matches = sortedLiveTelegrams.map(t =>
      (noFilter || matchesTelegram(t, f)) && (!quick || quick(t))
    );

    const { before: deltaBeforeMs, after: deltaAfterMs } = effectiveDeltaContext(f);
    // The global toggle off (#318) suppresses per-message flags too, per its
    // "preserving all per-message flags" — inert, not cleared, while off.
    const flags = f.deltaContextEnabled ? new Set(flaggedTelegramKeys) : EMPTY_KEY_SET;

    return expandWithDeltaContext(sortedLiveTelegrams, matches, anchorKey, flags, deltaBeforeMs, deltaAfterMs, contextForAllMatches);
  }, [sortedLiveTelegrams, appliedFilters, filtersEnabled, flaggedTelegramKeys, contextForAllMatches, quickFilterOpen, quickFilterEnabled, quickPatterns]);
  const filteredLiveTelegrams = deltaExpandedLive.items;
  // Keys of rows shown only as unfiltered context around a match/flag (#343).
  const contextTelegramKeys = deltaExpandedLive.contextKeys;

  // ── Count bubbles ───────────────────────────────────────────────
  const filterCounts = useMemo(() => countFilterOptions(sortedLiveTelegrams), [sortedLiveTelegrams]);

  const activeFilterCount = countSelections(appliedFilters);

  // The filter pane and its toggle are tied to the Telegram List (#374): only
  // that panel consumes the main filter, so the pane shows only when it is active.
  const showFilterPane = activePanel === 'list' && isFilterOpen;

  // The buffer holds at most `loadLimit` (newest) telegrams; once it is at
  // capacity there is no room to load older history (#313).
  const bufferFull = liveTelegrams.length >= loadLimit;

  // Inline "buffer full" marker shown next to the count in the stats pill (#284).
  const bufferLimitWarning = filteredLiveTelegrams.length >= loadLimit ? (
    <span
      onClick={() => openWorkspaceSettings('settings')}
      title={`Buffer full (${loadLimit.toLocaleString()}). Click to adjust in settings.`}
      style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--warning-text)', cursor: 'pointer' }}
    >
      <AlertTriangle size={13} />
    </span>
  ) : null;

  // Replace the app with a login screen when authentication is required. Early
  // so an unauthenticated visitor triggers no data fetching or WebSocket work
  // (those requests would 401 and the socket would be refused anyway).
  if (loginRequired(authStatus)) {
    return <LoginScreen status={authStatus!} onAuthenticated={reloadAuth} />;
  }

  return (
    <DptCatalogProvider value={filterOptions.dpts}>
    <div className="container dashboard-grid" style={{ padding: '1.5rem', gap: '1.5rem' }}>

      {/* ── Main area (Full Width) ─── */}
      <main style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1, borderRadius: '12px' }} className="glass">

        {legacyTimestamps && <LegacyTimestampBanner />}

        {/* === MAIN CONTENT BODY === */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Workspace spans full width/height; Send is a normal left tab before Monitor. */}
            <WorkspaceControl
              active={workspaceSel}
              showSend={writeEnabled}
              monitorTabs={monitorTabs}
              onAddMonitor={addMonitorTab}
              onCloseMonitor={closeMonitorTab}
              onSelect={(sel) => {
                setWorkspaceSel(sel);
                setActiveTab('live');
                if (!(sel.kind === 'fixed' && sel.id === 'building')) setStatusDevice(null);
                if (!(sel.kind === 'fixed' && sel.id === 'send')) {
                  setSendPanelTopHint(null);
                  setCtrlSendRequest(null);
                }
                if (sel.kind === 'fixed' && sel.id === 'settings') {
                  setIsDatabaseOpen(settingsSection === 'database');
                } else {
                  setIsDatabaseOpen(false);
                }
              }}
            >
              {fixedTab === 'send' && writeEnabled ? (
                <WriteToBusPanel
                  embedded
                  targets={filterOptions.targets}
                  dptCatalog={filterOptions.dpts}
                  latestTelegram={latestTelegram}
                  onGotoTelegram={handleGotoTelegram}
                  onTopRowHintChange={handleSendPanelTopHintChange}
                  ctrlSendRequest={ctrlSendRequest}
                  onCtrlSendHandled={handleCtrlSendHandled}
                />
              ) : fixedTab === 'building' ? (
                statusDevice ? (
                  <DeviceStatusOverlay
                    device={statusDevice}
                    latestTelegram={latestTelegram}
                    onClose={() => setStatusDevice(null)}
                    onLastSeen={handleQuickLastSeen}
                  />
                ) : (
                  <BuildingOverlay
                    onClose={() => goMonitor()}
                    onFilterDevice={(pa) => handleQuickFilter('sources', pa)}
                    onFilterGAs={handleFilterGAs}
                    onLastSeen={handleQuickLastSeen}
                    onVisualizeGAs={handleVisualizeGAs}
                    onDeviceStatus={setStatusDevice}
                    onGotoTelegram={handleGotoTelegram}
                    writeEnabled={serverConfig?.status?.write_enabled}
                    latestTelegram={latestTelegram}
                    searchQuery={buildingSearch}
                    onSearchQueryChange={setBuildingSearch}
                  />
                )
              ) : fixedTab === 'statistics' ? (
                <StatisticsOverlay
                  filterOptions={filterOptions}
                  onClose={() => goMonitor()}
                  searchQuery={statsSearch}
                  onSearchQueryChange={setStatsSearch}
                />
              ) : isMonitorOpen ? (
                <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
                  {/* Filter panel (slide-in). Filters apply to the Telegram List only,
                      so the pane is list-only now (#374; contents redesign is #370). */}
                  <ResizablePane open={showFilterPane} prefKey="filter-pane-width">
                      <FilterPanel
                        options={filterOptions}
                        activeFilters={activeFilters}
                        onFiltersChange={handleFiltersChange}
                        counts={filterCounts}
                        onQuickLastSeen={handleQuickLastSeen}
                        projectLoaded={projectStatus?.project_loaded}
                        onUploadProject={() => openWorkspaceSettings('settings')}
                        writeEnabled={serverConfig?.status?.write_enabled}
                        onGotoTelegram={handleGotoTelegram}
                        filtersEnabled={filtersEnabled}
                        onFiltersEnabledChange={setFiltersEnabled}
                      />
                  </ResizablePane>

                  {/* Content body */}
                  <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                    {/* Monitor header: filter, panel switch, centered rate/buffer/WS stats. */}
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr auto 1fr',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.4rem 0.75rem', flexShrink: 0,
                      borderBottom: '1px solid var(--border-color)',
                      background: 'linear-gradient(var(--bg-panel), var(--bg-panel)), var(--bg-dark)',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifySelf: 'start' }}>
                        <button
                          className="icon-button"
                          onClick={() => setIsFilterOpen(o => !o)}
                          title="Toggle filter panel"
                          style={{
                            position: 'relative',
                            color: isFilterOpen || (hasActiveFilters(appliedFilters) && filtersEnabled) ? 'var(--accent-primary)' : 'var(--text-dim)',
                          }}
                        >
                          <SlidersHorizontal size={18} />
                          {activeFilterCount > 0 && (
                            <span style={{
                              position: 'absolute', top: -5, right: -5,
                              fontSize: '0.55rem', fontWeight: 700, minWidth: 14, height: 14,
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              background: filtersEnabled ? 'var(--accent-primary)' : 'var(--text-dim)',
                              color: 'white', borderRadius: '999px',
                            }}>{activeFilterCount}</span>
                          )}
                        </button>
                        <PanelSwitch
                          active={activePanel}
                          onChange={(p) => { setActivePanel(p); setIsDatabaseOpen(false); }}
                        />
                      </div>
                      <div style={{
                        display: 'flex', alignItems: 'center', gap: '1rem',
                        background: 'var(--bg-subtle)', padding: '0.4rem 0.85rem',
                        borderRadius: '8px', border: '1px solid var(--border-color)',
                      }}>
                        <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-dim)' }}>
                          Rate: <span onClick={() => setRateMode(m => m === 's' ? 'm' : m === 'm' ? 'h' : 's')} style={{ color: 'var(--accent-primary)', fontWeight: 600, cursor: 'pointer' }}>{busRate.toFixed(1)}/{rateMode}</span>
                        </span>
                        <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-dim)' }}>
                          Buffer:
                          <button
                            className="icon-button"
                            onClick={() => { void clearTelegrams(); }}
                            title="Clear (also wipes the local telegram cache)"
                            style={{ color: 'var(--text-dim)', padding: '0.15rem' }}
                          >
                            <Trash2 size={15} />
                          </button>
                          <button
                            className="icon-button"
                            onClick={() => setIsHistoryLoaderOpen(true)}
                            disabled={bufferFull}
                            title={
                              bufferFull
                                ? `Buffer full (${loadLimit.toLocaleString()}); clear it or raise the limit to load more history`
                                : isHistoryLoading
                                  ? 'History read in progress…'
                                  : 'Load history'
                            }
                            style={{
                              color: isHistoryLoading ? 'var(--accent-primary)' : 'var(--text-dim)',
                              padding: '0.15rem',
                              opacity: bufferFull ? 0.4 : 1,
                              cursor: bufferFull ? 'default' : 'pointer',
                            }}
                          >
                            <Download size={15} />
                          </button>
                          <button
                            className="icon-button"
                            onClick={togglePause}
                            title={isPaused ? 'Resume' : 'Pause'}
                            style={{ color: isPaused ? 'var(--accent-primary)' : 'var(--text-dim)', padding: '0.15rem' }}
                          >
                            {isPaused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
                          </button>
                          <span style={{ color: 'var(--text-main)', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                            {activeFilterCount
                              ? <>{filteredLiveTelegrams.length}{bufferLimitWarning}<span style={{ color: 'var(--text-dim)', fontWeight: 400 }}> / {liveTelegrams.length}</span></>
                              : <>{liveTelegrams.length}{bufferLimitWarning}</>}
                          </span>
                        </span>
                        {isPaused && (
                          <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--warning-text)' }}>
                            Paused: <span style={{ fontWeight: 600 }}>{pausedCount}</span>
                          </span>
                        )}
                        <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-dim)' }}>
                          WS: <span style={{ color: isConnected ? 'var(--success)' : 'var(--error)', fontWeight: 500 }}>{isConnected ? 'Active' : 'Offline'}</span>
                        </span>
                        {isHistoryLoading && (
                          <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--accent-primary)' }}>
                            <span className="chip-spinner" /> History: loading…
                          </span>
                        )}
                        {!isHistoryLoading && historyLoadError && (
                          <span
                            title={historyLoadError}
                            style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--error)' }}
                          >
                            <AlertTriangle size={13} /> History: failed
                          </span>
                        )}
                      </div>
                      <div aria-hidden />
                    </div>
                    {isVisualizerOpen ? (
                      <Visualizer
                        // The main filter applies to the telegram list only; the
                        // Visualization Targets list every GA in the buffer (#361).
                        telegrams={liveTelegrams}
                        selectedTargets={selectedVisualizationTargets}
                        onTargetsChange={setSelectedVisualizationTargets}
                        onClose={() => setActivePanel('list')}
                        zoomRange={zoomRange}
                        onZoomRangeChange={setZoomRange}
                        onTimeClick={handleChartTimeClick}
                        writeEnabled={serverConfig?.status?.write_enabled}
                        onFilterGAs={handleFilterGAs}
                        onShowGaTelegrams={handleShowGaTelegrams}
                        onLastSeen={handleQuickLastSeen}
                        onGotoTelegram={handleGotoTelegram}
                      />
                    ) : isLastSeenOpen ? (
                      <LastSeenOverlay
                        filterOptions={filterOptions}
                        initialAddresses={lastSeenAddresses}
                        initialMode={lastSeenMode}
                        writeEnabled={serverConfig?.status?.write_enabled}
                        latestTelegram={latestTelegram}
                        onClose={() => setActivePanel('list')}
                        limit={lastSeenLimit}
                        onLimitChange={setLastSeenLimit}
                        autoRefresh={lastSeenLive}
                        onAutoRefreshChange={setLastSeenLive}
                        search={lastSeenSearch}
                        onSearchChange={setLastSeenSearch}
                        onSelectionChange={(mode, addresses) => {
                          setLastSeenMode(mode);
                          setLastSeenAddresses(addresses);
                        }}
                        onFilterDevice={(pa) => handleQuickFilter('sources', pa)}
                        onFilterGAs={handleFilterGAs}
                        onVisualizeGAs={handleVisualizeGAs}
                        onGotoTelegram={handleGotoTelegram}
                      />
                    ) : (
                      <TelegramTable
                        telegrams={filteredLiveTelegrams}
                        visibleColumns={visibleColumns}
                        sortConfig={sortConfig}
                        onSort={handleSort}
                        activeFilters={activeFilters}
                        onQuickFilter={handleQuickFilter}
                        onQuickVisualize={handleQuickVisualize}
                        onQuickLastSeen={handleQuickLastSeen}
                        canSend={serverConfig?.status?.write_enabled}
                        onGotoTelegram={handleGotoTelegram}
                        onAltSend={handleAltSend}
                        onCtrlSend={handleCtrlSend}
                        sendPanelTopHint={isSendOpen ? sendPanelTopHint : null}
                        latestTelegram={latestTelegram}
                        quickFilterOpen={quickFilterOpen}
                        onQuickFilterOpenChange={setQuickFilterOpen}
                        quickFilterEnabled={quickFilterEnabled}
                        onQuickFilterEnabledChange={setQuickFilterEnabled}
                        quickPatterns={quickPatterns}
                        onQuickPatternsChange={setQuickPatterns}
                        onDeltaContextChange={handleDeltaContextChange}
                        onDeltaContextEnabledChange={handleDeltaContextEnabledChange}
                        listFollow={listFollow}
                        onListFollowChange={setListFollow}
                        listAnchorKey={listAnchorKey}
                        onListAnchorKeyChange={setListAnchorKey}
                        markedKeys={markedTelegramKeys}
                        onMarkedKeysChange={setMarkedTelegramKeys}
                        lastMarkedKey={lastMarkedTelegramKey}
                        onLastMarkedKeyChange={setLastMarkedTelegramKey}
                        flaggedKeys={flaggedTelegramKeys}
                        onFlaggedKeysChange={setFlaggedTelegramKeys}
                        contextForAllMatches={contextForAllMatches}
                        onContextForAllMatchesChange={setContextForAllMatches}
                        contextKeys={contextTelegramKeys}
                        infoBarOpen={infoBarOpen}
                        onInfoBarOpenChange={setInfoBarOpen}
                        gotoRequest={listGoto}
                      />
                    )}
                  </div>
                </div>
              ) : fixedTab === 'settings' ? (
                <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
                  <div
                    role="tablist"
                    aria-label="Settings sections"
                    style={{
                      width: 220,
                      flexShrink: 0,
                      borderRight: '1px solid var(--border-color)',
                      padding: '0.75rem 0.5rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      background: 'var(--bg-inset)',
                      overflowY: 'auto',
                    }}
                  >
                    {SETTINGS_SECTIONS.map(({ id, label, icon: Icon }) => {
                      const isActive = id === settingsSection;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          className={`nav-item ${isActive ? 'active' : ''}`}
                          onClick={() => {
                            setSettingsSection(id);
                            setIsDatabaseOpen(id === 'database');
                          }}
                          style={{
                            display: 'flex', alignItems: 'center', gap: '0.75rem',
                            padding: '0.75rem 1rem', borderRadius: '6px', border: 'none',
                            background: isActive ? 'rgba(99,102,241,0.1)' : 'transparent',
                            color: isActive ? 'var(--accent-primary)' : 'var(--text-main)',
                            cursor: 'pointer', fontWeight: 500, width: '100%', textAlign: 'left',
                            fontSize: '0.9rem',
                          }}
                        >
                          <Icon size={18} />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    {settingsSection === 'import' ? (
                      <ImportExportView />
                    ) : settingsSection === 'database' ? (
                      <DatabaseOverlay onClose={() => openWorkspaceSettings('settings')} />
                    ) : (
                      <div style={{ flex: 1, overflowY: 'auto', padding: '2rem' }}>
                                  <div className="glass-card" style={{ padding: '1.5rem', maxWidth: 600, margin: '0 auto' }}>
                                     <h2 style={{ marginBottom: '1.5rem', fontSize: '1.1rem' }}>Application Settings</h2>

                                    <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
                                      Appearance
                                    </h3>
                                    <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '2rem' }}>
                                      {([
                                        { id: 'system', label: 'System', Icon: Monitor },
                                        { id: 'light',  label: 'Light',  Icon: Sun },
                                        { id: 'dark',   label: 'Dark',   Icon: Moon },
                                      ] as const).map(({ id, label, Icon }) => (
                                        <button
                                          key={id}
                                          onClick={() => setTheme(id)}
                                          style={{
                                            flex: 1,
                                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                                            padding: '0.5rem',
                                            borderRadius: 6,
                                            border: `1px solid ${theme === id ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                                            background: theme === id ? 'rgba(99,102,241,0.15)' : 'var(--bg-subtle)',
                                            color: theme === id ? 'var(--accent-primary)' : 'var(--text-dim)',
                                            cursor: 'pointer',
                                            fontSize: '0.8rem',
                                            fontWeight: theme === id ? 600 : 400,
                                            transition: 'all 0.15s',
                                          }}
                                        >
                                          <Icon size={14} />
                                          {label}
                                        </button>
                                      ))}
                                    </div>

                                     <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
                                      Table Columns
                                    </h3>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '2rem' }}>
                                      {Object.keys(visibleColumns).map(col => (
                                        <button key={col} className="setting-item" onClick={() => toggleColumn(col)} style={{ padding: '0.5rem', background: 'var(--bg-subtle)', borderRadius: 6 }}>
                                          <div className={`checkbox ${visibleColumns[col] ? 'checked' : ''}`} style={{ width: 14, height: 14, border: '1px solid var(--border-color)', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                            {visibleColumns[col] && <div style={{ width: 8, height: 8, background: 'white', borderRadius: 2 }} />}
                                          </div>
                                          <span style={{ fontSize: '0.85rem' }}>{col === 'dpt' ? 'DPT' : col.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}</span>
                                        </button>
                                      ))}
                                    </div>

                                    <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
                                      Loading Limit
                                    </h3>
                                    <div className="input-group">
                                      <input
                                        type="number"
                                        step="1000"
                                        className="glass-input"
                                        style={{ width: '100%', padding: '0.75rem', fontSize: '0.85rem' }}
                                        value={loadLimit}
                                        onChange={e => setLoadLimit(Number(e.target.value))}
                                      />
                                    </div>

                                    <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em', marginTop: '1.5rem' }}>
                                      Startup
                                    </h3>
                                    <button
                                      className="setting-item"
                                      onClick={() => setRestoreOnStartup(v => !v)}
                                      title="Restore recent telegrams from the browser cache and fill the gap from the server on load. When off, the view starts empty and shows only live telegrams and manual history loads."
                                      style={{ padding: '0.5rem', background: 'var(--bg-subtle)', borderRadius: 6, marginBottom: '2rem' }}
                                    >
                                      <div className={`checkbox ${restoreOnStartup ? 'checked' : ''}`} style={{ width: 14, height: 14, border: '1px solid var(--border-color)', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                        {restoreOnStartup && <div style={{ width: 8, height: 8, background: 'white', borderRadius: 2 }} />}
                                      </div>
                                      <span style={{ fontSize: '0.85rem' }}>Load cached telegrams on startup</span>
                                    </button>

                                    <>
                                      <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em', marginTop: '1.5rem' }}>
                                        Project File
                                      </h3>
                                      {projectStatus?.upload_writable === false ? (
                                        <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', padding: '0.75rem', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
                                          Project file is not writable. Mount the project directory as a writable volume to enable browser upload.
                                        </div>
                                      ) : (
                                        <button
                                          className="glass-input"
                                          onClick={() => setIsUploadWizardOpen(true)}
                                          style={{ width: '100%', padding: '0.75rem', textAlign: 'left', cursor: 'pointer', fontSize: '0.85rem' }}
                                        >
                                          Upload / Replace ETS Project File
                                        </button>
                                      )}
                                    </>

                                    {knxkeysStatus?.upload_feature_active && (
                                      <>
                                        <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em', marginTop: '1.5rem' }}>
                                          KNX Security Keys
                                        </h3>
                                        <button
                                          className="glass-input"
                                          onClick={() => setIsKeysWizardOpen(true)}
                                          style={{ width: '100%', padding: '0.75rem', textAlign: 'left', cursor: 'pointer', fontSize: '0.85rem' }}
                                        >
                                          Upload / Replace KNX Keys File (.knxkeys)
                                        </button>
                                      </>
                                    )}

                                    {/* Server Configuration — always visible */}
                                    <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                                      <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                        Server Configuration
                                      </h3>
                                      {serverConfig ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.8rem' }}>
                                          {/* Connection Status — in companion mode Home Assistant owns the
                                              bus; what matters is whether our live feed from HA works (#184) */}
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <span style={{ color: 'var(--text-dim)' }}>
                                              {serverConfig.mode === 'companion' ? 'Home Assistant Feed:' : 'KNX Connection:'}
                                            </span>
                                            <span style={{
                                              color: serverConfig.status?.connected ? 'var(--success)' : 'var(--error)',
                                              fontWeight: 600
                                            }}>
                                              {serverConfig.status?.connected ? '● Connected' : '● Disconnected'}
                                            </span>
                                          </div>

                                          {/* Connection Settings */}
                                          {Object.entries(serverConfig.connection || {}).map(([key, value]) => (
                                            value != null && (
                                              <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span style={{ color: 'var(--text-dim)' }}>{getLabel('connection', key)}:</span>
                                                <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                                                  {String(value)}
                                                </span>
                                              </div>
                                            )
                                          ))}

                                          {/* Files */}
                                          <div style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                              <span style={{ color: 'var(--text-dim)' }}>Project file:</span>
                                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                {serverConfig.files?.project_file && (
                                                  <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                                                    {/* The name the user uploaded, not the fixed path we store it under (#425). */}
                                                    {serverConfig.files.project_display_name || getFileName(serverConfig.files.project_file)}
                                                  </span>
                                                )}
                                                <span style={{ color: serverConfig.files?.project_loaded ? 'var(--success)' : 'var(--text-dim)', fontSize: '0.75rem' }}>
                                                  {serverConfig.files?.project_loaded ? '● Loaded' : '○ Not loaded'}
                                                </span>
                                              </div>
                                            </div>
                                            {/* Import time and what ETS recorded inside the project (#425). */}
                                            {[
                                              ['Imported:', formatSettingsDate(serverConfig.files?.project_imported_at)],
                                              ['ETS project:', serverConfig.files?.project_ets_name],
                                              ['ETS modified:', formatSettingsDate(serverConfig.files?.project_ets_last_modified)],
                                              ['Created by:', serverConfig.files?.project_created_by],
                                            ].map(([label, value]) => value ? (
                                              <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                                                <span style={{ color: 'var(--text-dim)' }}>{label}</span>
                                                <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                                                  {value}
                                                </span>
                                              </div>
                                            ) : null)}
                                            {serverConfig.files?.knxkeys_found !== undefined && (
                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                                                <span style={{ color: 'var(--text-dim)' }}>KNX keys file:</span>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                  {serverConfig.files?.knxkeys_file && (
                                                    <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                                                      {getFileName(serverConfig.files.knxkeys_file)}
                                                    </span>
                                                  )}
                                                  <span style={{ color: serverConfig.files?.knxkeys_found ? 'var(--success)' : 'var(--text-dim)', fontSize: '0.75rem' }}>
                                                    {serverConfig.files?.knxkeys_found ? '● Found' : '○ Not found'}
                                                  </span>
                                                </div>
                                              </div>
                                            )}
                                          </div>

                                          {/* Authentication (#451) */}
                                          {authStatus && <AuthSettings status={authStatus} onChanged={reloadAuth} />}

                                          {/* Security */}
                                          {Object.entries(serverConfig.security || {}).some(([, v]) => v != null) && (
                                            <div style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
                                              {Object.entries(serverConfig.security || {}).map(([key, value]) => (
                                                value != null && (
                                                  <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                                                    <span style={{ color: 'var(--text-dim)' }}>{getLabel('security', key)}:</span>
                                                    <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                                                      {String(value)}
                                                    </span>
                                                  </div>
                                                )
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      ) : (
                                        <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>Loading...</span>
                                      )}
                                    </div>

                                    <div style={{ marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                      <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                        System Information
                                      </h3>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
                                        <span style={{ color: 'var(--text-dim)' }}>Frontend Version:</span>
                                        <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.2rem 0.4rem', borderRadius: 4 }}>
                                          {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown'}
                                        </span>
                                      </div>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
                                        <span style={{ color: 'var(--text-dim)' }}>Backend Version:</span>
                                        <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.2rem 0.4rem', borderRadius: 4 }}>
                                          {backendVersion}
                                        </span>
                                      </div>
                                      {updateInfo?.enabled && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
                                          <span style={{ color: 'var(--text-dim)' }}>Updates:</span>
                                          {updateInfo.update_available ? (
                                            <button
                                              onClick={() => setIsUpdateOpen(true)}
                                              style={{
                                                display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer',
                                                fontFamily: '"JetBrains Mono", monospace', fontSize: '0.8rem', fontWeight: 600,
                                                padding: '0.2rem 0.5rem', borderRadius: 4,
                                                border: '1px solid var(--accent-primary)', background: 'rgba(99,102,241,0.12)',
                                                color: 'var(--accent-primary)',
                                              }}
                                            >
                                              <Sparkles size={13} /> {updateInfo.latest} available
                                            </button>
                                          ) : (
                                            <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                                              {updateInfo.error ? 'Check failed' : 'Up to date'}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--text-dim)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                  }}
                >
                  {fixedTab
                    ? (FIXED_WORKSPACE_TABS.find(t => t.id === fixedTab)?.label ?? fixedTab)
                    : monitorLabel(Math.max(0, monitorTabs.findIndex(t => t.id === workspaceSel.id)))}
                </div>
              )}
            </WorkspaceControl>
        </div>
      </main>

      {isHistoryLoaderOpen && (
        <HistoryLoader
          onClose={() => setIsHistoryLoaderOpen(false)}
          onAsyncLoad={(range) => {
            // Fire-and-forget: the modal closes and the header chip shows
            // progress; cached sub-ranges appear instantly (#222).
            const { startMs, endMs } = rangeToMs(range);
            void loadRange(startMs, endMs);
          }}
          limit={loadLimit}
          mode="monitor"
        />
      )}

      {isUploadWizardOpen && (
        <ProjectUploadWizard
          isClosable={!projectStatus?.upload_required}
          onClose={() => setIsUploadWizardOpen(false)}
          onSuccess={() => {
            setIsUploadWizardOpen(false);
            window.location.reload();
          }}
        />
      )}

      {isKeysWizardOpen && (
        <KeysUploadWizard
          onClose={() => setIsKeysWizardOpen(false)}
          onSuccess={() => {
            setIsKeysWizardOpen(false);
            // Refresh server config to show updated status
            fetch(apiUrl('/api/server/config'))
              .then(r => r.json())
              .then(data => setServerConfig(data))
              .catch(() => {});
            fetch(apiUrl('/api/knxkeys/status'))
              .then(r => r.json())
              .then(data => setKnxkeysStatus(data))
              .catch(() => {});
          }}
        />
      )}

      {showUpdate && updateInfo && (
        <UpdateNotification
          info={updateInfo}
          onClose={() => {
            if (updateInfo.latest) setPref(DISMISSED_UPDATE_PREF, updateInfo.latest);
            setUpdateClosed(true);
            setIsUpdateOpen(false);
          }}
        />
      )}

      <style>{`
        .nav-item { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 1rem; border-radius: 8px; border: none; background: transparent; color: var(--text-dim); cursor: pointer; font-weight: 500; transition: all 0.2s ease; width: 100%; text-align: left; }
        .nav-item:hover { background: var(--bg-hover); color: var(--text-main); }
        .nav-item.active { background: rgba(99,102,241,0.1); color: var(--accent-primary); }
        .icon-button { background: transparent; border: none; cursor: pointer; color: var(--text-dim); transition: all 0.2s; }
        .icon-button:disabled { cursor: default; pointer-events: none; }
        /* Chevrons only — send-panel Minus keeps ctrl-reset while aria-disabled. */
        .icon-button[data-ga-chevron][aria-disabled="true"],
        .icon-button[data-dpt-chevron][aria-disabled="true"],
        .icon-button[data-value-chevron][aria-disabled="true"] { cursor: default; pointer-events: none; }
        .chip-spinner { width: 12px; height: 12px; border: 2px solid rgba(99,102,241,0.2); border-top-color: var(--accent-primary); border-radius: 50%; animation: chip-spin 0.8s linear infinite; display: inline-block; }
        @keyframes chip-spin { to { transform: rotate(360deg); } }
        .icon-button:hover:not(:disabled):not([aria-disabled="true"]) { color: var(--text-main); transform: scale(1.1); }
        .setting-item { display: flex; align-items: center; gap: 0.6rem; background: transparent; border: none; color: var(--text-main); cursor: pointer; width: 100%; padding: 0.35rem 0; text-align: left; }
        .checkbox.checked { background: var(--accent-primary); border-color: var(--accent-primary); }
        .sort-header { background: transparent; border: none; color: inherit; text-transform: inherit; letter-spacing: inherit; font-size: inherit; font-weight: inherit; cursor: pointer; display: flex; align-items: center; gap: 0.25rem; padding: 0; }
        .mono-addr { font-family: 'JetBrains Mono', monospace; font-size: 0.8125rem; }
        .highlight { color: var(--text-dim); }
        .highlight-target { color: var(--accent-primary); font-weight: 500; }
        .subtitle-name { font-size: 0.7rem; color: var(--text-dim); margin-top: 0.15rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      `}</style>
    </div>
    </DptCatalogProvider>
  );
}

export default App;

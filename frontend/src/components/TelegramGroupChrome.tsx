import type { CSSProperties, MouseEvent, ReactNode, Ref } from 'react';
import { Expand, Pin, Shrink } from 'lucide-react';
import type { SortKey } from '../utils/sortConfig';
import { TT, ttAddrClass } from '../utils/telegramCellStyles';
import type { FlatListRow } from '../utils/telegramGroupTree';
import { isBodyAllQfPath, isColWatchPath, serializeGroupPath } from '../utils/telegramGroupTree';

/**
 * Same as TelegramTable `TABLE_ICON_RAIL_WIDTH` — keep in sync so the group
 * rail coincides with the column-header rail (no circular import).
 */
const RAIL_WIDTH = '1.25rem';

type ColId = 'time' | 'delta' | 'source' | 'target' | 'type' | 'dpt' | 'value';

const SORT_KEY_TO_COL: Partial<Record<SortKey | 'focus_source' | 'focus_target', ColId>> = {
  timestamp: 'time',
  source_address: 'source',
  target_address: 'target',
  simplified_type: 'type',
  dpt_name: 'dpt',
  value_numeric: 'value',
  focus_source: 'source',
  focus_target: 'target',
};

const COL_ID_SET = new Set<ColId>(['time', 'delta', 'source', 'target', 'type', 'dpt', 'value']);

/** Same two-line cell box as TelegramTable body cells. */
const CELL_PAD_Y = '0.25rem';
const TT_LINE1 = '1.4rem';
const TT_LINE2 = '1.05rem';
const TT_ROW_GAP = '0.05rem';
/** Exact shell height — must match TelegramTable `ROW_SHELL_H`. */
const ROW_SHELL_H = `calc(${CELL_PAD_Y} + ${CELL_PAD_Y} + ${TT_LINE1} + ${TT_LINE2} + ${TT_ROW_GAP})`;
const CELL_BOX: CSSProperties = {
  padding: `${CELL_PAD_Y} var(--tt-cell-pad-x, 0px)`,
  boxSizing: 'border-box',
  position: 'relative',
  minWidth: 0,
  overflow: 'hidden',
  display: 'grid',
  gridTemplateRows: `${TT_LINE1} ${TT_LINE2}`,
  alignItems: 'center',
  justifyItems: 'stretch',
  textAlign: 'left',
  rowGap: TT_ROW_GAP,
  lineHeight: 1.2,
};

const ROW_GRID: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'grid',
  alignItems: 'stretch',
};

/**
 * Opaque header chrome (`--bg-tag` is translucent). Same stack as the column
 * header rail / freeze cells so group rows paint as header continuation.
 */
function opaqueHeaderBg(wash = 'var(--bg-tag)'): string {
  return `linear-gradient(${wash}, ${wash}), var(--bg-dark)`;
}

const BAND_STICKY_GROUP_Z = 4;

function resolveGroupCol(
  row: Extract<FlatListRow, { kind: 'group' }>,
  visibleColIds: readonly ColId[],
): ColId {
  if (row.keyColId && COL_ID_SET.has(row.keyColId as ColId)) {
    return row.keyColId as ColId;
  }
  return SORT_KEY_TO_COL[row.sortKey] ?? visibleColIds[0];
}

function keyTextClass(colId: ColId): string {
  if (colId === 'source') return `mono-addr ${ttAddrClass('source')}`;
  if (colId === 'target') return `mono-addr ${ttAddrClass('target')}`;
  if (colId === 'time') return `mono-addr ${TT.time}`;
  if (colId === 'type') return TT.type;
  if (colId === 'dpt') return TT.dptKey;
  if (colId === 'value') return TT.value;
  return '';
}

export type GroupColorSwatchGesture = {
  /** Ctrl/Cmd — set to the first palette colour. */
  reset: boolean;
  /** Alt — apply to every (Ober)gruppe / pin group, not only this path. */
  all: boolean;
};

/** Colour swatch — same control as band `@col` group rails (pin glyph when pinned). */
function GroupColorSwatch({
  colorHex,
  pinned,
  onCycleColor,
}: {
  colorHex: string;
  pinned: boolean;
  onCycleColor?: (gesture: GroupColorSwatchGesture) => void;
}) {
  return (
    <button
      type="button"
      data-row-color=""
      data-tt-group-swatch=""
      aria-label="Group colour"
      title={[
        'Click: next palette colour',
        'Ctrl/Cmd-click: first palette colour',
        'Alt: apply to all groups',
      ].join(' · ')}
      onClick={e => {
        e.stopPropagation();
        onCycleColor?.({
          reset: e.ctrlKey || e.metaKey,
          all: e.altKey,
        });
      }}
      style={{
        width: 12,
        height: 12,
        flexShrink: 0,
        padding: 0,
        borderRadius: '50%',
        cursor: onCycleColor ? 'pointer' : 'default',
        background: colorHex,
        border: `1.5px solid ${colorHex}`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#fff',
        boxSizing: 'border-box',
      }}
    >
      {pinned ? <Pin size={7} strokeWidth={2.5} aria-hidden /> : null}
    </button>
  );
}

/**
 * Icon rail shared by band + body group rows: colour swatch (center) and
 * Expand/Shrink on the side toward this group’s telegrams (`foldAtTop` when
 * TIME asc / telegrams above; bottom when TIME desc). Optional opposite-slot
 * Expand restores a shrunk mix/leaf strip.
 */
function GroupIconRail({
  bg,
  colorHex,
  pinned,
  collapsed,
  showSwatch,
  foldAtTop = false,
  freezeRailStyle,
  onCycleColor,
  onToggleCollapse,
  onMixExpand,
  path,
}: {
  bg: string;
  colorHex: string;
  pinned: boolean;
  collapsed: boolean;
  showSwatch: boolean;
  /** Expand/Shrink toward telegrams above (TIME asc). */
  foldAtTop?: boolean;
  /** Same sticky left freeze as the column-header icon rail. */
  freezeRailStyle?: CSSProperties;
  onCycleColor?: (path: string[], gesture: GroupColorSwatchGesture) => void;
  onToggleCollapse?: (path: string[], e: MouseEvent) => void;
  onMixExpand?: (e: MouseEvent) => void;
  path: string[];
}) {
  const foldButton = (
    <button
      type="button"
      data-tt-group-telegram-fold=""
      aria-expanded={!collapsed}
      aria-label={collapsed ? 'Show group telegrams' : 'Hide group telegrams'}
      title={collapsed ? 'Show telegrams for this group' : 'Hide telegrams for this group'}
      onClick={e => onToggleCollapse?.(path, e)}
      style={{
        display: 'inline-flex',
        border: 'none',
        background: 'transparent',
        color: 'var(--text-dim)',
        cursor: onToggleCollapse ? 'pointer' : 'default',
        padding: 0,
        width: 14,
        height: 14,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {collapsed ? <Expand size={11} aria-hidden /> : <Shrink size={11} aria-hidden />}
    </button>
  );
  const mixButton = onMixExpand ? (
    <button
      type="button"
      aria-label={foldAtTop ? 'Show group telegrams below' : 'Show group telegrams above'}
      title={foldAtTop
        ? 'Show the telegram list of the group below'
        : 'Show the telegram list of the group above'}
      onClick={e => {
        e.stopPropagation();
        onMixExpand(e);
      }}
      style={{
        display: 'inline-flex',
        border: 'none',
        background: 'transparent',
        color: 'var(--text-dim)',
        cursor: 'pointer',
        padding: 0,
        width: 14,
        height: 14,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Expand size={11} aria-hidden />
    </button>
  ) : null;

  return (
    <div
      data-row-rail=""
      data-tt-fold-at={foldAtTop ? 'top' : 'bottom'}
      style={{
        width: RAIL_WIDTH,
        flexShrink: 0,
        alignSelf: 'stretch',
        display: 'grid',
        // minmax(0,…) so Expand/Shrink cannot inflate the row past TG height.
        gridTemplateRows: 'minmax(0, 1fr) auto minmax(0, 1fr)',
        // Freeze supplies sticky left/z-index; keep row wash (do not let the
        // freeze helper’s `--bg-tag` background hide an Obergruppe tint).
        ...freezeRailStyle,
        background: bg,
      }}
    >
      <div
        data-tt-mix-expand={!foldAtTop && onMixExpand ? '' : undefined}
        style={{
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {foldAtTop ? foldButton : mixButton}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0.15rem 0' }}>
        {showSwatch ? (
          <GroupColorSwatch
            colorHex={colorHex}
            pinned={pinned}
            onCycleColor={onCycleColor ? (gesture) => onCycleColor(path, gesture) : undefined}
          />
        ) : null}
      </div>
      <div
        data-tt-mix-expand={foldAtTop && onMixExpand ? '' : undefined}
        style={{
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {foldAtTop ? mixButton : foldButton}
      </div>
    </div>
  );
}

export function TelegramGroupChromeRow({
  row,
  gridTemplate,
  visibleColIds,
  stripeParity: _stripeParity = 0,
  /** Full column grid (e.g. RowCells) for `@col` band groups — facets / line swap. */
  cells,
  /** Resolved CSS colour for this group (palette). */
  colorHex,
  /** Stick in the shared-band scrollport while leaf rows scroll under. */
  stickyInBand = false,
  /**
   * Opaque wash for a body sticky clone whose parent already applies
   * `position: sticky` — do not nest a second sticky on this row.
   */
  pinnedOpaque: _pinnedOpaque = false,
  /** Stick to the bottom edge (TIME asc); default top. */
  stickyAtBottom = false,
  /**
   * Expand/Shrink on the rail toward telegrams: top when TIME asc (telegrams
   * above), bottom when TIME desc.
   */
  foldAtTop = false,
  /** Mouse-selected (keeps group TIME goto visible). */
  selected = false,
  /** Same sticky left freeze as the column-header icon rail. */
  freezeRailStyle,
  /** Virtualizer measure target — same element as the painted row (like TG rows). */
  rowRef,
  dataIndex,
  style,
  onRowMouseDown,
  onToggleCollapse,
  onMixExpand,
  onCycleColor,
}: {
  row: Extract<FlatListRow, { kind: 'group' | 'mixHeader' }>;
  gridTemplate: string;
  visibleColIds: readonly ColId[];
  /** Band index parity — retained for callers; row wash follows header chrome. */
  stripeParity?: number;
  cells?: ReactNode;
  colorHex?: string;
  stickyInBand?: boolean;
  pinnedOpaque?: boolean;
  stickyAtBottom?: boolean;
  foldAtTop?: boolean;
  selected?: boolean;
  freezeRailStyle?: CSSProperties;
  rowRef?: Ref<HTMLDivElement>;
  dataIndex?: number;
  style?: CSSProperties;
  /** Band focus: scopes Ctrl+A to this group's telegrams. */
  onRowMouseDown?: (e: MouseEvent) => void;
  /** Receives the click so plain/ctrl/alt/shift fold gestures apply. */
  onToggleCollapse?: (path: string[], e: MouseEvent) => void;
  /** Opposite-side expand: restore a shrunk mix/leaf strip. */
  onMixExpand?: (e: MouseEvent) => void;
  onCycleColor?: (path: string[], gesture: GroupColorSwatchGesture) => void;
}) {
  const stickyStyle: CSSProperties | undefined = stickyInBand && row.kind === 'group'
    ? (stickyAtBottom
      ? { position: 'sticky', bottom: 0, zIndex: BAND_STICKY_GROUP_Z }
      : { position: 'sticky', top: 0, zIndex: BAND_STICKY_GROUP_Z })
    : undefined;
  if (row.kind === 'mixHeader') {
    const firstCol = visibleColIds[0];
    return (
      <div
        ref={rowRef}
        data-index={dataIndex}
        data-tt-group-mix=""
        className="log-row"
        style={{
          display: 'flex',
          margin: 0,
          padding: 0,
          minHeight: 28,
          border: 'none',
          background: 'color-mix(in srgb, var(--bg-subtle) 80%, transparent)',
          fontSize: '0.7rem',
          fontWeight: 600,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: 'var(--text-dim)',
          ...style,
        }}
      >
        <div style={{ width: RAIL_WIDTH, flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: gridTemplate, alignItems: 'center' }}>
          {visibleColIds.map(id => (
            <div
              key={id}
              style={{
                padding: '0 0.4rem',
                paddingLeft: id === firstCol ? 8 + row.depth * 12 : undefined,
                minWidth: 0,
              }}
            >
              {id === firstCol ? 'last seen' : null}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const groupCol = resolveGroupCol(row, visibleColIds);
  const keyOnly = isColWatchPath(row.path);
  const isObergruppe = isBodyAllQfPath(row.path);
  const swatch = colorHex ?? 'var(--status-group, #94a3b8)';
  // Same chrome as the column header (`--bg-tag`). Obergruppe has no key-cell
  // wash — its column text uses header text colours. Watchboard stays cyan.
  const wash = row.focusWatch
    ? 'color-mix(in srgb, var(--status-watchboard, #06b6d4) 10%, var(--bg-tag))'
    : 'var(--bg-tag)';
  const bg = opaqueHeaderBg(wash);
  const summaryText = row.summary
    ? `${row.summary.value_formatted ?? row.summary.raw_hex ?? ''} · ${String(row.summary.timestamp).replace('T', ' ').slice(0, 19)}`
    : '';
  // Untergruppen keep a light key tint; Obergruppe matches header (no wash).
  const keyCellWash = isObergruppe
    ? undefined
    : `color-mix(in srgb, ${swatch} 46%, var(--bg-tag))`;

  const fallbackCells = (
    <div data-tt-col-grid="" style={{ ...ROW_GRID, gridTemplateColumns: gridTemplate }}>
      {visibleColIds.map(id => {
        if (id === groupCol) {
          return (
            <div
              key={id}
              className={TT.cell}
              data-tt-group-key={keyCellWash ? '' : undefined}
              style={{
                ...CELL_BOX,
                background: keyCellWash,
                fontWeight: isObergruppe ? 700 : 600,
                color: isObergruppe ? 'var(--text-main)' : undefined,
                paddingLeft: `calc(var(--tt-cell-pad-x, 0px) + ${row.depth * 12}px)`,
              }}
            >
              <span
                className={keyTextClass(id)}
                style={{
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  minWidth: 0,
                }}
                title={row.label}
              >
                {row.label}
              </span>
              <span aria-hidden />
            </div>
          );
        }
        if (id === 'value' && summaryText.trim() !== '·') {
          return (
            <div key={id} className={TT.cell} style={CELL_BOX}>
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  minWidth: 0,
                  color: 'var(--text-dim)',
                  fontSize: '0.75rem',
                }}
                title={summaryText}
              >
                {summaryText}
              </span>
              <span aria-hidden />
            </div>
          );
        }
        return <div key={id} className={TT.cell} style={CELL_BOX} aria-hidden />;
      })}
    </div>
  );

  return (
    <div
      ref={rowRef}
      data-index={dataIndex}
      data-tt-group-row=""
      data-tt-col-watch={keyOnly ? '' : undefined}
      data-tt-obergruppe={isObergruppe ? '' : undefined}
      data-tt-group-path={serializeGroupPath(row.path)}
      data-tt-focus-watch={row.focusWatch ? '' : undefined}
      data-tt-band-sticky={stickyInBand ? '' : undefined}
      className={`log-row${selected ? ' marked' : ''}`}
      onMouseDown={onRowMouseDown}
      style={{
        display: 'flex',
        // Same shell + height as telegram log rows (ROW_SHELL_H); no separator.
        margin: 0,
        padding: 0,
        border: 'none',
        fontSize: '0.8125rem',
        background: bg,
        boxSizing: 'border-box',
        height: ROW_SHELL_H,
        minHeight: ROW_SHELL_H,
        maxHeight: ROW_SHELL_H,
        overflow: 'hidden',
        ...stickyStyle,
        ...style,
      }}
    >
      <GroupIconRail
        bg={bg}
        colorHex={swatch}
        pinned={row.pinned}
        collapsed={row.collapsed}
        // Obergruppe: Expand/Shrink only — no colour swatch, no key wash.
        showSwatch={!row.focusWatch && !isObergruppe}
        foldAtTop={foldAtTop}
        freezeRailStyle={freezeRailStyle}
        onCycleColor={isObergruppe ? undefined : onCycleColor}
        onToggleCollapse={onToggleCollapse}
        onMixExpand={onMixExpand}
        path={row.path}
      />
      <div
        data-row-cells=""
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignSelf: 'stretch',
          background: bg,
          position: 'relative',
          // Freeze columns paint over header chrome (same as col-header).
          ['--tt-freeze-bg' as string]: bg,
        }}
      >
        {cells ?? fallbackCells}
      </div>
    </div>
  );
}

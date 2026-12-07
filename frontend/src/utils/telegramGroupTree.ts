/**
 * Sort-derived body grouping + shared above-header band (pins ∪ Focus watch
 * groups) with last-seen leaf windows. The flat body is never excised.
 */
import type { Telegram } from '../hooks/useWebSocket';
import {
  effectiveSortLevels,
  sortTelegrams,
  type SortConfig,
  type SortKey,
  type SortLevel,
} from './sortConfig';
import { buildTelegramRows, type TelegramRowOf } from './telegramRowDeltas';

export type GroupExpandMode = 'mixAndSubgroups' | 'mixOnly' | 'subgroupsOnly';

/**
 * Body expand window: group row = sort position n (summary); underneath show
 * telegrams n+1 … n+9 by the sort levels below the implicit group-key primary.
 * Band pins may still pass a different `leafLimit`.
 */
export const BODY_GROUP_EXPAND_LEAF_LIMIT = 9;
export const DEFAULT_GROUP_LEAF_LIMIT = BODY_GROUP_EXPAND_LEAF_LIMIT;
export const DEFAULT_GROUP_EXPAND_MODE: GroupExpandMode = 'mixAndSubgroups';

const FOCUS_SOURCE_PREFIX = '@source';
const FOCUS_TARGET_PREFIX = '@target';
/** Ad-hoc band groups created from a cell-key click in group mode. */
export const COL_WATCH_PREFIX = '@col';
/**
 * Synthetic first body group when grouping is on: membership is every telegram
 * in the SP+QF body list (“all after QF”) for the leading groupable key.
 */
export const BODY_ALL_QF_TOKEN = '@all-qf';

export function bodyAllQfPath(key: SortKey): string[] {
  return [BODY_ALL_QF_TOKEN, key];
}

/** Exact Obergruppe path (`[@all-qf, <groupable SortKey>]`). */
export function isBodyAllQfPath(path: readonly string[]): boolean {
  return path.length === 2
    && path[0] === BODY_ALL_QF_TOKEN
    && typeof path[1] === 'string'
    && isGroupableSortKey(path[1] as SortKey);
}

/** Untergruppe under an Obergruppe: `[@all-qf, <SortKey>, value, ...]`. */
export function isBodyAllQfChildPath(path: readonly string[]): boolean {
  return path.length >= 3
    && path[0] === BODY_ALL_QF_TOKEN
    && typeof path[1] === 'string'
    && isGroupableSortKey(path[1] as SortKey);
}

export function bodyAllQfLabel(key: SortKey): string {
  if (key === 'source_address') return 'All sources';
  if (key === 'target_address') return 'All targets';
  if (key === 'simplified_type') return 'All types';
  if (key === 'dpt_name') return 'All DPTs';
  return 'All';
}

/** Column id that owns the group-key wash for a sort key. */
export function colIdForSortKey(key: SortKey): string | undefined {
  switch (key) {
    case 'source_address': return 'source';
    case 'target_address': return 'target';
    case 'simplified_type': return 'type';
    case 'dpt_name': return 'dpt';
    default: return undefined;
  }
}

export type FlatListRow =
  | {
      kind: 'group';
      path: string[];
      depth: number;
      rowKey: string;
      label: string;
      sortKey: SortKey | 'focus_source' | 'focus_target';
      /** Column that owns the key for `@col` watch groups (band key row). */
      keyColId?: string;
      summary: Telegram | null;
      pinned: boolean;
      collapsed: boolean;
      focusWatch: boolean;
      /**
       * Rail-top expand: restore the mix/leaf strip of this path (self) or of
       * the (Ober)gruppe above whose telegrams were shrunk.
       */
      mixExpandParentPath?: string[];
    }
  | {
      kind: 'mixHeader';
      path: string[];
      depth: number;
      rowKey: string;
    }
  | {
      kind: 'telegram';
      path: string[];
      depth: number;
      rowKey: string;
      telegram: Telegram;
      role: 'mix' | 'leaf';
      /**
       * Last of the newest-N strip under a parent group that has Untergruppen:
       * icon-rail bottom chevron folds those subgroups.
       */
      subgroupFoldParentPath?: string[];
      /**
       * First (topmost) telegram of a group’s mix/leaf strip: icon-rail top
       * shrink hides that strip.
       */
      mixShrinkParentPath?: string[];
    };

/** Sort keys that can form body group breaks (TIME / Value excluded). */
export function isGroupableSortKey(key: SortKey): boolean {
  return key !== 'timestamp' && key !== 'value_numeric';
}

/** Explicit sort levels that can form group breaks (TIME / Value excluded). */
export function groupableSortLevels(config: SortConfig): SortLevel[] {
  return config.filter(l => isGroupableSortKey(l.key));
}

/**
 * Sort levels under the implicit group-key primary — used for (Ober)gruppe
 * summary + expand strip so telegrams interleave by TIME (etc.), not by
 * group-key blocks. Empty remainder falls back to TIME desc.
 */
export function sortConfigBelowGroupPrimary(
  config: SortConfig,
  groupKey: SortKey,
): SortConfig {
  const below = config.filter(l => l.key !== groupKey);
  return below.length > 0 ? below : [{ key: 'timestamp', direction: 'desc' }];
}

/**
 * Columns that may create `@col` band pins from a cell click.
 * TIME, Δt, and Value stay non-groupable (facets / line swap only).
 */
export function isGroupableColId(colId: string): boolean {
  return colId !== 'time' && colId !== 'delta' && colId !== 'value';
}

export function serializeGroupPath(path: readonly string[]): string {
  return JSON.stringify(path);
}

export function parseGroupPath(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.map(x => String(x));
  } catch {
    return [];
  }
}

export function focusSourcePath(pa: string): string[] {
  return [FOCUS_SOURCE_PREFIX, pa];
}

export function focusTargetPath(ga: string): string[] {
  return [FOCUS_TARGET_PREFIX, ga];
}

export function isFocusWatchPath(path: readonly string[]): boolean {
  return path[0] === FOCUS_SOURCE_PREFIX || path[0] === FOCUS_TARGET_PREFIX;
}

export function colWatchPath(colId: string, key: string): string[] {
  return [COL_WATCH_PREFIX, colId, key];
}

export function isColWatchPath(path: readonly string[]): boolean {
  return path[0] === COL_WATCH_PREFIX && path.length >= 3;
}

export function colWatchColId(path: readonly string[]): string | null {
  return isColWatchPath(path) ? (path[1] ?? null) : null;
}

export function colWatchKey(path: readonly string[]): string | null {
  return isColWatchPath(path) ? (path[2] ?? null) : null;
}

/**
 * Column to blank on band child telegram rows (Wertsuppression): the key is
 * already shown on the parent group header.
 */
export function bandGroupBlankColumn(path: readonly string[]): string | null {
  if (isColWatchPath(path)) return colWatchColId(path);
  if (path[0] === FOCUS_SOURCE_PREFIX) return 'source';
  if (path[0] === FOCUS_TARGET_PREFIX) return 'target';
  return null;
}

const BODY_GROUPABLE_BLANK_COLS = ['source', 'target', 'type', 'dpt'] as const;

/**
 * Whether body telegram rows under this path use header-carried Wertsuppression
 * (Untergruppe / sole root). Obergruppe mix paths never do.
 */
export function bodyGroupCarriesWertsuppression(path: readonly string[]): boolean {
  if (path.length === 0) return false;
  if (isBodyAllQfPath(path)) return false;
  return true;
}

/**
 * Groupable columns the group header carries for Wertsuppression. Callers
 * intersect with the active repeat-blank set. Obergruppe mix → none.
 * Untergruppen and sole roots → all groupable columns (same rule as the key).
 */
export function bodyGroupBlankColumns(path: readonly string[]): readonly string[] {
  if (!bodyGroupCarriesWertsuppression(path)) return [];
  return BODY_GROUPABLE_BLANK_COLS;
}

/**
 * Leading key column only (legacy / tests). Prefer {@link bodyGroupBlankColumns}.
 */
export function bodyGroupBlankColumn(
  path: readonly string[],
  leadingKeyColId?: string | null,
): string | null {
  if (path.length === 0) return null;
  if (isBodyAllQfPath(path)) return null;
  if (isBodyAllQfChildPath(path)) {
    return colIdForSortKey(path[1] as SortKey) ?? null;
  }
  return leadingKeyColId ?? null;
}

/** Stable group key for a telegram column (address / type / … — not display facets). */
export function telegramColumnGroupKey(t: Telegram, colId: string): string | null {
  if (!isGroupableColId(colId)) return null;
  switch (colId) {
    case 'source':
      return t.source_address || null;
    case 'target':
      return t.target_address || null;
    case 'type': {
      const label = (t.simplified_type || t.telegram_type || '').trim();
      return label || null;
    }
    case 'dpt': {
      if (t.dpt_main == null) return null;
      return t.dpt_sub != null ? `${t.dpt_main}.${t.dpt_sub}` : String(t.dpt_main);
    }
    default:
      return null;
  }
}

function telegramMatchesColWatch(t: Telegram, path: readonly string[]): boolean {
  const colId = colWatchColId(path);
  const key = colWatchKey(path);
  if (!colId || key == null) return false;
  return telegramColumnGroupKey(t, colId) === key;
}

function telegramMs(t: Telegram): number {
  return new Date(t.timestamp).getTime();
}

function groupValue(t: Telegram, key: SortKey): string {
  const v = t[key];
  return v == null ? '' : String(v);
}

function compareKeys(a: string, b: string, direction: 'asc' | 'desc'): number {
  if (a === b) return 0;
  const cmp = a < b ? -1 : 1;
  return direction === 'asc' ? cmp : -cmp;
}

/** Newest N by timestamp, then ordered by TIME display direction. */
export function lastSeenWindow(
  items: readonly Telegram[],
  n: number,
  timeDirection: 'asc' | 'desc',
): Telegram[] {
  if (n <= 0 || items.length === 0) return [];
  const byNewest = [...items].sort((a, b) => telegramMs(b) - telegramMs(a));
  const window = byNewest.slice(0, n);
  if (timeDirection === 'desc') return window;
  return [...window].sort((a, b) => telegramMs(a) - telegramMs(b));
}

export function newestTelegram(items: readonly Telegram[]): Telegram | null {
  if (items.length === 0) return null;
  let best = items[0];
  let bestMs = telegramMs(best);
  for (let i = 1; i < items.length; i++) {
    const ms = telegramMs(items[i]);
    if (ms > bestMs) {
      best = items[i];
      bestMs = ms;
    }
  }
  return best;
}

/**
 * Telegram rows under a group header for the configured last-seen count.
 * The newest is shown as values on the group row itself, so children take
 * `leafLimit` further telegrams from a window of `leafLimit + 1` (total
 * telegrams represented per group = setting + 1).
 */
export function lastSeenLeavesForGroup(
  items: readonly Telegram[],
  leafLimit: number,
  timeDirection: 'asc' | 'desc',
): Telegram[] {
  const newest = newestTelegram(items);
  if (!newest || leafLimit <= 0) return [];
  const newestId = telegramGroupIdentity(newest);
  return lastSeenWindow(items, leafLimit + 1, timeDirection)
    .filter(t => telegramGroupIdentity(t) !== newestId);
}

/** TIME level direction for leaf windows / group chrome (default newest-top). */
export function timeDirectionOf(config: SortConfig): 'asc' | 'desc' {
  const levels = effectiveSortLevels(config);
  const time = levels.find(l => l.key === 'timestamp');
  return time?.direction ?? 'desc';
}

export function telegramGroupIdentity(t: Telegram): string {
  return `${t.timestamp}|${t.source_address}|${t.target_address}|${t.raw_hex ?? ''}`;
}

/**
 * Group row = first telegram in `sortConfig` order. A context row does not
 * take that slot while a primary member exists. `rest` is every other member
 * in the same order, so the summary telegram is not listed again underneath.
 */
function presentationOf(
  items: readonly Telegram[],
  sortConfig: SortConfig,
  contextIdentities?: ReadonlySet<string> | null,
): { summary: Telegram | null; rest: Telegram[] } {
  if (items.length === 0) return { summary: null, rest: [] };
  const ordered = items.length === 1 ? [items[0]!] : sortTelegrams([...items], sortConfig);
  let summary: Telegram | null = ordered[0] ?? null;
  if (contextIdentities?.size) {
    const primary = ordered.find(t => !contextIdentities.has(telegramGroupIdentity(t)));
    if (primary) summary = primary;
  }
  if (!summary) return { summary: null, rest: ordered };
  const id = telegramGroupIdentity(summary);
  return {
    summary,
    rest: ordered.filter(t => telegramGroupIdentity(t) !== id),
  };
}

/**
 * Δt for band group telegrams (header summary + leaves), scoped to the group.
 *
 * The group row is the first telegram in sort order. Its Δt is toward the
 * next member in that order (the first row underneath), even when collapsed.
 * Leaf rows take Δt from the visible sequence under the header.
 *
 * Keys are {@link telegramGroupIdentity}.
 */
export function buildBandGroupDeltaByIdentity(
  bandRows: readonly FlatListRow[],
  timeDirection: 'asc' | 'desc',
  allTelegrams: readonly Telegram[] = [],
  sortConfig: SortConfig = [],
  groupDepth = 0,
): Map<string, TelegramRowOf<Telegram>> {
  const levels = groupableSortLevels(sortConfig).slice(0, Math.max(0, groupDepth));
  const map = new Map<string, TelegramRowOf<Telegram>>();
  for (let i = 0; i < bandRows.length;) {
    const row = bandRows[i];
    if (row.kind !== 'group') {
      i += 1;
      continue;
    }
    const groupPathId = serializeGroupPath(row.path);
    const summary = row.summary;
    i += 1;
    const leaves: Telegram[] = [];
    while (i < bandRows.length) {
      const next = bandRows[i];
      if (next.kind !== 'telegram' || next.role !== 'leaf') break;
      if (serializeGroupPath(next.path) !== groupPathId) break;
      leaves.push(next.telegram);
      i += 1;
    }
    const sequence = summary ? [summary, ...leaves] : leaves;
    if (sequence.length > 0) {
      for (const enriched of buildTelegramRows(sequence, timeDirection)) {
        map.set(telegramGroupIdentity(enriched), enriched);
      }
    }
    // Collapsed: no leaves in the band, but the header still deltas to the
    // next member in sort order.
    if (!summary || leaves.length > 0 || allTelegrams.length === 0) continue;
    const members = allTelegrams.filter(t => matchesPath(t, row.path, levels));
    const ordered = sortTelegrams(members, sortConfig);
    const summaryId = telegramGroupIdentity(summary);
    const idx = ordered.findIndex(t => telegramGroupIdentity(t) === summaryId);
    const nextMember = idx >= 0 ? ordered[idx + 1] : undefined;
    if (!nextMember) {
      map.set(summaryId, {
        ...summary,
        deltaMs: null,
        deltaStr: null,
        deltaNextStr: null,
      });
      continue;
    }
    const pairRows = buildTelegramRows([summary, nextMember], timeDirection);
    const header = pairRows.find(r => telegramGroupIdentity(r) === summaryId);
    if (header) map.set(summaryId, header);
  }
  return map;
}

/**
 * Telegrams that belong to a band/body group path (Focus / `@col` / sort path).
 */
export function telegramsMatchingGroupPath(
  telegrams: readonly Telegram[],
  path: readonly string[],
  sortConfig: SortConfig,
  groupDepth: number,
): Telegram[] {
  const levels = groupableSortLevels(sortConfig).slice(0, Math.max(0, groupDepth));
  return telegrams.filter(t => matchesPath(t, path, levels));
}

function matchesPath(
  t: Telegram,
  path: readonly string[],
  levels: readonly SortLevel[],
): boolean {
  if (isFocusWatchPath(path)) {
    if (path[0] === FOCUS_SOURCE_PREFIX) return t.source_address === path[1];
    if (path[0] === FOCUS_TARGET_PREFIX) return t.target_address === path[1];
    return false;
  }
  if (isColWatchPath(path)) {
    return telegramMatchesColWatch(t, path);
  }
  // Body “all after QF” umbrella — every telegram in the body source matches.
  if (isBodyAllQfPath(path)) return true;
  // Untergruppe under the umbrella: path[2+] align with levels[0+].
  if (isBodyAllQfChildPath(path)) {
    for (let i = 2; i < path.length; i++) {
      const lvl = levels[i - 2];
      if (!lvl) return false;
      if (groupValue(t, lvl.key) !== path[i]) return false;
    }
    return true;
  }
  for (let i = 0; i < path.length; i++) {
    const lvl = levels[i];
    if (!lvl) return false;
    if (groupValue(t, lvl.key) !== path[i]) return false;
  }
  return true;
}

function sortKeyForColId(colId: string): SortKey | 'focus_source' | 'focus_target' {
  switch (colId) {
    case 'time': return 'timestamp';
    case 'source': return 'source_address';
    case 'target': return 'target_address';
    case 'type': return 'simplified_type';
    case 'dpt': return 'dpt_name';
    case 'value': return 'value_numeric';
    default: return 'target_address';
  }
}

/** Other members under the group row. `leafLimit` caps band strips; body passes the full rest. */
function leavesUnderSummary(
  rest: readonly Telegram[],
  leafLimit: number,
  leafMatch?: ((t: Telegram) => boolean) | null,
): Telegram[] {
  const matched = leafMatch ? rest.filter(leafMatch) : rest;
  if (leafLimit <= 0 || matched.length <= leafLimit) return matched as Telegram[];
  return matched.slice(0, leafLimit);
}

/** Flat band group from a cell-key click (`@col` / colId / key). */
function flattenColWatchGroup(
  path: string[],
  items: readonly Telegram[],
  leafLimit: number,
  expandMode: GroupExpandMode,
  collapsed: ReadonlySet<string>,
  pinSet: ReadonlySet<string>,
  sortConfig: SortConfig,
  out: FlatListRow[],
  leafMatch?: ((t: Telegram) => boolean) | null,
  contextIdentities?: ReadonlySet<string> | null,
): void {
  const colId = colWatchColId(path) ?? '';
  const key = colWatchKey(path) ?? path[path.length - 1] ?? '';
  const pathId = serializeGroupPath(path);
  // Summary from full pin membership — band QF must not alter group rows.
  const { summary, rest } = presentationOf(items, sortConfig, contextIdentities);
  const collapsedHere = collapsed.has(pathId);
  out.push({
    kind: 'group',
    path,
    depth: 0,
    rowKey: `g:${pathId}`,
    label: key,
    sortKey: sortKeyForColId(colId),
    keyColId: colId || undefined,
    summary,
    pinned: pinSet.has(pathId),
    collapsed: collapsedHere,
    focusWatch: false,
  });
  if (collapsedHere || items.length === 0) return;

  void expandMode;
  for (const t of leavesUnderSummary(rest, leafLimit, leafMatch)) {
    out.push({
      kind: 'telegram',
      path,
      depth: 1,
      rowKey: `leaf:${pathId}:${telegramGroupIdentity(t)}`,
      telegram: t,
      role: 'leaf',
    });
  }
}

function partitionByKey(
  items: readonly Telegram[],
  key: SortKey,
  direction: 'asc' | 'desc',
): { value: string; items: Telegram[] }[] {
  const map = new Map<string, Telegram[]>();
  for (const t of items) {
    const v = groupValue(t, key);
    const bucket = map.get(v);
    if (bucket) bucket.push(t);
    else map.set(v, [t]);
  }
  const values = [...map.keys()].sort((a, b) => compareKeys(a, b, direction));
  return values.map(value => ({ value, items: map.get(value)! }));
}

export type BandGroupSpec = {
  path: string[];
  side?: 'source' | 'target';
  address?: string;
};

export interface BuildGroupViewInput {
  /** Band membership source (body-QF-free; Focus may still apply). */
  telegrams: readonly Telegram[];
  /**
   * Flat-list / body tree source (SP+QF). When omitted, `telegrams` is used.
   * Body grouping is built from this list when `groupDepth` > 0.
   */
  bodyTelegrams?: readonly Telegram[];
  sortConfig: SortConfig;
  groupDepth: number;
  leafLimit: number;
  expandMode: GroupExpandMode;
  /** Collapse open-state for the residual body tree only. */
  bodyCollapsed: ReadonlySet<string>;
  /**
   * Parent group path ids whose Untergruppen are hidden (fold chevron on the
   * last newest-N telegram). Mix/leaf strip stays visible.
   */
  subgroupsFolded?: ReadonlySet<string>;
  /**
   * Parent path ids whose mix/leaf telegram strip is hidden (shrink on the
   * topmost telegram; expand on the next group row).
   */
  mixFolded?: ReadonlySet<string>;
  /** Collapse open-state for the shared-band tree only (pins ∪ Focus watch). */
  bandCollapsed: ReadonlySet<string>;
  /** Pin membership paths (sort paths or focus paths). */
  pins: readonly (readonly string[])[];
  watchboard: boolean;
  focusSources: readonly string[];
  focusTargets: readonly string[];
  /**
   * Optional band Quick Filter: applied only when emitting telegram leaf/mix
   * rows. Group header rows and their summaries stay QF-free (pin membership).
   */
  leafMatch?: ((t: Telegram) => boolean) | null;
  /**
   * Body Quick Filter (strict pattern match — not force-included context/marks).
   * Body tree structure and group summaries use only matching telegrams;
   * Untergruppen with no match are omitted. The Obergruppe row is still emitted
   * whenever two or more QF-matching key buckets exist; its summary is the
   * first QF match in grouping-sort order.
   */
  bodyQfMatch?: ((t: Telegram) => boolean) | null;
  /**
   * Time-Delta-Context telegram identities (`telegramGroupIdentity`). These
   * rows do not consume `leafLimit` in mix/leaf strips; only those covered by
   * the selected leaves' ± window (`contextBeforeMs` / `contextAfterMs`) join.
   */
  contextIdentities?: ReadonlySet<string> | null;
  contextBeforeMs?: number;
  contextAfterMs?: number;
}

export interface GroupViewResult {
  bandRows: FlatListRow[];
  bodyRows: FlatListRow[];
  /** When true, body should use the flat telegram list (no groupDepth tree). */
  useFlatBody: boolean;
  /** Always empty — band membership no longer excises the flat body. */
  excisedIds: ReadonlySet<string>;
}

/**
 * @param displayDepth — visual indent / row depth
 * @param levelIndex — index into `levels` for this group’s sort key
 */
function flattenGroupNode(
  items: readonly Telegram[],
  path: string[],
  displayDepth: number,
  levelIndex: number,
  levels: readonly SortLevel[],
  leafLimit: number,
  expandMode: GroupExpandMode,
  collapsed: ReadonlySet<string>,
  pinSet: ReadonlySet<string>,
  sortConfig: SortConfig,
  out: FlatListRow[],
  skipExcised: ReadonlySet<string> | null,
  leafMatch?: ((t: Telegram) => boolean) | null,
  subgroupsFolded?: ReadonlySet<string>,
  contextIdentities?: ReadonlySet<string> | null,
  mixFolded?: ReadonlySet<string>,
  /** Expand affordance for a prior (Ober)gruppe’s shrunk mix — applied to this group row. */
  mixExpandFromAbove?: string[] | null,
  /**
   * When set (body grouping), summary + expand strip use sort levels below this
   * implicit group-key primary. Band omits it and keeps `sortConfig`.
   */
  leafSortGroupKey?: SortKey | null,
): void {
  const filtered = skipExcised
    ? items.filter(t => !skipExcised.has(telegramGroupIdentity(t)))
    : [...items];
  if (filtered.length === 0) return;

  const pathId = serializeGroupPath(path);
  const level = levels[levelIndex];
  const isLeafLevel = levelIndex >= levels.length;
  const presentationSort = leafSortGroupKey
    ? sortConfigBelowGroupPrimary(sortConfig, leafSortGroupKey)
    : sortConfig;
  // Group row = sort position n; rows underneath = n+1 … capped by leafLimit.
  const { summary, rest } = presentationOf(filtered, presentationSort, contextIdentities);
  const collapsedHere = collapsed.has(pathId);

  if (!isLeafLevel && level) {
    const showMix = expandMode === 'mixAndSubgroups' || expandMode === 'mixOnly';
    const showSubs = expandMode === 'mixAndSubgroups' || expandMode === 'subgroupsOnly';
    const nextLevel = levelIndex + 1;
    const hasNestedSubs = showSubs && nextLevel < levels.length;
    const emitLeaves = showMix || (showSubs && !showMix && nextLevel >= levels.length);
    // Nested group rows are always listed (not hierarchically folded).
    const willShowSubs = hasNestedSubs;
    void subgroupsFolded;
    void mixFolded;
    void mixExpandFromAbove;

    const groupRow: FlatListRow = {
      kind: 'group',
      path: [...path],
      depth: displayDepth,
      rowKey: `g:${pathId}`,
      label: path[path.length - 1] ?? '',
      sortKey: level.key,
      keyColId: colIdForSortKey(level.key),
      summary,
      pinned: pinSet.has(pathId),
      collapsed: collapsedHere,
      focusWatch: false,
    };

    const pushLeaves = () => {
      if (!emitLeaves || collapsedHere) return;
      const leaves = leavesUnderSummary(rest, leafLimit, leafMatch);
      if (leaves.length === 0) return;
      for (const t of leaves) {
        out.push({
          kind: 'telegram',
          path: [...path],
          depth: displayDepth + 1,
          rowKey: `${showMix ? 'mix-t' : 'leaf'}:${pathId}:${telegramGroupIdentity(t)}`,
          telegram: t,
          role: showMix ? 'mix' : 'leaf',
        });
      }
    };

    const pushSubs = () => {
      if (!willShowSubs) return;
      const next = levels[nextLevel];
      const buckets = partitionByKey(filtered, next.key, next.direction);
      for (let bi = 0; bi < buckets.length; bi++) {
        const bucket = buckets[bi]!;
        flattenGroupNode(
          bucket.items,
          [...path, bucket.value],
          displayDepth + 1,
          nextLevel,
          levels,
          leafLimit,
          expandMode,
          collapsed,
          pinSet,
          sortConfig,
          out,
          null,
          leafMatch,
          subgroupsFolded,
          contextIdentities,
          mixFolded,
          null,
          leafSortGroupKey,
        );
      }
    };

    // Group row first (values of the first telegram), other telegrams below, then subgroups.
    out.push(groupRow);
    pushLeaves();
    pushSubs();
    return;
  }

  void mixFolded;
  const leaves = leavesUnderSummary(rest, leafLimit, leafMatch);
  if (leaves.length === 0) return;
  for (const t of leaves) {
    out.push({
      kind: 'telegram',
      path: [...path],
      depth: displayDepth,
      rowKey: `leaf:${pathId}:${telegramGroupIdentity(t)}`,
      telegram: t,
      role: 'leaf',
    });
  }
}

function flattenFocusWatchGroup(
  address: string,
  side: 'source' | 'target',
  items: readonly Telegram[],
  leafLimit: number,
  expandMode: GroupExpandMode,
  collapsed: ReadonlySet<string>,
  pinSet: ReadonlySet<string>,
  sortConfig: SortConfig,
  out: FlatListRow[],
  leafMatch?: ((t: Telegram) => boolean) | null,
  contextIdentities?: ReadonlySet<string> | null,
): void {
  const path = side === 'source' ? focusSourcePath(address) : focusTargetPath(address);
  const pathId = serializeGroupPath(path);
  const { summary, rest } = presentationOf(items, sortConfig, contextIdentities);
  const collapsedHere = collapsed.has(pathId);
  out.push({
    kind: 'group',
    path,
    depth: 0,
    rowKey: `g:${pathId}`,
    label: address,
    sortKey: side === 'source' ? 'focus_source' : 'focus_target',
    summary,
    pinned: pinSet.has(pathId),
    collapsed: collapsedHere,
    focusWatch: true,
  });
  if (collapsedHere || items.length === 0) return;

  void expandMode;
  for (const t of leavesUnderSummary(rest, leafLimit, leafMatch)) {
    out.push({
      kind: 'telegram',
      path,
      depth: 1,
      rowKey: `leaf:${pathId}:${telegramGroupIdentity(t)}`,
      telegram: t,
      role: 'leaf',
    });
  }
}

/** Band membership specs: Focus watch (Watchboard) ∪ user pins, in display order. */
export function listBandGroupSpecs(input: {
  pins: readonly (readonly string[])[];
  watchboard: boolean;
  focusSources: readonly string[];
  focusTargets: readonly string[];
}): BandGroupSpec[] {
  const bandGroupSpecs: BandGroupSpec[] = [];

  if (input.watchboard) {
    const sources = [...input.focusSources].sort((a, b) => compareKeys(a, b, 'asc'));
    const targets = [...input.focusTargets].sort((a, b) => compareKeys(a, b, 'asc'));
    for (const pa of sources) bandGroupSpecs.push({ path: focusSourcePath(pa), side: 'source', address: pa });
    for (const ga of targets) bandGroupSpecs.push({ path: focusTargetPath(ga), side: 'target', address: ga });
  }

  for (const pin of input.pins) {
    const path = [...pin];
    const id = serializeGroupPath(path);
    if (bandGroupSpecs.some(s => serializeGroupPath(s.path) === id)) continue;
    bandGroupSpecs.push({ path });
  }

  // Stable band order: focus sources, focus targets, then other pins by path string.
  bandGroupSpecs.sort((a, b) => {
    const aFocus = isFocusWatchPath(a.path);
    const bFocus = isFocusWatchPath(b.path);
    if (aFocus && bFocus) {
      if (a.path[0] !== b.path[0]) {
        return a.path[0] === FOCUS_SOURCE_PREFIX ? -1 : 1;
      }
      return compareKeys(a.path[1] ?? '', b.path[1] ?? '', 'asc');
    }
    if (aFocus !== bFocus) return aFocus ? -1 : 1;
    return serializeGroupPath(a.path).localeCompare(serializeGroupPath(b.path));
  });

  return bandGroupSpecs;
}

/**
 * Shared-band rows only. Independent of `bodyCollapsed` so body accordion
 * toggles do not rebuild the pin/Watchboard band.
 */
export function buildBandGroupRows(input: BuildGroupViewInput): FlatListRow[] {
  const levels = groupableSortLevels(input.sortConfig).slice(0, Math.max(0, input.groupDepth));
  const pinSet = new Set(input.pins.map(p => serializeGroupPath(p)));
  const leafLimit = input.leafLimit > 0 ? input.leafLimit : DEFAULT_GROUP_LEAF_LIMIT;
  const expandMode = input.expandMode;
  const bandGroupSpecs = listBandGroupSpecs(input);
  const leafMatch = input.leafMatch ?? null;
  const subgroupsFolded = input.subgroupsFolded;
  const mixFolded = input.mixFolded;
  const contextIdentities = input.contextIdentities ?? null;
  const bandRows: FlatListRow[] = [];
  for (const spec of bandGroupSpecs) {
    const items = input.telegrams.filter(t => matchesPath(t, spec.path, levels));
    if (spec.side && spec.address) {
      flattenFocusWatchGroup(
        spec.address,
        spec.side,
        items,
        leafLimit,
        expandMode,
        input.bandCollapsed,
        pinSet,
        input.sortConfig,
        bandRows,
        leafMatch,
        contextIdentities,
      );
    } else if (isColWatchPath(spec.path)) {
      flattenColWatchGroup(
        spec.path,
        items,
        leafLimit,
        expandMode,
        input.bandCollapsed,
        pinSet,
        input.sortConfig,
        bandRows,
        leafMatch,
        contextIdentities,
      );
    } else if (levels.length > 0 && spec.path.length > 0) {
      // Pinned sort path: render as a rooted subtree at that path.
      const pinnedLevel = Math.max(0, Math.min(levels.length - 1, spec.path.length - 1));
      flattenGroupNode(
        items,
        spec.path,
        Math.max(0, spec.path.length - 1),
        pinnedLevel,
        levels,
        leafLimit,
        expandMode,
        input.bandCollapsed,
        pinSet,
        input.sortConfig,
        bandRows,
        null,
        leafMatch,
        subgroupsFolded,
        contextIdentities,
        mixFolded,
      );
    } else if (items.length > 0 || pinSet.has(serializeGroupPath(spec.path))) {
      const pathId = serializeGroupPath(spec.path);
      const collapsedHere = input.bandCollapsed.has(pathId);
      const { summary, rest } = presentationOf(items, input.sortConfig, contextIdentities);
      bandRows.push({
        kind: 'group',
        path: spec.path,
        depth: 0,
        rowKey: `g:${pathId}`,
        label: spec.path[spec.path.length - 1] ?? '',
        sortKey: levels[0]?.key ?? 'target_address',
        summary,
        pinned: true,
        collapsed: collapsedHere,
        focusWatch: false,
      });
      if (!collapsedHere && rest.length > 0) {
        for (const t of leavesUnderSummary(rest, leafLimit, leafMatch)) {
          bandRows.push({
            kind: 'telegram',
            path: spec.path,
            depth: 1,
            rowKey: `leaf:${pathId}:${telegramGroupIdentity(t)}`,
            telegram: t,
            role: 'leaf',
          });
        }
      }
    }
  }
  return bandRows;
}

/**
 * Body group tree when `groupDepth` > 0. Independent of `bandCollapsed` /
 * band QF so Expand/Shrink only pays for body re-flatten.
 */
export function buildBodyGroupRows(input: BuildGroupViewInput): {
  bodyRows: FlatListRow[];
  useFlatBody: boolean;
} {
  const levels = groupableSortLevels(input.sortConfig).slice(0, Math.max(0, input.groupDepth));
  if (levels.length === 0) {
    return { bodyRows: [], useFlatBody: true };
  }
  const pinSet = new Set(input.pins.map(p => serializeGroupPath(p)));
  // Body expand is always n+1…n+9 (ignore oversized leafLimit from callers).
  const leafLimit = BODY_GROUP_EXPAND_LEAF_LIMIT;
  void input.leafLimit;
  const expandMode = input.expandMode;
  const subgroupsFolded = input.subgroupsFolded;
  const mixFolded = input.mixFolded;
  const contextIdentities = input.contextIdentities ?? null;
  const bodyQfMatch = input.bodyQfMatch ?? null;
  const bodyRows: FlatListRow[] = [];
  const bodyItems = input.bodyTelegrams ?? input.telegrams;
  // Body QF: structure + summaries from strict matches only (context/marks that
  // fail the pattern do not create groups or fill Obergruppe/Untergruppe cells).
  const primaryBody = bodyQfMatch ? bodyItems.filter(bodyQfMatch) : bodyItems;
  const root = levels[0]!;
  // Partition Untergruppen by group-key primary (full grouping sort).
  const orderedPrimary = primaryBody.length > 1
    ? sortTelegrams([...primaryBody], input.sortConfig)
    : [...primaryBody];
  const rootBuckets = orderedPrimary.length > 0
    ? partitionByKey(orderedPrimary, root.key, root.direction)
    : [];
  // Obergruppe summary + expand strip: order by levels *below* the group key.
  const oberSort = sortConfigBelowGroupPrimary(input.sortConfig, root.key);
  const { summary: allSummary, rest: allRest } = presentationOf(
    primaryBody,
    oberSort,
    null,
  );
  // Obergruppe when 2+ QF-matching Untergruppen exist; always kept (not QF-hidden).
  // A sole key is the root group (no umbrella).
  if (rootBuckets.length > 1) {
    const allPath = bodyAllQfPath(root.key);
    const allId = serializeGroupPath(allPath);
    const allCollapsed = input.bodyCollapsed.has(allId);
    const showMix = expandMode === 'mixAndSubgroups' || expandMode === 'mixOnly';
    const showSubs = expandMode === 'mixAndSubgroups' || expandMode === 'subgroupsOnly';
    const emitAllLeaves = showMix || (showSubs && expandMode === 'subgroupsOnly');
    // Untergruppen always listed under the Obergruppe (flat accordion).
    const willShowAllSubs = showSubs;
    void subgroupsFolded;
    void mixFolded;
    const obergruppeRow: FlatListRow = {
      kind: 'group',
      path: allPath,
      depth: 0,
      rowKey: `g:${allId}`,
      label: bodyAllQfLabel(root.key),
      sortKey: root.key,
      keyColId: colIdForSortKey(root.key),
      summary: allSummary,
      pinned: false,
      collapsed: allCollapsed,
      focusWatch: false,
    };
    const pushOberMix = () => {
      if (allCollapsed || !emitAllLeaves || allRest.length === 0) return;
      const leaves = leavesUnderSummary(allRest, leafLimit, null);
      for (const t of leaves) {
        bodyRows.push({
          kind: 'telegram',
          path: allPath,
          depth: 1,
          rowKey: `${showMix ? 'mix-t' : 'leaf'}:${allId}:${telegramGroupIdentity(t)}`,
          telegram: t,
          role: showMix ? 'mix' : 'leaf',
        });
      }
    };
    const pushUntergruppen = () => {
      if (!willShowAllSubs) return;
      for (const bucket of rootBuckets) {
        flattenGroupNode(
          bucket.items,
          [...allPath, bucket.value],
          1,
          0,
          levels,
          leafLimit,
          expandMode,
          input.bodyCollapsed,
          pinSet,
          input.sortConfig,
          bodyRows,
          null,
          null,
          subgroupsFolded,
          // Primary-only buckets: no context prefer for Untergruppe summaries.
          null,
          mixFolded,
          null,
          root.key,
        );
      }
    };
    // Obergruppe always listed when present; QF does not hide this row.
    bodyRows.push(obergruppeRow);
    pushOberMix();
    pushUntergruppen();
  } else if (rootBuckets.length === 1) {
    const bucket = rootBuckets[0]!;
    flattenGroupNode(
      bucket.items,
      [bucket.value],
      0,
      0,
      levels,
      leafLimit,
      expandMode,
      input.bodyCollapsed,
      pinSet,
      input.sortConfig,
      bodyRows,
      null,
      null,
      subgroupsFolded,
      null,
      mixFolded,
      null,
      root.key,
    );
  }
  return { bodyRows, useFlatBody: false };
}

/**
 * Builds shared-band rows and, when `groupDepth` > 0, the body group tree.
 * Band membership never excises the body. Band and body trees keep independent
 * collapse open-state. Body tree uses `bodyTelegrams` (SP+QF) when provided.
 */
export function buildGroupView(input: BuildGroupViewInput): GroupViewResult {
  return {
    bandRows: buildBandGroupRows(input),
    ...buildBodyGroupRows(input),
    excisedIds: new Set<string>(),
  };
}

/** Toggle groupDepth from a badge click on 1-based level index among groupable levels. */
export function toggleGroupDepth(current: number, levelIndex1Based: number): number {
  const k = Math.max(0, Math.floor(levelIndex1Based));
  if (k <= 0) return 0;
  return current === k ? 0 : k;
}

/** Root group paths at the current depth — used to seed collapsed headers on enable. */
export function listRootGroupPaths(
  telegrams: readonly Telegram[],
  sortConfig: SortConfig,
  groupDepth: number,
): string[][] {
  const levels = groupableSortLevels(sortConfig).slice(0, Math.max(0, groupDepth));
  if (levels.length === 0) return [];
  const root = levels[0];
  return partitionByKey(telegrams, root.key, root.direction).map(b => [b.value]);
}

/** One group node for {@link nextOpenMap} / fold gestures (id + deep child ids). */
export type GroupFoldNode = {
  id: string;
  path: string[];
  childIds: string[];
};

/**
 * Full group-path forest for the current depth — independent of collapse state,
 * so Alt-deep / sibling folds can reach nested paths while parents are closed.
 */
export function listAllGroupFoldNodes(
  telegrams: readonly Telegram[],
  sortConfig: SortConfig,
  groupDepth: number,
): GroupFoldNode[] {
  const levels = groupableSortLevels(sortConfig).slice(0, Math.max(0, groupDepth));
  if (levels.length === 0) return [];
  const nodes: GroupFoldNode[] = [];

  const collectDescendants = (
    items: readonly Telegram[],
    path: string[],
    depth: number,
    out: string[],
  ) => {
    if (depth >= levels.length) return;
    const level = levels[depth];
    for (const bucket of partitionByKey(items, level.key, level.direction)) {
      const nextPath = [...path, bucket.value];
      out.push(serializeGroupPath(nextPath));
      collectDescendants(bucket.items, nextPath, depth + 1, out);
    }
  };

  const walk = (items: readonly Telegram[], path: string[], depth: number) => {
    if (depth >= levels.length) return;
    const level = levels[depth];
    for (const bucket of partitionByKey(items, level.key, level.direction)) {
      const nextPath = [...path, bucket.value];
      const id = serializeGroupPath(nextPath);
      const childIds: string[] = [];
      collectDescendants(bucket.items, nextPath, depth + 1, childIds);
      nodes.push({ id, path: nextPath, childIds });
      walk(bucket.items, nextPath, depth + 1);
    }
  };

  const root = levels[0];
  const rootBuckets = partitionByKey(telegrams, root.key, root.direction);
  // Match body flatten: Obergruppe fold node only when 2+ Untergruppen exist.
  if (rootBuckets.length > 1) {
    const allPath = bodyAllQfPath(root.key);
    const keyIds: string[] = [];
    for (const bucket of rootBuckets) {
      const childPath = [...allPath, bucket.value];
      const childId = serializeGroupPath(childPath);
      keyIds.push(childId);
      const grandIds: string[] = [];
      collectDescendants(bucket.items, childPath, 1, grandIds);
      nodes.push({ id: childId, path: childPath, childIds: grandIds });
      walk(bucket.items, childPath, 1);
    }
    nodes.unshift({ id: serializeGroupPath(allPath), path: allPath, childIds: keyIds });
    return nodes;
  }

  walk(telegrams, [], 0);
  return nodes;
}

/** Same-parent siblings of `path` (includes self). */
export function groupFoldSiblings(
  nodes: readonly GroupFoldNode[],
  path: readonly string[],
): GroupFoldNode[] {
  const parent = path.slice(0, -1);
  return nodes.filter(n => (
    n.path.length === path.length
    && parent.every((p, i) => n.path[i] === p)
  ));
}

/**
 * Accordion collapsed ids for the current body fold forest (any groupable key).
 * At most one node stays expanded. Empty or stale collapsed lists (e.g. after
 * switching Source→Target) normalize to “first node expanded”.
 */
export function accordionCollapsedIds(
  nodes: readonly GroupFoldNode[],
  collapsedList: readonly string[],
  preferExpandedId?: string | null,
): string[] {
  if (nodes.length === 0) return [];
  const allIds = nodes.map(n => n.id);
  const collapsed = new Set(collapsedList);
  const knownCollapsed = allIds.filter(id => collapsed.has(id));
  const expanded = allIds.filter(id => !collapsed.has(id));

  let keep: string | null = null;
  // No current-tree ids in the collapsed list → [] or foreign keys after a
  // group-column switch; open the preferred/first group only.
  if (knownCollapsed.length === 0) {
    keep = (preferExpandedId && allIds.includes(preferExpandedId))
      ? preferExpandedId
      : (allIds[0] ?? null);
  } else if (expanded.length > 1) {
    keep = (preferExpandedId && expanded.includes(preferExpandedId))
      ? preferExpandedId
      : (expanded[0] ?? null);
  } else if (expanded.length === 1) {
    keep = expanded[0]!;
  } else {
    keep = null;
  }

  return keep ? allIds.filter(id => id !== keep) : [...allIds];
}

/**
 * Fold forest for the shared band only (Focus watch roots ∪ pinned subtrees).
 * Sibling gestures stay inside this tree — never touch the residual body forest.
 */
export function listBandGroupFoldNodes(
  telegrams: readonly Telegram[],
  sortConfig: SortConfig,
  groupDepth: number,
  pins: readonly (readonly string[])[],
  watchboard: boolean,
  focusSources: readonly string[],
  focusTargets: readonly string[],
): GroupFoldNode[] {
  const levels = groupableSortLevels(sortConfig).slice(0, Math.max(0, groupDepth));
  const specs = listBandGroupSpecs({ pins, watchboard, focusSources, focusTargets });
  const nodes: GroupFoldNode[] = [];

  const collectDescendants = (
    items: readonly Telegram[],
    path: string[],
    depth: number,
    out: string[],
  ) => {
    const nextDepth = depth + 1;
    if (nextDepth >= levels.length) return;
    const level = levels[nextDepth];
    for (const bucket of partitionByKey(items, level.key, level.direction)) {
      const nextPath = [...path, bucket.value];
      out.push(serializeGroupPath(nextPath));
      collectDescendants(bucket.items, nextPath, nextDepth, out);
    }
  };

  const walkNested = (items: readonly Telegram[], path: string[], depth: number) => {
    const nextDepth = depth + 1;
    if (nextDepth >= levels.length) return;
    const level = levels[nextDepth];
    for (const bucket of partitionByKey(items, level.key, level.direction)) {
      const nextPath = [...path, bucket.value];
      const id = serializeGroupPath(nextPath);
      const childIds: string[] = [];
      collectDescendants(bucket.items, nextPath, nextDepth, childIds);
      nodes.push({ id, path: nextPath, childIds });
      walkNested(bucket.items, nextPath, nextDepth);
    }
  };

  for (const spec of specs) {
    const path = [...spec.path];
    const id = serializeGroupPath(path);
    // Focus / `@col` watches are flat roots (no sort-level children).
    if (spec.side || isColWatchPath(path) || levels.length === 0 || path.length === 0) {
      nodes.push({ id, path, childIds: [] });
      continue;
    }
    const items = telegrams.filter(t => matchesPath(t, path, levels));
    const depth = Math.max(0, path.length - 1);
    const childIds: string[] = [];
    collectDescendants(items, path, depth, childIds);
    nodes.push({ id, path, childIds });
    walkNested(items, path, depth);
  }

  return nodes;
}

/**
 * Band fold siblings: all band roots peer each other; nested pin children use
 * normal same-parent siblings within the band forest.
 */
export function bandGroupFoldSiblings(
  nodes: readonly GroupFoldNode[],
  path: readonly string[],
  rootPaths: readonly (readonly string[])[],
): GroupFoldNode[] {
  const rootIds = new Set(rootPaths.map(p => serializeGroupPath(p)));
  if (rootIds.has(serializeGroupPath(path))) {
    return nodes.filter(n => rootIds.has(n.id));
  }
  return groupFoldSiblings(nodes, path);
}

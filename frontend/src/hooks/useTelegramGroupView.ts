import { useMemo } from 'react';
import type { Telegram } from './useWebSocket';
import type { SortConfig } from '../utils/sortConfig';
import {
  buildBandGroupRows,
  buildBodyGroupRows,
  telegramGroupIdentity,
  type FlatListRow,
  type GroupExpandMode,
  type GroupViewResult,
} from '../utils/telegramGroupTree';

export interface UseTelegramGroupViewArgs {
  /** Band membership source (body-QF-free). */
  telegrams: readonly Telegram[];
  /** Body tree source (SP+QF). Defaults to `telegrams` when omitted. */
  bodyTelegrams?: readonly Telegram[];
  sortConfig: SortConfig;
  groupDepth: number;
  leafLimit: number;
  expandMode: GroupExpandMode;
  /** Residual body tree collapse paths. */
  bodyCollapsed: ReadonlySet<string>;
  /** Parent paths whose Untergruppen are folded (newest-N strip stays). */
  subgroupsFolded?: ReadonlySet<string>;
  /** Parent paths whose mix/leaf telegram strip is hidden. */
  mixFolded?: ReadonlySet<string>;
  /** Shared-band tree collapse paths (pins ∪ Focus watch). */
  bandCollapsed: ReadonlySet<string>;
  pins: readonly (readonly string[])[];
  watchboard: boolean;
  focusSources: readonly string[];
  focusTargets: readonly string[];
  deltaSortActive: boolean;
  /** Band QF: telegram leaves only — never group header rows / summaries. */
  leafMatch?: ((t: Telegram) => boolean) | null;
  /**
   * Body QF strict pattern match. Narrows body group structure + summaries;
   * Obergruppe stays when 2+ matching key buckets exist.
   */
  bodyQfMatch?: ((t: Telegram) => boolean) | null;
  /** Time-Delta-Context identities — do not consume leafLimit. */
  contextIdentities?: ReadonlySet<string> | null;
  /** ± window used to attach context only to selected group leaves. */
  contextBeforeMs?: number;
  contextAfterMs?: number;
}

const EMPTY_EXCISED: ReadonlySet<string> = new Set();

/**
 * Group / Watchboard band + optional body group tree.
 * `telegrams` SHOULD be body-QF-free (Focus OK) for band membership.
 * `bodyTelegrams` is the list body source when `groupDepth` > 0; optional
 * `bodyQfMatch` further restricts body group structure + summaries to strict
 * QF pattern matches (Obergruppe stays; non-matching Untergruppen drop).
 * Optional `leafMatch` can narrow band telegram leaves only (unused by UI).
 *
 * Band and body are memoized separately so Expand/Shrink (`bodyCollapsed`)
 * does not rebuild the pin/Watchboard band.
 */
export function useTelegramGroupView(args: UseTelegramGroupViewArgs): GroupViewResult & {
  rowByIdentity: ReadonlyMap<string, Telegram>;
} {
  const {
    telegrams, bodyTelegrams, sortConfig, groupDepth, leafLimit, expandMode,
    bodyCollapsed, subgroupsFolded, mixFolded, bandCollapsed, pins,
    watchboard, focusSources, focusTargets, deltaSortActive, leafMatch,
    bodyQfMatch, contextIdentities, contextBeforeMs, contextAfterMs,
  } = args;

  const depth = Math.max(0, groupDepth);
  const bandNeeded = !deltaSortActive && (watchboard || pins.length > 0);
  const bodyNeeded = !deltaSortActive && depth > 0;

  const bandRows = useMemo(() => {
    if (!bandNeeded) return [] as FlatListRow[];
    return buildBandGroupRows({
      telegrams,
      bodyTelegrams,
      sortConfig,
      groupDepth: depth,
      leafLimit,
      expandMode,
      bodyCollapsed,
      subgroupsFolded,
      mixFolded,
      bandCollapsed,
      pins,
      watchboard,
      focusSources,
      focusTargets,
      leafMatch,
      contextIdentities,
      contextBeforeMs,
      contextAfterMs,
    });
    // bodyCollapsed / bodyTelegrams intentionally omitted — band is independent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bandNeeded, telegrams, sortConfig, depth, leafLimit, expandMode,
    subgroupsFolded, mixFolded, bandCollapsed, pins, watchboard, focusSources, focusTargets,
    leafMatch, contextIdentities, contextBeforeMs, contextAfterMs,
  ]);

  const bodyPart = useMemo(() => {
    if (!bodyNeeded) {
      return { bodyRows: [] as FlatListRow[], useFlatBody: true };
    }
    return buildBodyGroupRows({
      telegrams,
      bodyTelegrams,
      sortConfig,
      groupDepth: depth,
      leafLimit,
      expandMode,
      bodyCollapsed,
      subgroupsFolded,
      mixFolded,
      bandCollapsed,
      pins,
      watchboard,
      focusSources,
      focusTargets,
      bodyQfMatch,
      contextIdentities,
      contextBeforeMs,
      contextAfterMs,
    });
    // bandCollapsed / leafMatch / watchboard focus intentionally omitted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bodyNeeded, telegrams, bodyTelegrams, sortConfig, depth, leafLimit, expandMode,
    bodyCollapsed, subgroupsFolded, mixFolded, pins, bodyQfMatch,
    contextIdentities, contextBeforeMs, contextAfterMs,
  ]);

  const rowByIdentity = useMemo(() => {
    const map = new Map<string, Telegram>();
    for (const t of bodyTelegrams ?? telegrams) map.set(telegramGroupIdentity(t), t);
    for (const t of telegrams) {
      const id = telegramGroupIdentity(t);
      if (!map.has(id)) map.set(id, t);
    }
    return map;
  }, [telegrams, bodyTelegrams]);

  return {
    bandRows,
    bodyRows: bodyPart.bodyRows,
    useFlatBody: bodyPart.useFlatBody,
    excisedIds: EMPTY_EXCISED,
    rowByIdentity,
  };
}

import {
  serializeGroupPath,
  type FlatListRow,
} from '../utils/telegramGroupTree';

/**
 * Whether at least half of one telegram row of the span remains in the free band
 * (legacy helper — expanded-group chrome uses following-group contact instead).
 */
export function stickyGroupKeepsTrailingRow(
  stickAtBottom: boolean,
  spanStart: number,
  spanSize: number,
  rowHeight: number,
  freeTop: number,
  freeBottom: number,
): boolean {
  if (spanSize <= 0) return false;
  if (freeBottom <= freeTop) return false;
  const rowH = Math.max(1, Math.min(rowHeight, spanSize));
  const visibleTop = Math.max(spanStart, freeTop);
  const visibleBottom = Math.min(spanStart + spanSize, freeBottom);
  const visiblePx = visibleBottom - visibleTop;
  if (visiblePx < rowH / 2) return false;
  void stickAtBottom;
  return true;
}

export type ExpandedGroupStickyChrome = {
  pastStickEdge: boolean;
  /** Next body group/mix header row has reached the expanded header stick line. */
  followingGroupTouches: boolean;
  /** Always null — expand strip is plain telegram rows (no nested viewport). */
  collapsePath: string | null;
  held: boolean;
};

/** First group/mix header row after the expanded group slot (leaf strip in between). */
export function indexOfFollowingBodyGroupRow(
  flatRows: readonly FlatListRow[],
  expandedIdx: number,
): number | null {
  for (let i = expandedIdx + 1; i < flatRows.length; i++) {
    const r = flatRows[i];
    if (r?.kind === 'group' || r?.kind === 'mixHeader') return i;
  }
  return null;
}

/** Count consecutive expand-strip telegrams under an expanded group header. */
export function countExpandedGroupLeafRows(
  flatRows: readonly FlatListRow[],
  expandedIdx: number,
  expandedPathId: string,
): number {
  let n = 0;
  for (let i = expandedIdx + 1; i < flatRows.length; i++) {
    const r = flatRows[i];
    if (r?.kind === 'telegram' && serializeGroupPath(r.path) === expandedPathId) {
      n += 1;
      continue;
    }
    break;
  }
  return n;
}

/**
 * Sticky hold for an expanded (Ober)gruppe whose expand strip is plain
 * telegram rows (n+1…n+9). The header sticks under the Obergruppe / list edge
 * until the following group row meets it; then it unsticks. Reverse scroll
 * restores the hold once that following row clears the header line.
 */
export function resolveExpandedGroupStickyChrome(args: {
  stickAtBottom: boolean;
  stickInsetPx: number;
  viewTop: number;
  viewBottom: number;
  effectiveViewTop: number;
  effectiveViewBottom: number;
  expandedPathId: string;
  expandedStart: number;
  expandedHeaderSize: number;
  naturalPaintH: number;
  nextGroupStart: number | null;
}): ExpandedGroupStickyChrome {
  const {
    stickAtBottom,
    stickInsetPx,
    viewTop,
    viewBottom,
    effectiveViewTop,
    effectiveViewBottom,
    expandedStart,
    expandedHeaderSize,
    naturalPaintH,
    nextGroupStart,
  } = args;

  const pastStickEdge = stickAtBottom
    ? expandedStart + expandedHeaderSize > effectiveViewBottom - stickInsetPx - 0.5
    : expandedStart < effectiveViewTop + stickInsetPx + 0.5;

  const expandedHeaderContactY = stickAtBottom
    ? viewBottom - stickInsetPx - expandedHeaderSize
    : viewTop + stickInsetPx + expandedHeaderSize;

  const followingGroupTouches = nextGroupStart != null
    && nextGroupStart <= expandedHeaderContactY + 0.5;

  const held = pastStickEdge && naturalPaintH > 0 && !followingGroupTouches;

  return {
    pastStickEdge,
    followingGroupTouches,
    collapsePath: null,
    held,
  };
}

/**
 * Show the expanded-group sticky clone only when the list holds the group past
 * the stick edge and the in-flow row no longer sits in the clone slot (under
 * the Obergruppe). Otherwise the real in-flow row paints there — whole row,
 * Value included — and the clone stays hidden.
 */
export function showExpandedGroupStickyClone(
  stickyHoldActive: boolean,
  inFlowRowOverlapsCloneSlot: boolean,
): boolean {
  return stickyHoldActive && !inFlowRowOverlapsCloneSlot;
}

/** Screen-band overlap (scrollport coords: 0 = top of the list client). */
export function rowsOverlapVerticalBand(
  bandTop: number,
  bandBottom: number,
  rowTop: number,
  rowBottom: number,
): boolean {
  return rowTop < bandBottom && rowBottom > bandTop;
}

export function buildExpandedBodyGroupScrollChrome(args: {
  port: HTMLElement | null;
  liveEdge: 'top' | 'bottom';
  oppositeSpacerPx: number;
  fillRubberPx: number;
  stickAtBottom: boolean;
  stickInsetPx: number;
  expandedIdx: number;
  expandedPathId: string;
  flatRows: readonly FlatListRow[];
  rowHeight: number;
  virtTotalSize: number;
  rowStart: (idx: number) => number | null;
  rowSize: (idx: number) => number;
}): ExpandedGroupStickyChrome | null {
  const {
    port,
    liveEdge,
    oppositeSpacerPx,
    fillRubberPx,
    stickAtBottom,
    stickInsetPx,
    expandedIdx,
    expandedPathId,
    flatRows,
    rowHeight,
    virtTotalSize,
    rowStart,
    rowSize,
  } = args;
  if (!port) return null;
  const viewTop = port.scrollTop - (liveEdge === 'bottom' ? oppositeSpacerPx : 0);
  const viewBottom = viewTop + port.clientHeight;
  const settledViewTop = liveEdge === 'top' ? fillRubberPx : 0;
  const settledViewBottom = liveEdge === 'bottom'
    ? Math.max(viewBottom, virtTotalSize - fillRubberPx)
    : viewBottom;
  const effectiveViewTop = Math.max(viewTop, settledViewTop);
  const effectiveViewBottom = stickAtBottom
    ? Math.min(viewBottom, settledViewBottom)
    : viewBottom;
  const expandedStart = rowStart(expandedIdx);
  if (expandedStart == null) return null;
  const expandedHeaderSize = rowSize(expandedIdx);

  const leafCount = countExpandedGroupLeafRows(flatRows, expandedIdx, expandedPathId);
  const naturalPaintH = leafCount * Math.max(1, rowHeight);

  const followIdx = indexOfFollowingBodyGroupRow(flatRows, expandedIdx);
  const nextGroupStart = followIdx != null ? rowStart(followIdx) : null;

  return resolveExpandedGroupStickyChrome({
    stickAtBottom,
    stickInsetPx,
    viewTop,
    viewBottom,
    effectiveViewTop,
    effectiveViewBottom,
    expandedPathId,
    expandedStart,
    expandedHeaderSize,
    naturalPaintH,
    nextGroupStart,
  });
}

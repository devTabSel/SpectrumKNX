import { expect, test } from 'vitest';
import {
  countExpandedGroupLeafRows,
  indexOfFollowingBodyGroupRow,
  rowsOverlapVerticalBand,
  showExpandedGroupStickyClone,
  resolveExpandedGroupStickyChrome,
  stickyGroupKeepsTrailingRow,
} from './GroupTelegramViewport';
import type { FlatListRow } from '../utils/telegramGroupTree';

const top = (freeTop: number, freeBottom = 800) => (
  stickyGroupKeepsTrailingRow(false, 100, 200, 40, freeTop, freeBottom)
);

test('top stick holds while at least half a telegram row is in the free viewport', () => {
  expect(top(0)).toBe(true);
  expect(top(280)).toBe(true);
  expect(top(100)).toBe(true);
});

test('top stick releases once less than half a telegram row remains in the free viewport', () => {
  expect(top(281)).toBe(false);
  expect(top(300)).toBe(false);
  expect(top(400)).toBe(false);
});

test('indexOfFollowingBodyGroupRow skips expand-strip telegrams', () => {
  const rows = [
    { kind: 'group', path: ['a'] },
    { kind: 'telegram', path: ['a'] },
    { kind: 'telegram', path: ['a'] },
    { kind: 'group', path: ['b'] },
  ] as FlatListRow[];
  expect(indexOfFollowingBodyGroupRow(rows, 0)).toBe(3);
});

test('countExpandedGroupLeafRows counts consecutive same-path telegrams', () => {
  const rows = [
    { kind: 'group', path: ['a'] },
    { kind: 'telegram', path: ['a'] },
    { kind: 'telegram', path: ['a'] },
    { kind: 'group', path: ['b'] },
  ] as FlatListRow[];
  expect(countExpandedGroupLeafRows(rows, 0, JSON.stringify(['a']))).toBe(2);
});

const chrome = (
  viewTop: number,
  nextGroupStart: number | null,
  opts?: { expandedStart?: number; stickInsetPx?: number },
) => resolveExpandedGroupStickyChrome({
  stickAtBottom: false,
  stickInsetPx: opts?.stickInsetPx ?? 40,
  viewTop,
  viewBottom: viewTop + 600,
  effectiveViewTop: viewTop,
  effectiveViewBottom: viewTop + 600,
  expandedPathId: 'g1',
  expandedStart: opts?.expandedStart ?? 10,
  expandedHeaderSize: 32,
  naturalPaintH: 200,
  nextGroupStart,
});

test('hold sticky while following group has not reached expanded header line', () => {
  const c = chrome(0, 300);
  expect(c.pastStickEdge).toBe(true);
  expect(c.followingGroupTouches).toBe(false);
  expect(c.held).toBe(true);
  expect(c.collapsePath).toBeNull();
});

test('unstick when following group row meets expanded header stick line', () => {
  const collapsed = chrome(200, 250);
  expect(collapsed.followingGroupTouches).toBe(true);
  expect(collapsed.collapsePath).toBeNull();
  expect(collapsed.held).toBe(false);
});

test('reverse scroll: rehold when following group clears header line', () => {
  expect(chrome(200, 250).held).toBe(false);
  const reopen = chrome(100, 200);
  expect(reopen.followingGroupTouches).toBe(false);
  expect(reopen.held).toBe(true);
});

test('rowsOverlapVerticalBand detects screen overlap with sticky band', () => {
  expect(rowsOverlapVerticalBand(40, 72, 50, 90)).toBe(true);
  expect(rowsOverlapVerticalBand(40, 72, 80, 120)).toBe(false);
});

test('sticky clone hidden while in-flow row still occupies clone slot', () => {
  expect(showExpandedGroupStickyClone(true, true)).toBe(false);
  expect(showExpandedGroupStickyClone(true, false)).toBe(true);
  expect(showExpandedGroupStickyClone(false, false)).toBe(false);
});

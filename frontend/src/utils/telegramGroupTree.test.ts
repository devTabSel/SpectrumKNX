import { describe, expect, it } from 'vitest';
import { makeTelegram } from '../test/telegramFactory';
import type { SortConfig } from './sortConfig';
import {
  bandGroupFoldSiblings,
  bodyAllQfPath,
  bodyGroupBlankColumn,
  bodyGroupBlankColumns,
  bodyGroupCarriesWertsuppression,
  buildBandGroupDeltaByIdentity,
  buildGroupView,
  colWatchPath,
  isColWatchPath,
  isGroupableColId,
  isGroupableSortKey,
  lastSeenLeavesForGroup,
  lastSeenWindow,
  accordionCollapsedIds,
  listAllGroupFoldNodes,
  listBandGroupFoldNodes,
  listRootGroupPaths,
  groupFoldSiblings,
  newestTelegram,
  BODY_GROUP_EXPAND_LEAF_LIMIT,
  serializeGroupPath,
  sortConfigBelowGroupPrimary,
  telegramColumnGroupKey,
  telegramGroupIdentity,
  timeDirectionOf,
  toggleGroupDepth,
  focusSourcePath,
  focusTargetPath,
} from './telegramGroupTree';
import { foldOptsFromEvent, nextOpenMap } from './branchFold';

describe('isGroupableSortKey', () => {
  it('excludes timestamp and value_numeric', () => {
    expect(isGroupableSortKey('timestamp')).toBe(false);
    expect(isGroupableSortKey('value_numeric')).toBe(false);
    expect(isGroupableSortKey('source_address')).toBe(true);
    expect(isGroupableSortKey('target_address')).toBe(true);
  });
});

describe('isGroupableColId', () => {
  it('excludes time, delta, and value', () => {
    expect(isGroupableColId('time')).toBe(false);
    expect(isGroupableColId('delta')).toBe(false);
    expect(isGroupableColId('value')).toBe(false);
    expect(isGroupableColId('source')).toBe(true);
    expect(isGroupableColId('target')).toBe(true);
    expect(isGroupableColId('type')).toBe(true);
    expect(isGroupableColId('dpt')).toBe(true);
  });
});

describe('timeDirectionOf', () => {
  it('defaults to desc and reads the TIME level', () => {
    expect(timeDirectionOf([{ key: 'source_address', direction: 'asc' }])).toBe('desc');
    expect(timeDirectionOf([
      { key: 'source_address', direction: 'asc' },
      { key: 'timestamp', direction: 'asc' },
    ])).toBe('asc');
  });
});

describe('bodyGroupBlankColumn / bodyGroupBlankColumns', () => {
  it('never blanks under an Obergruppe mix path', () => {
    expect(bodyGroupBlankColumn(bodyAllQfPath('source_address'), 'source')).toBeNull();
    expect(bodyGroupBlankColumn(bodyAllQfPath('simplified_type'), 'type')).toBeNull();
    expect(bodyGroupCarriesWertsuppression(bodyAllQfPath('source_address'))).toBe(false);
    expect(bodyGroupBlankColumns(bodyAllQfPath('source_address'))).toEqual([]);
  });

  it('blanks the key column for Untergruppen under an Obergruppe', () => {
    expect(bodyGroupBlankColumn([...bodyAllQfPath('source_address'), '1.1.1'])).toBe('source');
    expect(bodyGroupBlankColumn([...bodyAllQfPath('target_address'), '2/2/2'])).toBe('target');
    expect(bodyGroupBlankColumn([...bodyAllQfPath('simplified_type'), 'Write'])).toBe('type');
  });

  it('header-carries all groupable columns under Untergruppe / sole root', () => {
    expect(bodyGroupBlankColumns([...bodyAllQfPath('source_address'), '1.1.1'])).toEqual([
      'source', 'target', 'type', 'dpt',
    ]);
    expect(bodyGroupBlankColumns(['1.1.1'])).toEqual([
      'source', 'target', 'type', 'dpt',
    ]);
    expect(bodyGroupCarriesWertsuppression(['1.1.1'])).toBe(true);
  });

  it('uses leadingKeyColId for sole root group paths (legacy key helper)', () => {
    expect(bodyGroupBlankColumn(['1.1.1'], 'source')).toBe('source');
    expect(bodyGroupBlankColumn(['1.1.1'])).toBeNull();
  });
});

describe('lastSeenWindow', () => {
  const telegrams = [
    makeTelegram({ timestamp: '2024-01-01T10:00:00.000Z', target_address: '1/1/1', raw_hex: '01' }),
    makeTelegram({ timestamp: '2024-01-01T10:00:03.000Z', target_address: '1/1/1', raw_hex: '02' }),
    makeTelegram({ timestamp: '2024-01-01T10:00:01.000Z', target_address: '1/1/1', raw_hex: '03' }),
    makeTelegram({ timestamp: '2024-01-01T10:00:04.000Z', target_address: '1/1/1', raw_hex: '04' }),
  ];

  it('keeps newest N regardless of display direction', () => {
    const desc = lastSeenWindow(telegrams, 2, 'desc');
    expect(desc.map(t => t.raw_hex)).toEqual(['04', '02']);
    const asc = lastSeenWindow(telegrams, 2, 'asc');
    expect(asc.map(t => t.raw_hex)).toEqual(['02', '04']);
  });

  it('newestTelegram picks absolute newest', () => {
    expect(newestTelegram(telegrams)?.raw_hex).toBe('04');
  });

  it('lastSeenLeavesForGroup omits newest so header + leaves = limit + 1', () => {
    const leaves = lastSeenLeavesForGroup(telegrams, 2, 'desc');
    expect(leaves.map(t => t.raw_hex)).toEqual(['02', '03']);
    expect(leaves.every(t => t.raw_hex !== '04')).toBe(true);
  });
});

describe('untergruppe leaves', () => {
  it('emits telegram leaves under each source Untergruppe', () => {
    const telegrams = [
      makeTelegram({
        timestamp: '2024-01-01T10:00:03.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'a3',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:02.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'a2',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:01.000Z',
        source_address: '1.1.2',
        target_address: '1/1/2',
        raw_hex: 'b1',
      }),
    ];
    const view = buildGroupView({
      telegrams,
      sortConfig: [{ key: 'source_address', direction: 'asc' }],
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const kinds = view.bodyRows.map(r => {
      if (r.kind === 'group') return `g:${r.path.join('/')}:c=${r.collapsed}`;
      return `t:${r.path.join('/')}:${r.telegram.raw_hex}`;
    });
    // Group row holds the first telegram (time desc → a3 / b1). Expand shows
    // n+1…n+9 as plain rows; a one-telegram group has no strip underneath.
    expect(kinds).toEqual([
      'g:@all-qf/source_address:c=false',
      't:@all-qf/source_address:a2',
      't:@all-qf/source_address:b1',
      'g:@all-qf/source_address/1.1.1:c=false',
      't:@all-qf/source_address/1.1.1:a2',
      'g:@all-qf/source_address/1.1.2:c=false',
    ]);
    const subLeaves = view.bodyRows.filter(r => r.kind === 'telegram' && r.path.length === 3);
    expect(subLeaves).toHaveLength(1);
  });

  it('collapsed Obergruppe hides mix telegrams but keeps Untergruppen', () => {
    const telegrams = [
      makeTelegram({
        timestamp: '2024-01-01T10:00:03.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'a3',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:01.000Z',
        source_address: '1.1.2',
        target_address: '1/1/2',
        raw_hex: 'b1',
      }),
    ];
    const allPath = ['@all-qf', 'source_address'];
    const view = buildGroupView({
      telegrams,
      sortConfig: [{ key: 'source_address', direction: 'asc' }],
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set([serializeGroupPath(allPath)]),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const ober = view.bodyRows.find(r => r.kind === 'group' && r.path.join('/') === allPath.join('/'));
    expect(ober?.kind === 'group' && ober.collapsed).toBe(true);
    expect(view.bodyRows.some(r => r.kind === 'telegram' && r.path.length === 2)).toBe(false);
    expect(view.bodyRows.filter(r => r.kind === 'group' && r.path.length === 3)).toHaveLength(2);
  });

  it('skips Obergruppe when only one source key exists', () => {
    const telegrams = [
      makeTelegram({
        timestamp: '2024-01-01T10:00:02.000Z',
        source_address: '1.1.9',
        target_address: '1/1/9',
        raw_hex: 'solo2',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:01.000Z',
        source_address: '1.1.9',
        target_address: '1/1/9',
        raw_hex: 'solo1',
      }),
    ];
    const view = buildGroupView({
      telegrams,
      sortConfig: [{ key: 'source_address', direction: 'asc' }],
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(view.bodyRows.some(r => r.kind === 'group' && r.path[0] === '@all-qf')).toBe(false);
    const root = view.bodyRows[0];
    expect(root?.kind).toBe('group');
    if (root?.kind === 'group') {
      expect(root.path).toEqual(['1.1.9']);
      expect(root.label).toBe('1.1.9');
    }
    // Sole key: header is the first telegram (time desc → solo2); the other sits below.
    const rootSummary = view.bodyRows.find(r => r.kind === 'group');
    expect(rootSummary?.kind === 'group' && rootSummary.summary?.raw_hex).toBe('solo2');
    const leaves = view.bodyRows.filter(r => r.kind === 'telegram');
    expect(leaves.map(r => (r.kind === 'telegram' ? r.telegram.raw_hex : ''))).toEqual(['solo1']);
  });
});

describe('mix shrink / expand', () => {
  it('no longer emits mix shrink/expand affordances on body rows', () => {
    const telegrams = [
      makeTelegram({
        timestamp: '2024-01-01T10:00:03.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'a3',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:02.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'a2',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:01.000Z',
        source_address: '1.1.2',
        target_address: '1/1/2',
        raw_hex: 'b1',
      }),
    ];
    const view = buildGroupView({
      telegrams,
      sortConfig: [{ key: 'source_address', direction: 'asc' }],
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(view.bodyRows.some(r => (
      (r.kind === 'telegram' && r.mixShrinkParentPath)
      || (r.kind === 'group' && r.mixExpandParentPath)
    ))).toBe(false);
  });
});

describe('context rows vs leafLimit', () => {
  it('merges only context covered by the selected leaves (± window)', () => {
    const primary = [
      makeTelegram({
        timestamp: '2024-01-01T10:00:05.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'p5',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:04.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'p4',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:03.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'p3',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:02.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'p2',
      }),
    ];
    const context = [
      makeTelegram({
        timestamp: '2024-01-01T10:00:03.500Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'c1',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:01.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        raw_hex: 'c0',
      }),
    ];
    const contextIdentities = new Set(context.map(telegramGroupIdentity));
    const view = buildGroupView({
      telegrams: [...primary, ...context],
      sortConfig: [{ key: 'source_address', direction: 'asc' }],
      groupDepth: 1,
      leafLimit: 2,
      expandMode: 'mixOnly',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
      contextIdentities,
      // 1s window: c1 (03.5) sits between leaves p4/p3; c0 (01.0) is outside.
      contextBeforeMs: 1000,
      contextAfterMs: 1000,
    });
    const header = view.bodyRows.find(r => r.kind === 'group');
    expect(header?.kind === 'group' && header.summary?.raw_hex).toBe('p5');
    // Body expand always caps at n+1…n+9 (leafLimit input ignored for body).
    const leaves = view.bodyRows.filter(r => r.kind === 'telegram');
    expect(leaves.map(r => (r.kind === 'telegram' ? r.telegram.raw_hex : ''))).toEqual([
      'p4', 'c1', 'p3', 'p2', 'c0',
    ]);
  });
});

describe('toggleGroupDepth', () => {
  it('sets or clears depth', () => {
    expect(toggleGroupDepth(0, 1)).toBe(1);
    expect(toggleGroupDepth(1, 1)).toBe(0);
    expect(toggleGroupDepth(1, 2)).toBe(2);
  });
});

describe('listRootGroupPaths', () => {
  it('returns one path per distinct root group value', () => {
    const telegrams = [
      makeTelegram({ source_address: '1.1.1', raw_hex: 'a' }),
      makeTelegram({ source_address: '1.1.2', raw_hex: 'b' }),
      makeTelegram({ source_address: '1.1.1', raw_hex: 'c' }),
    ];
    const paths = listRootGroupPaths(
      telegrams,
      [{ key: 'source_address', direction: 'asc' }],
      1,
    );
    expect(paths).toEqual([['1.1.1'], ['1.1.2']]);
  });
});

describe('listAllGroupFoldNodes + fold gestures', () => {
  const sortConfig: SortConfig = [
    { key: 'source_address', direction: 'asc' },
    { key: 'target_address', direction: 'asc' },
  ];
  const telegrams = [
    makeTelegram({ source_address: '1.1.1', target_address: '1/1/1', raw_hex: 'a' }),
    makeTelegram({ source_address: '1.1.1', target_address: '1/1/2', raw_hex: 'b' }),
    makeTelegram({ source_address: '1.1.2', target_address: '1/1/1', raw_hex: 'c' }),
  ];

  it('lists Obergruppe and nested Untergruppen with deep child ids', () => {
    const nodes = listAllGroupFoldNodes(telegrams, sortConfig, 2);
    const allPath = ['@all-qf', 'source_address'];
    const sourcePath = [...allPath, '1.1.1'];
    const all = nodes.find(n => n.path.length === 2 && n.path[0] === '@all-qf');
    expect(all).toBeTruthy();
    expect(all!.childIds).toEqual(
      expect.arrayContaining([
        serializeGroupPath(sourcePath),
        serializeGroupPath([...allPath, '1.1.2']),
      ]),
    );
    const source = nodes.find(n => n.path.join('|') === sourcePath.join('|'));
    expect(source).toBeTruthy();
    expect(source!.childIds).toEqual(
      expect.arrayContaining([
        serializeGroupPath([...sourcePath, '1/1/1']),
        serializeGroupPath([...sourcePath, '1/1/2']),
      ]),
    );
    expect(
      groupFoldSiblings(nodes, sourcePath).map(n => n.path[n.path.length - 1]).sort(),
    ).toEqual(['1.1.1', '1.1.2']);
  });

  it('plain open closes sibling Untergruppen under the Obergruppe', () => {
    const nodes = listAllGroupFoldNodes(telegrams, sortConfig, 1);
    const allPath = ['@all-qf', 'source_address'];
    const aPath = [...allPath, '1.1.1'];
    const bPath = [...allPath, '1.1.2'];
    const a = serializeGroupPath(aPath);
    const b = serializeGroupPath(bPath);
    const prev = { [a]: false, [b]: false };
    const opts = foldOptsFromEvent({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }, false)!;
    const siblings = groupFoldSiblings(nodes, aPath).map(n => ({ id: n.id, childIds: n.childIds }));
    const next = nextOpenMap(prev, { id: a, childIds: [] }, siblings, opts);
    expect(next[a]).toBe(true);
    expect(next[b]).toBe(false);
  });

  it('accordionCollapsedIds normalizes stale Source ids when forest is Target', () => {
    const byTarget: SortConfig = [{ key: 'target_address', direction: 'asc' }];
    const nodes = listAllGroupFoldNodes(telegrams, byTarget, 1);
    expect(nodes[0]?.path).toEqual(['@all-qf', 'target_address']);
    const staleSourceCollapsed = [
      serializeGroupPath(['@all-qf', 'source_address']),
      serializeGroupPath(['@all-qf', 'source_address', '1.1.1']),
    ];
    const next = accordionCollapsedIds(nodes, staleSourceCollapsed);
    const allIds = nodes.map(n => n.id);
    // First (Obergruppe) expanded; every other Target path collapsed.
    expect(next).toEqual(allIds.slice(1));
    expect(next).not.toContain(allIds[0]);
  });

  it('accordionCollapsedIds keeps a single intentional expanded Target group', () => {
    const byTarget: SortConfig = [{ key: 'target_address', direction: 'asc' }];
    const nodes = listAllGroupFoldNodes(telegrams, byTarget, 1);
    const keep = nodes[2]?.id ?? nodes[1]!.id;
    const collapsed = nodes.map(n => n.id).filter(id => id !== keep);
    expect(accordionCollapsedIds(nodes, collapsed)).toEqual(collapsed);
  });
});

describe('buildGroupView', () => {
  const sortConfig: SortConfig = [
    { key: 'source_address', direction: 'asc' },
    { key: 'target_address', direction: 'asc' },
  ];

  const telegrams = [
    makeTelegram({
      timestamp: '2024-01-01T10:00:01.000Z',
      source_address: '1.1.1',
      target_address: '1/1/1',
      raw_hex: 'a1',
    }),
    makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '1.1.1',
      target_address: '1/1/2',
      raw_hex: 'a2',
    }),
    makeTelegram({
      timestamp: '2024-01-01T10:00:03.000Z',
      source_address: '1.1.2',
      target_address: '1/1/1',
      raw_hex: 'b1',
    }),
  ];

  it('builds a body group tree when groupDepth is set (TIME skipped)', () => {
    const withTime: SortConfig = [
      { key: 'timestamp', direction: 'desc' },
      { key: 'source_address', direction: 'asc' },
    ];
    const view = buildGroupView({
      telegrams,
      bodyTelegrams: telegrams,
      sortConfig: withTime,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(view.useFlatBody).toBe(false);
    expect(view.bodyRows.some(r => r.kind === 'group')).toBe(true);
  });

  it('prepends an All sources umbrella and nests Untergruppen after newest-N', () => {
    const bySource: SortConfig = [{ key: 'source_address', direction: 'asc' }];
    const view = buildGroupView({
      telegrams,
      bodyTelegrams: telegrams,
      sortConfig: bySource,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    // Default TIME desc + expanded: Obergruppe first, mix below, then Untergruppen.
    const oberIdx = view.bodyRows.findIndex(
      r => r.kind === 'group' && r.path[0] === '@all-qf' && r.path.length === 2,
    );
    expect(oberIdx).toBe(0);
    const ober = view.bodyRows[oberIdx];
    expect(ober?.kind).toBe('group');
    if (ober?.kind === 'group') {
      expect(ober.label).toBe('All sources');
      expect(ober.depth).toBe(0);
    }
    const afterOber = view.bodyRows.slice(oberIdx + 1);
    expect(afterOber[0]?.kind).toBe('telegram');
    if (afterOber[0]?.kind === 'telegram') {
      expect(afterOber[0].path.length).toBe(2);
    }
    const firstSub = afterOber.find(r => r.kind === 'group');
    expect(firstSub?.kind).toBe('group');
    if (firstSub?.kind === 'group') {
      expect(firstSub.depth).toBe(1);
      expect(firstSub.path[0]).toBe('@all-qf');
      expect(firstSub.path.length).toBe(3);
    }
  });

  it('TIME desc + expanded Obergruppe puts mix telegrams below the Obergruppe', () => {
    const bySourceTimeDesc: SortConfig = [
      { key: 'source_address', direction: 'asc' },
      { key: 'timestamp', direction: 'desc' },
    ];
    const view = buildGroupView({
      telegrams,
      bodyTelegrams: telegrams,
      sortConfig: bySourceTimeDesc,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const oberIdx = view.bodyRows.findIndex(
      r => r.kind === 'group' && r.path[0] === '@all-qf' && r.path.length === 2,
    );
    expect(oberIdx).toBe(0);
    const after = view.bodyRows.slice(oberIdx + 1);
    expect(after[0]?.kind).toBe('telegram');
    if (after[0]?.kind === 'telegram') {
      expect(after[0].path.length).toBe(2);
    }
  });

  it('sortConfigBelowGroupPrimary falls back to TIME desc when nothing remains', () => {
    expect(sortConfigBelowGroupPrimary(
      [{ key: 'source_address', direction: 'asc' }],
      'source_address',
    )).toEqual([{ key: 'timestamp', direction: 'desc' }]);
  });

  it('body expand strip is capped at n+1…n+9', () => {
    expect(BODY_GROUP_EXPAND_LEAF_LIMIT).toBe(9);
    const many = Array.from({ length: 12 }, (_, i) => makeTelegram({
      timestamp: `2024-01-01T10:00:${String(12 - i).padStart(2, '0')}.000Z`,
      source_address: '1.1.9',
      target_address: '1/1/9',
      raw_hex: `x${i}`,
    }));
    const view = buildGroupView({
      telegrams: many,
      bodyTelegrams: many,
      sortConfig: [
        { key: 'source_address', direction: 'asc' },
        { key: 'timestamp', direction: 'desc' },
      ],
      groupDepth: 1,
      leafLimit: 99,
      expandMode: 'mixOnly',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const header = view.bodyRows.find(r => r.kind === 'group');
    expect(header?.kind === 'group' && header.summary?.raw_hex).toBe('x0');
    const leaves = view.bodyRows.filter(r => r.kind === 'telegram');
    expect(leaves).toHaveLength(9);
    expect(leaves.map(r => (r.kind === 'telegram' ? r.telegram.raw_hex : ''))).toEqual([
      'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9',
    ]);
  });

  it('Obergruppe mix interleaves both sources by levels below the group key', () => {
    expect(sortConfigBelowGroupPrimary(
      [{ key: 'source_address', direction: 'asc' }, { key: 'timestamp', direction: 'desc' }],
      'source_address',
    )).toEqual([{ key: 'timestamp', direction: 'desc' }]);

    const bySourceTimeDesc: SortConfig = [
      { key: 'source_address', direction: 'asc' },
      { key: 'timestamp', direction: 'desc' },
    ];
    const view = buildGroupView({
      telegrams,
      bodyTelegrams: telegrams,
      sortConfig: bySourceTimeDesc,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const ober = view.bodyRows.find(
      r => r.kind === 'group' && r.path[0] === '@all-qf' && r.path.length === 2,
    );
    // TIME desc across both sources: b1 (10:00:03) first — not source-blocked a2.
    expect(ober?.kind === 'group' && ober.summary?.raw_hex).toBe('b1');
    const mix = view.bodyRows.filter(
      r => r.kind === 'telegram' && r.path.length === 2,
    );
    expect(mix.map(r => (r.kind === 'telegram' ? r.telegram.raw_hex : ''))).toEqual(['a2', 'a1']);
    expect(ober?.kind === 'group' && ober.summary?.source_address).toBe('1.1.2');
    // Untergruppen still listed for both sources.
    const subSources = view.bodyRows
      .filter(r => r.kind === 'group' && r.path.length === 3)
      .map(r => (r.kind === 'group' ? r.path[2] : ''));
    expect(subSources).toEqual(['1.1.1', '1.1.2']);
  });

  it('puts the first telegram on the group row and the others below it', () => {
    const bySourceTimeAsc: SortConfig = [
      { key: 'source_address', direction: 'asc' },
      { key: 'timestamp', direction: 'asc' },
    ];
    const view = buildGroupView({
      telegrams,
      bodyTelegrams: telegrams,
      sortConfig: bySourceTimeAsc,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const ober = view.bodyRows[0];
    expect(ober?.kind).toBe('group');
    if (ober?.kind !== 'group') return;
    // Obergruppe covers every body telegram — summary is first by sort overall.
    expect(ober.summary?.raw_hex).toBe('a1');
    const mix = view.bodyRows.filter(r => r.kind === 'telegram' && r.path.length === 2);
    expect(mix.map(r => (r.kind === 'telegram' ? r.telegram.raw_hex : ''))).toEqual(['a2', 'b1']);
    const firstSub = view.bodyRows.find(r => r.kind === 'group' && r.path.length === 3);
    expect(firstSub?.kind).toBe('group');
    if (firstSub?.kind === 'group') {
      expect(firstSub.summary?.raw_hex).toBe('a1');
      const subLeaves = view.bodyRows.filter(
        r => r.kind === 'telegram' && serializeGroupPath(r.path) === serializeGroupPath(firstSub.path),
      );
      expect(subLeaves.map(r => (r.kind === 'telegram' ? r.telegram.raw_hex : ''))).toEqual(['a2']);
    }
  });

  it('body QF hides non-matching Untergruppen; Obergruppe summary is first QF match by sort', () => {
    const bySourceTimeAsc: SortConfig = [
      { key: 'source_address', direction: 'asc' },
      { key: 'timestamp', direction: 'asc' },
    ];
    // a1 earliest overall, but QF keeps only b1 + a later a-row — first QF match is a2.
    const bodyWithNoise = [
      ...telegrams,
      makeTelegram({
        timestamp: '2024-01-01T09:59:00.000Z',
        source_address: '1.1.9',
        target_address: '1/1/9',
        raw_hex: 'noise',
      }),
    ];
    const view = buildGroupView({
      telegrams: bodyWithNoise,
      bodyTelegrams: bodyWithNoise,
      sortConfig: bySourceTimeAsc,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
      bodyQfMatch: t => t.raw_hex === 'a2' || t.raw_hex === 'b1',
    });
    const ober = view.bodyRows.find(
      r => r.kind === 'group' && r.path[0] === '@all-qf' && r.path.length === 2,
    );
    expect(ober?.kind).toBe('group');
    if (ober?.kind !== 'group') return;
    expect(ober.summary?.raw_hex).toBe('a2');
    const subPaths = view.bodyRows
      .filter(r => r.kind === 'group' && r.path.length === 3)
      .map(r => (r.kind === 'group' ? r.path[2] : ''));
    expect(subPaths).toEqual(['1.1.1', '1.1.2']);
    expect(subPaths).not.toContain('1.1.9');
  });

  it('prepends an All types umbrella when grouping by type', () => {
    const byType: SortConfig = [{ key: 'simplified_type', direction: 'asc' }];
    const typed = [
      makeTelegram({
        timestamp: '2024-01-01T10:00:02.000Z',
        simplified_type: 'Write',
        raw_hex: 'w2',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:01.000Z',
        simplified_type: 'Read',
        raw_hex: 'r1',
      }),
      makeTelegram({
        timestamp: '2024-01-01T10:00:03.000Z',
        simplified_type: 'Write',
        raw_hex: 'w3',
      }),
    ];
    const view = buildGroupView({
      telegrams: typed,
      bodyTelegrams: typed,
      sortConfig: byType,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const ober = view.bodyRows.find(
      r => r.kind === 'group' && r.path[0] === '@all-qf' && r.path.length === 2,
    );
    expect(ober?.kind).toBe('group');
    if (ober?.kind === 'group') {
      expect(ober.label).toBe('All types');
      expect(ober.path).toEqual(['@all-qf', 'simplified_type']);
      expect(ober.keyColId).toBe('type');
    }
    const subs = view.bodyRows.filter(r => r.kind === 'group' && r.path.length === 3);
    expect(subs.map(r => (r.kind === 'group' ? r.label : '')).sort()).toEqual(['Read', 'Write']);
    expect(subs.every(r => r.kind === 'group' && r.path[0] === '@all-qf')).toBe(true);
  });

  it('includes mix telegrams without a last-seen label on a pinned band group', () => {
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [['1.1.1']],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(view.bandRows.some(r => r.kind === 'mixHeader')).toBe(false);
    expect(view.bandRows.some(r => r.kind === 'telegram' && r.role === 'mix')).toBe(true);
    expect(view.useFlatBody).toBe(false);
  });

  it('respects mixOnly expand mode on pinned band groups', () => {
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 2,
      leafLimit: 5,
      expandMode: 'mixOnly',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [['1.1.1']],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(view.bandRows.some(r => r.kind === 'mixHeader')).toBe(false);
    expect(view.bandRows.some(r => r.kind === 'telegram' && r.role === 'mix')).toBe(true);
    const nestedGroups = view.bandRows.filter(r => r.kind === 'group' && r.depth === 1);
    expect(nestedGroups).toHaveLength(0);
  });

  it('watchboard focus groups appear in band without body excision', () => {
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 0,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: true,
      focusSources: [],
      focusTargets: ['1/1/1'],
    });
    expect(view.bandRows.some(r => r.kind === 'group' && r.label === '1/1/1')).toBe(true);
    expect(view.useFlatBody).toBe(true);
    expect(view.excisedIds.size).toBe(0);
  });

  it('expanded Watchboard focus group includes telegram rows', () => {
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 0,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: true,
      focusSources: [],
      focusTargets: ['1/1/1'],
    });
    const teles = view.bandRows.filter(r => r.kind === 'telegram');
    expect(teles.length).toBeGreaterThan(0);
    expect(teles.every(r => r.kind === 'telegram' && r.telegram.target_address === '1/1/1')).toBe(true);
  });

  it('collapsed Watchboard focus group hides telegram rows', () => {
    const pathId = serializeGroupPath(focusTargetPath('1/1/1'));
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 0,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set([pathId]),
      bandCollapsed: new Set([pathId]),
      pins: [],
      watchboard: true,
      focusSources: [],
      focusTargets: ['1/1/1'],
    });
    expect(view.bandRows.some(r => r.kind === 'group')).toBe(true);
    expect(view.bandRows.some(r => r.kind === 'telegram')).toBe(false);
  });

  it('orders focus source groups before target groups', () => {
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 0,
      leafLimit: 2,
      expandMode: 'mixOnly',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [],
      watchboard: true,
      focusSources: ['1.1.2'],
      focusTargets: ['1/1/2'],
    });
    const groupLabels = view.bandRows.filter(r => r.kind === 'group').map(r => r.label);
    expect(groupLabels[0]).toBe('1.1.2');
    expect(groupLabels[1]).toBe('1/1/2');
  });

  it('pin path appears in band without body excision', () => {
    const pin = ['1.1.1'];
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'subgroupsOnly',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [pin],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(view.bandRows.some(r => r.kind === 'group' && serializeGroupPath(r.path) === serializeGroupPath(pin))).toBe(true);
    expect(view.useFlatBody).toBe(false);
    expect(view.bodyRows.some(r => r.kind === 'group')).toBe(true);
    expect(view.excisedIds.size).toBe(0);
  });

  it('collapsed band pin hides children', () => {
    const pathId = serializeGroupPath(['1.1.1']);
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set([pathId]),
      pins: [['1.1.1']],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(view.bandRows.some(r => r.kind === 'group' && r.collapsed)).toBe(true);
    expect(view.bandRows.some(r => r.kind === 'telegram' || r.kind === 'mixHeader')).toBe(false);
  });

  it('band collapse does not depend on bodyCollapsed', () => {
    const pinId = serializeGroupPath(['1.1.1']);
    const collapsedBand = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set([pinId]),
      pins: [['1.1.1']],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(collapsedBand.bandRows.some(r => r.kind === 'telegram')).toBe(false);

    const openBand = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set([pinId]),
      bandCollapsed: new Set(),
      pins: [['1.1.1']],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    expect(openBand.bandRows.some(r => r.kind === 'telegram')).toBe(true);
    expect(openBand.useFlatBody).toBe(false);
  });
});

describe('listBandGroupFoldNodes', () => {
  const sortConfig: SortConfig = [
    { key: 'source_address', direction: 'asc' },
    { key: 'target_address', direction: 'asc' },
  ];
  const telegrams = [
    makeTelegram({ source_address: '1.1.1', target_address: '1/1/1', raw_hex: 'a1' }),
    makeTelegram({ source_address: '1.1.2', target_address: '1/1/2', raw_hex: 'b1' }),
  ];

  it('treats all band roots as fold siblings', () => {
    const nodes = listBandGroupFoldNodes(
      telegrams, sortConfig, 0, [], true, ['1.1.1'], ['1/1/2'],
    );
    const roots = nodes.map(n => n.path);
    const siblings = bandGroupFoldSiblings(nodes, focusSourcePath('1.1.1'), roots);
    expect(siblings.map(n => n.path[1]).sort()).toEqual(['1.1.1', '1/1/2']);
  });

  it('plain open closes other band roots only', () => {
    const nodes = listBandGroupFoldNodes(
      telegrams, sortConfig, 0, [], true, ['1.1.1'], ['1/1/2'],
    );
    const a = serializeGroupPath(focusSourcePath('1.1.1'));
    const b = serializeGroupPath(focusTargetPath('1/1/2'));
    const roots = nodes.map(n => n.path);
    const siblings = bandGroupFoldSiblings(nodes, focusSourcePath('1.1.1'), roots)
      .map(n => ({ id: n.id, childIds: n.childIds }));
    const opts = foldOptsFromEvent({ altKey: false, ctrlKey: false, metaKey: false }, false)!;
    const next = nextOpenMap({ [a]: false, [b]: true }, { id: a, childIds: [] }, siblings, opts);
    expect(next[a]).toBe(true);
    expect(next[b]).toBe(false);
  });
});

describe('focus paths', () => {
  it('builds distinct watch paths', () => {
    expect(focusSourcePath('1.1.1')).toEqual(['@source', '1.1.1']);
    expect(focusTargetPath('1/1/1')).toEqual(['@target', '1/1/1']);
  });
});

describe('col watch band groups', () => {
  const sortConfig: SortConfig = [
    { key: 'source_address', direction: 'asc' },
    { key: 'target_address', direction: 'asc' },
  ];
  const telegrams = [
    makeTelegram({
      timestamp: '2024-01-01T10:00:01.000Z',
      source_address: '1.1.1',
      target_address: '1/1/1',
      raw_hex: 'a1',
    }),
    makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '1.1.1',
      target_address: '1/1/2',
      raw_hex: 'a2',
    }),
  ];

  it('builds @col paths and keys from telegram columns', () => {
    expect(colWatchPath('source', '1.1.1')).toEqual(['@col', 'source', '1.1.1']);
    expect(isColWatchPath(['@col', 'target', '1/1/1'])).toBe(true);
    expect(telegramColumnGroupKey(telegrams[0], 'source')).toBe('1.1.1');
    expect(telegramColumnGroupKey(telegrams[0], 'target')).toBe('1/1/1');
  });

  it('pins a cell-key group into the band with key-only chrome fields', () => {
    const path = colWatchPath('source', '1.1.1');
    const pathId = serializeGroupPath(path);
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set([pathId]),
      pins: [path],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const group = view.bandRows.find(r => r.kind === 'group' && r.rowKey === `g:${pathId}`);
    expect(group?.kind).toBe('group');
    if (group?.kind !== 'group') return;
    expect(group.label).toBe('1.1.1');
    expect(group.keyColId).toBe('source');
    expect(group.collapsed).toBe(true);
    expect(view.bandRows.some(r => r.kind === 'telegram')).toBe(false);
    expect(view.excisedIds.size).toBe(0);
  });

  it('lists @col pins as flat band fold roots', () => {
    const path = colWatchPath('target', '1/1/1');
    const nodes = listBandGroupFoldNodes(
      telegrams, sortConfig, 1, [path], false, [], [],
    );
    expect(nodes).toEqual([{ id: serializeGroupPath(path), path, childIds: [] }]);
  });

  it('leafMatch narrows telegram rows only — group header/summary stay full', () => {
    const path = colWatchPath('source', '1.1.1');
    const pathId = serializeGroupPath(path);
    const view = buildGroupView({
      telegrams,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [path],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
      // Keep only the later member as a leaf; the first-by-sort row stays on the group.
      leafMatch: t => t.target_address === '1/1/2',
    });
    const group = view.bandRows.find(r => r.kind === 'group' && r.rowKey === `g:${pathId}`);
    expect(group?.kind).toBe('group');
    if (group?.kind !== 'group') return;
    // Sort is source asc, target asc: 10:00:01 / 1/1/1 is first and stays the summary.
    expect(group.summary?.target_address).toBe('1/1/1');
    const leaves = view.bandRows.filter(r => r.kind === 'telegram');
    expect(leaves).toHaveLength(1);
    expect(leaves[0].kind === 'telegram' && leaves[0].telegram.target_address).toBe('1/1/2');
  });

  it('scopes band Δt to previous/next events inside the group', () => {
    const path = colWatchPath('source', '1.1.1');
    const pathId = serializeGroupPath(path);
    const t0 = makeTelegram({
      timestamp: '2024-01-01T10:00:00.000Z',
      source_address: '1.1.1',
      target_address: '1/1/1',
      raw_hex: 'b0',
    });
    const t1 = makeTelegram({
      timestamp: '2024-01-01T10:00:01.000Z',
      source_address: '1.1.1',
      target_address: '1/1/2',
      raw_hex: 'b1',
    });
    const t2 = makeTelegram({
      timestamp: '2024-01-01T10:00:03.000Z',
      source_address: '1.1.1',
      target_address: '1/1/3',
      raw_hex: 'b2',
    });
    const outsider = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '2.2.2',
      target_address: '9/9/9',
      raw_hex: 'xx',
    });
    const all = [t0, t1, outsider, t2];
    const view = buildGroupView({
      telegrams: all,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set(),
      pins: [path],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const deltas = buildBandGroupDeltaByIdentity(view.bandRows, 'desc', all, sortConfig, 1);
    const newest = deltas.get(telegramGroupIdentity(t2));
    const mid = deltas.get(telegramGroupIdentity(t1));
    const oldest = deltas.get(telegramGroupIdentity(t0));
    // Header is the first row by sort (t0). Sequence underneath is t1, t2.
    // Outsider is not in the group.
    expect(oldest?.deltaStr).toBeNull();
    expect(mid?.deltaStr).not.toBeUndefined();
    expect(newest?.deltaNextStr).toBeNull();
    expect(deltas.has(telegramGroupIdentity(outsider))).toBe(false);

    // Collapsed: no leaves; header still has Δt toward the next member in sort order.
    const collapsed = buildGroupView({
      telegrams: all,
      sortConfig,
      groupDepth: 1,
      leafLimit: 5,
      expandMode: 'mixAndSubgroups',
      bodyCollapsed: new Set(),
      bandCollapsed: new Set([pathId]),
      pins: [path],
      watchboard: false,
      focusSources: [],
      focusTargets: [],
    });
    const collapsedDeltas = buildBandGroupDeltaByIdentity(
      collapsed.bandRows, 'desc', all, sortConfig, 1,
    );
    expect(collapsed.bandRows.some(r => r.kind === 'telegram')).toBe(false);
    const collapsedHeader = collapsed.bandRows.find(r => r.kind === 'group');
    expect(collapsedHeader?.kind === 'group' && collapsedHeader.summary?.raw_hex).toBe('b0');
    expect(collapsedDeltas.has(telegramGroupIdentity(t0))).toBe(true);
  });
});

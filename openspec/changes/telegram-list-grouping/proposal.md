# Proposal

## Why

Telegram List users need to watch last-seen values for Focus membership (Source/Target) and structurally group residual bus traffic by multi-sort levels. Today the list is flat: Focus only narrows the body, and multi-sort has no collapsible group chrome or pin/watch partition.

## What Changes

- Add **sort-derived grouping** in the list body (`groupDepth` on leading groupable sort levels) with collapsible groups, “last seen” leaf windows, and expand modes.
- Add a **shared above-header band** for user-pinned groups and, when QI is open with Focus active (**Watchboard**), Focus-derived Source/Target groups; residual traffic stays under the header.
- Watchboard chrome: three-line QI (Focus power on line 3), ceiling status seam (“Focus works up to here”). No eye toggle to hide the flat body. No separate QI/band Quick Filter.
- Extend existing filter-status seam fades with an upward Watchboard color; reuse SP/QF/search orange fade path.
- Target-toggle remains Focus-Filter membership only (no auto sort/group).

## Capabilities

### New Capabilities

- (none)

### Modified Capabilities

- `telegram-list`: grouping, Watchboard partition, pins, last-seen windows, badge group toggle, seam ceiling.
- `monitor-views`: clarify target-toggle writes Focus membership only (no sort/group mutation).

## Impact

- Frontend: `TelegramTable`, `sortConfig`/`monitorViews`/`listColumnPrefs`, new `telegramGroupTree` util, `ResizablePane` seam helpers, `ColumnSettingsDialog`, `App`/`HistorySearch` wiring.
- Specs: `openspec/specs/telegram-list`, `openspec/specs/monitor-views`.

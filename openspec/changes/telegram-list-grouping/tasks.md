# Tasks

## 1. Tree engine

- [x] 1.1 Add `frontend/src/utils/telegramGroupTree.ts` with `isGroupableSortKey`, last-seen window, body tree flatten, shared-band rows, excision; verify unit tests in `telegramGroupTree.test.ts` pass
- [x] 1.2 Cover prefix depth (skip TIME), expand modes, pin∪Focus band order, residual excision; verify targeted vitest run is green

## 2. State and prefs

- [x] 2.1 Extend `ListViewState` / `ListColumnConfig` defaults and serialization in `monitorViews.ts` / `listColumnPrefs.ts`; verify existing monitorViews tests still pass
- [x] 2.2 Add leaf limit + expand mode controls to `ColumnSettingsDialog`; verify dialog still renders settings rows

## 3. TelegramTable integration

- [x] 3.1 Wire groupDepth badge toggle (sibling of sort-header, not nested), group rows/mix/leaves in virtualizer; badge from level 1 on groupable keys
- [x] 3.2 QI stack with metrics + Focus L3; shared band; Watchboard ceiling/eye; Focus power migrates when QI open
- [x] 3.3 Extend ResizablePane fade helpers for upward watchboard color; verify orange SP/QF path unchanged and upward helper exists
- [x] 3.4 Δt mutex with groupDepth, marks on telegram rows only; verify delta-sort clears groupDepth; nested-button crash fixed

## Workflow follow-up

- Archive the change after review when implementation is accepted.

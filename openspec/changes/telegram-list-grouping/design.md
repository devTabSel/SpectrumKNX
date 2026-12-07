# Design

## Context

See proposal.md — Why. Multi-sort and Focus-Filter already exist per list instance (`sortConfig`, `ListViewState`). Filter-status orange fades live in `ResizablePane` (`filterStatusRuleFadeStyle`, SP `seamTop`). The list body is a flat virtualized telegram row list in `TelegramTable`.

## Goals / Non-Goals

**Goals:**

- Pure tree/band builder (`telegramGroupTree`) with unit tests, then TelegramTable chrome + virtualizer integration.
- Watchboard as layout mode over existing Focus membership (no second membership model).
- Reuse seam fade helpers; add upward second-color ceiling for Watchboard.

**Non-Goals:**

- Auto sort/group from target-toggle; value/TIME grouping; markable group rows; user pin insertion order.

## Decisions

1. **`groupDepth` parallel to `SortConfig`** — single stage (0|1) on the leading groupable sort key (Source, Target, Type, DPT — same rules for each); Layers toggle permanently on the right of each groupable column’s header L2 (with subgroup-count badge) — only the leading groupable column is filled/active; others dimmed; click switches the group key or exits; QI Layers power can still enter/exit. Entering grouping sets that key as an implicit immutable primary (not badge-visualized) and keeps remaining explicit levels; switching the group column replaces that implicit key (no extra sort level); exit restores the remembered ungrouped sort. Layers must not open/close the above-header pin band. Body group rows use Expand/Shrink for telegram visibility (accordion: one open); nested groups are not hierarchically folded. TIME desc: telegrams below group, Expand/Shrink bottom. TIME asc: telegrams above, Expand/Shrink top. Obergruppe (`@all-qf`) when 2+ values exist: always first, sticky at top, no Wertsuppression on its mix. Expanded (Unter)gruppe sticks beside it only while its telegrams remain visible, then scrolls with sibling groups. Fill/opposite Gummiband spacers stay closed while grouping is on. All groupable columns (Source/Target/Type/DPT) participate in header-carried Wertsuppression for child telegrams under Untergruppen (not under Obergruppe mix).
2. **`isGroupableSortKey`** — exclude only `timestamp` and `value_numeric`; future keys group automatically.
3. **Shared band = pins only** — Focus stays in the column header and filters that list (no Focus-in-band / QI Focus migration). Band chrome is owned by QI open/close + pin membership; body grouping does not require excision of band members (open).
4. **View modes** — `groupDepth > 0` builds the body group tree (SP+QF source) and cyan seam; `groupDepth = 0` keeps a flat body.
5. **Band fold independence** — `bandCollapsed` owns plain/Ctrl/Alt/Shift gestures for the upper tree.
6. **Seams** — Focus orange floor rule stays on the column header with QF precedence unchanged. Cyan ceiling seam on the column header while `groupDepth > 0`.
7. **Ungrouped fast path** — when no pins, keep today’s flat `telegramRows` / `soleTimestampDirection` path.
8. **QF does not affect band groups** — band membership / last-seen windows use a QF-free source (Focus may still apply); QF only narrows the flat body residual.

## Open (keep alive)

- Multi-group membership vs. body excision: should band members stay in the flat list, and should Focus Filter (not QF) control whether group telegrams also appear below? Groups as AND/OR relative to QF∧FF — undecided; QF must not drive band membership (decision 8).
- **Later: band group composition via drag-and-drop** — not in this change. Today `@col` pins are flat roots. Desired: drag a Target group onto a Source → Target becomes a subgroup under that Source (AND). Drag another Target onto that subgroup → nest further. Drag Source onto Source → multi-source group (OR at same column level); same idea for Target→Target / other groupable cols. Needs a composable pin/path model, nested `matchesPath`, band flatten with children, and band-row DnD (column reorder DnD stays separate). Click gestures stay pin create (exclusive/collect ± expand); DnD owns compose.

## Risks / Trade-offs

- [Virtualizer heterogeneity] → Flat discriminated `FlatListRow[]`; estimate sizes by kind.
- [Live rebuild cost] → Band rebuilds from QF-free source; body from QF∧FF; throttle like QI when following live if needed.
- [Chrome height / seamTop] → Re-measure whenever QI lines, band, or eye visibility change.

## Migration Plan

Defaults: `groupDepth: 0`, empty pins, `mixAndSubgroups`. Expanded body groups show a fixed strip of telegrams n+1…n+9 (sort below the implicit group-key primary; group row = n) as plain list rows — no nested viewport. No data migration beyond pref defaults for new fields.

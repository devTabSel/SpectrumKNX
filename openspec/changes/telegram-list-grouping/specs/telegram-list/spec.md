# Spec Delta

## ADDED Requirements

### Requirement: Single-stage body grouping via header power

The telegram list body SHALL support a single grouping stage (`groupDepth` 0 or 1) by the leading groupable sort key. Each groupable column’s second header line SHALL permanently show a trailing grouping power toggle (with the active subgroup-count badge beside it, toward the label). While grouping is on, the column header SHALL show a telegram preview row between the second and third header lines that displays the first body telegram by the grouping sort (Obergruppe or sole-root summary). At most one column’s toggle SHALL be active (filled accent); inactive toggles stay dimmed grey. Activating a column’s toggle SHALL make that column the leading groupable sort key and turn grouping on; activating the already-active toggle SHALL turn grouping off. Entering group mode from a flat list SHALL remember the prior sort config and restore it when leaving group mode. Activating a column’s grouping power SHALL set that column’s sort key as an implicit immutable group-key primary (used for partitioning / direction) while keeping the remaining explicit sort levels as secondaries. The group-key primary SHALL NOT appear in sort-level badges; badge numbering SHALL count only the remaining explicit levels (so a sole remaining TIME level shows no badge). Switching the active group column SHALL replace that implicit group key and SHALL NOT add an extra sort level for the previous group key. While grouping is on, header sort clicks SHALL NOT replace or demote that primary group key (direction toggle on the primary remains allowed; other columns only change secondary levels). Live-follow SHALL NOT be snapshotted or restored by group mode (normal Telegram-Table mousedown auto-pause still applies). TIME / Δt / Value SHALL not show a grouping power. Focus-filter controls in SOURCE/TARGET SHALL be centered on the first header line of those columns. TIME and Value SHALL never be group breaks. While grouping is on the body SHALL render group rows and telegram rows. Group rows SHALL use Expand/Shrink (not a chevron) to show or hide that group’s telegrams only; nested group rows SHALL remain visible when a parent is collapsed (not hierarchical fold). At most one body group SHALL have its telegrams expanded at a time (accordion); entering group mode SHALL expand the first group. For every leading groupable key, when two or more distinct key values exist the first body group row SHALL be an umbrella over every SP+QF telegram (“All sources” / “All targets” / “All types” / “All DPTs” / …). When that Obergruppe is expanded, its newest-N telegram strip SHALL appear first, then per-key Untergruppen nested under it (not as siblings of the Obergruppe). When only one distinct key value exists, the body SHALL show that single group as the root (no Obergruppe). When off the body SHALL remain a flat sorted telegram list.

#### Scenario: Only one column grouping power is active

- **WHEN** the user turns on the Source header grouping power
- **THEN** `groupDepth` becomes 1, the body groups by Source, and only the Source toggle is active
- **WHEN** the user turns on the Target header grouping power
- **THEN** the body groups by Target, only the Target toggle is active, and Source is dimmed
- **WHEN** the user turns the active Target power off
- **THEN** the body returns to a flat sorted list

#### Scenario: Obergruppe for any groupable column

- **WHEN** the user turns on the Type header grouping power and two or more types are present
- **THEN** the first body group is an “All types” umbrella over every SP+QF telegram, with per-type Untergruppen nested under it
- **WHEN** the leading groupable key is DPT and two or more DPTs are present
- **THEN** the umbrella label is “All DPTs” and the key wash is on the DPT column

#### Scenario: No Obergruppe for a sole key value

- **WHEN** grouping by Source and every telegram shares one source address
- **THEN** the body root is that source group row (no “All sources” umbrella)
- **WHEN** grouping by Type and every telegram shares one type
- **THEN** the body root is that type group row (no “All types” umbrella)

#### Scenario: TIME is never a group break

- **WHEN** timestamp is an explicit sort level
- **THEN** that level does not count toward group depth

#### Scenario: Group chrome rules apply to every groupable column

- **WHEN** grouping is on for Source, Target, Type, or DPT
- **THEN** Expand/Shrink accordion (at most one group’s telegrams visible), Obergruppe only when two or more key values exist, sticky Obergruppe when present, sort remember/restore on enter/exit, and no first-telegram mix-shrink affordance SHALL apply the same way for that column

#### Scenario: Accordion survives switching the group column

- **WHEN** the user groups by Source then switches the grouping power to Target
- **THEN** at most one Target (Ober)gruppe has telegrams visible (stale Source collapsed ids do not leave every Target group expanded)

### Requirement: No Wertsuppression under an Obergruppe

Telegram rows directly under an Obergruppe mix strip (path is the `@all-qf` Obergruppe) SHALL NOT apply column Wertsuppression / repeat-blank, even when repeat-blank is enabled for those columns.

#### Scenario: Repeat-blank ignored under All types mix

- **WHEN** the body shows an “All types” Obergruppe with its mix telegrams expanded and Source repeat-blank is on
- **THEN** Source cells on those mix telegrams remain filled

### Requirement: Group header carries Wertsuppression for all groupable columns

While grouping is on, telegram rows under a non-Obergruppe body group (Untergruppe or sole root group) SHALL blank every groupable column (Source, Target, Type, DPT) for which repeat-blank is enabled, because the group header row already carries those cells. Neighbor-based repeat-blank for non-groupable columns (TIME, Δt, Value) continues among telegram rows.

#### Scenario: Source blanked under a Source Untergruppe

- **WHEN** grouping by Source with an Obergruppe, an Untergruppe is expanded, and Source repeat-blank is on
- **THEN** Source cells on that Untergruppe’s telegram rows are blanked while the group header keeps the Source key

#### Scenario: All groupable columns with repeat-blank blank under an Untergruppe

- **WHEN** an Untergruppe is expanded and Source and Target repeat-blank are on
- **THEN** Source and Target cells on that Untergruppe’s telegram rows are blanked

### Requirement: Sticky Obergruppe; expanded group sticky on the live-edge side

The Obergruppe row SHALL appear only in the column header (between L2 and L3), not in the telegram list body. When the Obergruppe is expanded and TIME is descending, its mix telegrams SHALL appear in the list body; when TIME is ascending, mix telegrams SHALL appear above in list order accordingly. Untergruppen SHALL follow the Obergruppe block. Expanding or shrinking an (Ober)gruppe SHALL insert or remove a fixed expand strip of plain telegram rows in the main list (not a nested scroll viewport): the group row is sort position n by the levels below the implicit group-key primary, and the strip shows telegrams n+1 through n+9 in that same order (fewer when the group has fewer members). The body group whose telegrams are currently shown SHALL scroll with the list until it would leave past the stick line under the Obergruppe (or the top edge when there is no Obergruppe); only then SHALL it stick there. That sticky hold SHALL last until the next body group row in list order meets the expanded group header’s stick line; only then SHALL an Untergruppe header unstick and scroll with sibling group rows. Scrolling the other way SHALL restore the sticky hold once that following group row no longer meets the header line. While body grouping is on, fill-axis and opposite Gummiband spacers SHALL stay closed (zero height) and rubber-band overscroll SHALL NOT run. Expanding a group SHALL keep that group header at its viewport position. A sole root group with no Obergruppe MAY stick at the bottom when TIME is ascending.

Telegram rows of an expanded (Ober)gruppe SHALL render below the group header when TIME is descending and above it when TIME is ascending. The Expand/Shrink control SHALL sit on the rail toward those telegrams (bottom for TIME desc, top for TIME asc) and SHALL keep that same rail slot whether the group is expanded or collapsed. Body group header rows SHALL use the same row shell and height as telegram log rows, with no horizontal row separator (neither solid nor transparent). While grouping is on, the Obergruppe (or sole-root group) SHALL render between column-header L2 and L3 as full group chrome whose icon rail occupies the header’s left rail slot for that band (the header SHALL NOT place its own rail icons there). Obergruppe column text SHALL use the column-header text colours (`--text-main`); the grouping-key cell SHALL NOT use a palette wash on the Obergruppe.

#### Scenario: Gummiband spacers closed while grouping

- **WHEN** body grouping is on
- **THEN** the fill and opposite rubber spacers have zero height and rubber-band overscroll does not run

#### Scenario: Gummiband spacers closed when leaving grouping

- **WHEN** the user turns body grouping off
- **THEN** the viewport settles on the live-edge telegram so reopened rubber spacers are not left in overscroll

#### Scenario: TIME asc places telegrams above the group

- **WHEN** TIME sort is ascending and a Source Untergruppe is expanded
- **THEN** that group’s telegram rows appear above its header and Expand/Shrink is on the top of the group rail

### Requirement: Sort-level badge is display-only

The sort-level badge SHALL show the 1-based sort level for a sorted column and SHALL NOT toggle grouping or otherwise change list state. It SHALL appear for every sorted column when multi-sort is active, and also for a sole primary sort when that primary key is not TIME. A sole TIME primary sort SHALL show no badge. While body grouping is on, the implicit group-key primary SHALL be omitted from badge numbering so remaining levels are renumbered from 1 (a sole remaining TIME level still shows no badge). Plain header clicks outside the badge SHALL keep existing sort add/replace behavior.

#### Scenario: Non-TIME primary shows badge

- **WHEN** the only explicit sort level is Source
- **THEN** the Source column shows sort-level badge `1`

#### Scenario: Sole TIME primary has no badge

- **WHEN** the only explicit sort level is TIME
- **THEN** the TIME column shows no sort-level badge

#### Scenario: Group-key primary is omitted from badges

- **WHEN** body grouping is on by Target and the remaining explicit sort is TIME
- **THEN** Target shows no sort-level badge and TIME shows no sort-level badge

### Requirement: Last-seen leaf window

Body Quick Filter SHALL apply to telegram rows and to non-Obergruppe group rows: Untergruppen (and sole root groups) with no Quick-Filter-matching telegram SHALL not appear. The Obergruppe row SHALL still be shown whenever two or more Quick-Filter-matching key buckets exist. Each body group header row SHALL fill every column — including the washed grouping-key column — from the first Quick-Filter-matching telegram of that subtree in the appropriate order; the grouping column SHALL use the group-key wash but SHALL NOT replace the telegram field with an “All …” label. For Untergruppen (and sole roots), that order is the full grouping sort. For the Obergruppe, summary and mix SHALL use only the sort levels below the implicit group-key primary (typically TIME), so telegrams from every Untergruppe interleave across keys. Under the header, the mix/leaf window SHALL be every other Quick-Filter-matching member of that subtree in that same order (excluding the header summary). Force-included context/mark rows that fail the Quick Filter pattern SHALL not define group summaries or keep non-matching Untergruppen visible.

#### Scenario: Newest N independent of TIME display direction

- **WHEN** a group has more than N telegrams and TIME sort is ascending
- **THEN** the window still contains the newest N by timestamp, shown oldest-to-newest within that window

### Requirement: Group expand modes

Column configuration SHALL provide `groupExpandMode` of `mixAndSubgroups`, `mixOnly`, or `subgroupsOnly`. Default expand mode SHALL show both an expand strip and subgroups when applicable. An expanded body group SHALL show telegrams n+1…n+9 (by sort levels below the implicit group-key primary) as ordinary list rows under the group header; there SHALL be no nested scroll viewport and no per-group resizable height. There SHALL be no per-group “last seen count” setting beyond that fixed nine-row strip.

#### Scenario: Default shows mix and subgroups

- **WHEN** expand mode is mixAndSubgroups and a group with subgroups is expanded
- **THEN** the user sees the n+1…n+9 expand strip and the subgroup rows

#### Scenario: Expand strip capped at nine

- **WHEN** an expanded body group has more than ten members by the below-primary sort
- **THEN** the group row shows member n and at most nine telegram rows (n+1…n+9) appear underneath

### Requirement: Shared above-header band

The list SHALL show a shared band above the column header for user-pinned groups. Band order SHALL follow column/group-key sort order. Body content SHALL exclude telegrams belonging to any pinned band group (excision) and remain a flat sorted list. Pins SHALL persist per list instance. The band tree SHALL keep its own collapse open-state for plain/Ctrl/Alt/Shift fold gestures.

#### Scenario: Pin partitions residual body

- **WHEN** the user pins a Target group
- **THEN** that group appears in the shared band and its telegrams do not appear in the flat body residual

#### Scenario: Group-mode cell click uses exclusive / collect gestures

- **WHEN** group mode is on and the user plain-clicks a groupable cell key
- **THEN** band pins become exactly that `@col` group (exclusive)
- **WHEN** the user Ctrl/Cmd-clicks another groupable cell key
- **THEN** that group is added to the existing band pins (collect)

#### Scenario: Fold gestures stay in the band tree

- **WHEN** the user Alt-opens a group in the shared band
- **THEN** only other band roots close

### Requirement: Quick Filter does not affect band groups

Band group membership and last-seen telegram windows in the shared band SHALL be computed without the body Quick Filter patterns. The body Quick Filter SHALL continue to filter the flat body residual only. Focus filter MAY still narrow the telegram source used for the band. There SHALL NOT be a separate Quick Filter for the shared band / QI.

#### Scenario: QF narrows body but not band

- **WHEN** a pinned `@col` group matches telegrams that the body Quick Filter would hide
- **THEN** those telegrams still appear under the open band group while the flat body residual respects the body Quick Filter

### Requirement: Focus filter stays in the column header

SOURCE/TARGET Focus power controls SHALL remain in the column header and SHALL filter the flat telegram list. Focus SHALL NOT migrate into the Quick Info bar and SHALL NOT place Focus-derived groups into the shared band.

#### Scenario: Focus narrows the body list

- **WHEN** Focus power is on for Target with membership addresses set
- **THEN** the body list shows only telegrams matching that Focus filter (together with other active list filters)

### Requirement: Delta-sort excludes grouping

Activating Δt exclusive sort SHALL clear or disable body grouping, and enabling grouping SHALL exit Δt exclusive sort.

#### Scenario: Entering delta-sort clears group depth

- **WHEN** group depth is greater than zero and the user activates Δt sort
- **THEN** group depth becomes zero for that list instance while Δt sort is active

## MODIFIED Requirements

### Requirement: Per-instance Focus-Filter and list filters

Each Telegram List instance SHALL own its Focus-Filter address lists and SOURCE/
TARGET Focus-filter power state, its quick-filter bar state and sort
configuration, and its grouping state (group depth, pins, body collapse paths,
band collapse paths) and
column grouping settings (leaf limit, expand mode). Focus pane pin lists (non-filter Focus membership) remain shared
across instances. When a list instance is the active target, target toggles SHALL
mutate that instance's Focus-Filter as defined by monitor-views and SHALL NOT
change that instance's sort levels or group depth.

#### Scenario: Focus-Filter is local to the list instance

- **WHEN** list instance A has GA 1/1/1 in its Focus-Filter and list instance B
  does not
- **THEN** activating A shows a list narrowed by that Focus-Filter (when power is
  on) and activating B does not apply A's Focus-Filter

#### Scenario: Target toggle updates the list target's Focus-Filter

- **WHEN** list instance A is the active target and the user toggles GA 1/2/3
  via a target control
- **THEN** 1/2/3 is present in or removed from A's Focus-Filter according to the
  gesture, and B's Focus-Filter is unchanged

#### Scenario: Target toggle does not change sort or grouping

- **WHEN** the active target is a list instance and the user toggles an address via the target control
- **THEN** that instance's sort configuration and group depth are unchanged by the toggle

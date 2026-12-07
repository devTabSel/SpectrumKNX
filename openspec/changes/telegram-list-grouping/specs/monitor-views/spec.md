# Spec Delta

## MODIFIED Requirements

### Requirement: Target write sinks by view type

When the active target is a Telegram List instance, target toggles SHALL write
into that instance's Focus-Filter (GA → target Focus-Filter; device/PA → source
Focus-Filter) and SHALL NOT mutate that instance's sort configuration or group
depth. When the active target is a Visualization instance, target toggles
SHALL write into that instance's plot selection. The separate Visualize
toggle SHALL continue to address only the fixed Visualization ear.

#### Scenario: List target receives Focus-Filter membership

- **WHEN** a list-type additional view is the active target and the user toggles
  a GA via the target control
- **THEN** that GA is added to or removed from that view's Focus-Filter targets
  and the fixed Visualization plot is unchanged by that toggle

#### Scenario: Visualization target receives plot membership

- **WHEN** a visualization-type additional view is the active target and the
  user toggles a GA via the target control
- **THEN** that GA is added to or removed from that view's plot selection

#### Scenario: Visualize toggle still uses fixed Visualization

- **WHEN** the user uses the Visualize toggle on a GA
- **THEN** membership is applied to the fixed Visualization plot, not to an
  additional visualization target (unless that action is separately defined)

#### Scenario: List target sort and grouping stay put

- **WHEN** a list-type additional view is the active target and the user toggles a PA or GA via the target control
- **THEN** that view's sort levels and group depth are not changed by the toggle

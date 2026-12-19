# Dates, instants and time zones

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

The [calendar guide](../../.claude/skills/dx/references/standard-library/time.md) describes Gregorian dates, timestamps with nanosecond precision and offset lookup from TZif files.
Calendar days and instants are distinct types.
The [log filter](../../app/log-filter.dx) compares instants across offsets and the [zone command](../../app/zone.dx) renders them with supplied zone rules.
Local date-times carry no offset.
[Zoned values](../../.claude/skills/dx/references/standard-library/time.md#local-and-zoned-date-times) keep the named zone and instant together and distinguish calendar days from elapsed durations.
A skipped or repeated time requires an explicit choice of earlier or later for successful conversion.
Zone data stays separate from code and the caller chooses the database release.
Run `tests/commands.sh calendar` for offline checks and [refresh the dataset](../../.claude/skills/dx/references/standard-library/time.md#refreshing-time-zone-data) independently.

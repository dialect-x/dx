# Dates, instants and time zones

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

The [calendar guide](../../.claude/skills/dx/references/standard-library/time.md) describes Gregorian dates, timestamps with nanosecond precision and offset lookup from TZif files.
Calendar days and instants are distinct types.
The [log filter](https://github.com/dialect-x/app/blob/main/app/log-filter.dx) compares instants across offsets and the [zone command](../../tests/fixtures/cli/zone.dx) renders them with supplied zone rules.
Local date-times carry no offset.
[Zoned values](../../.claude/skills/dx/references/standard-library/time.md#local-and-zoned-date-times) keep the named zone and instant together and distinguish calendar days from elapsed durations.
By default the library rejects skipped and repeated times.
Choose `Earlier` or `Later` to select candidates in chronological order.
Choose `Compatible` to move skipped readings forward by the clock change and select the first occurrence of repeated readings.
Zone data stays separate from code and the caller chooses the database release.
Run `bash tests/calendar.sh` for the [offline command checks](../../tests/calendar.sh) with Node blocked.
The [synthetic zone](../../tests/calendar-zone.dx) describes recurring Central European clock changes without requiring an installed time zone database.
The expected UTC values were checked against Temporal using `Europe/Zurich` for the 2026 transitions.
The checks include the first and last nanoseconds inside each skipped or repeated hour and the first ordinary time after it.
[Refresh the dataset](../../.claude/skills/dx/references/standard-library/time.md#refreshing-time-zone-data) independently.

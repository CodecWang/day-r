# Dates, times and time zones

## Photos

- Preserve the camera's local date and time. Interpret `DateTimeOriginal` with
  `OffsetTimeOriginal` when available. An offset is not a location. Without
  one, infer the instant using the worker's persistent deployment setting
  `LIBRARY_TIME_ZONE` (IANA name, default `Asia/Shanghai`), never the host zone.
  For a repeated hour use the earlier instant; for a skipped hour advance by
  the gap. Preserve the original camera reading in both cases.
- Without a usable shot time, use the first imported file's modification
  instant in the library zone. This may be staging time for an upload.
  Explain the fallback in details; never describe it as a recorded shot.
- Store instants in UTC and return ISO strings ending in `Z`. `timelineAt`
  is the shot or fallback instant. `timelineLocal` stores calendar fields,
  not an instant. An absent recorded offset distinguishes inference from an
  explicit offset. The library setting affects new imports, not past photos.
- Sort by local date and clock, then photo ID, before paging. Use the same
  calendar for groups, month offsets, inclusive date filters and album date
  suggestions. Suggestions exclude fallback dates. No global zone label
  applies to a collection of photos from different places.
- Show the recorded local time to seconds. Show the recorded UTC offset when
  different from the viewer's at that instant. Identify missing offsets as
  inferred. Show modification time in the viewer's zone.

## System events and calendar dates

- Database sessions use UTC. The web app uses the browser's system zone,
  independently of language. Import-time groups and their month rail use
  that zone. Changing sort order does not change capture-date filters.
- Album dates are calendar dates, never shifted. Without a start date use the
  creation day recorded in the library zone. Keep localized year, month,
  day and date-range labels at their original precision.
- Use `YYYY-MM-DD HH:mm:ss` (24-hour, padded) in photo and task details.
  Never omit the year from timestamps. No milliseconds.
- On task summaries and last successful scans show just now below 60 seconds,
  then elapsed whole minutes below one hour, hours below 24 hours and days
  below seven days. At seven days use `YYYY-MM-DD HH:mm`. Future values
  show full timestamps. Crossing midnight alone does not change the unit.
- Refresh relative labels while open. Reveal the exact timestamp and UTC
  offset on hover, focus or tap. Keep the never-scanned state distinct.

## Verification

Check midnight and year boundaries, different host and camera zones, fractional
offsets, daylight-saving gaps and overlaps, missing metadata, paged groups and
both languages at every relative-time threshold. A fresh schema is required;
no historical data conversion is part of this change.

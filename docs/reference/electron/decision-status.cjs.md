# electron/decision-status.cjs

Source: [`electron/decision-status.cjs`](../../../electron/decision-status.cjs)

Decision records that are no longer valid. A document in a folder marked `adr` ([folder-marks.cjs](folder-marks.cjs.md)) declares its status in its header: a `Status:` (or `Stato:`) line, also in the front matter, or a "Status" heading with the status below. `superseded` and `deprecated` (and their Italian forms), or "accepted … superseded by", make it outdated. Only the first 40 lines are read, code blocks excluded.

- `declaredStatus(text)`, `outdatedDecision(text)` → `{ state, status }` or `null`.
- `markOutdated(results, locate)`: the results of a search with the outdated decisions flagged (`outdated`) and moved to the end.

The assistant's and the agents' `search_knowledge` use it, for the project and for the shared ones, and so does the search of the Home, which shows a badge on those passages.

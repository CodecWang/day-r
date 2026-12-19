# Photo search

Click the center search button in navigation or press `/`. On the results page, `/` refocuses the input without clearing it. The shortcut does not interrupt typing, IME composition, dialogs or the viewer. An empty input shows the five most recent local terms, deduplicated without regard to case. Remove individual terms or clear all.

| Action | Result |
| --- | --- |
| Submit text | Search keywords by default. With [semantic search](semantic-search.md) enabled, Enter combines keywords and visual matches unless the term looks like a filename. |
| Keywords only | Match a substring of any filename, tag name, visible person's name or [offline place name](places.md#installation) across the library. Multiple file copies yield one photo. |
| Visual matches only | Send the literal description for image ranking, without interpreting it as a tag, name, date or place. Keep active filters. |
| Choose a tag suggestion | Open `/tags/:tagId`. Suggest up to three tags used by photos. |
| Choose a person suggestion | Open `/people/:personId`. Suggest up to three people, using avatars to distinguish identical names. |
| Choose an album | Open the album directly and return to the originating page on back navigation. Suggest up to three albums. Album titles are not photo search terms. |

`/search` stores [filter panel](filters.md) conditions in the URL: text in `q`, tag names in `tags` and selected people in repeated `personIds` parameters. The [map](places.md) uses a separate filter URL. Opening a suggestion leaves the committed search intact for Back. Refresh and back navigation restore the filters. A renamed or deleted tag must not silently expand the results to the whole library.

Clicking outside collapses search on other pages. On results it closes suggestions but preserves the draft. Clear filters without losing the term or exit to return to the originating page.

Typing only loads suggestions. Filename-like terms such as `IMG_1234.jpg`
or `DSC_0088` go straight to keyword search. The suggestion list offers
explicit alternatives instead of a mode switch. Choosing a collection
still opens it directly. Disabling [face recognition](people.md) removes
people from matching. Only keyword terms and selected collections are
added to recent searches.

## Hybrid results

`mode=hybrid` shows keyword matches first (newest local photo date first),
then visual matches in relevance order. The same filters apply to both.
All keyword matches are excluded from visual ranking before the 200-photo
visual cap. This includes matches on later pages. The keyword group is
uncapped and can include photos without embeddings. Empty groups are omitted.
With an unavailable text encoder, show the keyword group and an explicit
notice. `broader=true` relaxes only the visual threshold.

Existing links without a mode remain keyword-only, and `mode=semantic`
links remain visual-only. A visual-only request never silently switches
to keyword results.

## Semantic mode

Enter one description, such as `去年在合肥拍的狗狗照片` or `photos of dogs in Hefei last year`.
On hybrid submission `GET /api/v1/semantic/parse?q=…` uses local rules, not a language model, to separate:

- One calendar period: today, yesterday, this or last week (Monday–Sunday), month or year, a year, month or date such as `2025年5月`, `2025-05-01` or `May 1, 2025`. Relative periods use `LIBRARY_TIME_ZONE` at submission. Links store inclusive calendar dates, not moving windows.
- One place from active offline boundaries. A location with no matching GPS data yields no results; remove the place filter or check the installed boundaries. Explicit location phrases such as `在合肥拍的` can still be retained if boundaries are missing.
- Unambiguous names of visible people (any selected person), and one rating such as `四星以上`, `5-star` or `at most 3 stars`.

The input and `q` retain the remaining visual description, e.g. `狗狗`. If only conditions remain, as in `去年在合肥的照片`, the search uses metadata alone, without inference or a ranked result limit. Results show the resolved filters. Remove a condition using its × button, adjust dates, ratings or people in Filters, or submit a replacement place in the same field. Unrelated filters persist across submissions, viewer navigation and reload. Unrecognized text may remain in the visual description; no translated aliases are invented for local data.

# Photo search

Click the center search button in navigation or press `/`. On the results page, `/` refocuses the input without clearing it. The shortcut does not interrupt typing, IME composition, dialogs or the viewer. An empty input shows the five most recent local terms, deduplicated without regard to case. Remove individual terms or clear all.

| Action | Result |
| --- | --- |
| Submit text | Match a substring of any filename, tag name, visible person's name or [offline place name](places.md#installation) across the library. Multiple file copies yield one photo. |
| Choose a tag suggestion | Open `/tags/:tagId`. Suggest up to three tags used by photos. |
| Choose a person suggestion | Open `/people/:personId`. Suggest up to three people, using avatars to distinguish identical names. |
| Choose an album | Open the album directly and return to the originating page on back navigation. Suggest up to three albums. Album titles are not photo search terms. |

`/search` stores [filter panel](filters.md) conditions in the URL: text in `q`, tag names in `tags` and selected people in repeated `personIds` parameters. The [map](places.md) uses a separate filter URL. Opening a suggestion leaves the committed search intact for Back. Refresh and back navigation restore the filters. A renamed or deleted tag must not silently expand the results to the whole library.

Clicking outside collapses search on other pages. On results it closes suggestions but preserves the draft. Clear filters without losing the term or exit to return to the originating page.

Search reads existing data and never runs inference. Users supply names; disabling [face recognition](people.md) removes them from matching. Object, scene and pet semantic search are not implemented.

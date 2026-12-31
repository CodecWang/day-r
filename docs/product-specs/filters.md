# Photo filters

In photo details, select the location name to open the city map, or select
the capture time or camera to start a library-wide Search for the recorded
local day or model (including its make when available). Do not
substitute the file modification date when capture time is missing. Exit
Search returns to the originating gallery photo.

Open the filter panel from the toolbar. It narrows the library on Photos, the current album, tag or person on detail pages, and the current query on [Search](search.md). The list and timeline use the same conditions. Reset never removes the page's subject. For example, selecting Bob or Carol on Alice's page shows photos of Alice with either of them. Outside Search and the [map](places.md), filters are local and legacy `/photos?tags=...` parameters are ignored.

| Group | Matching rules |
| --- | --- |
| Attributes | Choose All (default), Favorited or Not favorited based only on your own favorites. Rating defaults to at least. Cycle through equal to and at most; unrated photos do not match a comparison. Select the current rating again to clear. Choose untagged or specific tags; multiple tags match any by default and can require all. |
| People | Match any selected person. A photo containing multiple matches appears once. See [People](people.md). |
| Camera | Select multiple makes and models. Model choices follow the selected makes. ISO, shutter speed and aperture accept inclusive bounds. Missing values do not match a bounded field. |
| Image | Select landscape, portrait or square in any combination. |
| Date | Use inclusive [local photo dates](time.md), even when sorting by import time. |
| Map | `region` matches administrative names (including province, city and district) using the active [boundary packages](places.md). Unresolved locations never match. Unlike keyword search, a matching file name is not sufficient. |

Different fields must all match. Multiple choices in one field match any unless noted above. The toolbar counts active groups, not individual choices. For example, at least four stars, a Travel tag and landscape orientation count as two groups. Resetting attributes leaves landscape selected.

In Favorites, the collection already requires your favorites, so the favorite status control is hidden and resets stay within Favorites. Search and map links use `favorite=true` or `favorite=false` and omit the parameter for All. On Search, remove the favorite status chip to clear just that condition.

Changing filters clears photo selection. Valid edits take effect immediately. An invalid range shows an error and preserves the last valid results. Reset a single group or all filters. Closing the panel does not reset it.

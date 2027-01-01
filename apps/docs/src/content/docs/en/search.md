---
title: Find people and scenes
description: Search by keyword, describe a scene or give a name to a group of faces.
---

Select the center search button in the bottom navigation or press `/` on a computer.

| What you remember                       | What to try                                                              |
| --------------------------------------- | ------------------------------------------------------------------------ |
| Part of a file name, like `IMG_1234`    | Type it and press Enter. No AI needed.                                   |
| A tag, named person or recognized place | Type the name and pick a suggestion.                                     |
| The album “Weekend by the sea”          | Open the album suggestion directly. Album titles aren’t photo keywords.  |
| A dog running on grass                  | Enable semantic search, enter a description and try visual matches only. |

<a id="filters"></a>

## Narrow the results with filters

Choose **Filter photos** at the top right, or press `F` in the gallery. Filters stay within the current album or search results.

For example, to find a travel photo for your desktop wallpaper:

1. Under **Organization → Tags**, choose Travel. You’ll need to [tag the photos](/en/browse/#what-can-other-members-see) first.
2. Open **Image → Orientation** and select **Landscape**. The list immediately shows only landscape photos tagged Travel.
3. To include portraits again, choose **Reset** next to **Image**. The tag stays selected. Closing the panel keeps your filters. Use **Reset all filters** to see all results again.

<img src="/guide/filters-en.webp" alt="Filter photos with Travel and Landscape selected, showing three matching photos" width="320" height="820" loading="lazy" />

You can also filter by rating, camera, date or place. Date filters use the date taken even when you sort by date added.

## Choose a local AI model

Library owners enable features per library in **Settings → AI models**. Libraries on the server share model files. Asking the server to download them from the app also requires system administrator privileges. You can enable an installed model directly.

- **Find people:** Choose **Face recognition**. Start with SFace (Standard, about 38.7 MB), or use SFace INT8 (Light, about 9.9 MB) to save bandwidth or disk space. Both also need the same YuNet detector. Switching models rebuilds the index in the background, taking extra time and space. The old index stays in use until the new one is ready.
- **Describe a scene:** Choose **Semantic understanding** for Chinese-CLIP RN50 (about 308 MB). Face recognition isn’t required.

These are file sizes, not memory requirements. Models run on the server’s CPU (Linux x64 or arm64). Analysis and searches don’t send photos, names, face features or queries to model providers. For a large library, enable one feature at a time and leave disk space for indexes.

## Search by description

1. As the library owner, go to **Settings → AI models → Semantic understanding**.
2. Choose **Download and enable**, or **Enable semantic search** if already installed. For an offline server, follow the steps below.
3. Check [Task center](/en/import/#tasks) for indexing progress. Visual matches are partial until the job finishes. Keyword search still works. If the server is busy, return to **Semantic understanding** to pause indexing and resume later.

Choose **Disable semantic search** or **Disable face recognition** to stop processing while keeping existing data. **Reset search index** deletes this library’s semantic index. **Clear face data** permanently removes face data, including names and manual assignments.

<a id="offline"></a>

## Install models offline

Open **Offline setup** for the feature and download the listed files on a connected computer. Get the actual weights, not Git LFS pointers. Relative to the application data folder:

- Face recognition: place the detector and selected recognizer in `models/`.
- Semantic search: place `image.onnx`, `text.onnx` and `vocab.txt` from the same release in `models/chinese-clip-rn50/`.

With default Compose mounts, `models/` is `DATA_DIR/appdata/models/` on the host, not in your photo folder. The Windows installer uses [Docker named volumes](/en/docker-config/#data). Make sure the API and worker can read the same files. Return to the app and choose **Verify offline files and enable**. If verification fails, check names, versions, sizes, mounts and permissions. Don’t rename files from other releases to make them fit. Once installed, recognition and search work without internet access.

## Name people

In **Settings → AI models → Face recognition**, select the standard or lightweight model and download or verify the files to enable it. Once processing finishes, open **Explore → People → View all**. Use a person’s menu to set their name. Dayℝ groups similar faces but doesn’t guess names.

Move misplaced faces to another person. Merge groups only if you’re certain they’re the same person: **merging can’t be undone**. Hiding a person keeps the original photos.

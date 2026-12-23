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

Narrow results by date or camera. If nothing matches, clear filters and check the current library.

## Search by description

1. As the library owner, go to **Settings → AI models → Semantic understanding**.
2. If you’re also a system administrator, download and enable Chinese-CLIP. For a server without internet access, follow the **Offline setup** file list and verify the local model.
3. Check **Task center** for indexing progress. Visual matches are partial until the job finishes. Keyword search still works.

Downloading models requires a connection. Photo analysis and searches run on your own server. Enable each feature per library.

<a id="offline"></a>

## Install models offline

Open **Offline setup** for the feature and download the listed files on a connected computer. Get the actual weights, not Git LFS pointers. Relative to the application data folder:

- Face recognition: place the detector and selected recognizer in `models/`.
- Semantic search: place `image.onnx`, `text.onnx` and `vocab.txt` from the same release in `models/chinese-clip-rn50/`.

Ensure the worker can read them and verify in the app. If verification fails, check mounts, versions, permissions and disk space.

## Name people

In **Settings → AI models → Face recognition**, select the standard or lightweight model and download or verify the files to enable it. Once processing finishes, open **Explore → People → View all**. Use a person’s menu to set their name. Dayℝ groups similar faces but doesn’t guess names.

Move misplaced faces to another person. Merge groups only if you’re certain they’re the same person: **merging can’t be undone**. Hiding a person keeps the original photos.

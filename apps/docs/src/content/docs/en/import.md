---
title: Add your first photos
description: Scan an existing folder without uploading it again, or upload from your phone.
---

If the originals are on your server, **scan them in place**. If they’re still on your phone, open your Dayℝ site in the phone’s browser and upload them.

## Scan a folder

Installation gives Dayℝ access to a drive. You still decide which folders belong in each library.

1. Sign in as an administrator. Check the **Current library** badge in **Settings → Libraries**. You can start with the main library.
2. Choose **Manage sources → Add source**. Try a single trip folder first. Select **Add this folder**. Skip this step if it’s already listed and enabled.
3. As the owner, return to **Libraries** and select **Start scan**. Follow indexing and preview generation in **Settings → Task center**.
4. Open **Photos**, pick an image and check its file name and storage location in the details panel.

<img src="/guide/library-en.webp" alt="Main Library marked as the current library, with Start scan and Manage sources at the bottom of its card" width="1280" height="426" loading="lazy" />

:::tip[Keep personal photos separate]
Don’t include a parent folder containing private photos in a shared library. [Learn about sources and libraries](/en/storage/).
:::

## Upload from a phone or computer

1. Switch to the destination library. Choose **Photos → Upload** and pick files, or drag photos into the desktop browser.
2. Check the destination and any name conflicts. Confirm the upload. Different files with the same name are renamed, not overwritten.
3. Wait for submission to finish. Watch the task center as previews appear.

Before confirmation, only names and the destination are sent to check conflicts in the folder and batch. Identical files with the same name reuse the original. Different files get a suffix such as `IMG_1234_a3f821bc.JPG`. Unsafe names and incorrect extensions may change. Existing originals aren’t renamed in bulk.

In one library, identical content under a different name or folder writes another original but reuses the photo record. A reused photo in task results doesn’t mean no file was written. Automatic renames are included in new or reused counts.

Uploads require an editor or owner and a writable source. If you only have read-only folders, [check upload permissions](/en/help/#upload) before trying again.

<a id="tasks"></a>

## Investigate failures in Task center

Open **Settings → Task center** and check the library name at the top. Expand the scan, upload, preview, metadata, face recognition or semantic indexing card. Open the matching entry by time under **Task history**. **Queued** means work hasn’t started. For **Partially failed**, check how many succeeded and failed before uploading anything again.

Progress measures work processed, not the success rate. Previews and AI tasks can continue after a scan or upload finishes. AI task counts cover one run. For overall library progress, see **Settings → AI models**.

Read the error and the first failed item, if shown. If you need help, copy the task ID and send the administrator the time and message. **Mark as read** only acknowledges the notification. It doesn’t retry the task or delete its history.

- **Stuck in the queue or failed to queue:** Ask the administrator to [check the worker and Redis](/en/operations/). Check whether the original task has started before resubmitting.
- **Many files disappeared during a scan:** Check mounts, source paths and read permissions. Only after confirming the originals are present should the owner scan manually. For failed uploads, check the [destination and free space](/en/help/#upload) and resend only missing files.
- **Preview or metadata problems:** Check that the original is intact and supported. The owner can open **Maintenance tools** and choose **Rebuild previews** or **Fill outdated metadata** as needed. **Deep verification** checks even photos with unchanged sizes and modification times and may take a while.
- **AI failures:** Check [model files](/en/search/#offline) and previews first. The owner can choose **Retry recognition failures** under **Maintenance tools**. For semantic indexing, choose **Retry indexing** in **Settings → AI models → Semantic understanding**.

Next, [browse by date](/en/browse/) or [create an album](/en/albums/).

-- Stop the API and worker and back up MySQL before upgrading.
-- Only run the ADD COLUMN statement if movedPath is not already present.
ALTER TABLE `FileDeletion` ADD COLUMN `movedPath` text;
ALTER TABLE `FileDeletion` ADD INDEX `FileDeletion_libraryId_status_photoId_idx`
  (`libraryId`, `status`, `photoId`);

UPDATE `FileDeletion` SET `status` = 'failed',
  `error` = 'Operation predates move-first trash; review the originals',
  `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `status` = 'pending';

-- Discard obsolete exclusions. Normal files become eligible for scanning again.
DROP TABLE `PhotoExclusion`;

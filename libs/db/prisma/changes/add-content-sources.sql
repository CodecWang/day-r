-- Apply once to an empty index. There is no backfill of legacy photoDirs.
-- Adding the foreign key in the same ALTER prevents unowned files.
CREATE TABLE `ContentSource` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `path` VARCHAR(255) NOT NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `revision` INTEGER NOT NULL DEFAULT 1,
  `lastScannedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `ContentSource_path_key` (`path`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `ContentSourceExclusion` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `sourceId` INTEGER NOT NULL,
  `relativePath` VARCHAR(255) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `ContentSourceExclusion_sourceId_relativePath_key` (`sourceId`, `relativePath`),
  CONSTRAINT `ContentSourceExclusion_sourceId_fkey` FOREIGN KEY (`sourceId`)
    REFERENCES `ContentSource` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

ALTER TABLE `PhotoFile`
  ADD COLUMN `sourceId` INTEGER NOT NULL,
  ADD COLUMN `relativePath` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  ADD INDEX `PhotoFile_sourceId_relativePath_idx` (`sourceId`, `relativePath`),
  ADD CONSTRAINT `PhotoFile_sourceId_fkey` FOREIGN KEY (`sourceId`)
    REFERENCES `ContentSource` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

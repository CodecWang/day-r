-- Existing pins have no known timestamp. Only new pins get the default.
ALTER TABLE `AlbumPin` ADD COLUMN `pinnedAt` datetime(3) NULL;
ALTER TABLE `AlbumPin` MODIFY COLUMN `pinnedAt` datetime(3) NULL DEFAULT CURRENT_TIMESTAMP(3);

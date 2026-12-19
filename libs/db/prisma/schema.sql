-- DayR: initialize an empty MySQL 8.4 database once. Not an upgrade script.
-- Keep schema.prisma in sync; CHECK constraints and collations live in SQL.

CREATE TABLE `User` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `name` varchar(64) NOT NULL,
  `systemAdmin` boolean NOT NULL DEFAULT false
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Library` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `name` varchar(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `LibraryMember` (
  `userId` int NOT NULL,
  `libraryId` int NOT NULL,
  `role` enum('OWNER','EDITOR','VIEWER') NOT NULL,
  PRIMARY KEY (`userId`,`libraryId`),
  CONSTRAINT `LibraryMember_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `LibraryMember_libraryId_fkey` FOREIGN KEY (`libraryId`) REFERENCES `Library` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `User` (`id`,`name`,`systemAdmin`) VALUES (1,'Administrator',true);
INSERT INTO `Library` (`id`,`name`) VALUES (1,'Default');
INSERT INTO `LibraryMember` (`userId`,`libraryId`,`role`) VALUES (1,1,'OWNER');

CREATE TABLE `Photo` (
  `trashedAt` datetime(3),
  `trashedById` int,
  KEY `Photo_libraryId_trashedAt_idx` (`libraryId`, `trashedAt`),
  `libraryId` int NOT NULL DEFAULT 1,
  `id` int NOT NULL AUTO_INCREMENT,
  `photoId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `hash` char(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `ratio` float NOT NULL,
  `fileSize` bigint unsigned DEFAULT NULL,
  `width` int unsigned DEFAULT NULL,
  `height` int unsigned DEFAULT NULL,
  `blurHash` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `timelineAt` datetime NOT NULL,
  `timelineLocal` datetime NOT NULL,
  `modifiedTime` datetime NOT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `previewVersion` int NOT NULL DEFAULT '0',
  `previewRequestedAt` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `photoId` (`photoId`),
  UNIQUE KEY `Photo_libraryId_hash_key` (`libraryId`,`hash`),
  KEY `Photo_timelineLocal_photoId_idx` (`timelineLocal`,`photoId`),
  KEY `Photo_previewRequestedAt_idx` (`previewRequestedAt`),
  KEY `Photo_previewVersion_id_idx` (`previewVersion`,`id`),
  CONSTRAINT `Photo_libraryId_fkey` FOREIGN KEY (`libraryId`) REFERENCES `Library` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `PhotoRating` (
  `userId` int NOT NULL,
  `photoId` char(8) NOT NULL,
  `rating` tinyint unsigned NOT NULL,
  PRIMARY KEY (`userId`,`photoId`),
  KEY `PhotoRating_userId_rating_idx` (`userId`,`rating`),
  CONSTRAINT `PhotoRating_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `PhotoRating_photoId_fkey` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `PhotoRating_rating_range` CHECK ((`rating` between 1 and 5))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Thumbnail` (
  `id` int NOT NULL AUTO_INCREMENT,
  `photoId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `filePath` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` char(2) COLLATE utf8mb4_unicode_ci NOT NULL,
  `size` int NOT NULL,
  `width` smallint NOT NULL,
  `height` smallint NOT NULL,
  `format` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `photoId` (`photoId`),
  CONSTRAINT `Thumbnail_ibfk_1` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Exif` (
  `id` int NOT NULL AUTO_INCREMENT,
  `photoId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `shotTime` datetime DEFAULT NULL,
  `shotOffsetMinutes` smallint DEFAULT NULL,
  `cameraMake` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `cameraModel` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `iso` smallint DEFAULT NULL,
  `exposureTime` double DEFAULT NULL,
  `fNumber` double DEFAULT NULL,
  `metadataVersion` int NOT NULL DEFAULT '0',
  `gpsLatitude` float DEFAULT NULL,
  `gpsLongitude` float DEFAULT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `photoId` (`photoId`),
  CONSTRAINT `Exif_ibfk_1` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `ContentSource` (
  `libraryId` int NOT NULL DEFAULT 1,
  CONSTRAINT `ContentSource_libraryId_fkey` FOREIGN KEY (`libraryId`) REFERENCES `Library` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  `id` int NOT NULL AUTO_INCREMENT,
  `path` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT '1',
  `revision` int NOT NULL DEFAULT '1',
  `lastScannedAt` datetime(3) DEFAULT NULL,
  `lastScannedRevision` int DEFAULT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ContentSource_path_key` (`path`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `FileDeletion` (
  `id` int NOT NULL AUTO_INCREMENT,
  `taskId` char(36) NOT NULL,
  `libraryId` int NOT NULL,
  `userId` int NOT NULL,
  `photoId` char(8) NOT NULL,
  `hash` char(32) NOT NULL,
  `sourceId` int NOT NULL,
  `revision` int NOT NULL,
  `fileId` int NOT NULL,
  `filePath` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  `movedPath` text,
  `relativePath` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  `indexedSize` bigint NOT NULL,
  `indexedMtimeNs` bigint NOT NULL,
  `purge` boolean NOT NULL,
  `status` varchar(12) NOT NULL DEFAULT 'pending',
  `error` text,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `FileDeletion_status_id_idx` (`status`, `id`),
  INDEX `FileDeletion_libraryId_status_photoId_idx` (`libraryId`, `status`, `photoId`),
  INDEX `FileDeletion_libraryId_taskId_idx` (`libraryId`, `taskId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `ContentSourceExclusion` (
  `id` int NOT NULL AUTO_INCREMENT,
  `sourceId` int NOT NULL,
  `relativePath` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `ContentSourceExclusion_sourceId_relativePath_key` (`sourceId`,`relativePath`),
  CONSTRAINT `ContentSourceExclusion_sourceId_fkey` FOREIGN KEY (`sourceId`) REFERENCES `ContentSource` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `PhotoFile` (
  `sourceId` int NOT NULL,
  `relativePath` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `id` int NOT NULL AUTO_INCREMENT,
  `photoId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `filePath` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fileName` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `indexedSize` bigint unsigned DEFAULT NULL,
  `indexedMtimeNs` bigint DEFAULT NULL,
  `missingSince` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `filePath` (`filePath`),
  KEY `PhotoFile_sourceId_relativePath_idx` (`sourceId`,`relativePath`),
  KEY `photoId` (`photoId`),
  CONSTRAINT `PhotoFile_ibfk_1` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `PhotoFile_sourceId_fkey` FOREIGN KEY (`sourceId`) REFERENCES `ContentSource` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Album` (
  `libraryId` int NOT NULL DEFAULT 1,
  CONSTRAINT `Album_libraryId_fkey` FOREIGN KEY (`libraryId`) REFERENCES `Library` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  `id` int NOT NULL AUTO_INCREMENT,
  `albumId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `coverId` char(8) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `featured` tinyint(1) NOT NULL DEFAULT '0',
  `startDate` date DEFAULT NULL,
  `endDate` date DEFAULT NULL,
  `createdDay` date NOT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `albumId` (`albumId`),
  UNIQUE KEY `Album_libraryId_title_key` (`libraryId`,`title`),
  KEY `coverId` (`coverId`),
  CONSTRAINT `Album_ibfk_1` FOREIGN KEY (`coverId`) REFERENCES `Photo` (`photoId`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `Album_date_range` CHECK (((`endDate` is null) or ((`startDate` is not null) and (`endDate` >= `startDate`))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `AlbumPin` (
  `userId` int NOT NULL,
  `albumId` char(8) NOT NULL,
  `pinnedAt` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`userId`,`albumId`),
  CONSTRAINT `AlbumPin_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `AlbumPin_albumId_fkey` FOREIGN KEY (`albumId`) REFERENCES `Album` (`albumId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `AlbumPhoto` (
  `albumId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `photoId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`albumId`,`photoId`),
  KEY `photoId` (`photoId`),
  CONSTRAINT `AlbumPhoto_ibfk_1` FOREIGN KEY (`albumId`) REFERENCES `Album` (`albumId`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `AlbumPhoto_ibfk_2` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Tag` (
  `libraryId` int NOT NULL DEFAULT 1,
  CONSTRAINT `Tag_libraryId_fkey` FOREIGN KEY (`libraryId`) REFERENCES `Library` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  `id` int NOT NULL AUTO_INCREMENT,
  `tagId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `normalizedName` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `tagId` (`tagId`),
  UNIQUE KEY `Tag_libraryId_normalizedName_key` (`libraryId`,`normalizedName`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `PhotoTag` (
  `photoId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tagId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`photoId`,`tagId`),
  KEY `PhotoTag_tagId_photoId` (`tagId`,`photoId`),
  CONSTRAINT `PhotoTag_photoId_fkey` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `PhotoTag_tagId_fkey` FOREIGN KEY (`tagId`) REFERENCES `Tag` (`tagId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `SemanticIndex` (
  `id` int NOT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT '0',
  `paused` tinyint(1) NOT NULL DEFAULT '0',
  `downloadBytes` int DEFAULT NULL,
  `error` varchar(16) DEFAULT NULL,
  `revision` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  CONSTRAINT `SemanticIndex_id_fkey` FOREIGN KEY (`id`) REFERENCES `Library` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `PhotoEmbedding` (
  `photoId` char(8) NOT NULL,
  `model` varchar(32) NOT NULL,
  `vector` blob,
  PRIMARY KEY (`photoId`),
  CONSTRAINT `PhotoEmbedding_photoId_fkey` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `FaceIndex` (
  CONSTRAINT `FaceIndex_id_fkey` FOREIGN KEY (`id`) REFERENCES `Library` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  `id` int NOT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT '0',
  `model` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'standard',
  `active` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `standard` tinyint(1) NOT NULL DEFAULT '0',
  `light` tinyint(1) NOT NULL DEFAULT '0',
  `download` tinyint(1) NOT NULL DEFAULT '0',
  `uninstall` tinyint(1) NOT NULL DEFAULT '0',
  `busy` tinyint(1) NOT NULL DEFAULT '0',
  `error` text COLLATE utf8mb4_unicode_ci,
  `revision` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Person` (
  `personId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `indexId` int NOT NULL DEFAULT '1',
  `name` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `normalizedName` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `hidden` tinyint(1) NOT NULL DEFAULT '0',
  `coverId` char(8) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mergedInto` char(8) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`personId`),
  KEY `Person_mergedInto_idx` (`mergedInto`),
  KEY `Person_hidden_normalizedName_idx` (`hidden`,`normalizedName`),
  KEY `Person_indexId_fkey` (`indexId`),
  CONSTRAINT `Person_indexId_fkey` FOREIGN KEY (`indexId`) REFERENCES `FaceIndex` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `Person_mergedInto_fkey` FOREIGN KEY (`mergedInto`) REFERENCES `Person` (`personId`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Face` (
  `faceId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `photoId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `personId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `x` double NOT NULL,
  `y` double NOT NULL,
  `width` double NOT NULL,
  `height` double NOT NULL,
  `quality` double NOT NULL,
  `landmarks` json NOT NULL,
  `manual` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`faceId`),
  KEY `Face_photoId_personId_idx` (`photoId`,`personId`),
  KEY `Face_personId_quality_idx` (`personId`,`quality`),
  CONSTRAINT `Face_personId_fkey` FOREIGN KEY (`personId`) REFERENCES `Person` (`personId`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `Face_photoId_fkey` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `FaceEmbedding` (
  `faceId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `model` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `vector` blob NOT NULL,
  PRIMARY KEY (`faceId`,`model`),
  KEY `FaceEmbedding_model_idx` (`model`),
  CONSTRAINT `FaceEmbedding_faceId_fkey` FOREIGN KEY (`faceId`) REFERENCES `Face` (`faceId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `FaceScan` (
  `photoId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `model` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `failed` tinyint(1) NOT NULL DEFAULT '0',
  `empty` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`photoId`,`model`),
  KEY `FaceScan_model_failed_empty_idx` (`model`,`failed`,`empty`),
  CONSTRAINT `FaceScan_photoId_fkey` FOREIGN KEY (`photoId`) REFERENCES `Photo` (`photoId`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `QueueTask` (
  `scanTrigger` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `autoScanKey` char(8) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `libraryId` int NOT NULL DEFAULT 1,
  CONSTRAINT `QueueTask_libraryId_fkey` FOREIGN KEY (`libraryId`) REFERENCES `Library` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  `id` int NOT NULL AUTO_INCREMENT,
  `taskId` char(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` char(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` char(12) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `total` int NOT NULL DEFAULT '0',
  `processed` int NOT NULL DEFAULT '0',
  `success` int NOT NULL DEFAULT '0',
  `failed` int NOT NULL DEFAULT '0',
  `skipped` int NOT NULL DEFAULT '0',
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `phase` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `unchanged` int NOT NULL DEFAULT '0',
  `duplicates` int NOT NULL DEFAULT '0',
  `updated` int NOT NULL DEFAULT '0',
  `removed` int NOT NULL DEFAULT '0',
  `errorCode` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `errorItem` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `taskId` (`taskId`),
  KEY `QueueTask_libraryId_autoScanKey_id_idx` (`libraryId`,`autoScanKey`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `AdminSetup` (
  `userId` int NOT NULL PRIMARY KEY,
  `digest` char(64) NOT NULL,
  `expiresAt` datetime(3) NOT NULL,
  CONSTRAINT `AdminSetup_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `AuthUser` (
  `id` varchar(191) NOT NULL PRIMARY KEY,
  `appUserId` int NOT NULL,
  `username` varchar(32) NOT NULL,
  `displayUsername` varchar(32) NOT NULL,
  `name` varchar(191) NOT NULL,
  `email` varchar(191) NOT NULL,
  `emailVerified` boolean NOT NULL DEFAULT false,
  `image` text,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  UNIQUE KEY `AuthUser_appUserId_key` (`appUserId`),
  UNIQUE KEY `AuthUser_username_key` (`username`),
  UNIQUE KEY `AuthUser_email_key` (`email`),
  CONSTRAINT `AuthUser_appUserId_fkey` FOREIGN KEY (`appUserId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Session` (
  `id` varchar(191) NOT NULL PRIMARY KEY,
  `token` varchar(191) NOT NULL,
  `expiresAt` datetime(3) NOT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  `ipAddress` varchar(191),
  `userAgent` text,
  `userId` varchar(191) NOT NULL,
  UNIQUE KEY `Session_token_key` (`token`),
  KEY `Session_userId_idx` (`userId`),
  CONSTRAINT `Session_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `AuthUser` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Account` (
  `id` varchar(191) NOT NULL PRIMARY KEY,
  `providerId` varchar(64) NOT NULL,
  `accountId` varchar(191) NOT NULL,
  `userId` varchar(191) NOT NULL,
  `password` text,
  `accessToken` text,
  `refreshToken` text,
  `idToken` text,
  `accessTokenExpiresAt` datetime(3),
  `refreshTokenExpiresAt` datetime(3),
  `scope` varchar(191),
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  KEY `Account_userId_idx` (`userId`),
  UNIQUE KEY `Account_providerId_accountId_key` (`providerId`,`accountId`),
  CONSTRAINT `Account_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `AuthUser` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `Verification` (
  `id` varchar(191) NOT NULL PRIMARY KEY,
  `identifier` varchar(191) NOT NULL,
  `value` text NOT NULL,
  `expiresAt` datetime(3) NOT NULL,
  `createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` datetime(3) NOT NULL,
  KEY `Verification_identifier_idx` (`identifier`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

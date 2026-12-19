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

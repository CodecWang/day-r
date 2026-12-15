ALTER TABLE Photo
  ADD COLUMN previewVersion INT NOT NULL DEFAULT 0,
  ADD COLUMN previewRequestedAt DATETIME(3) NULL,
  ADD INDEX Photo_previewRequestedAt_idx (previewRequestedAt),
  ADD INDEX Photo_previewVersion_id_idx (previewVersion, id);
ALTER TABLE PhotoFile
  ADD COLUMN indexedSize BIGINT UNSIGNED NULL,
  ADD COLUMN indexedMtimeNs BIGINT NULL,
  ADD COLUMN missingSince DATETIME(3) NULL;
ALTER TABLE QueueTask
  ADD COLUMN phase VARCHAR(32) NULL,
  ADD COLUMN unchanged INT NOT NULL DEFAULT 0,
  ADD COLUMN duplicates INT NOT NULL DEFAULT 0,
  ADD COLUMN updated INT NOT NULL DEFAULT 0,
  ADD COLUMN removed INT NOT NULL DEFAULT 0;

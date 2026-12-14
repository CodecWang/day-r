ALTER TABLE `Album`
  ADD COLUMN `featured` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN `startDate` DATE NULL,
  ADD COLUMN `endDate` DATE NULL,
  ADD UNIQUE INDEX `Album_title_key` (`title`),
  ADD CONSTRAINT `Album_date_range` CHECK (
    `endDate` IS NULL OR (`startDate` IS NOT NULL AND `endDate` >= `startDate`)
  );

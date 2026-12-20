BEGIN;
CREATE TYPE "CaptureTimeSource" AS ENUM ('exif', 'xmp', 'c2pa', 'digitized', 'gps', 'modified');
ALTER TABLE "Exif" ADD COLUMN "captureTimeSource" "CaptureTimeSource" NOT NULL DEFAULT 'modified';
UPDATE "Exif" SET "captureTimeSource" = 'exif' WHERE "shotTime" IS NOT NULL;
COMMIT;

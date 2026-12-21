BEGIN;

CREATE TABLE "MediaAsset" (
    "id" VARCHAR(64) PRIMARY KEY CHECK ("id" ~ '^[0-9a-f]{64}$'),
    "fileSize" BIGINT NOT NULL CHECK ("fileSize" >= 0),
    "width" INTEGER NOT NULL CHECK ("width" > 0),
    "height" INTEGER NOT NULL CHECK ("height" > 0),
    "blurHash" VARCHAR(32) NOT NULL,
    "metadataVersion" INTEGER NOT NULL,
    "previewVersion" INTEGER NOT NULL,
    "animationLimited" BOOLEAN NOT NULL,
    "shotTime" TIMESTAMPTZ(0),
    "shotLocal" TIMESTAMP(0),
    "shotOffsetMinutes" SMALLINT,
    "captureTimeSource" "CaptureTimeSource" NOT NULL,
    "cameraMake" VARCHAR(50),
    "cameraModel" VARCHAR(50),
    "iso" SMALLINT,
    "exposureTime" DOUBLE PRECISION,
    "fNumber" DOUBLE PRECISION,
    "gpsLatitude" REAL,
    "gpsLongitude" REAL
);

ALTER TABLE "Photo" ADD COLUMN "assetId" VARCHAR(64)
    REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Photo_assetId_idx" ON "Photo"("assetId");
CREATE INDEX "Thumbnail_filePath_idx" ON "Thumbnail"("filePath");

CREATE FUNCTION release_media_asset() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM "MediaAsset" WHERE id = OLD."assetId"
        AND NOT EXISTS (SELECT 1 FROM "Photo" WHERE "assetId" = OLD."assetId");
    RETURN NULL;
END;
$$;
CREATE TRIGGER release_media_asset AFTER DELETE OR UPDATE OF "assetId" ON "Photo"
    FOR EACH ROW WHEN (OLD."assetId" IS NOT NULL) EXECUTE FUNCTION release_media_asset();

COMMIT;

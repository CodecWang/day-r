-- DayR: initialize an empty PostgreSQL 17 database, never upgrade an existing library.
BEGIN;
SET LOCAL TIME ZONE 'UTC';
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "LibraryRole" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "systemAdmin" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminSetup" (
    "userId" INTEGER NOT NULL,
    "digest" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AdminSetup_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AuthUser" (
    "id" TEXT NOT NULL,
    "appUserId" INTEGER NOT NULL,
    "username" VARCHAR(32) NOT NULL,
    "displayUsername" VARCHAR(32) NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AuthUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "activeLibraryId" INTEGER,
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "providerId" VARCHAR(64) NOT NULL,
    "accountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "password" TEXT,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMPTZ(3),
    "refreshTokenExpiresAt" TIMESTAMPTZ(3),
    "scope" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorageSettings" (
    "id" INTEGER PRIMARY KEY CHECK ("id" = 1),
    "defaultRoot" TEXT
);

CREATE TABLE "RetainedLibrary" (
    "id" INTEGER PRIMARY KEY,
    "name" VARCHAR(64) NOT NULL,
    "path" TEXT NOT NULL UNIQUE
);

CREATE TABLE "Library" (
    "managedPath" TEXT UNIQUE,
    "id" SERIAL NOT NULL,
    "name" VARCHAR(64) NOT NULL,

    CONSTRAINT "Library_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LibraryMember" (
    "userId" INTEGER NOT NULL,
    "libraryId" INTEGER NOT NULL,
    "role" "LibraryRole" NOT NULL,

    CONSTRAINT "LibraryMember_pkey" PRIMARY KEY ("userId","libraryId")
);

-- CreateTable
CREATE TABLE "PhotoRating" (
    "userId" INTEGER NOT NULL,
    "photoId" VARCHAR(8) NOT NULL,
    "rating" SMALLINT NOT NULL,

    CONSTRAINT "PhotoRating_pkey" PRIMARY KEY ("userId","photoId")
);

-- CreateTable
CREATE TABLE "AlbumPin" (
    "userId" INTEGER NOT NULL,
    "albumId" VARCHAR(8) NOT NULL,
    "pinnedAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlbumPin_pkey" PRIMARY KEY ("userId","albumId")
);

-- CreateTable
CREATE TABLE "Album" (
    "libraryId" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "albumId" VARCHAR(8) NOT NULL,
    "title" VARCHAR(64) NOT NULL,
    "coverId" VARCHAR(8),
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "featuredAt" TIMESTAMPTZ(3),
    "startDate" DATE,
    "endDate" DATE,
    "createdDay" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Album_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlbumPhoto" (
    "albumId" VARCHAR(8) NOT NULL,
    "photoId" VARCHAR(8) NOT NULL,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlbumPhoto_pkey" PRIMARY KEY ("albumId","photoId")
);

-- CreateTable
CREATE TYPE "CaptureTimeSource" AS ENUM ('exif', 'xmp', 'c2pa', 'digitized', 'gps', 'modified');

CREATE TABLE "Exif" (
    "id" SERIAL NOT NULL,
    "photoId" VARCHAR(8) NOT NULL,
    "shotTime" TIMESTAMPTZ(0),
    "shotOffsetMinutes" SMALLINT,
    "captureTimeSource" "CaptureTimeSource" NOT NULL DEFAULT 'modified',
    "cameraMake" VARCHAR(50),
    "cameraModel" VARCHAR(50),
    "iso" SMALLINT,
    "exposureTime" DOUBLE PRECISION,
    "fNumber" DOUBLE PRECISION,
    "metadataVersion" INTEGER NOT NULL DEFAULT 0,
    "gpsLatitude" REAL,
    "gpsLongitude" REAL,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Exif_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Photo" (
    "trashedAt" TIMESTAMPTZ(3),
    "trashedById" INTEGER,
    "libraryId" INTEGER NOT NULL DEFAULT 1,
    "previewVersion" INTEGER NOT NULL DEFAULT 0,
    "previewRequestedAt" TIMESTAMPTZ(3),
    "id" SERIAL NOT NULL,
    "photoId" VARCHAR(8) NOT NULL,
    "hash" VARCHAR(32) NOT NULL,
    "ratio" REAL NOT NULL,
    "fileSize" BIGINT,
    "width" INTEGER,
    "height" INTEGER,
    "blurHash" VARCHAR(32) NOT NULL,
    "timelineAt" TIMESTAMPTZ(0) NOT NULL,
    "timelineLocal" TIMESTAMP(0) NOT NULL,
    "modifiedTime" TIMESTAMPTZ(0) NOT NULL,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Photo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SemanticIndex" (
    "id" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "downloadBytes" INTEGER,
    "error" VARCHAR(16),
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SemanticIndex_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhotoEmbedding" (
    "photoId" VARCHAR(8) NOT NULL,
    "model" VARCHAR(32) NOT NULL,
    "vector" halfvec(1024),

    CONSTRAINT "PhotoEmbedding_pkey" PRIMARY KEY ("photoId")
);

-- CreateTable
CREATE TABLE "FaceIndex" (
    "id" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "model" VARCHAR(16) NOT NULL DEFAULT 'standard',
    "active" VARCHAR(16),
    "standard" BOOLEAN NOT NULL DEFAULT false,
    "light" BOOLEAN NOT NULL DEFAULT false,
    "download" BOOLEAN NOT NULL DEFAULT false,
    "uninstall" BOOLEAN NOT NULL DEFAULT false,
    "busy" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FaceIndex_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Person" (
    "personId" VARCHAR(8) NOT NULL,
    "indexId" INTEGER NOT NULL DEFAULT 1,
    "name" VARCHAR(64),
    "normalizedName" VARCHAR(128),
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "coverId" VARCHAR(8),
    "mergedInto" VARCHAR(8),

    CONSTRAINT "Person_pkey" PRIMARY KEY ("personId")
);

-- CreateTable
CREATE TABLE "Face" (
    "faceId" VARCHAR(8) NOT NULL,
    "photoId" VARCHAR(8) NOT NULL,
    "personId" VARCHAR(8) NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "width" DOUBLE PRECISION NOT NULL,
    "height" DOUBLE PRECISION NOT NULL,
    "quality" DOUBLE PRECISION NOT NULL,
    "landmarks" JSONB NOT NULL,
    "manual" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Face_pkey" PRIMARY KEY ("faceId")
);

-- CreateTable
CREATE TABLE "FaceEmbedding" (
    "faceId" VARCHAR(8) NOT NULL,
    "model" VARCHAR(16) NOT NULL,
    "vector" BYTEA NOT NULL,

    CONSTRAINT "FaceEmbedding_pkey" PRIMARY KEY ("faceId","model")
);

-- CreateTable
CREATE TABLE "FaceScan" (
    "photoId" VARCHAR(8) NOT NULL,
    "model" VARCHAR(16) NOT NULL,
    "failed" BOOLEAN NOT NULL DEFAULT false,
    "empty" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "FaceScan_pkey" PRIMARY KEY ("photoId","model")
);

-- CreateTable
CREATE TABLE "Tag" (
    "libraryId" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "tagId" VARCHAR(8) NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "normalizedName" VARCHAR(128) NOT NULL,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhotoTag" (
    "photoId" VARCHAR(8) NOT NULL,
    "tagId" VARCHAR(8) NOT NULL,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoTag_pkey" PRIMARY KEY ("photoId","tagId")
);

-- CreateTable
CREATE TABLE "ContentSource" (
    "libraryId" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "path" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastScannedAt" TIMESTAMPTZ(3),
    "lastScannedRevision" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ContentSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentSourceExclusion" (
    "id" SERIAL NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "relativePath" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentSourceExclusion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhotoFile" (
    "indexedSize" BIGINT,
    "indexedMtimeNs" BIGINT,
    "missingSince" TIMESTAMPTZ(3),
    "sourceId" INTEGER NOT NULL,
    "relativePath" TEXT NOT NULL,
    "id" SERIAL NOT NULL,
    "photoId" VARCHAR(8) NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileName" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileDeletion" (
    "id" SERIAL NOT NULL,
    "taskId" UUID NOT NULL,
    "libraryId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "photoId" VARCHAR(8) NOT NULL,
    "hash" VARCHAR(32) NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "fileId" INTEGER NOT NULL,
    "filePath" TEXT NOT NULL,
    "movedPath" TEXT,
    "relativePath" TEXT NOT NULL,
    "indexedSize" BIGINT NOT NULL,
    "indexedMtimeNs" BIGINT NOT NULL,
    "purge" BOOLEAN NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'pending',
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FileDeletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueTask" (
    "scanTrigger" VARCHAR(24),
    "autoScanKey" VARCHAR(8),
    "libraryId" INTEGER NOT NULL DEFAULT 1,
    "errorCode" VARCHAR(32),
    "errorItem" VARCHAR(255),
    "phase" VARCHAR(32),
    "unchanged" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "removed" INTEGER NOT NULL DEFAULT 0,
    "id" SERIAL NOT NULL,
    "taskId" VARCHAR(8) NOT NULL,
    "type" VARCHAR(32) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'pending',
    "total" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "success" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QueueTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Thumbnail" (
    "id" SERIAL NOT NULL,
    "photoId" VARCHAR(8) NOT NULL,
    "filePath" TEXT NOT NULL,
    "type" VARCHAR(2) NOT NULL,
    "size" INTEGER NOT NULL,
    "width" SMALLINT NOT NULL,
    "height" SMALLINT NOT NULL,
    "format" VARCHAR(50) NOT NULL,
    "createdAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Thumbnail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuthUser_appUserId_key" ON "AuthUser"("appUserId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthUser_username_key" ON "AuthUser"("username");

-- CreateIndex
CREATE UNIQUE INDEX "AuthUser_email_key" ON "AuthUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Account_providerId_accountId_key" ON "Account"("providerId", "accountId");

-- CreateIndex
CREATE INDEX "Verification_identifier_idx" ON "Verification"("identifier");

-- CreateIndex
CREATE INDEX "PhotoRating_userId_rating_idx" ON "PhotoRating"("userId", "rating");

-- CreateIndex
CREATE UNIQUE INDEX "Album_albumId_key" ON "Album"("albumId");

-- CreateIndex
CREATE INDEX "Album_coverId_idx" ON "Album"("coverId");

-- CreateIndex
CREATE INDEX "AlbumPhoto_photoId_idx" ON "AlbumPhoto"("photoId");

-- CreateIndex
CREATE UNIQUE INDEX "Exif_photoId_key" ON "Exif"("photoId");

-- CreateIndex
CREATE UNIQUE INDEX "Photo_photoId_key" ON "Photo"("photoId");

-- CreateIndex
CREATE INDEX "Photo_libraryId_trashedAt_idx" ON "Photo"("libraryId", "trashedAt");

-- CreateIndex
CREATE INDEX "Photo_previewRequestedAt_idx" ON "Photo"("previewRequestedAt");

-- CreateIndex
CREATE INDEX "Photo_previewVersion_id_idx" ON "Photo"("previewVersion", "id");

-- CreateIndex
CREATE INDEX "Photo_libraryId_timelineLocal_photoId_idx" ON "Photo"("libraryId", "timelineLocal", "photoId");

-- CreateIndex
CREATE INDEX "Photo_libraryId_createdAt_photoId_idx" ON "Photo"("libraryId", "createdAt", "photoId");

-- CreateIndex
CREATE UNIQUE INDEX "Photo_libraryId_hash_key" ON "Photo"("libraryId", "hash");

-- CreateIndex
CREATE INDEX "Person_mergedInto_idx" ON "Person"("mergedInto");

-- CreateIndex
CREATE INDEX "Person_hidden_normalizedName_idx" ON "Person"("hidden", "normalizedName");

-- CreateIndex
CREATE INDEX "Face_photoId_personId_idx" ON "Face"("photoId", "personId");

-- CreateIndex
CREATE INDEX "Face_personId_quality_idx" ON "Face"("personId", "quality");

-- CreateIndex
CREATE INDEX "FaceEmbedding_model_idx" ON "FaceEmbedding"("model");

-- CreateIndex
CREATE INDEX "FaceScan_model_failed_empty_idx" ON "FaceScan"("model", "failed", "empty");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_tagId_key" ON "Tag"("tagId");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_libraryId_normalizedName_key" ON "Tag"("libraryId", "normalizedName");

-- CreateIndex
CREATE INDEX "PhotoTag_tagId_photoId_idx" ON "PhotoTag"("tagId", "photoId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentSource_path_key" ON "ContentSource"("path");

-- CreateIndex
CREATE UNIQUE INDEX "ContentSourceExclusion_sourceId_relativePath_key" ON "ContentSourceExclusion"("sourceId", "relativePath");

-- CreateIndex
CREATE UNIQUE INDEX "PhotoFile_filePath_key" ON "PhotoFile"("filePath");

-- CreateIndex
CREATE INDEX "PhotoFile_sourceId_relativePath_idx" ON "PhotoFile"("sourceId", "relativePath");

-- CreateIndex
CREATE INDEX "PhotoFile_photoId_idx" ON "PhotoFile"("photoId");

-- CreateIndex
CREATE INDEX "FileDeletion_status_id_idx" ON "FileDeletion"("status", "id");

-- CreateIndex
CREATE INDEX "FileDeletion_libraryId_status_photoId_idx" ON "FileDeletion"("libraryId", "status", "photoId");

-- CreateIndex
CREATE INDEX "FileDeletion_libraryId_taskId_idx" ON "FileDeletion"("libraryId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "QueueTask_taskId_key" ON "QueueTask"("taskId");

-- CreateIndex
CREATE INDEX "QueueTask_libraryId_autoScanKey_id_idx" ON "QueueTask"("libraryId", "autoScanKey", "id");

-- CreateIndex
CREATE INDEX "Thumbnail_photoId_idx" ON "Thumbnail"("photoId");

-- AddForeignKey
ALTER TABLE "AdminSetup" ADD CONSTRAINT "AdminSetup_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthUser" ADD CONSTRAINT "AuthUser_appUserId_fkey" FOREIGN KEY ("appUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryMember" ADD CONSTRAINT "LibraryMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryMember" ADD CONSTRAINT "LibraryMember_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "Library"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoRating" ADD CONSTRAINT "PhotoRating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoRating" ADD CONSTRAINT "PhotoRating_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlbumPin" ADD CONSTRAINT "AlbumPin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlbumPin" ADD CONSTRAINT "AlbumPin_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "Album"("albumId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Album" ADD CONSTRAINT "Album_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "Library"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Album" ADD CONSTRAINT "Album_coverId_fkey" FOREIGN KEY ("coverId") REFERENCES "Photo"("photoId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlbumPhoto" ADD CONSTRAINT "AlbumPhoto_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "Album"("albumId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlbumPhoto" ADD CONSTRAINT "AlbumPhoto_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exif" ADD CONSTRAINT "Exif_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Photo" ADD CONSTRAINT "Photo_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "Library"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SemanticIndex" ADD CONSTRAINT "SemanticIndex_id_fkey" FOREIGN KEY ("id") REFERENCES "Library"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoEmbedding" ADD CONSTRAINT "PhotoEmbedding_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceIndex" ADD CONSTRAINT "FaceIndex_id_fkey" FOREIGN KEY ("id") REFERENCES "Library"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_indexId_fkey" FOREIGN KEY ("indexId") REFERENCES "FaceIndex"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_mergedInto_fkey" FOREIGN KEY ("mergedInto") REFERENCES "Person"("personId") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Face" ADD CONSTRAINT "Face_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Face" ADD CONSTRAINT "Face_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("personId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceEmbedding" ADD CONSTRAINT "FaceEmbedding_faceId_fkey" FOREIGN KEY ("faceId") REFERENCES "Face"("faceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceScan" ADD CONSTRAINT "FaceScan_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tag" ADD CONSTRAINT "Tag_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "Library"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoTag" ADD CONSTRAINT "PhotoTag_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoTag" ADD CONSTRAINT "PhotoTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("tagId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentSource" ADD CONSTRAINT "ContentSource_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "Library"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentSourceExclusion" ADD CONSTRAINT "ContentSourceExclusion_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "ContentSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoFile" ADD CONSTRAINT "PhotoFile_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "ContentSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoFile" ADD CONSTRAINT "PhotoFile_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueTask" ADD CONSTRAINT "QueueTask_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "Library"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Thumbnail" ADD CONSTRAINT "Thumbnail_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma does not model these constraints. Keep the snapshot and tests together.
ALTER TABLE "PhotoRating" ADD CONSTRAINT "PhotoRating_rating_range" CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "Album" ADD CONSTRAINT "Album_date_range"
  CHECK ("endDate" IS NULL OR ("startDate" IS NOT NULL AND "endDate" >= "startDate"));
ALTER TABLE "Photo" ADD CONSTRAINT "Photo_dimensions" CHECK ("width" >= 0 AND "height" >= 0 AND "fileSize" >= 0);
ALTER TABLE "PhotoFile" ADD CONSTRAINT "PhotoFile_size" CHECK ("indexedSize" >= 0);
CREATE UNIQUE INDEX "Album_title_case_insensitive" ON "Album" ("libraryId", lower("title"));
CREATE INDEX "PhotoEmbedding_cosine_hnsw" ON "PhotoEmbedding"
  USING hnsw (vector halfvec_cosine_ops) WITH (m = 24, ef_construction = 96)
  WHERE vector IS NOT NULL;

CREATE TABLE "LibraryInvitation" (
    "id" TEXT PRIMARY KEY,
    "libraryId" INTEGER NOT NULL REFERENCES "Library"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "role" "LibraryRole" NOT NULL CHECK ("role" IN ('EDITOR', 'VIEWER')),
    "digest" VARCHAR(64) NOT NULL UNIQUE,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "LibraryInvitation_libraryId_expiresAt_idx" ON "LibraryInvitation"("libraryId", "expiresAt");

CREATE TABLE "AlbumShare" (
    "id" TEXT PRIMARY KEY,
    "albumId" VARCHAR(8) NOT NULL REFERENCES "Album"("albumId") ON DELETE CASCADE ON UPDATE CASCADE,
    "recipientId" INTEGER REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "digest" VARCHAR(64) UNIQUE,
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE ("albumId", "recipientId"),
    CHECK (("recipientId" IS NOT NULL AND "digest" IS NULL) OR
           ("recipientId" IS NULL AND "digest" IS NOT NULL AND "expiresAt" IS NOT NULL))
);
CREATE INDEX "AlbumShare_recipientId_idx" ON "AlbumShare"("recipientId");

CREATE TABLE "PhotoFavorite" (
    "userId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "photoId" VARCHAR(8) NOT NULL REFERENCES "Photo"("photoId") ON DELETE CASCADE ON UPDATE CASCADE,
    PRIMARY KEY ("userId", "photoId")
);
CREATE INDEX "PhotoFavorite_photoId_idx" ON "PhotoFavorite"("photoId");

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

CREATE FUNCTION track_album_feature() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.featured IS DISTINCT FROM OLD.featured THEN
        NEW."featuredAt" := CASE WHEN NEW.featured THEN clock_timestamp() END;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER track_album_feature BEFORE INSERT OR UPDATE OF featured ON "Album"
    FOR EACH ROW EXECUTE FUNCTION track_album_feature();

CREATE FUNCTION release_media_asset() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM "MediaAsset" WHERE id = OLD."assetId"
        AND NOT EXISTS (SELECT 1 FROM "Photo" WHERE "assetId" = OLD."assetId");
    RETURN NULL;
END;
$$;
CREATE TRIGGER release_media_asset AFTER DELETE OR UPDATE OF "assetId" ON "Photo"
    FOR EACH ROW WHEN (OLD."assetId" IS NOT NULL) EXECUTE FUNCTION release_media_asset();

INSERT INTO "User" ("name", "systemAdmin") VALUES ('Administrator', true);
INSERT INTO "Library" ("name") VALUES ('Default');
INSERT INTO "LibraryMember" ("userId", "libraryId", "role") VALUES (1, 1, 'OWNER');
COMMIT;

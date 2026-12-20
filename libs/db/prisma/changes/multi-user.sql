BEGIN;

CREATE TABLE "StorageSettings" (
    "id" INTEGER PRIMARY KEY CHECK ("id" = 1),
    "defaultRoot" TEXT
);

CREATE TABLE "RetainedLibrary" (
    "id" INTEGER PRIMARY KEY,
    "name" VARCHAR(64) NOT NULL,
    "path" TEXT NOT NULL UNIQUE
);

ALTER TABLE "Library" ADD COLUMN "managedPath" TEXT UNIQUE;

ALTER TABLE "Session" ADD COLUMN "activeLibraryId" INTEGER;
UPDATE "Session" SET "activeLibraryId" = 1;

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

COMMIT;

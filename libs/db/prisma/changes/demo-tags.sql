BEGIN;
ALTER TABLE "Tag" ADD COLUMN "demoOwnerId" INTEGER REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
DROP INDEX "Tag_libraryId_normalizedName_key";
CREATE UNIQUE INDEX "Tag_libraryId_demoOwnerId_normalizedName_key" ON "Tag"("libraryId", "demoOwnerId", "normalizedName") NULLS NOT DISTINCT;
COMMIT;

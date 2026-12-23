BEGIN;
ALTER TABLE "Album" ADD COLUMN "demoOwnerId" INTEGER REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
DROP INDEX "Album_title_case_insensitive";
CREATE UNIQUE INDEX "Album_title_case_insensitive" ON "Album" ("libraryId", "demoOwnerId", lower("title")) NULLS NOT DISTINCT;
COMMIT;

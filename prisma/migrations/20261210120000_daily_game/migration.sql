-- The daily game: a piece can belong to a game day and the photo of that day.
ALTER TABLE "Document" ADD COLUMN "photoId" TEXT;
ALTER TABLE "Document" ADD COLUMN "gameDay" TEXT;
CREATE UNIQUE INDEX "Document_ownerId_gameDay_key" ON "Document"("ownerId", "gameDay");

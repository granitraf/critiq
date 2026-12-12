-- The timed challenge: one row per piece written against the clock.
CREATE TABLE "Challenge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "photoId" TEXT NOT NULL,
    "gameDay" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "startedAt" DATETIME,
    "deadlineAt" DATETIME,
    "clientStartedAt" DATETIME,
    "completedAt" DATETIME,
    "endedBy" TEXT,
    "usedMs" INTEGER,
    "late" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT,
    "text" TEXT,
    "words" INTEGER,
    "metrics" TEXT,
    "breakdown" TEXT,
    "score" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Challenge_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Challenge_documentId_key" ON "Challenge"("documentId");
CREATE INDEX "Challenge_photoId_completedAt_idx" ON "Challenge"("photoId", "completedAt");
CREATE INDEX "Challenge_gameDay_score_idx" ON "Challenge"("gameDay", "score");
CREATE INDEX "Challenge_ownerId_completedAt_idx" ON "Challenge"("ownerId", "completedAt");

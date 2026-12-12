-- Each document remembers which typeface it is shown in.
ALTER TABLE "Document" ADD COLUMN "font" TEXT NOT NULL DEFAULT 'source';

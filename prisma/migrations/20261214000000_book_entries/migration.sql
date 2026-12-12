-- What a writer has decided about each piece for their printed book:
-- whether it goes in, and its text tidied for print. Pieces are not changed.
CREATE TABLE "BookEntry" (
    "documentId" TEXT NOT NULL,
    "included" BOOLEAN,
    "polished" TEXT,
    "polishedFrom" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookEntry_pkey" PRIMARY KEY ("documentId")
);

ALTER TABLE "BookEntry" ADD CONSTRAINT "BookEntry_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Closed to Supabase's own web API, like every other table.
ALTER TABLE "BookEntry" ENABLE ROW LEVEL SECURITY;

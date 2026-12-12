-- One row per writer for their book as a whole: for now, the cover chosen.
CREATE TABLE "Book" (
    "writerId" TEXT NOT NULL,
    "cover" TEXT NOT NULL DEFAULT 'photo',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Book_pkey" PRIMARY KEY ("writerId")
);

ALTER TABLE "Book" ADD CONSTRAINT "Book_writerId_fkey" FOREIGN KEY ("writerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Closed to Supabase's own web API, like every other table.
ALTER TABLE "Book" ENABLE ROW LEVEL SECURITY;

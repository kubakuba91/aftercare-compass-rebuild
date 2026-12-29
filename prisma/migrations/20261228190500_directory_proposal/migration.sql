-- CreateTable
CREATE TABLE "DirectoryProposal" (
    "orgId" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "website" TEXT,
    "logo" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DirectoryProposal_pkey" PRIMARY KEY ("orgId")
);

-- AddForeignKey
ALTER TABLE "DirectoryProposal" ADD CONSTRAINT "DirectoryProposal_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DirectoryProposal" ENABLE ROW LEVEL SECURITY;

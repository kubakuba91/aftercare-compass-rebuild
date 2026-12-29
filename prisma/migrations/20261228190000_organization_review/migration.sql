-- CreateTable
CREATE TABLE "OrganizationDirectory" (
    "orgId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "logo" TEXT,
    "website" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationDirectory_pkey" PRIMARY KEY ("orgId")
);

-- CreateTable
CREATE TABLE "AssociationReview" (
    "fingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "reviewer" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssociationReview_pkey" PRIMARY KEY ("fingerprint")
);

-- CreateTable
CREATE TABLE "OrganizationAccessRequest" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "clerkId" TEXT,
    "tokenHash" TEXT,
    "scope" TEXT NOT NULL,
    "profileIds" TEXT[],
    "status" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationAccessRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationDirectory_slug_key" ON "OrganizationDirectory"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationAccessRequest_tokenHash_key" ON "OrganizationAccessRequest"("tokenHash");

-- CreateIndex
CREATE INDEX "OrganizationAccessRequest_orgId_status_idx" ON "OrganizationAccessRequest"("orgId", "status");

-- AddForeignKey
ALTER TABLE "OrganizationDirectory" ADD CONSTRAINT "OrganizationDirectory_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationAccessRequest" ADD CONSTRAINT "OrganizationAccessRequest_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "one_active_org_request" ON "OrganizationAccessRequest" ("orgId","email") WHERE "status" IN ('pending','invited');
ALTER TABLE "OrganizationDirectory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrganizationAccessRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AssociationReview" ENABLE ROW LEVEL SECURITY;

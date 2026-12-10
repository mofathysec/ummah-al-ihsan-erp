ALTER TABLE "Pledge" ADD COLUMN "projectId" TEXT,
  ADD CONSTRAINT "Pledge_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Pledge_projectId_idx" ON "Pledge"("projectId");

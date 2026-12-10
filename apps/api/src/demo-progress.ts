import { db } from "./db.js";
import { storyId } from "./demo-story-data.js";
import { wellStages } from "./modules/projects/progress.js";

export async function seedProgressDemo() {
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(20261209, 7)`;
    const key = "project-progress-v1";
    if (await tx.demoDataset.findUnique({ where: { key } })) return;
    const well = await tx.project.findUniqueOrThrow({ where: { id: storyId("project-well") } });
    await tx.project.updateMany({ where: { id: well.id, code: null }, data: { code: "WELL-NALIRA-DEMO" } });
    await tx.project.updateMany({ where: { id: well.id, location: null }, data: { location: "قرية ناليرا التجريبية" } });
    if (!await tx.projectStage.count({ where: { projectId: well.id } })) await tx.projectStage.createMany({
      data: wellStages.map((name, index) => ({ name, position: index + 1, projectId: well.id, ownerId: well.leadId })),
    });
    await tx.demoDataset.create({ data: { key, version: 1 } });
  });
}

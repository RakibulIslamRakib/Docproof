import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { PrismaClient } from '@docproof/database';

export const EXTRACTION_QUEUE_NAME = 'document-extraction';

export interface ExtractionJobPayload {
  versionId: string;
}

export function createRedisConnection(redisUrl = process.env.REDIS_URL || 'redis://localhost:6379'): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
  });
}

export function createExtractionQueue(connection: Redis): Queue<ExtractionJobPayload> {
  return new Queue<ExtractionJobPayload>(EXTRACTION_QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 2000,
      },
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  });
}

export async function enqueueExtractionJob(
  queue: Pick<Queue<ExtractionJobPayload>, 'add'>,
  versionId: string,
): Promise<void> {
  await queue.add(
    'extract-version',
    { versionId },
    {
      jobId: `extract-${versionId}`,
    },
  );
}

export async function reconcileStuckAndQueuedVersions(
  prisma: PrismaClient,
  queue: Pick<Queue<ExtractionJobPayload>, 'add' | 'getActive' | 'getJob'>,
): Promise<{ resetCount: number; enqueuedCount: number }> {
  const candidates = await prisma.documentVersion.findMany({
    where: {
      extractionStatus: { in: ['queued', 'extracting'] },
    },
    orderBy: { createdAt: 'asc' },
  });

  if (candidates.length === 0) {
    return { resetCount: 0, enqueuedCount: 0 };
  }

  const activeJobs = await queue.getActive();
  const activeVersionIds = new Set(
    activeJobs
      .map((j) => j.data?.versionId)
      .filter((id): id is string => Boolean(id)),
  );

  let resetCount = 0;
  let enqueuedCount = 0;

  for (const version of candidates) {
    if (version.extractionStatus === 'extracting') {
      if (activeVersionIds.has(version.id)) {
        continue;
      }
      await prisma.documentVersion.updateMany({
        where: {
          id: version.id,
          extractionStatus: 'extracting',
        },
        data: {
          extractionStatus: 'queued',
        },
      });
      resetCount += 1;
    }

    const existingJob = await queue.getJob(`extract-${version.id}`);
    if (existingJob) {
      const state = await existingJob.getState();
      if (state === 'completed' || state === 'failed') {
        await existingJob.remove();
      }
    }

    await enqueueExtractionJob(queue, version.id);
    enqueuedCount += 1;
  }

  return { resetCount, enqueuedCount };
}

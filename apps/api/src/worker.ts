import { pathToFileURL } from 'node:url';
import { Worker } from 'bullmq';
import { prisma } from '@docproof/database';
import {
  createExtractionQueue,
  createRedisConnection,
  EXTRACTION_QUEUE_NAME,
  reconcileStuckAndQueuedVersions,
  type ExtractionJobPayload,
} from './queue/extraction.queue.js';
import { processDocumentVersionExtraction } from './services/extraction-processor.service.js';

export function startExtractionWorker() {
  const redisWorkerConn = createRedisConnection();

  const worker = new Worker<ExtractionJobPayload>(
    EXTRACTION_QUEUE_NAME,
    async (job) => {
      const result = await processDocumentVersionExtraction(job.data.versionId, {
        prisma,
        attemptNumber: job.attemptsMade + 1,
        maxAttempts: job.opts.attempts ?? 1,
      });
      return result;
    },
    {
      connection: redisWorkerConn,
      concurrency: Number(process.env.WORKER_CONCURRENCY || 3),
    },
  );

  worker.on('failed', (job, err) => {
    console.error(`Extraction job ${job?.id} failed:`, err);
  });

  const reconcilerTimer = setInterval(() => {
    reconcileStuckAndQueuedVersions(prisma, createExtractionQueue(redisWorkerConn)).catch(
      (err) => {
        console.error('Periodic reconciler error:', err);
      },
    );
  }, Number(process.env.RECONCILER_INTERVAL_MS || 30000));

  return {
    worker,
    async close() {
      clearInterval(reconcilerTimer);
      await worker.close();
      await redisWorkerConn.quit();
    },
  };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const queueConn = createRedisConnection();
  const queue = createExtractionQueue(queueConn);

  reconcileStuckAndQueuedVersions(prisma, queue)
    .then((res) => {
      console.log(
        `Worker reconciler: reset ${res.resetCount} stuck, enqueued ${res.enqueuedCount} jobs`,
      );
      const handle = startExtractionWorker();

      const shutdown = async () => {
        await handle.close();
        await queue.close();
        await queueConn.quit();
        await prisma.$disconnect();
        process.exit(0);
      };

      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Worker reconciliation failed:', err);
      process.exit(1);
    });
}

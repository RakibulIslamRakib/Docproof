import path from 'node:path';
import { prisma } from '@docproof/database';
import { buildApp } from './app.js';
import {
  createExtractionQueue,
  createRedisConnection,
  reconcileStuckAndQueuedVersions,
} from './queue/extraction.queue.js';
import { startExtractionWorker } from './worker.js';

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.resolve(process.cwd(), 'uploads');
const START_EMBEDDED_WORKER = process.env.START_WORKER !== 'false';

async function main() {
  const redisQueueConn = createRedisConnection();
  const queue = createExtractionQueue(redisQueueConn);

  const reconciled = await reconcileStuckAndQueuedVersions(prisma, queue);
  if (reconciled.enqueuedCount > 0 || reconciled.resetCount > 0) {
    console.log(
      `Startup reconciler: reset ${reconciled.resetCount} stuck, enqueued ${reconciled.enqueuedCount} jobs`,
    );
  }

  const workerHandle = START_EMBEDDED_WORKER ? startExtractionWorker() : null;

  const app = await buildApp({
    prisma,
    queue,
    uploadDir: UPLOAD_DIR,
  });

  await app.listen({ port: PORT, host: HOST });

  const shutdown = async () => {
    await app.close();
    if (workerHandle) {
      await workerHandle.close();
    }
    await queue.close();
    await redisQueueConn.quit();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal server error:', err);
  process.exit(1);
});

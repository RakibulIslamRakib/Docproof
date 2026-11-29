import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';

describe('Fastify REST API routes', () => {
  const uploadDir = mkdtempSync(path.join(tmpdir(), 'docproof-test-'));

  afterAll(() => {
    rmSync(uploadDir, { recursive: true, force: true });
  });

  it('GET /health returns 200 ok', async () => {
    const fakePrisma = {
      $queryRaw: vi.fn().mockResolvedValue([1]),
    } as never;
    const fakeQueue = { add: vi.fn(), getJob: vi.fn() };
    const app = await buildApp({ prisma: fakePrisma, queue: fakeQueue, uploadDir });

    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('POST /documents rejects non-PDF uploads with 400 and accepts valid PDF with 201', async () => {
    const fakePrisma = {
      $transaction: vi.fn().mockImplementation(async (fn) =>
        fn({
          document: {
            create: vi.fn().mockResolvedValue({
              id: 'doc-test-1',
              type: 'invoice',
              title: 'Test Invoice',
              currentVersionNumber: 1,
            }),
          },
          documentVersion: {
            create: vi.fn().mockResolvedValue({
              id: 'ver-test-1',
              versionNumber: 1,
              extractionStatus: 'queued',
            }),
          },
        }),
      ),
    } as never;
    const fakeQueue = {
      add: vi.fn().mockResolvedValue({}),
      getJob: vi.fn().mockResolvedValue(null),
    };
    const app = await buildApp({ prisma: fakePrisma, queue: fakeQueue, uploadDir });

    // Non-PDF rejected
    const badBoundary = '----TestBoundaryBad';
    const badBody = [
      `--${badBoundary}`,
      'Content-Disposition: form-data; name="type"',
      '',
      'invoice',
      `--${badBoundary}`,
      'Content-Disposition: form-data; name="title"',
      '',
      'Bad File',
      `--${badBoundary}`,
      'Content-Disposition: form-data; name="file"; filename="bad.txt"',
      'Content-Type: text/plain',
      '',
      'not a pdf',
      `--${badBoundary}--`,
    ].join('\r\n');

    const badRes = await app.inject({
      method: 'POST',
      url: '/documents',
      headers: { 'content-type': `multipart/form-data; boundary=${badBoundary}` },
      payload: badBody,
    });
    expect(badRes.statusCode).toBe(400);

    // Valid PDF accepted immediately (<50ms)
    const okBoundary = '----TestBoundaryOk';
    const okBody = [
      `--${okBoundary}`,
      'Content-Disposition: form-data; name="type"',
      '',
      'invoice',
      `--${okBoundary}`,
      'Content-Disposition: form-data; name="title"',
      '',
      'Test Invoice',
      `--${okBoundary}`,
      'Content-Disposition: form-data; name="file"; filename="inv.pdf"',
      'Content-Type: application/pdf',
      '',
      '%PDF-1.4\n%fake-pdf-content',
      `--${okBoundary}--`,
    ].join('\r\n');

    const okRes = await app.inject({
      method: 'POST',
      url: '/documents',
      headers: { 'content-type': `multipart/form-data; boundary=${okBoundary}` },
      payload: okBody,
    });
    expect(okRes.statusCode).toBe(201);
    expect(okRes.json()).toEqual({
      documentId: 'doc-test-1',
      versionId: 'ver-test-1',
      versionNumber: 1,
      extractionStatus: 'queued',
    });
    expect(fakeQueue.add).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it('POST /values/:id/review updates status and GET /documents/:id/progress returns counts', async () => {
    const fakePrisma = {
      extractedValue: {
        findUnique: vi.fn().mockResolvedValue({ id: 'val-1' }),
      },
      $transaction: vi.fn().mockImplementation(async (fn) =>
        fn({
          valueReview: {
            upsert: vi.fn().mockResolvedValue({
              id: 'rev-1',
              extractedValueId: 'val-1',
              action: 'corrected',
              correctedValue: '$1,985.00',
              note: 'Added cents',
              reviewedAt: new Date('2026-11-29T00:00:00Z'),
            }),
          },
          extractedValue: {
            update: vi.fn().mockResolvedValue({
              id: 'val-1',
              status: 'corrected',
            }),
          },
        }),
      ),
      document: {
        findUnique: vi.fn().mockResolvedValue({ id: 'doc-1', currentVersionNumber: 2 }),
      },
      documentVersion: {
        findUnique: vi.fn().mockResolvedValue({
          values: [
            { status: 'pending' },
            { status: 'approved' },
            { status: 'corrected' },
            { status: 'carried_over' },
            { status: 'carried_over' },
          ],
        }),
      },
    } as never;

    const fakeQueue = { add: vi.fn(), getJob: vi.fn() };
    const app = await buildApp({ prisma: fakePrisma, queue: fakeQueue, uploadDir });

    const revRes = await app.inject({
      method: 'POST',
      url: '/values/val-1/review',
      payload: {
        action: 'corrected',
        correctedValue: '$1,985.00',
        note: 'Added cents',
      },
    });
    expect(revRes.statusCode).toBe(200);
    expect(revRes.json().status).toBe('corrected');

    const progRes = await app.inject({
      method: 'GET',
      url: '/documents/doc-1/progress',
    });
    expect(progRes.statusCode).toBe(200);
    expect(progRes.json()).toEqual({
      pending: 1,
      approved: 1,
      corrected: 1,
      carried_over: 2,
      total: 5,
    });
    await app.close();
  });
});

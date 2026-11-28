import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

interface PdfTextItem {
  str?: string;
  transform?: number[];
  width?: number;
}

function renderItemsWithLayout(items: PdfTextItem[]): string {
  const validItems = items.filter(
    (item): item is { str: string; transform: number[]; width?: number } =>
      typeof item.str === 'string' &&
      item.str.length > 0 &&
      Array.isArray(item.transform),
  );

  if (validItems.length === 0) {
    return '';
  }

  const lines: { y: number; items: { x: number; str: string; width?: number }[] }[] = [];
  const yTolerance = 2.5;

  for (const item of validItems) {
    const x = item.transform[4] ?? 0;
    const y = item.transform[5] ?? 0;

    let line = lines.find((l) => Math.abs(l.y - y) <= yTolerance);
    if (!line) {
      line = { y, items: [] };
      lines.push(line);
    }
    line.items.push({ x, str: item.str, width: item.width });
  }

  lines.sort((a, b) => b.y - a.y);

  const renderedLines: string[] = [];
  let prevY: number | null = null;

  for (const line of lines) {
    if (prevY !== null && prevY - line.y > 18) {
      renderedLines.push('');
    }
    line.items.sort((a, b) => a.x - b.x);

    let lineText = '';
    let prevXEnd: number | null = null;

    for (const token of line.items) {
      if (prevXEnd !== null) {
        const gap = token.x - prevXEnd;
        if (gap > 12) {
          lineText += '   ';
        } else if (gap > 2 && !lineText.endsWith(' ') && !token.str.startsWith(' ')) {
          lineText += ' ';
        }
      }
      lineText += token.str;
      const tokenWidth =
        typeof token.width === 'number' && token.width > 0
          ? token.width
          : token.str.length * 4.5;
      prevXEnd = token.x + tokenWidth;
    }

    renderedLines.push(lineText.trimEnd());
    prevY = line.y;
  }

  return renderedLines.join('\n');
}

export async function parsePdfBuffer(buffer: Buffer): Promise<string> {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;
  try {
    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      pageTexts.push(renderItemsWithLayout(content.items as PdfTextItem[]));
    }

    const text = pageTexts.join('\n\n').replace(/\r\n/g, '\n').trim();
    if (!text) {
      throw new Error('Parsed PDF contains no extractable text');
    }
    return text;
  } finally {
    await pdf.destroy();
  }
}

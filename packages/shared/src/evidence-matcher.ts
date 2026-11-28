export interface EvidenceMatchResult {
  isValid: boolean;
  startOffset: number | null;
  endOffset: number | null;
  matchedText: string | null;
}

export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function validateEvidenceQuote(
  parsedText: string,
  quote: string | null | undefined,
): EvidenceMatchResult {
  if (!parsedText || !quote || quote.trim().length === 0) {
    return {
      isValid: false,
      startOffset: null,
      endOffset: null,
      matchedText: null,
    };
  }

  const exactIndex = parsedText.indexOf(quote);
  if (exactIndex !== -1) {
    return {
      isValid: true,
      startOffset: exactIndex,
      endOffset: exactIndex + quote.length,
      matchedText: quote,
    };
  }

  const normalizedQuote = normalizeWhitespace(quote);
  if (normalizedQuote.length === 0) {
    return {
      isValid: false,
      startOffset: null,
      endOffset: null,
      matchedText: null,
    };
  }

  const tokens = normalizedQuote.split(' ').map(escapeRegex);
  const pattern = new RegExp(tokens.join('\\s+'));
  const match = pattern.exec(parsedText);

  if (!match || match.index === undefined) {
    return {
      isValid: false,
      startOffset: null,
      endOffset: null,
      matchedText: null,
    };
  }

  return {
    isValid: true,
    startOffset: match.index,
    endOffset: match.index + match[0].length,
    matchedText: match[0],
  };
}

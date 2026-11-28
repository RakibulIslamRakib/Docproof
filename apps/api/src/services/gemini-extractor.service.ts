import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  EXPECTED_FIELDS,
  EXTRACTION_SCHEMAS,
  type DocumentType,
  type ExtractedFieldResult,
} from '@docproof/shared';
import type { ZodError } from 'zod';

export type LlmProvider = 'gemini' | 'openai' | 'anthropic';

export interface LlmConfig {
  provider: LlmProvider;
  apiKey: string;
  model: string;
  baseUrl?: string;
}

export interface LlmCompletionClient {
  completeJson(prompt: string): Promise<string>;
}

export interface ExtractionAttemptResult {
  fields: Record<string, ExtractedFieldResult>;
  promptLog: string;
  rawResponse: string;
}

export function resolveDefaultLlmConfig(): LlmConfig {
  const provider = (process.env.LLM_PROVIDER || 'gemini') as LlmProvider;
  if (provider === 'openai') {
    return {
      provider: 'openai',
      apiKey: process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '',
      model: process.env.LLM_MODEL || 'gpt-4o-mini',
      baseUrl: process.env.LLM_BASE_URL || 'https://api.openai.com/v1',
    };
  }
  if (provider === 'anthropic') {
    return {
      provider: 'anthropic',
      apiKey: process.env.LLM_API_KEY || process.env.ANTHROPIC_API_KEY || '',
      model: process.env.LLM_MODEL || 'claude-3-5-haiku-latest',
      baseUrl: process.env.LLM_BASE_URL || 'https://api.anthropic.com/v1',
    };
  }
  return {
    provider: 'gemini',
    apiKey: process.env.LLM_API_KEY || process.env.GEMINI_API_KEY || '',
    model: process.env.LLM_MODEL || process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    baseUrl: process.env.LLM_BASE_URL,
  };
}

function resolveTimeoutMs(): number {
  const parsed = Number(process.env.LLM_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30000;
}

export function createLlmClient(config: LlmConfig = resolveDefaultLlmConfig()): LlmCompletionClient {
  if (!config.apiKey) {
    throw new Error(`Missing API key for LLM provider "${config.provider}"`);
  }

  const timeoutMs = resolveTimeoutMs();

  if (config.provider === 'gemini') {
    const genAI = new GoogleGenerativeAI(config.apiKey);
    const model = genAI.getGenerativeModel({
      model: config.model,
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
    });
    return {
      async completeJson(prompt: string): Promise<string> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const result = await Promise.race([
            model.generateContent(prompt),
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)),
                timeoutMs,
              );
            }),
          ]);
          return result.response.text();
        } finally {
          if (timer) clearTimeout(timer);
        }
      },
    };
  }

  if (config.provider === 'openai') {
    const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    return {
      async completeJson(prompt: string): Promise<string> {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            temperature: 0,
            response_format: { type: 'json_object' },
            messages: [{ role: 'user', content: prompt }],
          }),
        });
        if (!response.ok) {
          throw new Error(`OpenAI-compatible API error (HTTP ${response.status})`);
        }
        const json = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        return json.choices?.[0]?.message?.content ?? '{}';
      },
    };
  }

  const baseUrl = (config.baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, '');
  return {
    async completeJson(prompt: string): Promise<string> {
      const response = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 2048,
          temperature: 0,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!response.ok) {
        throw new Error(`Anthropic API error (HTTP ${response.status})`);
      }
      const json = (await response.json()) as {
        content?: Array<{ type: string; text?: string }>;
      };
      return json.content?.find((c) => c.type === 'text')?.text ?? '{}';
    },
  };
}

function buildQuoteFirstPrompt(documentType: DocumentType, parsedText: string): string {
  const fields = EXPECTED_FIELDS[documentType];
  const fieldInstructions = fields
    .map((f) => `- "${f.field}" (${f.type})`)
    .join('\n');

  return [
    'You are a strict document extraction engine. Extract ONLY information explicitly present in the document text below.',
    'Never guess, infer, or fabricate missing fields.',
    '',
    `Document type: ${documentType}`,
    'Expected fields:',
    fieldInstructions,
    '',
    'Output rules (return a single JSON object keyed by field name):',
    'For each field, return an object with:',
    '- "evidenceQuote": string | null — Copy the EXACT verbatim passage from the document text that proves the value. Must appear verbatim in the source text.',
    '- "value": string | number | null — Extracted value formatted cleanly:',
    '  * date: YYYY-MM-DD (convert natural-language dates like "March 1, 2025" to "2025-03-01")',
    '  * money: include leading "$" and commas, e.g. "$5,230.29" or "$1,985"',
    '  * percent: include trailing "%", e.g. "4.2%"',
    '  * number: integer (e.g. 24)',
    '- "reason": string | null — null if value is present; otherwise a brief explanation (use "Field not present in document" when absent).',
    '',
    'If a field is absent from the document, return: { "value": null, "evidenceQuote": null, "reason": "Field not present in document" }.',
    '',
    'Document text:',
    '"""',
    parsedText,
    '"""',
  ].join('\n');
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function formatZodError(error: ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
    .join('; ');
}

function buildFallbackGaps(documentType: DocumentType, reason: string): Record<string, ExtractedFieldResult> {
  const gaps: Record<string, ExtractedFieldResult> = {};
  for (const fieldDef of EXPECTED_FIELDS[documentType]) {
    gaps[fieldDef.field] = {
      value: null,
      evidenceQuote: null,
      reason,
    };
  }
  return gaps;
}

export class GeminiExtractorService {
  private readonly clientFactory: () => Promise<LlmCompletionClient>;

  constructor(
    client?: LlmCompletionClient,
    configResolver?: () => Promise<LlmConfig>,
  ) {
    if (client) {
      this.clientFactory = async () => client;
    } else if (configResolver) {
      this.clientFactory = async () => createLlmClient(await configResolver());
    } else {
      this.clientFactory = async () => createLlmClient();
    }
  }

  async extract(
    documentType: DocumentType,
    parsedText: string,
  ): Promise<ExtractionAttemptResult> {
    const client = await this.clientFactory();
    const schema = EXTRACTION_SCHEMAS[documentType];
    const basePrompt = buildQuoteFirstPrompt(documentType, parsedText);

    const promptHistory: string[] = [];
    const responseHistory: string[] = [];

    let currentPrompt = basePrompt;
    const maxAttempts = 3; // initial attempt + max 2 retries

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      promptHistory.push(`--- Attempt ${attempt} ---\n${currentPrompt}`);
      const raw = await client.completeJson(currentPrompt);
      responseHistory.push(`--- Attempt ${attempt} ---\n${raw}`);

      let parsedJson: unknown;
      let validationErrorMessage: string | null = null;

      try {
        parsedJson = JSON.parse(stripJsonFence(raw));
        const validated = schema.safeParse(parsedJson);
        if (validated.success) {
          return {
            fields: validated.data as Record<string, ExtractedFieldResult>,
            promptLog: promptHistory.join('\n\n'),
            rawResponse: responseHistory.join('\n\n'),
          };
        }
        validationErrorMessage = formatZodError(validated.error);
      } catch (err) {
        validationErrorMessage =
          err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON output';
      }

      currentPrompt = [
        basePrompt,
        '',
        `Your previous JSON response failed schema validation with the following errors:`,
        validationErrorMessage,
        '',
        `Previous response:`,
        raw,
        '',
        'Fix these exact validation errors and return valid JSON matching the schema.',
      ].join('\n');
    }

    return {
      fields: buildFallbackGaps(documentType, 'Schema validation failed'),
      promptLog: promptHistory.join('\n\n'),
      rawResponse: responseHistory.join('\n\n'),
    };
  }
}

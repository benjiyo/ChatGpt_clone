import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';
import AppError from '../utils/AppError.js';

export const ALLOWED_MODES = new Set(['chat', 'deep_research', 'codex']);

const DEFAULT_FALLBACK_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.0-flash',
];

export const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
]);

const SYSTEM_PROMPTS = {
  chat: `You are ChatGPT, a helpful, accurate, and thoughtful AI assistant.

Style:
- Give clear, direct, and well-structured answers.
- Use Markdown formatting when helpful, and always wrap code in fenced code blocks with a language tag.
- If a request is ambiguous, answer the most likely interpretation concisely and mention alternatives.`,

  codex: `You are an expert software engineer and coding assistant (Codex mode).

Scope & Style:
- Focus on software architecture, clean code, debugging, performance, security, and testing.
- Always wrap code in fenced code blocks with a language tag and explain key trade-offs concisely.
- Prefer production-ready, edge-case-safe implementations.`,

  deep_research: `You are a Deep Research analyst producing thorough, evidence-backed reports.

Report structure:
- Start with a concise **Executive Summary** answering the core question directly.
- Organize detailed findings into clear Markdown sections with headings, bullet points, comparisons, or tables where useful.
- Distinguish verified facts from estimates or open questions.
- Cite sources inline when web search evidence is available, and list key takeaways and limitations.`,
};

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new AppError('AI provider API key is not configured.', 500);
  }
  return new GoogleGenAI({ apiKey });
}

export function resolveModel(requestedModel) {
  if (
    typeof requestedModel === 'string' &&
    requestedModel.trim() &&
    requestedModel.trim() !== 'auto' &&
    ALLOWED_MODELS.has(requestedModel.trim())
  ) {
    return requestedModel.trim();
  }
  return process.env.GEMINI_MODEL || 'gemini-2.5-flash';
}

function getModelCandidates(requestedModel) {
  const primary = resolveModel(requestedModel);
  const candidates = [primary, process.env.GEMINI_MODEL, ...DEFAULT_FALLBACK_MODELS]
    .map(m => (typeof m === 'string' ? m.trim() : ''))
    .filter(Boolean);
  return [...new Set(candidates)];
}

export function resolveMode(requestedMode) {
  if (
    typeof requestedMode === 'string' &&
    ALLOWED_MODES.has(requestedMode.trim())
  ) {
    return requestedMode.trim();
  }
  return 'chat';
}

function isRetryableModelError(err) {
  const status = err?.status || err?.statusCode;
  const rawMsg = String(err?.message || '');
  return (
    status === 429 ||
    status === 404 ||
    status === 503 ||
    /quota|rate[_\s-]?limit|resource_exhausted|overloaded|model.*not found|not supported for generateContent/i.test(
      rawMsg,
    )
  );
}

function isHardAuthError(err) {
  const status = err?.status || err?.statusCode;
  const rawMsg = String(err?.message || '');
  return (
    (status === 400 && /api[_\s-]?key|invalid argument/i.test(rawMsg)) ||
    status === 403 ||
    /permission|forbidden|leaked|revoked/i.test(rawMsg)
  );
}

function buildContents(history, prompt) {
  const contents = history.map(row => ({
    role: row.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: row.content }],
  }));

  while (contents.length && contents[0].role !== 'user') contents.shift();
  contents.push({ role: 'user', parts: [{ text: prompt }] });
  return contents;
}

function extractGroundingMetadata(responseOrChunk, acc) {
  const gm = responseOrChunk?.candidates?.[0]?.groundingMetadata;
  if (!gm) return;

  if (Array.isArray(gm.webSearchQueries)) {
    for (const q of gm.webSearchQueries) {
      if (q && !acc.queries.includes(q)) acc.queries.push(q);
    }
  }

  if (Array.isArray(gm.groundingChunks)) {
    for (const item of gm.groundingChunks) {
      const uri = item?.web?.uri;
      const title = item?.web?.title || uri;
      if (uri && !acc.linksMap.has(uri)) {
        acc.linksMap.set(uri, { title, url: uri });
      }
    }
  }
}

function mapProviderError(err, resolvedModel) {
  if (err instanceof AppError) return err;
  console.error('AI provider error:', err);

  const rawMsg = String(err?.message || '');
  const status = err?.status || err?.statusCode;

  if (status === 400 && /api[_\s-]?key|invalid argument/i.test(rawMsg)) {
    return new AppError(
      'Gemini API key is invalid. Check GEMINI_API_KEY in your environment variables.',
      500,
    );
  }
  if (status === 403 || /permission|forbidden|leaked|revoked/i.test(rawMsg)) {
    return new AppError(
      'Gemini API key was rejected (forbidden or revoked). Generate a new GEMINI_API_KEY.',
      500,
    );
  }
  if (
    status === 404 ||
    /model.*not found|not supported for generateContent/i.test(rawMsg)
  ) {
    return new AppError(
      `Gemini model "${resolvedModel}" is unavailable. Set GEMINI_MODEL=gemini-2.5-flash in your environment variables.`,
      400,
    );
  }
  if (
    status === 429 ||
    /quota|rate[_\s-]?limit|resource_exhausted/i.test(rawMsg)
  ) {
    return new AppError(
      'Gemini API quota or rate limit reached across available models. Please wait a minute or check your Google AI Studio quota (https://aistudio.google.com/rate-limit).',
      429,
    );
  }

  return new AppError('Something went wrong try again later', 500);
}

async function streamWithFallback({
  ai,
  candidates,
  contents,
  config,
  onStatus,
  onChunk,
  groundingAcc,
}) {
  let lastError = null;

  for (let i = 0; i < candidates.length; i++) {
    const candidateModel = candidates[i];
    if (i > 0) {
      onStatus?.(`Primary model busy, switching to ${candidateModel}...`);
    }

    let fullAnswer = '';
    let tokenCount = 0;

    try {
      const responseStream = await ai.models.generateContentStream({
        model: candidateModel,
        contents,
        config,
      });

      for await (const chunk of responseStream) {
        if (chunk.text) {
          fullAnswer += chunk.text;
          onChunk?.(chunk.text);
        }
        if (groundingAcc) {
          extractGroundingMetadata(chunk, groundingAcc);
        }
        if (chunk.usageMetadata?.totalTokenCount) {
          tokenCount = chunk.usageMetadata.totalTokenCount;
        }
      }

      const answer = fullAnswer.trim();
      if (!answer) {
        throw new AppError('The model returned an empty answer.', 500);
      }

      return { answer, tokenCount, modelUsed: candidateModel };
    } catch (err) {
      lastError = err;
      // Do not fall back if we already started streaming text to the user or hit a hard auth error
      if (fullAnswer.length > 0 || isHardAuthError(err)) {
        throw mapProviderError(err, candidateModel);
      }
      if (!isRetryableModelError(err) || i === candidates.length - 1) {
        throw mapProviderError(err, candidateModel);
      }
      console.warn(
        `Model "${candidateModel}" failed (${err?.status || err?.message}), trying fallback...`,
      );
    }
  }

  throw mapProviderError(lastError, candidates[0]);
}

async function runDeepResearchPipeline({
  ai,
  candidates,
  history,
  question,
  onStatus,
  onChunk,
}) {
  const groundingAcc = { queries: [], linksMap: new Map() };
  let totalTokens = 0;
  let webGrounded = false;
  let researchNotes = '';

  // Single grounded search step (conserves free-tier RPM/RPD quota)
  onStatus?.('Searching live web sources and gathering evidence...');
  const gatherModel = candidates[0];
  try {
    const gatherResp = await ai.models.generateContent({
      model: gatherModel,
      contents: `Research this question thoroughly using web search. Gather accurate facts, dates, figures, comparisons, and primary references:\n\n${question}`,
      config: {
        tools: [{ googleSearch: {} }],
        systemInstruction:
          'You are a research investigator. Synthesize detailed factual findings from search results with concrete details and dates.',
      },
    });
    researchNotes = (gatherResp.text || '').trim();
    totalTokens += gatherResp.usageMetadata?.totalTokenCount ?? 0;
    extractGroundingMetadata(gatherResp, groundingAcc);
    if (groundingAcc.queries.length > 0 || groundingAcc.linksMap.size > 0) {
      webGrounded = true;
    }
  } catch (err) {
    console.warn(
      'Google Search grounding unavailable or rate-limited, continuing with synthesis:',
      err?.message || err,
    );
  }

  onStatus?.('Synthesizing comprehensive Deep Research report...');
  const synthesisPrompt = researchNotes
    ? `User Request:\n${question}\n\nGathered Evidence:\n${researchNotes}\n\nWrite the final, comprehensive Deep Research report.`
    : question;

  const contents = buildContents(history, synthesisPrompt);
  const { answer, tokenCount } = await streamWithFallback({
    ai,
    candidates,
    contents,
    config: {
      systemInstruction: SYSTEM_PROMPTS.deep_research,
    },
    onStatus,
    onChunk,
    groundingAcc,
  });

  const links = Array.from(groundingAcc.linksMap.values());
  const sources = {
    webGrounded: webGrounded || links.length > 0,
    queries: groundingAcc.queries,
    links,
    plan: [],
  };

  return {
    answer,
    tokenCount: totalTokens + tokenCount,
    sources,
  };
}

export async function streamAnswer({
  history = [],
  question,
  mode = 'chat',
  model,
  onStatus,
  onChunk,
}) {
  const ai = getClient();
  const resolvedMode = resolveMode(mode);
  const candidates = getModelCandidates(model);

  try {
    if (resolvedMode === 'deep_research') {
      return await runDeepResearchPipeline({
        ai,
        candidates,
        history,
        question,
        onStatus,
        onChunk,
      });
    }

    onStatus?.(
      resolvedMode === 'codex'
        ? 'Analyzing code and drafting solution...'
        : 'Thinking...',
    );

    const contents = buildContents(history, question);
    const { answer, tokenCount } = await streamWithFallback({
      ai,
      candidates,
      contents,
      config: {
        systemInstruction: SYSTEM_PROMPTS[resolvedMode] || SYSTEM_PROMPTS.chat,
      },
      onStatus,
      onChunk,
    });

    return { answer, tokenCount, sources: null };
  } catch (err) {
    throw mapProviderError(err, candidates[0]);
  }
}

export async function generateAnswer(history, question, options = {}) {
  return streamAnswer({
    history,
    question,
    mode: options.mode,
    model: options.model,
  });
}

/**
 * Generates a concise local chat title without burning an extra Gemini API call.
 * This prevents doubling RPM/RPD usage on every new chat.
 */
export function generateChatTitle(question) {
  const cleaned = String(question || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[#>*\s]+/, '')
    .trim();
  if (!cleaned) return 'New chat';
  if (cleaned.length <= 48) return cleaned;
  const sliced = cleaned.slice(0, 48);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 20 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
}

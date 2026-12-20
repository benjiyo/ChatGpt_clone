import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';
import AppError from '../utils/AppError.js';

export const ALLOWED_MODES = new Set(['chat', 'deep_research', 'codex']);
export const ALLOWED_MODELS = new Set([
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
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

// 2. Update resolveModel fallback (around lines 49–57)
export function resolveModel(requestedModel) {
  if (
    typeof requestedModel === 'string' &&
    ALLOWED_MODELS.has(requestedModel.trim())
  ) {
    return requestedModel.trim();
  }
  return process.env.GEMINI_MODEL || 'gemini-3.8-flash';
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

async function runDeepResearchPipeline({
  ai,
  model,
  history,
  question,
  onStatus,
  onChunk,
}) {
  const groundingAcc = { queries: [], linksMap: new Map() };
  let totalTokens = 0;
  let webGrounded = false;

  onStatus?.('Planning research questions and search strategy...');
  let researchPlan = '';
  try {
    const planResp = await ai.models.generateContent({
      model,
      contents: `Create a concise 3-4 bullet research plan (with targeted web search queries) to thoroughly investigate this topic:\n\n"${question}"`,
      config: {
        systemInstruction:
          'You are a research planner. Output only 3-4 brief bullet points of angles and search queries to investigate.',
      },
    });
    researchPlan = (planResp.text || '').trim();
    totalTokens += planResp.usageMetadata?.totalTokenCount ?? 0;
  } catch (err) {
    console.warn('Deep research planning fallback:', err.message);
  }

  onStatus?.('Searching live web sources and gathering evidence...');
  let researchNotes = '';
  try {
    const gatherPrompt = researchPlan
      ? `Research Question: ${question}\n\nResearch Plan:\n${researchPlan}\n\nGather accurate facts, dates, figures, comparisons, and primary references from web search.`
      : `Gather accurate facts, recent data, comparisons, and primary references to answer: ${question}`;

    const gatherResp = await ai.models.generateContent({
      model,
      contents: gatherPrompt,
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
      'Google Search grounding unavailable, continuing without live search:',
      err.message,
    );
  }

  onStatus?.('Synthesizing comprehensive Deep Research report...');
  const synthesisPrompt = researchNotes
    ? `User Request:\n${question}\n\nResearch Plan:\n${researchPlan || 'N/A'}\n\nGathered Evidence:\n${researchNotes}\n\nWrite the final, comprehensive Deep Research report.`
    : question;

  const contents = buildContents(history, synthesisPrompt);
  const streamConfig = {
    systemInstruction: SYSTEM_PROMPTS.deep_research,
  };
  if (webGrounded) {
    streamConfig.tools = [{ googleSearch: {} }];
  }

  let responseStream;
  try {
    responseStream = await ai.models.generateContentStream({
      model,
      contents,
      config: streamConfig,
    });
  } catch (err) {
    if (streamConfig.tools) {
      delete streamConfig.tools;
      responseStream = await ai.models.generateContentStream({
        model,
        contents,
        config: streamConfig,
      });
    } else {
      throw err;
    }
  }

  let fullAnswer = '';
  let lastUsageTokens = 0;

  for await (const chunk of responseStream) {
    if (chunk.text) {
      fullAnswer += chunk.text;
      onChunk?.(chunk.text);
    }
    extractGroundingMetadata(chunk, groundingAcc);
    if (chunk.usageMetadata?.totalTokenCount) {
      lastUsageTokens = chunk.usageMetadata.totalTokenCount;
    }
  }

  const answer = fullAnswer.trim();
  if (!answer) {
    throw new AppError('The model returned an empty answer.', 500);
  }

  const links = Array.from(groundingAcc.linksMap.values());
  const sources = {
    webGrounded: webGrounded || links.length > 0,
    queries: groundingAcc.queries,
    links,
    plan: researchPlan
      ? researchPlan
          .split('\n')
          .map(line => line.replace(/^[-*•\d.)\s]+/, '').trim())
          .filter(Boolean)
          .slice(0, 5)
      : [],
  };

  return {
    answer,
    tokenCount: totalTokens + lastUsageTokens,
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
  const resolvedModel = resolveModel(model);

  try {
    if (resolvedMode === 'deep_research') {
      return await runDeepResearchPipeline({
        ai,
        model: resolvedModel,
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
    const responseStream = await ai.models.generateContentStream({
      model: resolvedModel,
      contents,
      config: {
        systemInstruction: SYSTEM_PROMPTS[resolvedMode] || SYSTEM_PROMPTS.chat,
      },
    });

    let fullAnswer = '';
    let tokenCount = 0;

    for await (const chunk of responseStream) {
      if (chunk.text) {
        fullAnswer += chunk.text;
        onChunk?.(chunk.text);
      }
      if (chunk.usageMetadata?.totalTokenCount) {
        tokenCount = chunk.usageMetadata.totalTokenCount;
      }
    }

    const answer = fullAnswer.trim();
    if (!answer) {
      throw new AppError('The model returned an empty answer.', 500);
    }

    return { answer, tokenCount, sources: null };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('AI provider error:', err);

    const rawMsg = String(err?.message || '');
    const status = err?.status || err?.statusCode;

    if (
      status === 400 &&
      /api[_\s-]?key|invalid argument/i.test(rawMsg)
    ) {
      throw new AppError(
        'Gemini API key is invalid. Check GEMINI_API_KEY in your environment variables.',
        500,
      );
    }
    if (status === 403 || /permission|forbidden|leaked|revoked/i.test(rawMsg)) {
      throw new AppError(
        'Gemini API key was rejected (forbidden or revoked). Generate a new GEMINI_API_KEY.',
        500,
      );
    }
    if (status === 404 || /model.*not found|not supported for generateContent/i.test(rawMsg)) {
      throw new AppError(
        `Gemini model "${resolvedModel}" is unavailable. Set GEMINI_MODEL=gemini-3.8-flash.`,
        400,
      );
    }
    if (status === 429 || /quota|rate[_\s-]?limit|resource_exhausted/i.test(rawMsg)) {
      throw new AppError(
        'Gemini API quota or rate limit reached. Wait a moment or check your Google AI Studio quota.',
        429,
      );
    }

    throw new AppError('Something went wrong try again later', 500);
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

export async function generateChatTitle(question) {
  const fallback = question.replace(/\s+/g, ' ').trim().slice(0, 52);
  try {
    const ai = getClient();
    const resp = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      contents: `Summarize this user prompt into a concise 3 to 5 word chat title with no quotes or punctuation:\n\n${question.slice(0, 500)}`,
    });

    const title = (resp.text || '')
      .replace(/["'`]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 52);

    return title || fallback;
  } catch (err) {
    console.warn('Chat title generation fallback:', err?.message || err);
    return fallback;
  }
}


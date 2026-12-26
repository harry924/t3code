import {
  DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
  type PromptSuggestionsVertexConfig,
  type PromptSuggestionsVertexThinkingLevel,
} from "@t3tools/contracts/settings";
import {
  type DetailedPromptSuggestionCategory,
  type DetailedPromptSuggestionItem,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2GenerateDetailedPromptSuggestionsResult,
} from "@t3tools/contracts/orchestrationV2";
import { type MessageId } from "@t3tools/contracts/baseSchemas";
import type { ProviderAdapterTurnInput } from "@t3tools/provider-core/server/ProviderAdapter";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { repeatsAttachmentPrompt } from "@t3tools/provider-core/server/promptSuggestion";

class VertexPromptSuggestionRequestError extends Schema.TaggedError<VertexPromptSuggestionRequestError>()(
  "VertexPromptSuggestionRequestError",
  { cause: Schema.Defect() },
) {}

const VERTEX_PROMPT_SUGGESTION_PROMPT =
  "Predict the next message the user will send in this conversation. Reply with only that message, written as the user would type it, in under 50 words. Do not add quotes or commentary. If there is no clear next step, reply with nothing.";

const VERTEX_DETAILED_PROMPT_SUGGESTIONS_PROMPT = [
  "You are a prompt-engineering assistant helping a user write clear, well-structured prompts for a coding agent.",
  "Given the recent conversation (and an optional rough draft from the user), generate 3 to 4 distinct, detailed follow-up prompts the user could send next.",
  "Each prompt should be written in the user's voice, specific to this conversation, clearly formatted (short paragraphs or concise bullets when helpful), and typically 40 to 180 words. Do not artificially shorten them.",
  "Choose the most fitting category for each item:",
  '- "refine": Rewrite and expand the user\'s rough draft into a clear, actionable prompt (put this first whenever a rough draft is provided).',
  '- "explain": Ask the agent to clearly explain key concepts, code paths, or decisions from the conversation in plain language.',
  '- "implement": Ask the agent to implement a concrete next step or improvement with clear scope, expectations, and constraints.',
  '- "verify": Ask the agent to test, inspect edge cases, debug, or review recent work.',
  "Return strict JSON matching the schema: an object with a `suggestions` array of `{ category, title, prompt }` where `title` is a short 3–8 word summary and `prompt` is the full ready-to-send prompt.",
].join("\n");

const VERTEX_EXPRESS_BASE_URL = "https://aiplatform.googleapis.com";
const DEFAULT_MAX_MESSAGES = 8;
const DEFAULT_MAX_TOTAL_CHARS = 6_000;
const DEFAULT_MAX_MESSAGE_CHARS = 1_600;
const DETAILED_MAX_MESSAGES = 14;
const DETAILED_MAX_TOTAL_CHARS = 14_000;
const DETAILED_MAX_MESSAGE_CHARS = 2_400;
const MAX_SUGGESTION_CHARS = 400;
const MAX_DETAILED_SUGGESTIONS = 4;
const VERTEX_REQUEST_TIMEOUT = Duration.seconds(10);
const VERTEX_DETAILED_REQUEST_TIMEOUT = Duration.seconds(25);

export interface ResolvedVertexPromptSuggestionConfig {
  readonly apiKey: string;
  readonly model: string;
  readonly thinkingLevel: PromptSuggestionsVertexThinkingLevel;
  readonly detailedModel: string;
  readonly detailedThinkingLevel: PromptSuggestionsVertexThinkingLevel;
  readonly project: string;
  readonly location: string;
  readonly endpoint: string;
}

export interface VertexPromptSuggestionCurrentTurn extends Pick<
  ProviderAdapterTurnInput,
  "runId" | "message" | "inlineContextLength"
> {
  readonly assistantMessages: ReadonlyMap<MessageId, string>;
}

const firstNonEmpty = (...values: ReadonlyArray<string | undefined>): string => {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return "";
};

function normalizeThinkingLevel(value: string | undefined): PromptSuggestionsVertexThinkingLevel {
  return value === "minimal" || value === "low" || value === "medium" || value === "high"
    ? value
    : "auto";
}

export function resolveVertexPromptSuggestionConfig(
  settings: Pick<PromptSuggestionsVertexConfig, "model" | "project" | "location" | "endpoint"> & {
    readonly apiKey: string;
    readonly thinkingLevel?: PromptSuggestionsVertexThinkingLevel;
    readonly detailedModel?: string;
    readonly detailedThinkingLevel?: PromptSuggestionsVertexThinkingLevel;
  },
  env: Readonly<Record<string, string | undefined>> = process.env,
): ResolvedVertexPromptSuggestionConfig | null {
  const apiKey = firstNonEmpty(
    settings.apiKey,
    env.T3_VERTEX_API_KEY,
    env.VERTEX_API_KEY,
    env.GOOGLE_CLOUD_API_KEY,
  );
  if (!apiKey) return null;

  const model = firstNonEmpty(
    settings.model,
    env.T3_VERTEX_PROMPT_SUGGESTION_MODEL,
    env.VERTEX_PROMPT_SUGGESTION_MODEL,
    DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
  );
  const thinkingLevel = normalizeThinkingLevel(
    settings.thinkingLevel ?? firstNonEmpty(env.T3_VERTEX_PROMPT_SUGGESTION_THINKING_LEVEL),
  );
  const detailedModel = firstNonEmpty(
    settings.detailedModel,
    env.T3_VERTEX_DETAILED_PROMPT_SUGGESTION_MODEL,
    model,
  );
  const rawDetailedThinkingLevel = normalizeThinkingLevel(
    settings.detailedThinkingLevel ??
      firstNonEmpty(env.T3_VERTEX_DETAILED_PROMPT_SUGGESTION_THINKING_LEVEL),
  );
  const detailedThinkingLevel =
    rawDetailedThinkingLevel !== "auto"
      ? rawDetailedThinkingLevel
      : settings.detailedModel?.trim()
        ? "auto"
        : thinkingLevel;
  const project = firstNonEmpty(settings.project, env.T3_VERTEX_PROJECT, env.GOOGLE_CLOUD_PROJECT);
  const location = firstNonEmpty(
    settings.location,
    env.T3_VERTEX_LOCATION,
    env.GOOGLE_CLOUD_LOCATION,
  );
  const endpoint = firstNonEmpty(settings.endpoint, env.T3_VERTEX_ENDPOINT);

  return {
    apiKey,
    model,
    thinkingLevel,
    detailedModel,
    detailedThinkingLevel,
    project,
    location,
    endpoint,
  };
}

export function buildVertexGenerateContentUrl(
  config: Pick<ResolvedVertexPromptSuggestionConfig, "model" | "project" | "location" | "endpoint">,
): string {
  const encodedModel = encodeURIComponent(config.model);

  if (config.endpoint) {
    const trimmed = config.endpoint.replace(/\/+$/, "");
    if (trimmed.includes(":generateContent")) {
      return trimmed;
    }
    return `${trimmed}/v1/publishers/google/models/${encodedModel}:generateContent`;
  }

  if (config.project) {
    const location = config.location || "global";
    const encodedProject = encodeURIComponent(config.project);
    const encodedLocation = encodeURIComponent(location);
    const base =
      location === "global"
        ? VERTEX_EXPRESS_BASE_URL
        : `https://${encodedLocation}-aiplatform.googleapis.com`;
    return `${base}/v1/projects/${encodedProject}/locations/${encodedLocation}/publishers/google/models/${encodedModel}:generateContent`;
  }

  return `${VERTEX_EXPRESS_BASE_URL}/v1/publishers/google/models/${encodedModel}:generateContent`;
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 3) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

interface CompactTurnEntry {
  readonly role: "user" | "assistant";
  readonly text: string;
}

export function buildCompactConversationTranscript(
  persistedMessages: ReadonlyArray<OrchestrationV2ConversationMessage>,
  currentTurn: VertexPromptSuggestionCurrentTurn,
  options?: {
    readonly maxMessages?: number;
    readonly maxTotalChars?: number;
    readonly maxMessageChars?: number;
  },
): string | null {
  const maxMessages = options?.maxMessages ?? DEFAULT_MAX_MESSAGES;
  const maxTotalChars = options?.maxTotalChars ?? DEFAULT_MAX_TOTAL_CHARS;
  const maxMessageChars = options?.maxMessageChars ?? DEFAULT_MAX_MESSAGE_CHARS;

  const entries: Array<CompactTurnEntry> = [];
  const seenAssistantIds = new Set<MessageId>();
  let sawCurrentRunUser = false;

  for (const message of persistedMessages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    if (message.delegatedCompletion !== undefined) continue;
    if (message.runId === currentTurn.runId && message.role === "user") {
      sawCurrentRunUser = true;
    }
    let text = message.text.trim();
    if (message.role === "assistant") {
      seenAssistantIds.add(message.id);
      const liveText = currentTurn.assistantMessages.get(message.id)?.trim();
      if (liveText && liveText.length >= text.length) {
        text = liveText;
      }
    }
    if (!text) continue;
    entries.push({ role: message.role, text });
  }

  if (!sawCurrentRunUser) {
    const userText = currentTurn.message.text.slice(currentTurn.inlineContextLength).trim();
    if (userText) {
      entries.push({ role: "user", text: userText });
    }
  }

  for (const [id, rawText] of currentTurn.assistantMessages) {
    if (seenAssistantIds.has(id)) continue;
    const text = rawText.trim();
    if (!text) continue;
    entries.push({ role: "assistant", text });
  }

  if (entries.length === 0) return null;

  // Keep the most recent turns within the character budget.
  const recent = entries.slice(-maxMessages);
  const selected: Array<string> = [];
  let remainingChars = maxTotalChars;

  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const entry = recent[index]!;
    const label = entry.role === "user" ? "User" : "Assistant";
    const budget = Math.min(maxMessageChars, remainingChars);
    if (budget < 32 && selected.length > 0) break;
    const formatted = `${label}: ${truncateText(entry.text, Math.max(32, budget))}`;
    selected.unshift(formatted);
    remainingChars -= formatted.length + 2;
    if (remainingChars <= 0) break;
  }

  return selected.join("\n\n");
}

export function sanitizeVertexPromptSuggestion(
  rawText: string,
  currentTurn: Pick<ProviderAdapterTurnInput, "message" | "inlineContextLength">,
): string | null {
  let suggestion = rawText.replace(/\s+/g, " ").trim();
  if (
    (suggestion.startsWith('"') && suggestion.endsWith('"')) ||
    (suggestion.startsWith("'") && suggestion.endsWith("'")) ||
    (suggestion.startsWith("`") && suggestion.endsWith("`"))
  ) {
    suggestion = suggestion.slice(1, -1).trim();
  }
  if (
    suggestion.length === 0 ||
    suggestion.length > MAX_SUGGESTION_CHARS ||
    suggestion.startsWith("Delegated task") ||
    repeatsAttachmentPrompt(currentTurn, suggestion)
  ) {
    return null;
  }
  return suggestion;
}

interface VertexGenerateContentResponse {
  readonly candidates?: ReadonlyArray<{
    readonly content?: {
      readonly parts?: ReadonlyArray<{
        readonly text?: string;
        readonly thought?: boolean;
      }>;
    };
  }>;
}

function extractVertexResponseText(payload: unknown): string {
  if (payload === null || typeof payload !== "object") return "";
  const candidates = (payload as VertexGenerateContentResponse).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return "";
  const parts = candidates[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((part) => typeof part?.text === "string" && part.thought !== true)
    .map((part) => part.text ?? "")
    .join("");
}

export function requestVertexPromptSuggestion(
  config: ResolvedVertexPromptSuggestionConfig,
  transcript: string,
  currentTurn: Pick<ProviderAdapterTurnInput, "message" | "inlineContextLength">,
  options?: {
    readonly fetchImpl?: typeof fetch;
    readonly timeout?: Duration.Input;
  },
): Effect.Effect<string | null> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeout = options?.timeout ?? VERTEX_REQUEST_TIMEOUT;
  const url = buildVertexGenerateContentUrl(config);
  const isGemini4 = config.model.startsWith("gemini-4");
  const isGemini3 = config.model.startsWith("gemini-3");
  const isPro = config.model.toLowerCase().includes("pro");
  let resolvedThinkingLevel: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH" | undefined;
  if (config.thinkingLevel !== "auto") {
    resolvedThinkingLevel = config.thinkingLevel.toUpperCase() as
      | "MINIMAL"
      | "LOW"
      | "MEDIUM"
      | "HIGH";
  } else if (isGemini4 || (isGemini3 && isPro)) {
    resolvedThinkingLevel = "LOW";
  } else if (isGemini3) {
    resolvedThinkingLevel = "MINIMAL";
  }

  const generationConfig: Record<string, unknown> = {
    // Gemini 4 / Pro count thinking tokens toward maxOutputTokens, so higher levels need headroom.
    maxOutputTokens:
      resolvedThinkingLevel === "HIGH"
        ? 2048
        : resolvedThinkingLevel === "LOW" || resolvedThinkingLevel === "MEDIUM"
          ? 1024
          : 256,
    temperature: 0.2,
  };
  if (resolvedThinkingLevel !== undefined) {
    generationConfig.thinkingConfig = {
      thinkingLevel: resolvedThinkingLevel,
      includeThoughts: false,
    };
  } else if (config.model.startsWith("gemini-2.5-")) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const body = JSON.stringify({
    systemInstruction: {
      parts: [{ text: VERTEX_PROMPT_SUGGESTION_PROMPT }],
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Recent conversation:\n\n${transcript}\n\nNext user message:`,
          },
        ],
      },
    ],
    generationConfig,
  });

  return Effect.tryPromise({
    try: async (signal) => {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": config.apiKey,
        },
        body,
        signal,
      });
      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(
          `Vertex AI prompt suggestion failed (${response.status}): ${errorText.slice(0, 200)}`,
        );
      }
      return (await response.json()) as unknown;
    },
    catch: (cause) => new VertexPromptSuggestionRequestError({ cause }),
  }).pipe(
    Effect.timeout(timeout),
    Effect.map((payload) =>
      sanitizeVertexPromptSuggestion(extractVertexResponseText(payload), currentTurn),
    ),
    Effect.catchCause((cause) =>
      Effect.logDebug("orchestration-v2.vertex-prompt-suggestion-failed", {
        model: config.model,
        cause,
      }).pipe(Effect.as(null)),
    ),
  );
}

const DETAILED_SUGGESTION_CATEGORIES: ReadonlySet<DetailedPromptSuggestionCategory> = new Set([
  "explain",
  "implement",
  "verify",
  "refine",
]);

function normalizeDetailedCategory(value: unknown): DetailedPromptSuggestionCategory {
  if (
    typeof value === "string" &&
    DETAILED_SUGGESTION_CATEGORIES.has(value as DetailedPromptSuggestionCategory)
  ) {
    return value as DetailedPromptSuggestionCategory;
  }
  return "implement";
}

export function buildDetailedConversationTranscript(
  persistedMessages: ReadonlyArray<OrchestrationV2ConversationMessage>,
  options?: {
    readonly maxMessages?: number;
    readonly maxTotalChars?: number;
    readonly maxMessageChars?: number;
  },
): string | null {
  const maxMessages = options?.maxMessages ?? DETAILED_MAX_MESSAGES;
  const maxTotalChars = options?.maxTotalChars ?? DETAILED_MAX_TOTAL_CHARS;
  const maxMessageChars = options?.maxMessageChars ?? DETAILED_MAX_MESSAGE_CHARS;

  const entries: Array<CompactTurnEntry> = [];
  for (const message of persistedMessages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    if (message.delegatedCompletion !== undefined) continue;
    const text = message.text.trim();
    if (!text) continue;
    entries.push({ role: message.role, text });
  }
  if (entries.length === 0) return null;

  const recent = entries.slice(-maxMessages);
  const selected: Array<string> = [];
  let remainingChars = maxTotalChars;

  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const entry = recent[index]!;
    const label = entry.role === "user" ? "User" : "Assistant";
    const budget = Math.min(maxMessageChars, remainingChars);
    if (budget < 64 && selected.length > 0) break;
    const formatted = `${label}: ${truncateText(entry.text, Math.max(64, budget))}`;
    selected.unshift(formatted);
    remainingChars -= formatted.length + 2;
    if (remainingChars <= 0) break;
  }

  return selected.join("\n\n");
}

export function parseDetailedVertexPromptSuggestions(
  rawText: string,
): ReadonlyArray<DetailedPromptSuggestionItem> {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced);
  } catch {
    return [];
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed !== null &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { suggestions?: unknown }).suggestions)
      ? (parsed as { suggestions: ReadonlyArray<unknown> }).suggestions
      : [];

  const items: Array<DetailedPromptSuggestionItem> = [];
  for (const entry of rawList) {
    if (entry === null || typeof entry !== "object") continue;
    const candidate = entry as { category?: unknown; title?: unknown; prompt?: unknown };
    const title =
      typeof candidate.title === "string" ? candidate.title.replace(/\s+/g, " ").trim() : "";
    const prompt = typeof candidate.prompt === "string" ? candidate.prompt.trim() : "";
    if (!title || !prompt) continue;
    items.push({
      category: normalizeDetailedCategory(candidate.category),
      title: truncateText(title, 100),
      prompt,
    });
    if (items.length >= MAX_DETAILED_SUGGESTIONS) break;
  }
  return items;
}

export function requestDetailedVertexPromptSuggestions(
  config: ResolvedVertexPromptSuggestionConfig,
  transcript: string | null,
  draft?: string,
  options?: {
    readonly fetchImpl?: typeof fetch;
    readonly timeout?: Duration.Input;
  },
): Effect.Effect<OrchestrationV2GenerateDetailedPromptSuggestionsResult> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeout = options?.timeout ?? VERTEX_DETAILED_REQUEST_TIMEOUT;
  const targetModel = config.detailedModel || config.model;
  const targetThinkingLevel = config.detailedThinkingLevel;
  const url = buildVertexGenerateContentUrl({
    model: targetModel,
    project: config.project,
    location: config.location,
    endpoint: config.endpoint,
  });
  const isGemini4 = targetModel.startsWith("gemini-4");
  const isGemini3 = targetModel.startsWith("gemini-3");
  const isPro = targetModel.toLowerCase().includes("pro");
  let resolvedThinkingLevel: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH" | undefined;
  if (targetThinkingLevel !== "auto") {
    resolvedThinkingLevel = targetThinkingLevel.toUpperCase() as
      | "MINIMAL"
      | "LOW"
      | "MEDIUM"
      | "HIGH";
  } else if (isGemini4 || (isGemini3 && isPro)) {
    resolvedThinkingLevel = "LOW";
  } else if (isGemini3) {
    resolvedThinkingLevel = "MINIMAL";
  }

  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: resolvedThinkingLevel === "HIGH" ? 4096 : 2048,
    temperature: 0.4,
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        suggestions: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              category: {
                type: "STRING",
                enum: ["explain", "implement", "verify", "refine"],
              },
              title: { type: "STRING" },
              prompt: { type: "STRING" },
            },
            required: ["category", "title", "prompt"],
          },
        },
      },
      required: ["suggestions"],
    },
  };
  if (resolvedThinkingLevel !== undefined) {
    generationConfig.thinkingConfig = {
      thinkingLevel: resolvedThinkingLevel,
      includeThoughts: false,
    };
  } else if (config.model.startsWith("gemini-2.5-")) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const trimmedDraft = draft?.trim() ?? "";
  const userSections: Array<string> = [];
  if (transcript) {
    userSections.push(`Recent conversation:\n\n${transcript}`);
  } else {
    userSections.push("Recent conversation:\n\n(New thread with no messages yet.)");
  }
  if (trimmedDraft) {
    userSections.push(`User's rough draft in the input box:\n\n${trimmedDraft}`);
  }
  userSections.push("Generate 3 to 4 detailed prompt suggestions as JSON.");

  const body = JSON.stringify({
    systemInstruction: {
      parts: [{ text: VERTEX_DETAILED_PROMPT_SUGGESTIONS_PROMPT }],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: userSections.join("\n\n") }],
      },
    ],
    generationConfig,
  });

  return Effect.tryPromise({
    try: async (signal) => {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": config.apiKey,
        },
        body,
        signal,
      });
      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new Error(
          `Vertex AI request failed (${response.status}): ${errorText.slice(0, 240)}`,
        );
      }
      return (await response.json()) as unknown;
    },
    catch: (cause) => (cause instanceof Error ? cause.message : "Failed to reach Vertex AI."),
  }).pipe(
    Effect.timeout(timeout),
    Effect.map((payload): OrchestrationV2GenerateDetailedPromptSuggestionsResult => {
      const suggestions = parseDetailedVertexPromptSuggestions(extractVertexResponseText(payload));
      if (suggestions.length === 0) {
        return {
          suggestions: [],
          error: "Vertex AI returned no usable prompt suggestions. Try again.",
        };
      }
      return { suggestions };
    }),
    Effect.catch((error) =>
      Effect.succeed<OrchestrationV2GenerateDetailedPromptSuggestionsResult>({
        suggestions: [],
        error: typeof error === "string" ? error : "Vertex AI request timed out. Try again.",
      }),
    ),
  );
}

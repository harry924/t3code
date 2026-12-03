import {
  DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
  MessageId,
  RunId,
  ThreadId,
  type OrchestrationV2ConversationMessage,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import { assert, describe, it } from "@effect/vitest";

import {
  buildCompactConversationTranscript,
  buildVertexGenerateContentUrl,
  requestVertexPromptSuggestion,
  resolveVertexPromptSuggestionConfig,
  sanitizeVertexPromptSuggestion,
  type VertexPromptSuggestionCurrentTurn,
} from "./VertexPromptSuggestion.ts";

const now = DateTime.makeUnsafe("2026-12-03T08:00:00.000Z");
const threadId = ThreadId.make("thread-1");
const run1 = RunId.make("run-1");
const run2 = RunId.make("run-2");

function makeMessage(
  overrides: Partial<Omit<OrchestrationV2ConversationMessage, "id">> & {
    readonly id: string;
    readonly role: "user" | "assistant" | "system";
    readonly text: string;
  },
): OrchestrationV2ConversationMessage {
  return {
    id: MessageId.make(overrides.id),
    threadId,
    runId: overrides.runId ?? run1,
    nodeId: null,
    role: overrides.role,
    text: overrides.text,
    attachments: overrides.attachments ?? [],
    streaming: false,
    createdBy:
      overrides.role === "user" ? "user" : overrides.role === "assistant" ? "agent" : "system",
    creationSource: overrides.role === "user" ? "web" : "provider",
    createdAt: now,
    updatedAt: now,
    ...(overrides.delegatedCompletion === undefined
      ? {}
      : { delegatedCompletion: overrides.delegatedCompletion }),
  };
}

function makeCurrentTurn(
  overrides?: Partial<VertexPromptSuggestionCurrentTurn>,
): VertexPromptSuggestionCurrentTurn {
  return {
    runId: overrides?.runId ?? run2,
    message: overrides?.message ?? {
      messageId: MessageId.make("msg-user-2"),
      text: "Fix the failing parser test",
      attachments: [],
      createdBy: "user",
      creationSource: "web",
    },
    ...(overrides?.inlineContextLength === undefined
      ? {}
      : { inlineContextLength: overrides.inlineContextLength }),
    assistantMessages: overrides?.assistantMessages ?? new Map(),
  };
}

describe("VertexPromptSuggestion", () => {
  it("resolves config from settings first, then env vars, and returns null without an API key", () => {
    assert.isNull(
      resolveVertexPromptSuggestionConfig(
        { apiKey: "", model: "", project: "", location: "", endpoint: "" },
        {},
      ),
    );

    const fromEnv = resolveVertexPromptSuggestionConfig(
      { apiKey: "", model: "", project: "", location: "", endpoint: "" },
      {
        VERTEX_API_KEY: "AQ.env-key",
        T3_VERTEX_PROMPT_SUGGESTION_MODEL: "gemini-2.5-flash",
      },
    );
    assert.deepEqual(fromEnv, {
      apiKey: "AQ.env-key",
      model: "gemini-2.5-flash",
      thinkingLevel: "auto",
      project: "",
      location: "",
      endpoint: "",
    });

    const fromSettings = resolveVertexPromptSuggestionConfig(
      {
        apiKey: "AQ.settings-key",
        model: "",
        project: "my-proj",
        location: "us-central1",
        endpoint: "",
      },
      {
        T3_VERTEX_API_KEY: "AQ.env-key",
      },
    );
    assert.deepEqual(fromSettings, {
      apiKey: "AQ.settings-key",
      model: DEFAULT_PROMPT_SUGGESTIONS_VERTEX_MODEL,
      thinkingLevel: "auto",
      project: "my-proj",
      location: "us-central1",
      endpoint: "",
    });
  });

  it("builds Express Mode, regional, global, and custom endpoint URLs", () => {
    assert.equal(
      buildVertexGenerateContentUrl({
        model: "gemini-2.5-flash-lite",
        project: "",
        location: "",
        endpoint: "",
      }),
      "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash-lite:generateContent",
    );

    assert.equal(
      buildVertexGenerateContentUrl({
        model: "gemini-2.5-flash-lite",
        project: "proj-1",
        location: "us-central1",
        endpoint: "",
      }),
      "https://us-central1-aiplatform.googleapis.com/v1/projects/proj-1/locations/us-central1/publishers/google/models/gemini-2.5-flash-lite:generateContent",
    );

    assert.equal(
      buildVertexGenerateContentUrl({
        model: "gemini-2.5-flash-lite",
        project: "proj-1",
        location: "global",
        endpoint: "",
      }),
      "https://aiplatform.googleapis.com/v1/projects/proj-1/locations/global/publishers/google/models/gemini-2.5-flash-lite:generateContent",
    );

    assert.equal(
      buildVertexGenerateContentUrl({
        model: "gemini-4-hydrogen",
        project: "proj-1",
        location: "",
        endpoint: "",
      }),
      "https://aiplatform.googleapis.com/v1/projects/proj-1/locations/global/publishers/google/models/gemini-4-hydrogen:generateContent",
    );

    assert.equal(
      buildVertexGenerateContentUrl({
        model: "gemini-2.5-flash-lite",
        project: "",
        location: "",
        endpoint: "https://proxy.example.com/vertex/",
      }),
      "https://proxy.example.com/vertex/v1/publishers/google/models/gemini-2.5-flash-lite:generateContent",
    );
  });

  it("merges persisted messages with live assistant text and respects budgets", () => {
    const persisted = [
      makeMessage({ id: "u1", role: "user", text: "Add unit tests for parser", runId: run1 }),
      makeMessage({
        id: "a1",
        role: "assistant",
        text: "Added parser tests and ran vitest.",
        runId: run1,
      }),
      makeMessage({ id: "sys", role: "system", text: "System notice", runId: run1 }),
    ];
    const currentTurn = makeCurrentTurn({
      runId: run2,
      message: {
        messageId: MessageId.make("u2"),
        text: "PREFIX:Now update the docs",
        attachments: [],
        createdBy: "user",
        creationSource: "web",
      },
      inlineContextLength: "PREFIX:".length,
      assistantMessages: new Map([[MessageId.make("a2"), "Updated README with the new flags."]]),
    });

    const transcript = buildCompactConversationTranscript(persisted, currentTurn);
    assert.equal(
      transcript,
      [
        "User: Add unit tests for parser",
        "Assistant: Added parser tests and ran vitest.",
        "User: Now update the docs",
        "Assistant: Updated README with the new flags.",
      ].join("\n\n"),
    );
  });

  it("sanitizes suggestions and rejects empty, delegated, or attachment-repeating replies", () => {
    const turn = makeCurrentTurn({
      message: {
        messageId: MessageId.make("u2"),
        text: "describe this screenshot",
        createdBy: "user",
        creationSource: "web",
        attachments: [
          {
            type: "image",
            id: "att-1",
            name: "screen.png",
            mimeType: "image/png",
            sizeBytes: 123,
          },
        ],
      },
    });

    assert.equal(
      sanitizeVertexPromptSuggestion('  "Run the full test suite" \n ', turn),
      "Run the full test suite",
    );
    assert.isNull(sanitizeVertexPromptSuggestion("   ", turn));
    assert.isNull(sanitizeVertexPromptSuggestion("Delegated task completed", turn));
    assert.isNull(sanitizeVertexPromptSuggestion("Describe this screenshot", turn));
    assert.isNull(sanitizeVertexPromptSuggestion("a".repeat(201), turn));
  });

  it.effect("requests a prompt suggestion from Vertex AI and aborts on fiber interruption", () =>
    Effect.gen(function* () {
      let capturedUrl = "";
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: Record<string, unknown> = {};

      const mockFetch: typeof fetch = async (input, init) => {
        capturedUrl = String(input);
        capturedHeaders = (init?.headers as Record<string, string>) ?? {};
        capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: "internal thought", thought: true },
                    { text: "  Run pnpm typecheck and commit  " },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };

      const suggestion = yield* requestVertexPromptSuggestion(
        {
          apiKey: "AQ.test-key",
          model: "gemini-3.1-flash-lite",
          thinkingLevel: "auto",
          project: "",
          location: "",
          endpoint: "",
        },
        "User: Implement feature\n\nAssistant: Done implementing feature.",
        makeCurrentTurn(),
        { fetchImpl: mockFetch },
      );

      assert.equal(suggestion, "Run pnpm typecheck and commit");
      assert.equal(
        capturedUrl,
        "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.1-flash-lite:generateContent",
      );
      assert.equal(capturedHeaders["x-goog-api-key"], "AQ.test-key");
      assert.deepEqual((capturedBody.generationConfig as Record<string, unknown>).thinkingConfig, {
        thinkingLevel: "MINIMAL",
        includeThoughts: false,
      });

      const gemini4Suggestion = yield* requestVertexPromptSuggestion(
        {
          apiKey: "AQ.test-key",
          model: "gemini-4-hydrogen",
          thinkingLevel: "auto",
          project: "70144859237",
          location: "",
          endpoint: "",
        },
        "User: Implement feature\n\nAssistant: Done implementing feature.",
        makeCurrentTurn(),
        { fetchImpl: mockFetch },
      );
      assert.equal(gemini4Suggestion, "Run pnpm typecheck and commit");
      assert.equal(
        capturedUrl,
        "https://aiplatform.googleapis.com/v1/projects/70144859237/locations/global/publishers/google/models/gemini-4-hydrogen:generateContent",
      );
      assert.deepEqual((capturedBody.generationConfig as Record<string, unknown>).thinkingConfig, {
        thinkingLevel: "LOW",
        includeThoughts: false,
      });
      assert.equal(
        (capturedBody.generationConfig as Record<string, unknown>).maxOutputTokens,
        1024,
      );

      // Verify interruption aborts the in-flight HTTP request
      const started = yield* Deferred.make<void>();
      let aborted = false;
      const hangingFetch: typeof fetch = (_input, init) => {
        Deferred.doneUnsafe(started, Exit.void);
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("aborted"));
          });
        });
      };

      const fiber = yield* Effect.forkChild(
        requestVertexPromptSuggestion(
          {
            apiKey: "AQ.test-key",
            model: "gemini-2.5-flash-lite",
            thinkingLevel: "auto",
            project: "",
            location: "",
            endpoint: "",
          },
          "User: Hi\n\nAssistant: Hello",
          makeCurrentTurn(),
          { fetchImpl: hangingFetch },
        ),
      );
      yield* Deferred.await(started);
      yield* Fiber.interrupt(fiber);
      assert.isTrue(aborted);
    }),
  );
});

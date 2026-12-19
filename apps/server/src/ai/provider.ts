import { generateText, streamText } from "ai";

export interface AiRequest {
  system: string;
  prompt: string;
  signal?: AbortSignal;
}

/** The only surface the orchestrator needs from an LLM. Swappable in tests. */
export interface AiProvider {
  /** False when credentials are missing, so we can fail with a helpful message. */
  isConfigured(): boolean;
  /** Streams the reply as text chunks. */
  stream(req: AiRequest): AsyncIterable<string>;
  /** One-shot completion (used for summaries). */
  complete(req: AiRequest): Promise<string>;
}

/** Default model on the Vercel AI Gateway. Override with AI_MODEL / AI_SUMMARY_MODEL. */
const DEFAULT_MODEL = "mistral/mistral-5-nano";

/** Vercel AI Gateway via the AI SDK. Auth: AI_GATEWAY_API_KEY (or OIDC on Vercel). */
export function createGatewayProvider(): AiProvider {
  const replyModel = process.env.AI_MODEL ?? DEFAULT_MODEL;
  const summaryModel = process.env.AI_SUMMARY_MODEL ?? replyModel;

  return {
    isConfigured: () => Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN),

    async *stream({ system, prompt, signal }) {
      const result = streamText({ model: replyModel, system, prompt, abortSignal: signal });
      for await (const part of result.fullStream) {
        if (part.type === "text-delta") yield part.text;
        else if (part.type === "error") {
          throw part.error instanceof Error ? part.error : new Error(String(part.error));
        }
      }
    },

    async complete({ system, prompt, signal }) {
      const { text } = await generateText({ model: summaryModel, system, prompt, abortSignal: signal });
      return text;
    },
  };
}

import { generateText, isStepCount, streamText, tool, type ToolSet } from "ai";
import type { ZodType } from "zod";

/** A function the model may call. Provider-neutral so tests can drive tools without a model. */
export interface AiTool {
  name: string;
  description: string;
  parameters: ZodType;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  execute(args: any): Promise<string>;
}

export interface AiRequest {
  system: string;
  prompt: string;
  signal?: AbortSignal;
  /** Tools the model can call while streaming. The provider runs them and feeds results back. */
  tools?: AiTool[];
}

/** Model -> tool result -> model round trips allowed per reply. */
const MAX_STEPS = 6;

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

    async *stream({ system, prompt, signal, tools }) {
      const toolSet: ToolSet | undefined = tools?.length
        ? Object.fromEntries(
            tools.map((t) => [t.name, tool({ description: t.description, inputSchema: t.parameters, execute: t.execute })]),
          )
        : undefined;
      const result = streamText({
        model: replyModel,
        system,
        prompt,
        abortSignal: signal,
        tools: toolSet,
        stopWhen: toolSet ? isStepCount(MAX_STEPS) : undefined,
      });
      let wroteText = false;
      for await (const part of result.fullStream) {
        if (part.type === "text-delta") {
          wroteText = true;
          yield part.text;
        } else if (part.type === "start-step" && wroteText) {
          // Text before and after a tool call would otherwise run together.
          yield "\n\n";
        } else if (part.type === "error") {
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

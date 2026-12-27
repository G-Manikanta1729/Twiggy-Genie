import Groq from "groq-sdk";
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "groq-sdk/resources/chat/completions";
import { env } from "../../config/env";
import {
  classifyHttpFailure,
  ProviderAttemptError,
  type AiProviderAdapter,
  type GenerateProviderTurnParams,
  type NormalizedMessage,
  type NormalizedToolCall,
  type ProviderTurnResult,
} from "./types";

function toGroqMessages(
  messages: NormalizedMessage[],
): ChatCompletionMessageParam[] {
  return messages.map((m): ChatCompletionMessageParam => {
    if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
      return {
        role: "assistant",
        content: m.content || null,
        tool_calls: m.tool_calls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: {
            name: tc.name,
            arguments: tc.argumentsJson || "{}",
          },
        })),
      };
    }
    if (m.role === "tool") {
      return {
        role: "tool",
        tool_call_id: m.tool_call_id ?? "call_0",
        content: m.content ?? "{}",
      };
    }
    if (m.role === "system") {
      return { role: "system", content: m.content ?? "" };
    }
    if (m.role === "assistant") {
      return { role: "assistant", content: m.content ?? "" };
    }
    return { role: "user", content: m.content ?? "" };
  });
}

export const groqProviderAdapter: AiProviderAdapter = {
  name: "groq",

  isConfigured(): boolean {
    return Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.trim().length >= 10);
  },

  async generateTurn(
    params: GenerateProviderTurnParams,
  ): Promise<ProviderTurnResult> {
    if (!this.isConfigured()) {
      throw new ProviderAttemptError({
        provider: "groq",
        category: "not_configured",
        retryable: false,
        message: "GROQ_API_KEY is not configured on the server.",
      });
    }

    if (params.signal?.aborted) {
      throw new ProviderAttemptError({
        provider: "groq",
        category: "client_aborted",
        retryable: false,
        message: "Request aborted by client",
      });
    }

    const groq = new Groq({ apiKey: env.GROQ_API_KEY });
    const model = params.modelOverride?.trim() || env.GROQ_MODEL;
    const groqMessages = toGroqMessages(params.messages);
    const groqTools: ChatCompletionTool[] = params.tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));

    const maxAttempts = params.enableSingleProvider429Retry ? 4 : 1;
    let stream;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        stream = await groq.chat.completions.create(
          {
            model,
            messages: groqMessages,
            tools: groqTools,
            tool_choice: "auto",
            temperature: 0.2,
            max_tokens: 1024,
            stream: true,
          },
          params.signal ? { signal: params.signal } : undefined,
        );
        break;
      } catch (err) {
        if (params.signal?.aborted) {
          throw new ProviderAttemptError({
            provider: "groq",
            category: "client_aborted",
            retryable: false,
            message: "Request aborted by client",
          });
        }
        const status = (err as { status?: number } | null)?.status;
        if (
          params.enableSingleProvider429Retry &&
          status === 429 &&
          attempt < maxAttempts - 1
        ) {
          await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
          continue;
        }
        const rawMessage = err instanceof Error ? err.message : String(err);
        throw classifyHttpFailure({
          provider: "groq",
          statusCode: status,
          rawMessage,
        });
      }
    }

    if (!stream) {
      throw new ProviderAttemptError({
        provider: "groq",
        category: "provider_error",
        retryable: true,
        message: "Groq stream unavailable",
      });
    }

    let roundText = "";
    const toolCallsByIndex = new Map<number, NormalizedToolCall>();

    try {
      for await (const chunk of stream) {
        if (params.signal?.aborted) {
          throw new ProviderAttemptError({
            provider: "groq",
            category: "client_aborted",
            retryable: false,
            message: "Request aborted by client",
          });
        }

        const choice = chunk.choices[0];
        if (!choice) continue;

        const delta = choice.delta;
        if (delta?.content) {
          roundText += delta.content;
          params.onToken(delta.content);
        }

        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            const existing = toolCallsByIndex.get(tc.index) ?? {
              id: tc.id ?? `call_groq_${tc.index}`,
              name: tc.function?.name ?? "",
              argumentsJson: "",
            };
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.name = tc.function.name;
            if (tc.function?.arguments) {
              existing.argumentsJson += tc.function.arguments;
            }
            toolCallsByIndex.set(tc.index, existing);
          }
        }
      }
    } catch (err) {
      if (err instanceof ProviderAttemptError) throw err;
      if (params.signal?.aborted) {
        throw new ProviderAttemptError({
          provider: "groq",
          category: "client_aborted",
          retryable: false,
          message: "Request aborted by client",
        });
      }
      const status = (err as { status?: number } | null)?.status;
      throw new ProviderAttemptError({
        provider: "groq",
        category: status === 429 ? "rate_limit_exceeded" : "stream_error",
        retryable: true,
        statusCode: status,
        message: err instanceof Error ? err.message : "Groq stream interrupted",
      });
    }

    const toolCalls = Array.from(toolCallsByIndex.values()).filter(
      (tc) => tc.name.trim().length > 0,
    );
    if (toolCalls.length === 0 && roundText.trim().length === 0) {
      throw new ProviderAttemptError({
        provider: "groq",
        category: "invalid_response",
        retryable: true,
        message: "Groq returned an empty response",
      });
    }

    return {
      text: roundText,
      toolCalls,
      model,
    };
  },
};

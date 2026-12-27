import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().min(1, "DIRECT_URL is required").optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  JWT_EXPIRES_IN: z.string().min(1).default("7d"),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : "openai/gpt-oss-20b")),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : "gemini-2.5-flash")),
  OPENROUTER_API_KEY: z
    .string()
    .optional()
    .transform((v) => {
      const candidate = v?.trim() || process.env.OpenRouter_API_KEY?.trim();
      return candidate && candidate.length > 0 ? candidate : undefined;
    }),
  OPENROUTER_MODEL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : "openrouter/free")),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;

if (env.NODE_ENV === "production" && env.JWT_SECRET.length < 32) {
  throw new Error(
    "JWT_SECRET must be at least 32 characters long in production",
  );
}

export const corsOrigins = env.CORS_ORIGIN.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

export function isFreeOpenRouterModel(model: string): boolean {
  const normalized = model.trim().toLowerCase();
  return (
    normalized === "openrouter/free" ||
    (normalized.length > 5 && normalized.endsWith(":free"))
  );
}

export function validateAiProviderStartupConfig(): {
  groqConfigured: boolean;
  geminiConfigured: boolean;
  openrouterConfigured: boolean;
  openrouterModelAllowed: boolean;
} {
  const groqConfigured = Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.trim().length >= 10);
  const geminiConfigured = Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length >= 10);
  const openrouterConfigured = Boolean(
    env.OPENROUTER_API_KEY && env.OPENROUTER_API_KEY.trim().length >= 10,
  );
  const openrouterModelAllowed = isFreeOpenRouterModel(env.OPENROUTER_MODEL);

  if (openrouterConfigured && !openrouterModelAllowed) {
    console.warn(
      `[Sprout AI] Configured OPENROUTER_MODEL (${env.OPENROUTER_MODEL}) is not an explicit free model; paid OpenRouter models are blocked.`,
    );
  }
  if (!groqConfigured) {
    console.warn("[Sprout AI] Groq provider is not configured and will be skipped.");
  }
  if (!geminiConfigured) {
    console.warn("[Sprout AI] Gemini provider is not configured and will be skipped.");
  }
  if (!openrouterConfigured) {
    console.warn("[Sprout AI] OpenRouter provider is not configured and will be skipped.");
  }

  return {
    groqConfigured,
    geminiConfigured,
    openrouterConfigured,
    openrouterModelAllowed,
  };
}

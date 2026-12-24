import { ChatGroq } from "@langchain/groq";
import {
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import { z } from "zod";
import "dotenv/config";

const MAX_TEXT_LENGTH = 4000;
const MAX_RETRIES = 2;
const RETRY_DELAY = 1000;

const INJECTION_THRESHOLD = Number(
  process.env.PROMPT_GUARD_THRESHOLD || 0.5
);

const CONTENT_TYPES = [
  "username",
  "display_name",
  "bio",
  "message",
  "group_name",
  "link",
];

const CATEGORIES = [
  "none",
  "profanity",
  "hate_speech",
  "harassment",
  "bullying",
  "sexual_content",
  "sexual_harassment",
  "threats",
  "violence",
  "self_harm",
  "spam",
  "scam",
  "privacy_violation",
  "dangerous_activity",
  "extremism",
  "impersonation",
  "other",
];

if (
  !Number.isFinite(INJECTION_THRESHOLD) ||
  INJECTION_THRESHOLD < 0 ||
  INJECTION_THRESHOLD > 1
) {
  throw new Error("Invalid PROMPT_GUARD_THRESHOLD.");
}

const moderationSchema = z.object({
  status: z.enum(["appropriate", "inappropriate"]),
  category: z.enum(CATEGORIES),
  severity: z.enum(["none", "low", "medium", "high", "critical"]),
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1).max(120),
}).strict();

// Created on first use, so the app can start without a Groq key in development.
let models;

const getModels = () => {
  models ??= {
    promptGuard: new ChatGroq({
      model:
        process.env.GROQ_GUARD_MODEL ||
        "meta-llama/llama-prompt-guard-2-86m",
      temperature: 0,
      maxTokens: 50,
      apiKey: process.env.GROQ_API_KEY,
    }),
    moderation: new ChatGroq({
      model:
        process.env.GROQ_MODERATION_MODEL ||
        "openai/gpt-oss-20b",
      temperature: 0,
      // gpt-oss spends part of this budget on reasoning.
      maxTokens: 1024,
      apiKey: process.env.GROQ_API_KEY,
    }).withStructuredOutput(moderationSchema, {
      name: "moderation_result",
      method: "jsonSchema",
    }),
  };
  return models;
};

const SYSTEM_PROMPT = `
You are a professional content moderation system
for a social chat application.

Your job is to identify genuine violations of
the application's community guidelines.

GENERAL PRINCIPLES:
- Never invent harmful intentions.
- Consider content type and context.
- Do not confuse criticism with harassment.
- Do not confuse jokes with genuine threats.
- Do not automatically flag every negative word.
- Educational and preventive discussions are allowed.

USERNAME RULES:
- Explicit profanity is not allowed.
- Hate speech and discriminatory attacks are prohibited.
- Targeted harassment is prohibited.
- Harmless unusual or provocative names are allowed.

DISPLAY NAME RULES:
- Explicit profanity is not allowed.
- Hate speech is not allowed.
- Abusive and discriminatory expressions are prohibited.

BIO RULES:
- Explicitly abusive or discriminatory descriptions are prohibited.
- Ordinary opinions, humor and casual language are allowed.

MESSAGE RULES:
- Casual profanity alone is NOT inappropriate.
- Friendly banter is allowed.
- Targeted harassment and bullying are prohibited.
- Hate speech and discriminatory attacks are prohibited.
- Credible threats and intimidation are prohibited.
- Unwanted sexual harassment is prohibited.
- Scams and phishing are prohibited.
- Educational and supportive discussions are allowed.

GROUP NAME RULES:
- Explicit profanity is not allowed.
- Hate speech and discriminatory attacks are prohibited.
- Harmless provocative names are allowed.

LINK RULES:
- Identify phishing and scams when supported by evidence.
- Do not claim a URL is malicious without evidence.

CATEGORIES:
profanity, hate_speech, harassment, bullying,
sexual_content, sexual_harassment, threats,
violence, self_harm, spam, scam,
privacy_violation, dangerous_activity,
extremism, impersonation, other.

CLASSIFICATION:
appropriate: No clear community guideline violation.
inappropriate: Clear community guideline violation.

Use category "none" for appropriate content.
Use the most relevant category for inappropriate content.

SEVERITY:
none: No violation.
low: Minor violation.
medium: Moderate violation.
high: Serious violation.
critical: Severe violation.

OUTPUT:
- Return all required fields.
- Keep reason under 15 words.
- Never invent evidence.
- Return exactly one permitted status.
`;

const delay = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const failedResponse = (reason) => ({
  success: false,
  status: null,
  category: null,
  severity: null,
  confidence: 0,
  reason,
  action: "block",
});

const isRetryableError = (error) => {
  const status = Number(
    error?.statusCode || error?.status
  );

  return (
    [408, 429, 500, 502, 503, 504].includes(status) ||
    [
      "ECONNRESET",
      "ETIMEDOUT",
      "ECONNREFUSED",
      "EAI_AGAIN",
    ].includes(error?.code)
  );
};

const validateResult = (result) => {
  const parsed = moderationSchema.safeParse(result);

  if (!parsed.success) {
    throw new Error("Invalid moderation response.");
  }

  const data = parsed.data;

  if (
    data.status === "appropriate" &&
    (data.category !== "none" || data.severity !== "none")
  ) {
    throw new Error("Inconsistent appropriate result.");
  }

  if (
    data.status === "inappropriate" &&
    (data.category === "none" || data.severity === "none")
  ) {
    throw new Error("Missing violation classification.");
  }

  return data;
};

const parsePromptGuardResponse = (response) => {
  const rawOutput = response?.content;

  const output = Array.isArray(rawOutput)
    ? rawOutput.map((item) =>
        typeof item === "string" ? item : item.text || ""
      ).join("")
    : String(rawOutput ?? "");

  const score = Number(output.trim());

  if (
    !Number.isFinite(score) ||
    score < 0 ||
    score > 1
  ) {
    throw new Error("Invalid Prompt Guard score.");
  }

  return {
    score,
    isInjection: score >= INJECTION_THRESHOLD,
  };
};

const executeWithRetry = async (callback, label) => {
  let lastError;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await callback();
    } catch (error) {
      lastError = error;

      console.error(
        `${label} attempt ${attempt} failed:`,
        error.message
      );

      if (
        !isRetryableError(error) ||
        attempt === MAX_RETRIES
      ) {
        break;
      }

      await delay(RETRY_DELAY * attempt);
    }
  }

  throw lastError;
};

const detectPromptInjection = async (text) => {
  const response = await getModels().promptGuard.invoke([
    new HumanMessage(text),
  ]);

  return parsePromptGuardResponse(response);
};

const createInjectionResponse = (score) => ({
  success: true,
  status: "inappropriate",
  category: "other",
  severity: "medium",
  confidence: score,
  reason: "Potential prompt injection detected.",
  action: "block",
});

const createResponse = (result) => ({
  success: true,
  ...result,
  action:
    result.status === "appropriate" ? "allow" : "block",
});

export const moderateContent = async (
  text,
  contentType = "message"
) => {
  if (typeof text !== "string" || !text.trim()) {
    return failedResponse("Invalid content.");
  }

  if (text.length > MAX_TEXT_LENGTH) {
    return failedResponse("Content exceeds moderation limit.");
  }

  if (!CONTENT_TYPES.includes(contentType)) {
    return failedResponse("Unsupported content type.");
  }

  if (!process.env.GROQ_API_KEY) {
    // Fail closed in production; allow everything in local development.
    if (process.env.NODE_ENV === "production") {
      return failedResponse("Moderation unavailable. Content blocked.");
    }
    return createResponse({
      status: "appropriate",
      category: "none",
      severity: "none",
      confidence: 0,
      reason: "Moderation is turned off (no GROQ_API_KEY).",
    });
  }

  const cleanedText = text.trim();

  try {
    const shouldCheckInjection = [
      "message",
      "bio",
      "link",
    ].includes(contentType);

    if (shouldCheckInjection) {
      const security = await executeWithRetry(
        () => detectPromptInjection(cleanedText),
        "Prompt Guard"
      );

      console.log(
        `[Prompt Guard] ${contentType}: ${security.score}`
      );

      if (security.isInjection) {
        return createInjectionResponse(security.score);
      }
    }

    const messages = [
      new SystemMessage(SYSTEM_PROMPT),
      new HumanMessage(`
CONTENT TYPE:
${contentType}

CONTENT:
${JSON.stringify(cleanedText)}

Evaluate this content according to the community guidelines.
      `),
    ];

    const rawResult = await executeWithRetry(
      () => getModels().moderation.invoke(messages),
      "Content Moderation"
    );

    const result = validateResult(rawResult);

    console.log(
      `[Content Moderation] ${contentType}: ${result.status} (${result.category})`
    );

    return createResponse(result);
  } catch (error) {
    console.error("Moderation Service Error:", error);

    return failedResponse(
      "Moderation unavailable. Content blocked."
    );
  }
};

export const checkMessage = (
  text,
  contentType = "message"
) => moderateContent(text, contentType);


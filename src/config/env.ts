import dotenv from 'dotenv';

dotenv.config();

if (!process.env.BOT_TOKEN) {
  throw new Error('BOT_TOKEN is not defined in .env');
}

const telegramApiRoot = (
  process.env.TELEGRAM_API_ROOT || 'https://xn--g1aa2ef.xn--p1acf'
).replace(/\/+$/, '');

export const config = {
  botToken: process.env.BOT_TOKEN,
  telegram: {
    apiRoot: telegramApiRoot,
  },
  prompts: {
    templatesPath: process.env.PROMPT_TEMPLATES_PATH,
  },
  llm: {
    provider: (process.env.LLM_PROVIDER || 'openai') as 'openai' | 'yandex' | 'perplexity' | 'openrouter' | 'gemini',
  },
  openai: {
    apiKey: process.env.OPENAI_API_KEY,
    baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    defaultModel: process.env.OPENAI_MODEL || 'gpt-4o',
  },
  yandex: {
    apiKey: process.env.YANDEX_API_KEY,
    folderId: process.env.YANDEX_FOLDER_ID,
    // YandexGPT Pro usually
    defaultModel: process.env.YANDEX_MODEL || 'yandexgpt/latest',
  },
  perplexity: {
    apiKey: process.env.PERPLEXITY_API_KEY,
    baseUrl: 'https://api.perplexity.ai',
    defaultModel: process.env.PERPLEXITY_MODEL || 'llama-3.1-sonar-small-128k-online',
  },
  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY,
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: process.env.OPENROUTER_MODEL || 'openai/gpt-3.5-turbo',
  },
  gemini: {
    credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS,
    projectId: process.env.GOOGLE_CLOUD_PROJECT,
    location: process.env.GOOGLE_CLOUD_LOCATION || 'us-central1',
    defaultModel: process.env.GEMINI_MODEL || 'gemini-3-flash-preview',
  }
};

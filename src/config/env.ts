import dotenv from 'dotenv';

dotenv.config();

if (!process.env.BOT_TOKEN) {
  throw new Error('BOT_TOKEN is not defined in .env');
}

if (!process.env.OPENAI_API_KEY) {
  throw new Error('OPENAI_API_KEY is not defined in .env');
}

export const config = {
  botToken: process.env.BOT_TOKEN,
  llm: {
    provider: (process.env.LLM_PROVIDER || 'openai') as 'openai' | 'yandex' | 'perplexity' | 'openrouter',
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
  }
};

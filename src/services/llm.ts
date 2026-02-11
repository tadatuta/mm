import OpenAI from 'openai';
import { config } from '../config/env';
import type { ExpertRole } from '../domain/expert';
import { logger } from '../utils/logger';
import { ILLMProvider, LLMMessage } from './providers/interfaces';
import { OpenAIProvider } from './providers/OpenAIProvider';
import { YandexProvider } from './providers/YandexProvider';
import { GeminiProvider } from './providers/GeminiProvider';
import { Message } from './database';
import {
  buildExpertGoalPrompt,
  buildExtractFactsPrompt,
  buildRefineExpertsPrompt,
  buildSuggestExpertsPrompt,
  buildSummaryPrompt,
} from './prompts';

export interface SuggestExpertsResponse {
  experts: ExpertRole[];
  questions?: string[];
  isFallback?: boolean;
}

export type { ExpertRole } from '../domain/expert';

/**
 * Извлекает JSON из ответа LLM, который может быть обёрнут в ```json блоки
 * или содержать текст до/после JSON.
 */
export function extractJson(raw: string): unknown {
  const tryParse = (value: string): unknown => JSON.parse(value);

  const parseJsonFragment = (value: string): unknown | undefined => {
    const openingChars = new Set(['{', '[']);
    const matchingChar: Record<string, string> = {
      '{': '}',
      '[': ']',
    };

    outerLoop:
    for (let start = 0; start < value.length; start++) {
      const firstChar = value[start];
      if (!openingChars.has(firstChar)) continue;

      const stack: string[] = [firstChar];
      let inString = false;
      let isEscaped = false;

      for (let i = start + 1; i < value.length; i++) {
        const currentChar = value[i];

        if (inString) {
          if (isEscaped) {
            isEscaped = false;
            continue;
          }

          if (currentChar === '\\') {
            isEscaped = true;
            continue;
          }

          if (currentChar === '"') {
            inString = false;
          }
          continue;
        }

        if (currentChar === '"') {
          inString = true;
          continue;
        }

        if (openingChars.has(currentChar)) {
          stack.push(currentChar);
          continue;
        }

        if (currentChar === '}' || currentChar === ']') {
          const opening = stack.pop();
          if (!opening || matchingChar[opening] !== currentChar) {
            break;
          }

          if (stack.length === 0) {
            const fragment = value.slice(start, i + 1);
            try {
              return tryParse(fragment);
            } catch {
              continue outerLoop;
            }
          }
        }
      }
    }

    return undefined;
  };

  // Убираем markdown code fences
  let cleaned = raw.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    return tryParse(cleaned);
  } catch {
    const parsedFragment = parseJsonFragment(cleaned);
    if (parsedFragment !== undefined) {
      return parsedFragment;
    }
  }

  // Последний шанс — бросаем исходную ошибку парсинга
  return tryParse(cleaned);
}

export class LlmService {
  private provider: ILLMProvider;

  constructor(provider?: ILLMProvider) {
    this.provider = provider || this.createProvider();
  }

  private createProvider(): ILLMProvider {
    switch (config.llm.provider) {
      case 'yandex':
        if (!config.yandex.apiKey || !config.yandex.folderId) {
          throw new Error('Yandex Cloud credentials missing');
        }
        return new YandexProvider(
          config.yandex.apiKey,
          config.yandex.folderId,
          config.yandex.defaultModel
        );

      case 'openrouter':
        if (!config.openrouter.apiKey) {
          throw new Error('OpenRouter API Key missing');
        }
        return new OpenAIProvider(
          config.openrouter.apiKey,
          config.openrouter.baseUrl,
          config.openrouter.defaultModel
        );

      case 'perplexity':
        if (!config.perplexity.apiKey) {
          throw new Error('Perplexity API Key missing');
        }
        return new OpenAIProvider(
          config.perplexity.apiKey,
          config.perplexity.baseUrl,
          config.perplexity.defaultModel,
          { ignoreJsonMode: true }
        );

      case 'gemini':
        if (!config.gemini.projectId) {
          throw new Error('Google Cloud project ID missing');
        }
        if (!config.gemini.credentialsPath) {
          throw new Error('GOOGLE_APPLICATION_CREDENTIALS missing');
        }
        return new GeminiProvider(
          config.gemini.projectId,
          config.gemini.location,
          config.gemini.defaultModel
        );

      case 'openai':
      default:
        if (!config.openai.apiKey) {
          throw new Error('OpenAI API Key missing');
        }
        return new OpenAIProvider(
          config.openai.apiKey,
          config.openai.baseUrl,
          config.openai.defaultModel
        );
    }
  }

  // Базовый метод для отправки запроса
  async chatCompletion(messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[]): Promise<string> {
    const llmMessages: LLMMessage[] = messages.map(m => ({
      role: m.role as 'system' | 'user' | 'assistant',
      content: typeof m.content === 'string' ? m.content : '' // Simplified for now
    }));

    try {
      const response = await this.provider.chat(llmMessages);
      logger.debug('Chat completion success', { responseLength: response.length });
      return response;
    } catch (error) {
      logger.error('LLM API Error:', error);
      throw new Error('Failed to get response from LLM');
    }
  }



  // Анализ проблемы и подбор экспертов
  async suggestExperts(problemDescription: string, facts: string = ''): Promise<SuggestExpertsResponse> {
    const systemPrompt = buildSuggestExpertsPrompt(facts);

    try {
      logger.debug('Suggesting experts for problem', { problemDescription });
      const response = await this.provider.chat(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: problemDescription }
        ],
        { jsonMode: true }
      );

      if (!response) {
        logger.warn('Empty response from LLM for suggestExperts');
        return { experts: [] };
      }

      const parsed = extractJson(response) as Record<string, unknown>;

      if (parsed.questions && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
        logger.debug('LLM asked clarifying questions', { count: parsed.questions.length });
        return { experts: [], questions: parsed.questions };
      }

      logger.debug('Experts suggested successfully', { count: (parsed.experts as unknown[])?.length || 0 });
      return { experts: (parsed.experts || parsed) as ExpertRole[] };
    } catch (error) {
      logger.error('Error suggesting experts:', error);
      // Fallback in case of error
      return {
        isFallback: true,
        experts: [
          { name: "Коуч", description: "Помогает структурировать мысли", system_prompt: "Ты опытный бизнес-коуч. Задавай открытые вопросы. Помогай пользователю найти ответ самому." },
          { name: "Критик", description: "Ищет слабые места", system_prompt: "Ты конструктивный критик. Твоя цель - найти риски в плане. Будь жестким, но справедливым." }
        ]
      };
    }
  }

  // Пересборка экспертов по запросу пользователя
  async refineExperts(currentExperts: ExpertRole[], userRequest: string): Promise<ExpertRole[]> {
    const systemPrompt = buildRefineExpertsPrompt(currentExperts);

    try {
      logger.debug('Refining experts', { userRequest });
      const response = await this.provider.chat(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userRequest }
        ],
        { jsonMode: true }
      );

      if (!response) return currentExperts;

      const parsed = extractJson(response) as Record<string, unknown>;
      logger.debug('Experts refined successfully');
      return (parsed.experts || parsed) as ExpertRole[];
    } catch (error) {
      logger.error('Error refining experts:', error);
      return currentExperts;
    }
  }

  // Извлечение фактов из сообщения пользователя
  async extractFacts(userText: string, existingFacts: string): Promise<string[]> {
    const systemPrompt = buildExtractFactsPrompt(existingFacts);

    try {
      logger.debug('Extracting facts');
      const response = await this.provider.chat(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userText }
        ],
        { jsonMode: true }
      );

      if (!response) return [];

      const parsed = extractJson(response) as Record<string, unknown>;
      const facts = parsed.facts || parsed; // Handle { facts: [...] } or [...]

      if (Array.isArray(facts) && facts.length > 0) {
        logger.info('Facts extracted', { facts });
        return facts;
      }
      return [];
    } catch (error) {
      logger.error('Error extracting facts:', error);
      return [];
    }
  }

  // Формирование системного промпта для конкретного хода обсуждения
  getExpertGoalPrompt(expert: ExpertRole, problem: string, facts: string = ''): string {
    return buildExpertGoalPrompt(expert, problem, facts);
  }

  // Генерация итогов сессии
  async generateSummary(problem: string, messages: Message[]): Promise<string> {
    const contextText = messages.map(m => {
      const author = m.author_name ? m.author_name : (m.role === 'user' ? 'Пользователь' : 'Ассистент');
      return `${author}: ${m.content}`;
    }).join('\n\n');

    const prompt = buildSummaryPrompt(problem, contextText);

    logger.debug('Generating summary for session');
    const response = await this.provider.chat(
      [{ role: 'user', content: prompt }],
      { temperature: 0.5 }
    );

    if (!response) {
      throw new Error('Empty response from LLM');
    }

    return response;
  }
}

export const llm = new LlmService();

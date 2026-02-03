import OpenAI from 'openai';
import { config } from '../config/env';
import { logger } from '../utils/logger';
import { ILLMProvider, LLMMessage } from './providers/interfaces';
import { OpenAIProvider } from './providers/OpenAIProvider';
import { YandexProvider } from './providers/YandexProvider';
import { Message } from './database';

export interface ExpertRole {
  name: string;
  description: string;
  system_prompt: string;
}

export class LlmService {
  private provider: ILLMProvider;

  constructor() {
    this.provider = this.createProvider();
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
  async suggestExperts(problemDescription: string): Promise<ExpertRole[]> {
    const prompt = `
      Ты - опытный организатор мозговых штурмов. 
      Пользователь описал следующую проблему: "${problemDescription}".
      
      Твоя задача: Подобрать команду из 3 виртуальных экспертов, которые лучше всего помогут решить эту проблему.
      Для каждого эксперта придумай:
      1. Имя роли (например, "Маркетолог", "Скептик", "Технический директор").
      2. Краткое описание (почему он здесь нужен).
      3. Системный промпт (инструкция для AI, как себя вести в этой роли).
      
      Верни ответ СТРОГО в формате JSON:
      {
        "experts": [
          {
            "name": "...",
            "description": "...",
            "system_prompt": "..."
          }
        ]
      }
      Не пиши ничего кроме JSON.
    `;

    try {
      logger.debug('Suggesting experts for problem', { problemDescription });
      const response = await this.provider.chat(
        [{ role: 'user', content: prompt }],
        { jsonMode: true }
      );

      if (!response) {
        logger.warn('Empty response from LLM for suggestExperts');
        return [];
      }

      const parsed = JSON.parse(response);
      logger.debug('Experts suggested successfully', { count: parsed.experts?.length || parsed.length });
      return parsed.experts || parsed;
    } catch (error) {
      logger.error('Error suggesting experts:', error);
      // Возвращаем дефолтных экспертов в случае ошибки
      return [
        { name: "Коуч", description: "Помогает структурировать мысли", system_prompt: "Ты опытный бизнес-коуч. Задавай открытые вопросы." },
        { name: "Критик", description: "Ищет слабые места", system_prompt: "Ты конструктивный критик. Твоя цель - найти риски в плане." }
      ];
    }
  }

  // Пересборка экспертов по запросу пользователя
  async refineExperts(currentExperts: ExpertRole[], userRequest: string): Promise<ExpertRole[]> {
    const prompt = `
      Текущий состав экспертов (JSON):
      ${JSON.stringify(currentExperts)}

      Пользователь хочет изменить состав: "${userRequest}".

      Обнови список экспертов в соответствии с пожеланием пользователя. 
      Можешь добавлять, удалять или изменять роли.
      
      Верни ответ СТРОГО в формате JSON:
      {
        "experts": [
          {
            "name": "...",
            "description": "...",
            "system_prompt": "..."
          }
        ]
      }
    `;

    try {
      logger.debug('Refining experts', { userRequest });
      const response = await this.provider.chat(
        [{ role: 'user', content: prompt }],
        { jsonMode: true }
      );

      if (!response) return currentExperts;

      const parsed = JSON.parse(response);
      logger.debug('Experts refined successfully');
      return parsed.experts || parsed;
    } catch (error) {
      logger.error('Error refining experts:', error);
      return currentExperts;
    }
  }


  // Генерация итогов сессии
  async generateSummary(problem: string, messages: Message[]): Promise<string> {
    const contextText = messages.map(m => {
      const author = m.author_name ? m.author_name : (m.role === 'user' ? 'Пользователь' : 'Ассистент');
      return `${author}: ${m.content}`;
    }).join('\n\n');

    const prompt = `
      Ты - секретарь "Совета директоров".
      Сессия завершена. Твоя задача - составить итоговый протокол и план действий.

      Проблема: "${problem}"

      История обсуждения:
      ${contextText}

      Составь отчет в формате Markdown:
      # 🏁 Итоги сессии
      
      ## 1. Краткий анализ ситуации
      (Опиши суть проблемы в 1-2 предложениях)

      ## 2. Ключевые инсайты
      (Выдели самые важные мысли от разных экспертов)
      - *[Имя]*: ...
      - *[Имя]*: ...

      ## 3. План действий
      (Конкретные шаги, которые нужно предпринять пользователю)
      1. ...
      2. ...
      
      Пиши структурно, без воды.
    `;

    try {
      logger.debug('Generating summary for session');
      const response = await this.provider.chat(
        [{ role: 'user', content: prompt }],
        { temperature: 0.5 }
      );

      return response || 'Не удалось сформировать отчет.';
    } catch (error) {
      logger.error('Error generating summary:', error);
      return 'Произошла ошибка при генерации отчета.';
    }
  }
}

export const llm = new LlmService();

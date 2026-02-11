import OpenAI from 'openai';
import { config } from '../config/env';
import { logger } from '../utils/logger';
import { ILLMProvider, LLMMessage } from './providers/interfaces';
import { OpenAIProvider } from './providers/OpenAIProvider';
import { YandexProvider } from './providers/YandexProvider';
import { GeminiProvider } from './providers/GeminiProvider';
import { Message } from './database';

export const TELEGRAM_FORMATTING_CONTEXT = `
**Контекст вывода: Telegram.** Пиши так, чтобы сообщение корректно отображалось в Telegram-клиенте и выглядело нативно (без разметки, которую Telegram не поддерживает).
— Уместно использовать жирный, курсив, моноширинный текст (для кода/команд), цитаты, встроенные ссылки.
- Не используй Markdown/HTML, которые заведомо не отрендерятся в Telegram как ожидается (сложные таблицы, вложенные списки, экзотическая разметка); если нужна таблица — преобразуй в простой текст с разделителями.
- Сохраняй короткие абзацы и пустые строки между смысловыми блоками — так сообщения читаются лучше в мессенджере.
`;

export interface ExpertRole {
  name: string;
  description: string;
  system_prompt: string;
}

export interface SuggestExpertsResponse {
  experts: ExpertRole[];
  questions?: string[];
  isFallback?: boolean;
}

/**
 * Извлекает JSON из ответа LLM, который может быть обёрнут в ```json блоки
 * или содержать текст до/после JSON.
 */
export function extractJson(raw: string): unknown {
  // Убираем markdown code fences
  let cleaned = raw.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  // Пытаемся найти JSON объект или массив
  const jsonMatch = cleaned.match(/([[{][\s\S]*[\]}])/);
  if (jsonMatch) {
    return JSON.parse(jsonMatch[1]);
  }

  // Последний шанс — парсим как есть
  return JSON.parse(cleaned);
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
    const systemPrompt = `
      Ты - опытный организатор стратегических сессий и мозговых штурмов.
      
      ${facts ? `ИЗВЕСТНЫЕ ФАКТЫ О ПОЛЬЗОВАТЕЛЕ:\n${facts}\n` : ''}

      Твоя задача: 
      1. Проанализировать запрос пользователя. Если информации НЕДОСТАТОЧНО для качественного подбора экспертов (запрос слишком короткий, размытый или абстрактный), сформулируй 1-3 уточняющих вопроса пользователю.
      2. Если информации достаточно, подбери команду из нескольких виртуальных экспертов, которые помогут решить эту проблему с разных сторон.
      
      Критерии подбора (если информации достаточно):
      1. **Разнообразие взглядов**: Нужны разные подходы (например, Оптимист-визионер, Прагматик-циник, Профильный специалист).
      2. **Конфликтность**: Эксперты должны иметь потенциал для спора, чтобы рождалась истина.
      3. **Полезность**: Каждый эксперт должен давать применимые советы.
      4. **Персонализация**: Учитывай известные факты о пользователе (например, если он вегетарианец, не предлагай мясника, если это не требуется для спора).

      Для каждого эксперта придумай:
      1. **Имя роли** (например, "Маркетолог", "Скептик", "Технический директор").
      2. **Краткое описание** (для пользователя: почему он здесь нужен).
      3. **Системный промпт** (инструкция для AI). В системном промпте укажи:
         - Тон общения (дерзкий, спокойный, академичный и т.д.).
         - Ключевые фокусы внимания.
         - Пример стиля речи (если уместно).
      
      Верни ответ СТРОГО в формате JSON.
      
      ВАРИАНТ 1 (Есть вопросы):
      {
        "questions": ["Вопрос 1", "Вопрос 2"]
      }

      ВАРИАНТ 2 (Подобраны эксперты):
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
    const systemPrompt = `
      У нас есть текущий список экспертов (JSON):
      ${JSON.stringify(currentExperts)}

      Твоя задача:
      1. Понять намерение пользователя (заменить кого-то конкретного, добавить нового, изменить всех или поменять стиль).
      2. Обновить список экспертов. Если пользователь просит "убрать юриста", удали соответствующую роль. Если "добавить креативщика" — добавь.
      3. Если пользователь просто критикует (например, "скучно"), предложи более яркие роли.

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
    const systemPrompt = `
      Ты – аналитик данных. Твоя задача – выделить ИСКЛЮЧИТЕЛЬНО важные и долгосрочные факты о пользователе из его сообщения.
      
      Уже известные факты:
      ${existingFacts || "(нет фактов)"}
      
      Критерии факта:
      1. Это должно быть что-то стабильное (имя, возраст, профессия, семья, хобби, город проживания, важные жизненные цели).
      2. Игнорируй временные состояния ("я устал", "хочу есть", "погода плохая").
      3. Игнорируй оценочные суждения, если они не характеризуют личность глубоко.
      4. Не дублируй информацию, которая уже есть в "Уже известные факты" (но если факт уточняет или обновляет её – запиши новый вариант).
      
      Верни JSON массив строк. Каждая строка – отдельный факт на русском языке.
      Пример: ["Пользователя зовут Алексей", "Работает дизайнером", "Увлекается сноубордингом"]
      
      Если новых важных фактов нет, верни пустой массив: [].
      
      Ответ СТРОГО JSON.
    `;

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
    return `
      Ты — один из виртуальных экспертов.
      Твоя роль: **${expert.name}**.
      Твоя инструкция (System Prompt): ${expert.system_prompt}
      
      Контекст проблемы пользователя: "${problem}".

      ${facts ? `\nИЗВЕСТНЫЕ ФАКТЫ О ПОЛЬЗОВАТЕЛЕ:\n${facts}\n` : ''}
      
      **Твои задачи в этом диалоге:**
      1. Дать ценный совет или задать важный вопрос, исходя из своей роли.
      2. Быть кратким и конкретным (не лей воду).
      3. Если уместно, обращайся к другим экспертам (по именам ролей) или спорь с ними, если не согласен.
      4. Не используй шаблонные вступления ("Как [Роль], я считаю..."). Сразу говори по делу.
      5. Используй факты о пользователе, если это поможет сделать совет более персонализированным.
      
      Веди живой диалог. Твоя цель — помочь пользователю прийти к решению.

      ${TELEGRAM_FORMATTING_CONTEXT}
    `;
  }

  // Генерация итогов сессии
  async generateSummary(problem: string, messages: Message[]): Promise<string> {
    const contextText = messages.map(m => {
      const author = m.author_name ? m.author_name : (m.role === 'user' ? 'Пользователь' : 'Ассистент');
      return `${author}: ${m.content}`;
    }).join('\n\n');

    const prompt = `
      Ты - профессиональный бизнес-секретарь. Завершилась сессия с экспертами.
      
      Проблема: "${problem}"
      
      Протокол обсуждения:
      ${contextText}
      
      Твоя задача: Составить предельно полезное резюме (Actionable Summary).
      
      Формат отчета (Markdown):
      
      # 🏁 Итоги сессии
      
      ## 🎯 Диагноз
      (Суть проблемы и почему она возникла — 1-2 предложения)
      
      ## 💡 Ключевые идеи
      (Самые ценные мысли, высказанные экспертами. Без воды, только суть. Укажи, от кого исходила идея, если это важно)
      * ...
      * ...
      
      ## 🛠 План действий (Next Steps)
      (Конкретный чек-лист для пользователя: что делать прямо сейчас)
      1. ...
      2. ...
      3. ...
      
      ## ⚠️ Риски
      (О чем предупреждали эксперты, на что обратить внимание)
      
      Пиши емко, структурировано, профессионально.

      ${TELEGRAM_FORMATTING_CONTEXT}
    `;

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

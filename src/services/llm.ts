import OpenAI from 'openai';
import { config } from '../config/env';

export interface ExpertRole {
  name: string;
  description: string;
  system_prompt: string;
}

export class LlmService {
  private openai: OpenAI;

  constructor() {
    this.openai = new OpenAI({
      apiKey: config.openai.apiKey,
      baseURL: config.openai.baseUrl,
    });
  }

  // Базовый метод для отправки запроса
  async chatCompletion(messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[]): Promise<string> {
    try {
      const response = await this.openai.chat.completions.create({
        model: config.openai.defaultModel,
        messages: messages,
        temperature: 0.7,
      });

      return response.choices[0]?.message?.content || '';
    } catch (error) {
      console.error('LLM API Error:', error);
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
      [
        {
          "name": "...",
          "description": "...",
          "system_prompt": "..."
        }
      ]
      Не пиши ничего кроме JSON.
    `;

    try {
      const response = await this.openai.chat.completions.create({
        model: config.openai.defaultModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        response_format: { type: "json_object" } // Используем JSON mode, если модель поддерживает
      });
      
      const content = response.choices[0]?.message?.content;
      if (!content) return [];

      const parsed = JSON.parse(content);
      // Обработка разных вариантов структуры JSON, которую может вернуть модель
      return parsed.experts || parsed; 
    } catch (error) {
      console.error('Error suggesting experts:', error);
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
      const response = await this.openai.chat.completions.create({
        model: config.openai.defaultModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        response_format: { type: "json_object" }
      });
      
      const content = response.choices[0]?.message?.content;
      if (!content) return currentExperts;

      const parsed = JSON.parse(content);
      return parsed.experts || parsed;
    } catch (error) {
      console.error('Error refining experts:', error);
      return currentExperts;
    }
  }

  // Генерация итогов сессии
  async generateSummary(problem: string, messages: any[]): Promise<string> {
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
      const response = await this.openai.chat.completions.create({
        model: config.openai.defaultModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.5, // Поменьше креативности, больше четкости
      });
      
      return response.choices[0]?.message?.content || 'Не удалось сформировать отчет.';
    } catch (error) {
      console.error('Error generating summary:', error);
      return 'Произошла ошибка при генерации отчета.';
    }
  }
}

export const llm = new LlmService();

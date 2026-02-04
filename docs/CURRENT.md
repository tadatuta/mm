# Текущий статус проекта Mastermind Bot

Дата обновления: 04.02.2026

## 1. Реализованный функционал (v0.4 - Feature Complete MVP)
* **Telegram Bot Core:** grammY, TypeScript.
* **База данных:** SQLite (`mastermind.db`), хранение сессий, пользователей, сообщений.
* **AI Logic (OpenAI / Yandex / Perplexity):**
    * Генерация экспертов (JSON).
    * **Smart Context Gathering:** Уточняющие вопросы при недостаточном описании проблемы.
    * Умное редактирование (Refine Experts).
    * Дискуссия с контекстом (Round Robin + Manual Selection).
    * **Генерация итогов (Summary):** Структурированный отчет по завершении сессии.
* **Интерфейс и UX:**
    * **Inline Keyboards (Setup):** Утверждение/Редактирование экспертов.
    * **Inline Keyboards (Discussion):** Управление ходом беседы ("Далее", "Спросить [Имя]", "Завершить").
    * **Команды:** `/start`, `/experts`, `/sessions`, `/open`, `/summary`.

## 2. Принятые технические решения
* **State Machine:** Реализованы состояния `WAITING_FOR_PROBLEM`, `APPROVING_EXPERTS`, `DISCUSSION`.
* **Session Lifecycle:** Сессия переходит в статус `completed` после генерации итогов, что предотвращает случайное продолжение старых диалогов.
* **Architecture:** Чистое разделение `Bot Logic` (bot.ts), `DB Service` и `LLM Service`.

## 3. План дальнейшего развития

### v0.5 (Улучшения)
1. **История сессий:** Реализована (v0.5).
2. **Настройки:** Возможность менять модель (GPT-4o / GPT-3.5) через меню.

### v1.0 (Инфраструктура)
1. **Supabase:** Миграция БД.
2. **MCP:** Подключение внешних инструментов.

## 4. Как запустить
1. Заполнить `.env` (API Key).
2. `npm run dev`
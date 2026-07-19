# 🧠 Mastermind Telegram Bot

Telegram-бот для персонального консультирования с помощью команды ИИ-экспертов.

## 🚀 Особенности
- **Динамические эксперты:** Бот сам подбирает команду (Маркетолог, Техлид, Психолог и т.д.) под твою конкретную задачу.
- **Интерактивное управление:** Настраивай состав экспертов прямо в чате или проси их ответить по очереди.
- **Умное редактирование:** Просто напиши "Добавь в команду скептика", и бот перестроит состав совета.
- **Итоговые отчеты:** По завершении сессии ты получаешь структурированный Markdown-план действий.

## 🛠 Технологии
- [grammY](https://grammy.dev/) (Telegram Bot Framework)
- [OpenAI API](https://openai.com/api/) / [Gemini Vertex AI](https://cloud.google.com/vertex-ai/generative-ai/docs/model-reference/inference) (LLM)
- [SQLite](https://sqlite.org/) (Локальное хранение сессий)
- [TypeScript](https://www.typescriptlang.org/)

## 📦 Установка и запуск

1. **Клонируйте репозиторий:**
   ```bash
   git clone <repo_url>
   cd mastermind
   ```

2. **Установите зависимости:**
   ```bash
   npm install
   ```

3. **Настройте окружение:**
   Создайте файл `.env` (на основе `.env.example`):
   ```env
   BOT_TOKEN=твой_токен_телеграм
   TELEGRAM_API_ROOT=https://xn--g1aa2ef.xn--p1acf
   LLM_PROVIDER=openai
   OPENAI_API_KEY=твой_ключ_openai
   # опционально: override шаблонов промптов (JSON)
   PROMPT_TEMPLATES_PATH=./data/prompt-templates.override.json
   ```

   `TELEGRAM_API_ROOT` задаёт корневой адрес прокси Telegram Bot API. Через него
   проходят все вызовы бота, включая long polling и загрузку голосовых файлов.
   Указывать `/bot` в конце адреса не нужно; завершающий `/` допускается.

   Для Gemini через Vertex AI:
   ```env
   LLM_PROVIDER=gemini
   GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account-key.json
   GOOGLE_CLOUD_PROJECT=your-gcp-project-id
   GOOGLE_CLOUD_LOCATION=us-central1
   GEMINI_MODEL=gemini-3-flash-preview
   ```

4. **Запустите в режиме разработки:**
   ```bash
   npm run dev
   ```

## 🎮 Как пользоваться
1. Нажми `/start`.
2. Опиши свою проблему (например: "Как запустить стартап по доставке еды в 2026 году?").
3. Подтверди или отредактируй список экспертов.
4. Веди диалог, задавай вопросы или нажимай кнопки "Далее", чтобы слушать мнение экспертов.
5. Нажми "🏁 Завершить сессию", чтобы получить итоговый план.

## 📄 Документация
- [SPECIFICATION.md](./SPECIFICATION.md) — подробное техническое описание.
- [CURRENT.md](./CURRENT.md) — текущий статус разработки и ближайший план.
- [docs/PROMPTS.md](./docs/PROMPTS.md) — как быстро экспериментировать с промптами.

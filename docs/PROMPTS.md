# Управление промптами

В проекте есть централизованный каталог промптов: `src/services/prompts/`.
Это позволяет быстро экспериментировать со сценариями без правки бизнес-логики.

## Где лежат шаблоны

* Базовые шаблоны: `src/services/prompts/defaultTemplates.ts`
* Рендер шаблонов: `src/services/prompts/templateCatalog.ts`
* Построители промптов: `src/services/prompts/index.ts`

Поддерживаемые ключи шаблонов:
* `suggestExperts`
* `refineExperts`
* `extractFacts`
* `expertGoal`
* `summary`

## Быстрые эксперименты через override-файл

Можно переопределить любой шаблон без изменения TypeScript-кода.

1. Создай JSON-файл (пример: `data/prompt-templates.example.json`).
2. Укажи путь в `.env`:

```env
PROMPT_TEMPLATES_PATH=./data/prompt-templates.override.json
```

3. Перезапусти бота.

Если файл не найден или JSON сломан, бот продолжит работать на дефолтных шаблонах (ошибка будет в логах).

## Переменные шаблонов

* `suggestExperts`: `{{factsBlock}}`
* `refineExperts`: `{{currentExpertsJson}}`
* `extractFacts`: `{{existingFactsBlock}}`
* `expertGoal`: `{{expertName}}`, `{{expertSystemPrompt}}`, `{{problem}}`, `{{factsBlock}}`, `{{telegramFormattingContext}}`
* `summary`: `{{problem}}`, `{{contextText}}`, `{{telegramFormattingContext}}`

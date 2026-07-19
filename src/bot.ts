import { Bot, Context, InlineKeyboard, InputFile } from 'grammy';
import { limit } from '@grammyjs/ratelimiter';
import { config } from './config/env';
import { db, Session } from './services/database';
import { llm, SuggestExpertsResponse } from './services/llm';
import type { ExpertRole } from './domain/expert';
import {
  applySessionTransition,
  getSessionContext,
  serializeSessionContext,
  SessionContext,
} from './domain/sessionContext';
import { logger } from './utils/logger';
import { splitMessage, escapeMarkdown, sanitizeForTelegram } from './utils/telegram';
import { YandexSTT } from './services/stt';
import axios from 'axios';
import OpenAI from 'openai';

// Расширяем контекст (если нужно будет в будущем)
type MyContext = Context;

const bot = new Bot<MyContext>(config.botToken, {
  client: {
    apiRoot: config.telegram.apiRoot,
  },
});

// Базовый обработчик ошибок
bot.catch(async (err) => {
  const ctx = err.ctx;
  logger.error(`Error while handling update ${ctx.update.update_id}:`, err.error);

  try {
    await ctx.reply("Произошла ошибка при обработке вашего запроса. Пожалуйста, попробуйте позже.");
  } catch (e) {
    logger.error('Could not send error message to user:', e);
  }
});

// Rate limiter: 15 запросов в минуту на пользователя
bot.use(limit({
  timeFrame: 60000,
  limit: 15,
  onLimitExceeded: async (ctx) => {
    logger.warn(`Rate limit exceeded for user ${ctx.from?.id}`);
    await ctx.reply('⏳ Слишком много запросов. Пожалуйста, подождите минуту.');
  },
  keyGenerator: (ctx) => {
    return ctx.from?.id.toString();
  },
}));

// Middleware для регистрации пользователя
bot.use(async (ctx, next) => {
  if (ctx.from) {
    logger.debug(`Incoming update from user: ${ctx.from.id} (${ctx.from.username})`, { update: ctx.update });

    let user = db.getUser(ctx.from.id);
    if (!user) {
      user = db.createUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
      logger.info(`New user created: ${user.telegram_id}`);
    }
  } else {
    logger.debug('Incoming update without user info', { update: ctx.update });
  }
  await next();
});

function persistSessionContext(sessionDb: Session, context: SessionContext): SessionContext {
  const serializedContext = serializeSessionContext(context);
  db.updateSession(sessionDb.id, { context: serializedContext });
  sessionDb.context = serializedContext;
  return context;
}

// --- Helper Functions ---

function getDiscussionKeyboard(experts: ExpertRole[], currentExpertIndex: number): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  // Кнопка "Далее" (Round Robin)
  keyboard.text("➡️ Далее", "next_turn").row();

  // Кнопки для выбора конкретного эксперта (исключая того, кто только что говорил)
  experts.forEach((exp, idx) => {
    if (idx !== currentExpertIndex) {
      keyboard.text(`🗣 ${exp.name}`, `ask_expert:${idx}`);
    }
  });
  if (experts.length > 1) keyboard.row();

  // Кнопка завершения
  keyboard.text("🏁 Завершить сессию", "finish_session");

  return keyboard;
}

function getExpertsApprovalKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Утвердить состав", "approve_experts")
    .row()
    .text("🔄 Пересобрать", "regenerate_experts")
    .text("✏️ Редактировать", "edit_experts_hint");
}

// Helper to process LLM result (extracted)
async function processExpertSuggestionResult(ctx: MyContext, sessionDb: Session, result: SuggestExpertsResponse, problemDescription: string) {
  const sessionContext = getSessionContext(sessionDb);

  if (result.questions && result.questions.length > 0) {
    // LLM задала уточняющие вопросы
    let responseText = "Чтобы подобрать идеальную команду, мне нужно немного больше деталей:\n\n";
    result.questions.forEach((q: string) => {
      responseText += `❓ ${q}\n`;
    });

    // Сохраняем накопленный контекст
    const nextContext = applySessionTransition(sessionContext, 'REQUEST_CLARIFICATION', {
      problem: problemDescription,
    });
    persistSessionContext(sessionDb, nextContext);

    db.addMessage(sessionDb.id, 'assistant', responseText);
    await ctx.reply(responseText);

  } else {
    // Эксперты подобраны
    const experts = result.experts;

    let responseText = result.isFallback
      ? "⚠️ Не удалось подобрать экспертов под вашу задачу, использую стандартную команду:\n\n"
      : "Я подобрал для вас следующую команду:\n\n";
    experts.forEach((exp: ExpertRole, index: number) => {
      responseText += `${index + 1}. *${escapeMarkdown(exp.name)}* — ${escapeMarkdown(exp.description)}\n`;
    });

    const keyboard = getExpertsApprovalKeyboard();

    const nextContext = applySessionTransition(sessionContext, 'EXPERTS_PROPOSED', {
      experts,
      problem: problemDescription,
      currentExpertIndex: undefined,
    });
    const newContextStr = serializeSessionContext(nextContext);
    const newTitle = problemDescription.substring(0, 50) + '...';

    db.updateSession(sessionDb.id, {
      context: newContextStr,
      title: newTitle
    });
    sessionDb.context = newContextStr;
    sessionDb.title = newTitle;

    db.addMessage(sessionDb.id, 'assistant', responseText);
    await ctx.reply(responseText, { parse_mode: 'Markdown', reply_markup: keyboard });
  }
}

async function runDiscussionTurn(ctx: MyContext, sessionDb: Session, forceExpertIndex?: number) {
  logger.info(`Running discussion turn for session ${sessionDb.id}`, { forceExpertIndex });
  const sessionContext = getSessionContext(sessionDb);
  if (sessionContext.state !== 'DISCUSSION') {
    logger.warn('Ignoring discussion turn request outside DISCUSSION state', {
      state: sessionContext.state,
      sessionId: sessionDb.id,
    });
    return;
  }

  const experts = sessionContext.experts;
  if (!experts || experts.length === 0) return;

  // 1. Определяем индекс эксперта
  let nextIndex: number;
  if (forceExpertIndex !== undefined) {
    nextIndex = forceExpertIndex;
  } else {
    // Round Robin
    nextIndex = (sessionContext.currentExpertIndex ?? -1) + 1;
    if (nextIndex >= experts.length) nextIndex = 0;
  }

  const currentExpert = experts[nextIndex];

  // Сохраняем индекс
  const transition = forceExpertIndex !== undefined ? 'SELECT_EXPERT' : 'NEXT_TURN';
  const nextContext = applySessionTransition(sessionContext, transition, { currentExpertIndex: nextIndex });
  persistSessionContext(sessionDb, nextContext);

  logger.debug(`Selected expert: ${currentExpert.name} (index: ${nextIndex})`);

  // 2. Получаем историю
  const messages = db.getSessionMessages(sessionDb.id);

  // 3. Формируем контекст для LLM
  const facts = db.getFacts(sessionDb.user_id);
  const factsStr = facts.map(f => f.content).join("\n");
  const systemPrompt = llm.getExpertGoalPrompt(currentExpert, nextContext.problem || '', factsStr);
  const llmMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt }
  ];

  const DISCUSSION_HISTORY_LIMIT = 36;
  const recentMessages = messages.slice(-DISCUSSION_HISTORY_LIMIT);

  // Нормализация истории сообщений (merge consecutive roles, strict alternation)
  const history: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];

  let foundFirstUser = false;

  recentMessages.forEach(msg => {
    const role = msg.role === 'user' ? 'user' : 'assistant';

    // Skip leading assistant messages to ensure System -> User -> ... sequence
    if (!foundFirstUser) {
      if (role === 'assistant') return;
      foundFirstUser = true;
    }

    const content = role === 'assistant' && msg.author_name
      ? `[${msg.author_name}]: ${msg.content}`
      : msg.content;

    if (history.length > 0 && history[history.length - 1].role === role) {
      // Merge with previous if same role
      const prev = history[history.length - 1];
      if (typeof prev.content === 'string') {
        prev.content += "\n\n" + content;
      }
    } else {
      history.push({ role, content });
    }
  });

  // If history is empty (no user messages found), add a default user message to kickstart
  if (history.length === 0) {
    history.push({ role: 'user', content: `Проблема: ${nextContext.problem || 'Начинаем обсуждение.'}` });
  }

  llmMessages.push(...history);

  // Ensure strict User -> Assistant -> User sequence implies the last message must be USER for the AI to answer.
  // If the last message is Assistant, we need to prompt the AI to continue.
  if (llmMessages.length > 0) {
    const lastMsg = llmMessages[llmMessages.length - 1];
    if (lastMsg.role === 'assistant') {
      llmMessages.push({ role: 'user', content: 'Продолжай.' });
    }
  }

  // 4. Генерируем и отправляем ответ
  await ctx.replyWithChatAction('typing');
  logger.debug('Sending context to LLM', { llmMessages });
  const response = await llm.chatCompletion(llmMessages);
  logger.debug('Received response from LLM', { response });

  db.addMessage(sessionDb.id, 'assistant', response, currentExpert.name);

  // 5. Отправляем сообщение с кнопками управления
  const keyboard = getDiscussionKeyboard(experts, nextIndex);

  const fullResponse = response.includes(currentExpert.name) ?
    sanitizeForTelegram(response) :
    `*${escapeMarkdown(currentExpert.name)}:*\n${sanitizeForTelegram(response)}`;
  const responseChunks = splitMessage(fullResponse);

  for (let i = 0; i < responseChunks.length; i++) {
    const chunk = responseChunks[i];
    const isLastChunk = i === responseChunks.length - 1;

    await ctx.reply(chunk, {
      parse_mode: 'Markdown',
      reply_markup: isLastChunk ? keyboard : undefined
    });
  }
}


// --- Command Handlers ---

bot.command('start', async (ctx) => {
  logger.info('Received /start command', { userId: ctx.from?.id });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;

  // 1. Проверяем и закрываем активную сессию, если есть
  const currentSession = db.getActiveSession(user.id);
  if (currentSession) {
    logger.info('Closing previous active session on /start', { sessionId: currentSession.id });
    db.updateSession(currentSession.id, { status: 'completed' });
    // Можно отправить уведомление, но /start подразумевает "с чистого листа", так что можно молча.
  }

  // 2. Создаем новую
  const sessionDb = db.createSession(user.id, 'New Mastermind Session');

  persistSessionContext(sessionDb, { state: 'WAITING_FOR_PROBLEM', experts: [] });

  const msg = 'Привет! Я Mastermind Bot. Готов собрать для тебя команду экспертов. Опиши свою проблему или задачу.';
  db.addMessage(sessionDb.id, 'assistant', msg);
  await ctx.reply(msg);
});

bot.command('experts', async (ctx) => {
  logger.info('Received /experts command', { userId: ctx.from?.id });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;
  const sessionDb = db.getActiveSession(user.id);

  if (!sessionDb) return await ctx.reply("Нет активной сессии.");

  const ctxData = getSessionContext(sessionDb);
  const experts = ctxData.experts;

  if (!experts || experts.length === 0) {
    return await ctx.reply("Эксперты еще не назначены.");
  }

  let msg = "*Текущий состав экспертов:*\n\n";
  experts.forEach((exp, idx) => {
    const isNext = (ctxData.currentExpertIndex !== undefined) &&
      ((ctxData.currentExpertIndex + 1) % experts.length === idx);
    const indicator = isNext ? " 👈 (следующий)" : "";
    msg += `${idx + 1}. *${escapeMarkdown(exp.name)}*${indicator}\n_${escapeMarkdown(exp.description)}_\n

`;
  });

  await ctx.reply(msg, { parse_mode: 'Markdown' });
});

bot.command('sessions', async (ctx) => {
  logger.info('Received /sessions command', { userId: ctx.from?.id });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;

  const sessions = db.getUserSessions(user.id, 10);
  if (sessions.length === 0) {
    return await ctx.reply("У вас пока нет сессий.");
  }

  let msg = "*Ваши последние сессии:*\n\n";
  sessions.forEach(s => {
    const icon = s.status === 'active' ? '🟢' : s.status === 'completed' ? '🏁' : '📁';
    const date = new Date(s.created_at).toLocaleDateString();
    msg += `${icon} *#${s.id}* (${date}) — ${escapeMarkdown(s.title || 'Без названия')}\n`;
  });

  msg += "\nОткрыть сессию: /open `ID`\nПолучить отчет: /summary `ID`";
  await ctx.reply(msg, { parse_mode: 'Markdown' });
});

bot.command('open', async (ctx) => {
  logger.info('Received /open command', { userId: ctx.from?.id, text: ctx.message?.text });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;

  const args = ctx.match;
  if (!args) {
    return await ctx.reply("Пожалуйста, укажите ID сессии: `/open ID`", { parse_mode: 'Markdown' });
  }
  const sessionId = parseInt(args as string);
  if (isNaN(sessionId)) {
    return await ctx.reply("Некорректный ID сессии.");
  }

  const session = db.getSession(sessionId);
  if (!session || session.user_id !== user.id) {
    return await ctx.reply("Сессия не найдена или доступ запрещен.");
  }

  if (session.status === 'active') {
    return await ctx.reply("Эта сессия уже активна.");
  }

  const currentActive = db.getActiveSession(user.id);
  if (currentActive) {
    db.updateSession(currentActive.id, { status: 'completed' });
    await ctx.reply(`Сессия #${currentActive.id} была автоматически завершена.`);
  }

  db.updateSession(session.id, { status: 'active' });

  const ctxData = getSessionContext(session);
  const reopenedContext = applySessionTransition(ctxData, 'REOPEN_SESSION');
  if (reopenedContext.state !== ctxData.state) {
    persistSessionContext(session, reopenedContext);
  }
  const state = reopenedContext.state;

  await ctx.reply(`✅ Сессия #${session.id} снова активна! (Статус: ${state})`);

  // Восстанавливаем контекст и клавиатуру
  if (state === 'APPROVING_EXPERTS') {
    const experts = reopenedContext.experts;
    let responseText = "Текущий состав команды:\n\n";
    if (experts) {
      experts.forEach((exp, index) => {
        responseText += `${index + 1}. *${escapeMarkdown(exp.name)}* — ${escapeMarkdown(exp.description)}\n`;
      });
    }

    const keyboard = getExpertsApprovalKeyboard();

    await ctx.reply(responseText, { parse_mode: 'Markdown', reply_markup: keyboard });

  } else if (state === 'DISCUSSION') {
    const experts = reopenedContext.experts;
    const currentExpertIndex = reopenedContext.currentExpertIndex ?? 0;

    const messages = db.getSessionMessages(session.id);
    if (messages.length > 0) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg.role === 'assistant') {
        // Если последнее сообщение от бота, дублируем его с клавиатурой
        // Или просто отправляем "Продолжаем..." с клавиатурой
        const displayMsg = lastMsg.author_name
          ? `*${escapeMarkdown(lastMsg.author_name)} (последнее сообщение):*\n${sanitizeForTelegram(lastMsg.content)}`
          : `*Последнее сообщение:*\n${sanitizeForTelegram(lastMsg.content)}`;

        const kb = getDiscussionKeyboard(experts, currentExpertIndex);
        await ctx.reply(displayMsg, { parse_mode: 'Markdown', reply_markup: kb });
      } else {
        // Если последнее от юзера, то, возможно, мы ждем ответа эксперта?
        // Но если сессия была завершена, то скорее всего ответ был дан.
        // Просто покажем клавиатуру управления
        await ctx.reply("Продолжаем обсуждение. Ваш ход или выберите эксперта:", {
          reply_markup: getDiscussionKeyboard(experts, currentExpertIndex)
        });
      }
    } else {
      // Нет сообщений? Странно для DISCUSSION
      await ctx.reply("Готов к обсуждению.", {
        reply_markup: getDiscussionKeyboard(experts, currentExpertIndex)
      });
    }
  } else {
    // WAITING_FOR_PROBLEM
    await ctx.reply("Мы остановились на описании проблемы. Напишите, что вас беспокоит.");
  }
});

bot.command('summary', async (ctx) => {
  logger.info('Received /summary command', { userId: ctx.from?.id, text: ctx.message?.text });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;

  const args = ctx.match;
  if (!args) {
    return await ctx.reply("Пожалуйста, укажите ID сессии: `/summary ID`", { parse_mode: 'Markdown' });
  }

  const sessionId = parseInt(args as string);
  if (isNaN(sessionId)) {
    return await ctx.reply("Некорректный ID сессии.");
  }

  const session = db.getSession(sessionId);
  if (!session || session.user_id !== user.id) {
    return await ctx.reply("Сессия не найдена или доступ запрещен.");
  }

  const messages = db.getSessionMessages(session.id);
  const summaryMsg = messages.find(m => m.author_name === 'Mastermind Summary');

  if (summaryMsg) {
    await ctx.reply("Итоговый отчет по сессии:");
    const summaryChunks = splitMessage(sanitizeForTelegram(summaryMsg.content));
    for (const chunk of summaryChunks) {
      await ctx.reply(chunk, { parse_mode: 'Markdown' });
    }

    try {
      const summaryBuffer = Buffer.from(summaryMsg.content, 'utf-8');
      const dateStr = new Date(session.created_at).toISOString().split('T')[0];
      await ctx.replyWithDocument(new InputFile(summaryBuffer, `session_${session.id}_summary_${dateStr}.md`), {
        caption: "📄 Полный отчет о сессии"
      });
    } catch (err) {
      logger.error('Error sending summary file:', err);
    }

  } else {
    // Если саммари нет (сессия старая или не завершена корректно)
    await ctx.reply("Для этой сессии автоматический отчет не найден.");
  }

});

bot.command('facts', async (ctx) => {
  logger.info('Received /facts command', { userId: ctx.from?.id });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;

  const facts = db.getFacts(user.id);
  if (facts.length === 0) {
    return await ctx.reply("Я пока не знаю о вас никаких фактов. Расскажите немного о себе в чате!");
  }

  let msg = "*Ваши факты:*\n\n";
  facts.forEach((f) => {
    msg += `🆔 \`${f.id}\`: ${escapeMarkdown(f.content)}\n`;
  });

  msg += "\nЧтобы удалить факт, используйте `/forget ID`";
  await ctx.reply(msg, { parse_mode: 'Markdown' });
});

bot.command('forget', async (ctx) => {
  logger.info('Received /forget command', { userId: ctx.from?.id, text: ctx.message?.text });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;

  const args = ctx.match;
  if (!args) {
    return await ctx.reply("Пожалуйста, укажите ID факта: `/forget ID`", { parse_mode: 'Markdown' });
  }

  const factId = parseInt(args as string);
  if (isNaN(factId)) {
    return await ctx.reply("Некорректный ID.");
  }

  // Check ownership implicitly by checking if delete succeeds or doing a get first
  // db.deleteFact relies on ID. Let's verify ownership first to be safe, though ID is primary key.
  // Ideally, getFacts is fast.
  const facts = db.getFacts(user.id);
  const fact = facts.find(f => f.id === factId);

  if (!fact) {
    return await ctx.reply("Факт не найден или не принадлежит вам.");
  }

  const success = db.deleteFact(factId);
  if (success) {
    await ctx.reply(`✅ Факт #${factId} удален.`);
  } else {
    await ctx.reply("Не удалось удалить факт.");
  }
});

// --- Callback Handlers ---

bot.callbackQuery("approve_experts", async (ctx) => {
  logger.info('Callback: approve_experts', { userId: ctx.from?.id });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;
  const sessionDb = db.getActiveSession(user.id);
  if (!sessionDb) return await ctx.answerCallbackQuery("Нет активной сессии.");

  const sessionContext = getSessionContext(sessionDb);

  if (sessionContext.state !== 'APPROVING_EXPERTS') {
    return await ctx.answerCallbackQuery("Эта кнопка уже не актуальна.");
  }

  const discussionContext = applySessionTransition(sessionContext, 'APPROVE_EXPERTS', {
    // Инициализируем индекс перед первым экспертом (-1)
    currentExpertIndex: -1,
  });
  persistSessionContext(sessionDb, discussionContext);

  try {
    await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } });
  } catch (e) { logger.debug('Suppressed error', e); }

  const firstExpertName = (discussionContext.experts && discussionContext.experts.length > 0)
    ? discussionContext.experts[0].name
    : "наш эксперт";

  await ctx.reply(`Отлично, начинаем работу! Первый вопрос задаст ${firstExpertName}.`);
  await ctx.answerCallbackQuery("Состав утвержден!");

  // Запускаем первого эксперта (индекс 0)
  await runDiscussionTurn(ctx, sessionDb, 0);
});

bot.callbackQuery("regenerate_experts", async (ctx) => {
  logger.info('Callback: regenerate_experts');
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;
  const sessionDb = db.getActiveSession(user.id);
  if (!sessionDb) return await ctx.answerCallbackQuery("Сессия не найдена");

  const sessionContext = getSessionContext(sessionDb);
  if (sessionContext.state !== 'APPROVING_EXPERTS') {
    return await ctx.answerCallbackQuery("Сначала перейдите к подбору экспертов.");
  }
  const problem = sessionContext.problem;

  if (!problem) {
    return await ctx.answerCallbackQuery("Сначала опишите задачу.");
  }

  await ctx.answerCallbackQuery("Пересобираю команду...");
  await ctx.reply("⏳ Ищу новых экспертов...");

  try {
    const result = await llm.suggestExperts(problem);
    // Для разнообразия можно было бы добавить флаг в LLM сервис "избегай этих ролей", но пока просто повторный запрос
    await processExpertSuggestionResult(ctx, sessionDb, result, problem);
  } catch (error) {
    logger.error('Error regenerating experts:', error);
    await ctx.reply("Произошла ошибка при пересборке.");
  }
});

bot.callbackQuery("edit_experts_hint", async (ctx) => {
  await ctx.answerCallbackQuery();
  await ctx.reply("Чтобы изменить состав, просто напишите, кого убрать или добавить. Например: 'Убери маркетолога, добавь юриста'.");
});

bot.callbackQuery("next_turn", async (ctx) => {
  logger.info('Callback: next_turn');
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;
  const sessionDb = db.getActiveSession(user.id);
  if (!sessionDb) return await ctx.answerCallbackQuery("Сессия не найдена");

  await ctx.answerCallbackQuery();
  // Удаляем кнопки у предыдущего сообщения
  try { await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } }); } catch (e) { logger.debug('Suppressed error', e); }

  await runDiscussionTurn(ctx, sessionDb);
});

bot.callbackQuery("finish_session", async (ctx) => {
  logger.info('Callback: finish_session');
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;
  const sessionDb = db.getActiveSession(user.id);
  if (!sessionDb) return await ctx.answerCallbackQuery("Сессия уже завершена.");

  await ctx.answerCallbackQuery();
  try { await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } }); } catch (e) { logger.debug('Suppressed error', e); }

  const loadingMsg = await ctx.reply("⏳ Эксперты подводят итоги и формируют протокол... Пожалуйста, подождите.");

  const messages = db.getSessionMessages(sessionDb.id);
  const sessionContext = getSessionContext(sessionDb);

  try {
    const summary = await llm.generateSummary(sessionContext.problem || 'Без темы', messages);

    // Сохраняем саммари
    db.addMessage(sessionDb.id, 'assistant', summary, 'Mastermind Summary');

    // Закрываем сессию
    const completedContext = applySessionTransition(sessionContext, 'FINISH_SESSION');
    persistSessionContext(sessionDb, completedContext);
    db.updateSession(sessionDb.id, { status: 'completed' });

    // Удаляем сообщение о загрузке
    try { await ctx.api.deleteMessage(ctx.chat!.id, loadingMsg.message_id); } catch (e) { logger.debug('Suppressed error', e); }

    // Отправляем итог
    const summaryChunks = splitMessage(sanitizeForTelegram(summary));
    for (const chunk of summaryChunks) {
      await ctx.reply(chunk, { parse_mode: 'Markdown' });
    }

    // Отправляем файл с саммари
    try {
      const summaryBuffer = Buffer.from(summary, 'utf-8');
      const dateStr = new Date().toISOString().split('T')[0];
      await ctx.replyWithDocument(new InputFile(summaryBuffer, `session_summary_${dateStr}.md`), {
        caption: "📄 Полный отчет о сессии"
      });
    } catch (err) {
      logger.error('Error sending summary file:', err);
      // Не блокируем завершение, если файл не ушел
    }

    await ctx.reply("Сессия завершена. Чтобы начать новую, введите /start");

  } catch (error) {
    logger.error('Error finishing session:', error);

    // Удаляем сообщение о загрузке
    try { await ctx.api.deleteMessage(ctx.chat!.id, loadingMsg.message_id); } catch (e) { logger.debug('Suppressed error', e); }

    // Сообщаем об ошибке и возвращаем кнопки
    await ctx.reply("Не удалось сформировать итоговый протокол. Пожалуйста, попробуйте еще раз.", {
      reply_markup: getDiscussionKeyboard(sessionContext.experts, sessionContext.currentExpertIndex ?? 0)
    });
  }
});

// Обработка динамических callback-ов (ask_expert:Index)
bot.on("callback_query:data", async (ctx) => {
  const data = ctx.callbackQuery.data;
  logger.debug(`Dynamic callback: ${data}`);
  if (data.startsWith("ask_expert:")) {
    const index = parseInt(data.split(":")[1]);
    if (isNaN(index)) return await ctx.answerCallbackQuery("Ошибка");

    if (!ctx.from) return;
    const user = db.getUser(ctx.from.id);
    if (!user) return;
    const sessionDb = db.getActiveSession(user.id);
    if (!sessionDb) return await ctx.answerCallbackQuery("Сессия не найдена");

    await ctx.answerCallbackQuery();
    try { await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } }); } catch (e) { logger.debug('Suppressed error', e); }

    await runDiscussionTurn(ctx, sessionDb, index);
  }
});


// --- Text & Voice Message Handler ---

bot.on(['message:text', 'message:voice'], async (ctx) => {
  logger.info('Message received', { type: ctx.message.text ? 'text' : 'voice', userId: ctx.from?.id });
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id);
  if (!user) return;

  let text = ctx.message.text;

  // Handle Voice
  if (ctx.message.voice) {
    try {
      await ctx.replyWithChatAction('typing');
      const file = await ctx.getFile();
      const path = file.file_path;
      if (!path) throw new Error("File path is missing");

      const fileUrl = `${config.telegram.apiRoot}/file/bot${config.botToken}/${path}`;
      logger.debug(`Downloading voice message, file_path: ${path}`);

      const response = await axios.get(fileUrl, { responseType: 'arraybuffer' });
      const buffer = Buffer.from(response.data);

      text = await YandexSTT.recognize(buffer);

      if (!text) {
        await ctx.reply("Не удалось распознать голосовое сообщение.");
        return;
      }

      await ctx.reply(`🎤 *Распознано:* ${escapeMarkdown(text)}`, { parse_mode: 'Markdown' });

    } catch (err) {
      logger.error('Error processing voice message:', err);
      await ctx.reply("Произошла ошибка при обработке голосового сообщения.");
      return;
    }
  }

  if (!text) return; // Should not happen if STT works or it is text


  let sessionDb = db.getActiveSession(user.id);
  if (!sessionDb) {
    sessionDb = db.createSession(user.id, 'Auto-created Session');
    persistSessionContext(sessionDb, { state: 'WAITING_FOR_PROBLEM', experts: [] });
    sessionDb = db.getSession(sessionDb.id)!;
  }

  const sessionContext = getSessionContext(sessionDb);
  const state = sessionContext.state;

  db.addMessage(sessionDb.id, 'user', text);

  if (state === 'WAITING_FOR_PROBLEM') {
    await ctx.reply('Анализирую вашу задачу...');

    // Склеиваем с предыдущим контекстом, если он был
    const previousProblem = sessionContext.problem || '';
    const fullProblemDescription = previousProblem ? `${previousProblem}\n\n${text}` : text;

    const facts = db.getFacts(user.id);
    const factsStr = facts.map(f => f.content).join("\n");

    const result = await llm.suggestExperts(fullProblemDescription, factsStr);
    await ctx.reply('Подбираю экспертов...');
    await processExpertSuggestionResult(ctx, sessionDb, result, fullProblemDescription);


  } else if (state === 'APPROVING_EXPERTS') {
    await ctx.reply("Понял, вношу правки в состав экспертов...");
    try {
      const newExperts = await llm.refineExperts(sessionContext.experts, text);
      const updatedContext = applySessionTransition(sessionContext, 'REFINE_EXPERTS', { experts: newExperts });
      persistSessionContext(sessionDb, updatedContext);

      let responseText = "Обновленный состав команды:\n\n";
      newExperts.forEach((exp: ExpertRole, index: number) => {
        responseText += `${index + 1}. *${escapeMarkdown(exp.name)}* — ${escapeMarkdown(exp.description)}\n`;
      });

      const keyboard = getExpertsApprovalKeyboard();

      db.addMessage(sessionDb.id, 'assistant', responseText);
      await ctx.reply(responseText, { parse_mode: 'Markdown', reply_markup: keyboard });
    } catch (err) {
      logger.error('Error refining experts:', err);
      await ctx.reply("Произошла ошибка при обновлении списка экспертов.");
    }

  } else if (state === 'DISCUSSION') {
    // Пользователь ответил текстом -> продолжаем дискуссию
    // Можно передать undefined в runDiscussionTurn, тогда сработает Round Robin
    await runDiscussionTurn(ctx, sessionDb);
  }


  // --- Background Fact Extraction ---
  // Запускаем фоновую задачу по извлечению фактов. Не блокируем основной поток ответа (почти).
  // TS-Node один поток, но асинхронность позволит ответить юзеру быстрее в runDiscussionTurn или здесь.
  // Но так как runDiscussionTurn тоже асинхронный и долгий (LLM), это может быть параллельно.

  (async () => {
    try {
      const allFacts = db.getFacts(user.id);
      const factsStr = allFacts.map(f => f.content).join("\n");

      const newFacts = await llm.extractFacts(text, factsStr);

      if (newFacts.length > 0) {
        newFacts.forEach(factContent => {
          db.addFact(user.id, factContent);
        });
        logger.info(`Saved ${newFacts.length} new facts for user ${user.id}`);
        // Optional: Notify user? "Я запомнил кое-что о вас." Maybe too noisy.
        // Let's keep it silent for now, or just log.
      }
    } catch (err) {
      logger.error('Background fact extraction failed', err);
    }
  })();
});

const startBot = async () => {
  logger.info('Starting Mastermind Bot...');
  await bot.start({
    onStart: () => logger.info('Bot is running'),
  });
};

// Graceful shutdown
function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  bot.stop();
  db.close();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', reason);
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', error);
  shutdown('uncaughtException');
});

if (require.main === module) {
  startBot();
}

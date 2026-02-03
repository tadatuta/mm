import { Bot, Context } from 'grammy';
import { config } from './config/env';
import { db } from './services/database';
import { llm, ExpertRole } from './services/llm';
import OpenAI from 'openai';

// Расширяем контекст (если нужно будет в будущем)
type MyContext = Context;

const bot = new Bot<MyContext>(config.botToken);

// Базовый обработчик ошибок
bot.catch((err) => {
  console.error('Error in bot:', err);
});

// Middleware для регистрации пользователя
bot.use(async (ctx, next) => {
  if (ctx.from) {
    let user = db.getUser(ctx.from.id);
    if (!user) {
      user = db.createUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
      console.log(`New user created: ${user.telegram_id}`);
    }
  }
  await next();
});

// Хелпер для работы с контекстом сессии
function getSessionContext(sessionDb: any) {
  try {
    return JSON.parse(sessionDb.context || '{}');
  } catch (e) {
    return {};
  }
}

// Приветствие
bot.command('start', async (ctx) => {
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id)!;
  
  // Создаем новую сессию
  const sessionDb = db.createSession(user.id, 'New Mastermind Session');
  
  // Инициализируем контекст
  const initialContext = { state: 'WAITING_FOR_PROBLEM', experts: [] };
  db.updateSession(sessionDb.id, { context: JSON.stringify(initialContext) });

  db.addMessage(sessionDb.id, 'assistant', 'Привет! Я Mastermind Bot. Готов собрать для тебя совет директоров. Опиши свою проблему или задачу.');
  await ctx.reply('Привет! Я Mastermind Bot. Готов собрать для тебя совет директоров. Опиши свою проблему или задачу.');
});

// Обработка текстовых сообщений
bot.on('message:text', async (ctx) => {
  if (!ctx.from) return;
  const user = db.getUser(ctx.from.id)!;
  
  let sessionDb = db.getActiveSession(user.id);
  if (!sessionDb) {
    // Если нет активной сессии, создаем новую
    sessionDb = db.createSession(user.id, 'Auto-created Session');
    db.updateSession(sessionDb.id, { context: JSON.stringify({ state: 'WAITING_FOR_PROBLEM', experts: [] }) });
    
    // Обновляем ссылку на сессию после создания
    sessionDb = db.getSession(sessionDb.id)!;
  }

  const sessionContext = getSessionContext(sessionDb);
  const state = sessionContext.state || 'WAITING_FOR_PROBLEM';

  // Сохраняем сообщение юзера
  db.addMessage(sessionDb.id, 'user', ctx.message.text);

  if (state === 'WAITING_FOR_PROBLEM') {
    await ctx.reply('Анализирую вашу задачу и подбираю экспертов...');
    
    // 1. Подбор экспертов
    const experts = await llm.suggestExperts(ctx.message.text);
    
    // 2. Формируем ответ
    let responseText = "Я подобрал для вас следующую команду:\n\n";
    experts.forEach((exp: ExpertRole, index: number) => {
      responseText += `${index + 1}. *${exp.name}* — ${exp.description}\n`;
    });
    responseText += "\nНапишите 'Да', чтобы начать, или предложите свои правки.";

    // 3. Обновляем состояние
    sessionContext.state = 'APPROVING_EXPERTS';
    sessionContext.experts = experts;
    sessionContext.problem = ctx.message.text;
    db.updateSession(sessionDb.id, { 
      context: JSON.stringify(sessionContext),
      title: ctx.message.text.substring(0, 50) + '...'
    });

    // 4. Отправляем ответ
    db.addMessage(sessionDb.id, 'assistant', responseText);
    await ctx.reply(responseText, { parse_mode: 'Markdown' });

  } else if (state === 'APPROVING_EXPERTS') {
    if (ctx.message.text.toLowerCase().includes('да') || ctx.message.text.toLowerCase().includes('ok')) {
      sessionContext.state = 'DISCUSSION';
      db.updateSession(sessionDb.id, { context: JSON.stringify(sessionContext) });
      
      const startMsg = "Отлично! Совет директоров начинает работу. Первый вопрос задаст наш эксперт.";
      await ctx.reply(startMsg);
      
      const firstExpert = sessionContext.experts[0];
      if (firstExpert) {
         // Системный промпт первого эксперта
         const prompt: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
            { role: 'system', content: firstExpert.system_prompt },
            { role: 'user', content: `Пользователь пришел с проблемой: "${sessionContext.problem}". Начни обсуждение, задав открытый и глубокий уточняющий вопрос. Не здоровайся, сразу к делу.` }
         ];
         const expertResponse = await llm.chatCompletion(prompt);
         
         db.addMessage(sessionDb.id, 'assistant', expertResponse, firstExpert.name);
         await ctx.reply(`*${firstExpert.name}:*\n${expertResponse}`, { parse_mode: 'Markdown' });
      }

    } else {
      await ctx.reply("Пока я умею принимать только согласие ('Да'). Редактирование экспертов будет в следующей версии!");
    }

  } else if (state === 'DISCUSSION') {
     // 1. Получаем историю сообщений
     const messages = db.getSessionMessages(sessionDb.id);
     
     // 2. Определяем, кто из экспертов должен ответить
     // В MVP просто берем случайного эксперта или чередуем их,
     // но для логичности диалога пусть пока отвечает "Лидер" (первый в списке)
     // или тот, кого логично спросить.
     // Упростим: берем случайного эксперта для разнообразия мнений, кроме последнего отвечавшего (если возможно)
     const experts = sessionContext.experts as ExpertRole[];
     const randomExpert = experts[Math.floor(Math.random() * experts.length)];
     
     // 3. Формируем контекст для LLM
     const llmMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
       { role: 'system', content: `Ты участвуешь в "Совете директоров". Твоя роль: ${randomExpert.name}. Твоя задача: ${randomExpert.system_prompt}.
       
       Контекст проблемы: ${sessionContext.problem}.
       
       Веди диалог с пользователем. Если нужно, спорь с другими экспертами.
       Твоя цель - помочь пользователю решить проблему.
       Не пиши "Как [Роль]", просто отвечай.` }
     ];

     // Добавляем последние 10 сообщений для контекста (чтобы не перегружать токены)
     const recentMessages = messages.slice(-10);
     recentMessages.forEach(msg => {
       if (msg.role === 'user') {
         llmMessages.push({ role: 'user', content: msg.content });
       } else if (msg.role === 'assistant') {
         const prefix = msg.author_name ? `[${msg.author_name}]: ` : '';
         llmMessages.push({ role: 'assistant', content: prefix + msg.content });
       }
     });

     // 4. Генерируем ответ
     await ctx.replyWithChatAction('typing'); // Показываем "печатает..."
     const response = await llm.chatCompletion(llmMessages);
     
     // 5. Сохраняем и отправляем
     db.addMessage(sessionDb.id, 'assistant', response, randomExpert.name);
     await ctx.reply(`*${randomExpert.name}:*\n${response}`, { parse_mode: 'Markdown' });
  }
});

// Запуск
const startBot = async () => {
  console.log('Starting Mastermind Bot...');
  await bot.start();
};

if (require.main === module) {
  startBot();
}

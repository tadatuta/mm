import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LlmService } from '../../services/llm';
import type { ILLMProvider } from '../../services/providers/interfaces';

function createMockProvider(response: string): ILLMProvider {
    return {
        chat: vi.fn().mockResolvedValue(response),
    };
}

function createFailingProvider(error: Error): ILLMProvider {
    return {
        chat: vi.fn().mockRejectedValue(error),
    };
}

describe('LlmService', () => {
    describe('chatCompletion', () => {
        it('returns response from provider', async () => {
            const provider = createMockProvider('Hello from LLM');
            const llm = new LlmService(provider);

            const result = await llm.chatCompletion([
                { role: 'user', content: 'Hi' },
            ]);

            expect(result).toBe('Hello from LLM');
            expect(provider.chat).toHaveBeenCalledOnce();
        });

        it('throws on provider error', async () => {
            const provider = createFailingProvider(new Error('API error'));
            const llm = new LlmService(provider);

            await expect(
                llm.chatCompletion([{ role: 'user', content: 'Hi' }])
            ).rejects.toThrow('Failed to get response from LLM');
        });
    });

    describe('suggestExperts', () => {
        it('returns experts when LLM responds with experts JSON', async () => {
            const response = JSON.stringify({
                experts: [
                    { name: 'Коуч', description: 'Помогает', system_prompt: 'Ты коуч' },
                    { name: 'Критик', description: 'Критикует', system_prompt: 'Ты критик' },
                ],
            });
            const provider = createMockProvider(response);
            const llm = new LlmService(provider);

            const result = await llm.suggestExperts('Как открыть бизнес?');

            expect(result.experts).toHaveLength(2);
            expect(result.experts[0].name).toBe('Коуч');
            expect(result.questions).toBeUndefined();
        });

        it('returns questions when LLM asks for clarification', async () => {
            const response = JSON.stringify({
                questions: ['Какой у вас бюджет?', 'В какой сфере?'],
            });
            const provider = createMockProvider(response);
            const llm = new LlmService(provider);

            const result = await llm.suggestExperts('Бизнес');

            expect(result.experts).toEqual([]);
            expect(result.questions).toHaveLength(2);
        });

        it('returns empty experts on empty response', async () => {
            const provider = createMockProvider('');
            const llm = new LlmService(provider);

            const result = await llm.suggestExperts('Test');

            expect(result.experts).toEqual([]);
        });

        it('returns fallback experts on error', async () => {
            const provider = createFailingProvider(new Error('Network error'));
            const llm = new LlmService(provider);

            const result = await llm.suggestExperts('Test');

            expect(result.isFallback).toBe(true);
            expect(result.experts.length).toBeGreaterThan(0);
        });

        it('passes facts to provider in system prompt', async () => {
            const response = JSON.stringify({ experts: [] });
            const provider = createMockProvider(response);
            const llm = new LlmService(provider);

            await llm.suggestExperts('Test', 'Пользователя зовут Алексей');

            const chatCall = (provider.chat as ReturnType<typeof vi.fn>).mock.calls[0];
            const systemMessage = chatCall[0][0];
            expect(systemMessage.content).toContain('Алексей');
        });
    });

    describe('refineExperts', () => {
        const currentExperts = [
            { name: 'Коуч', description: 'Помогает', system_prompt: 'Ты коуч' },
            { name: 'Маркетолог', description: 'Маркетинг', system_prompt: 'Ты маркетолог' },
        ];

        it('returns updated experts from LLM', async () => {
            const response = JSON.stringify({
                experts: [
                    { name: 'Коуч', description: 'Помогает', system_prompt: 'Ты коуч' },
                    { name: 'Юрист', description: 'Право', system_prompt: 'Ты юрист' },
                ],
            });
            const provider = createMockProvider(response);
            const llm = new LlmService(provider);

            const result = await llm.refineExperts(currentExperts, 'Замени маркетолога на юриста');

            expect(result).toHaveLength(2);
            expect(result[1].name).toBe('Юрист');
        });

        it('returns current experts on error', async () => {
            const provider = createFailingProvider(new Error('Error'));
            const llm = new LlmService(provider);

            const result = await llm.refineExperts(currentExperts, 'Change');

            expect(result).toEqual(currentExperts);
        });

        it('returns current experts on empty response', async () => {
            const provider = createMockProvider('');
            const llm = new LlmService(provider);

            const result = await llm.refineExperts(currentExperts, 'Change');

            expect(result).toEqual(currentExperts);
        });
    });

    describe('extractFacts', () => {
        it('returns extracted facts', async () => {
            const response = JSON.stringify(['Работает дизайнером', 'Живет в Москве']);
            const provider = createMockProvider(response);
            const llm = new LlmService(provider);

            const result = await llm.extractFacts('Я дизайнер из Москвы', '');

            expect(result).toEqual(['Работает дизайнером', 'Живет в Москве']);
        });

        it('returns facts from { facts: [...] } format', async () => {
            const response = JSON.stringify({ facts: ['Факт 1'] });
            const provider = createMockProvider(response);
            const llm = new LlmService(provider);

            const result = await llm.extractFacts('Test', '');

            expect(result).toEqual(['Факт 1']);
        });

        it('returns empty array on empty response', async () => {
            const provider = createMockProvider('');
            const llm = new LlmService(provider);

            const result = await llm.extractFacts('Test', '');

            expect(result).toEqual([]);
        });

        it('returns empty array on error', async () => {
            const provider = createFailingProvider(new Error('Error'));
            const llm = new LlmService(provider);

            const result = await llm.extractFacts('Test', '');

            expect(result).toEqual([]);
        });

        it('returns empty array when LLM returns empty array', async () => {
            const response = JSON.stringify([]);
            const provider = createMockProvider(response);
            const llm = new LlmService(provider);

            const result = await llm.extractFacts('Погода хорошая', '');

            expect(result).toEqual([]);
        });
    });

    describe('generateSummary', () => {
        it('returns summary text', async () => {
            const provider = createMockProvider('# Итоги сессии\n\nВсё хорошо.');
            const llm = new LlmService(provider);

            const messages = [
                { id: 1, session_id: 1, role: 'user' as const, content: 'Проблема', created_at: '' },
                { id: 2, session_id: 1, role: 'assistant' as const, content: 'Ответ', author_name: 'Коуч', created_at: '' },
            ];

            const result = await llm.generateSummary('Как открыть бизнес?', messages);

            expect(result).toContain('Итоги сессии');
        });

        it('throws on empty response', async () => {
            const provider = createMockProvider('');
            const llm = new LlmService(provider);

            await expect(
                llm.generateSummary('Problem', [])
            ).rejects.toThrow('Empty response from LLM');
        });
    });

    describe('getExpertGoalPrompt', () => {
        it('generates prompt with expert details', () => {
            const provider = createMockProvider('');
            const llm = new LlmService(provider);

            const expert = { name: 'Коуч', description: 'Помогает', system_prompt: 'Ты опытный бизнес-коуч' };
            const prompt = llm.getExpertGoalPrompt(expert, 'Как открыть бизнес?');

            expect(prompt).toContain('Коуч');
            expect(prompt).toContain('Ты опытный бизнес-коуч');
            expect(prompt).toContain('Как открыть бизнес?');
        });

        it('includes facts when provided', () => {
            const provider = createMockProvider('');
            const llm = new LlmService(provider);

            const expert = { name: 'Test', description: 'Desc', system_prompt: 'Prompt' };
            const prompt = llm.getExpertGoalPrompt(expert, 'Problem', 'Пользователя зовут Алексей');

            expect(prompt).toContain('Алексей');
            expect(prompt).toContain('ИЗВЕСТНЫЕ ФАКТЫ');
        });

        it('does not include facts section when empty', () => {
            const provider = createMockProvider('');
            const llm = new LlmService(provider);

            const expert = { name: 'Test', description: 'Desc', system_prompt: 'Prompt' };
            const prompt = llm.getExpertGoalPrompt(expert, 'Problem', '');

            expect(prompt).not.toContain('ИЗВЕСТНЫЕ ФАКТЫ');
        });
    });
});

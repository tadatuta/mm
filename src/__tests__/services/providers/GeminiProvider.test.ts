import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LLMMessage } from '../../../services/providers/interfaces';

const { generateContentMock, googleGenAIMock } = vi.hoisted(() => ({
    generateContentMock: vi.fn(),
    googleGenAIMock: vi.fn(),
}));

vi.mock('@google/genai', () => ({
    GoogleGenAI: googleGenAIMock.mockImplementation(function () {
        return {
            models: {
                generateContent: generateContentMock,
            },
        };
    }),
}));

import { GeminiProvider } from '../../../services/providers/GeminiProvider';

describe('GeminiProvider', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('initializes GoogleGenAI in Vertex AI mode', () => {
        new GeminiProvider('test-project', 'us-central1', 'gemini-3-flash-preview');

        expect(googleGenAIMock).toHaveBeenCalledWith({
            vertexai: true,
            project: 'test-project',
            location: 'us-central1',
        });
    });

    it('maps messages and json mode to generateContent config', async () => {
        generateContentMock.mockResolvedValue({ text: '{"ok":true}' });
        const provider = new GeminiProvider('test-project', 'us-central1', 'gemini-3-flash-preview');
        const messages: LLMMessage[] = [
            { role: 'system', content: 'System instruction' },
            { role: 'user', content: 'Привет' },
            { role: 'assistant', content: 'Здравствуйте' },
            { role: 'user', content: 'Продолжай' },
        ];

        const result = await provider.chat(messages, { temperature: 0.2, jsonMode: true });

        expect(generateContentMock).toHaveBeenCalledWith({
            model: 'gemini-3-flash-preview',
            contents: [
                { role: 'user', parts: [{ text: 'Привет' }] },
                { role: 'model', parts: [{ text: 'Здравствуйте' }] },
                { role: 'user', parts: [{ text: 'Продолжай' }] },
            ],
            config: {
                temperature: 0.2,
                responseMimeType: 'application/json',
                systemInstruction: 'System instruction',
            },
        });
        expect(result).toBe('{"ok":true}');
    });

    it('uses defaults when options are omitted', async () => {
        generateContentMock.mockResolvedValue({ text: 'Ответ' });
        const provider = new GeminiProvider('test-project', 'us-central1', 'gemini-3-flash-preview');

        await provider.chat([{ role: 'user', content: 'Hi' }]);

        expect(generateContentMock).toHaveBeenCalledWith({
            model: 'gemini-3-flash-preview',
            contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
            config: {
                temperature: 0.7,
                responseMimeType: undefined,
                systemInstruction: undefined,
            },
        });
    });

    it('throws when only system messages are provided', async () => {
        const provider = new GeminiProvider('test-project', 'us-central1', 'gemini-3-flash-preview');

        await expect(
            provider.chat([{ role: 'system', content: 'Only system' }])
        ).rejects.toThrow('Gemini provider requires at least one non-system message');
        expect(generateContentMock).not.toHaveBeenCalled();
    });

    it('rethrows SDK errors', async () => {
        generateContentMock.mockRejectedValue(new Error('SDK failure'));
        const provider = new GeminiProvider('test-project', 'us-central1', 'gemini-3-flash-preview');

        await expect(
            provider.chat([{ role: 'user', content: 'Hello' }])
        ).rejects.toThrow('SDK failure');
    });
});

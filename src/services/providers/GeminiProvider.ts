import { GoogleGenAI } from '@google/genai';
import { logger } from '../../utils/logger';
import { ILLMProvider, LLMMessage } from './interfaces';

export class GeminiProvider implements ILLMProvider {
    private client: GoogleGenAI;
    private model: string;

    constructor(projectId: string, location: string, model: string) {
        this.client = new GoogleGenAI({
            vertexai: true,
            project: projectId,
            location,
        });
        this.model = model;
    }

    async chat(messages: LLMMessage[], options?: { temperature?: number, jsonMode?: boolean }): Promise<string> {
        const systemInstruction = messages
            .filter(m => m.role === 'system')
            .map(m => m.content)
            .join('\n\n')
            .trim();

        const contents = messages
            .filter(m => m.role !== 'system')
            .map(m => ({
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: m.content }],
            }));

        if (contents.length === 0) {
            throw new Error('Gemini provider requires at least one non-system message');
        }

        try {
            logger.debug('Sending request to Gemini Vertex AI', {
                model: this.model,
                messageCount: messages.length,
                jsonMode: options?.jsonMode,
            });

            const response = await this.client.models.generateContent({
                model: this.model,
                contents,
                config: {
                    temperature: options?.temperature ?? 0.7,
                    responseMimeType: options?.jsonMode ? 'application/json' : undefined,
                    systemInstruction: systemInstruction || undefined,
                },
            });

            const content = response.text || '';
            logger.debug('Received response from Gemini Vertex AI', {
                contentLength: content.length,
            });

            return content;
        } catch (error) {
            logger.error('Gemini Provider Error:', error);
            throw error;
        }
    }
}


import OpenAI from 'openai';
import { ILLMProvider, LLMMessage } from './interfaces';

export class OpenAIProvider implements ILLMProvider {
    private client: OpenAI;
    private model: string;
    private ignoreJsonMode: boolean;

    constructor(apiKey: string, baseURL: string, model: string, options: { ignoreJsonMode?: boolean } = {}) {
        this.client = new OpenAI({
            apiKey,
            baseURL,
        });
        this.model = model;
        this.ignoreJsonMode = !!options.ignoreJsonMode;
    }

    async chat(messages: LLMMessage[], options?: { temperature?: number, jsonMode?: boolean }): Promise<string> {
        try {
            const response = await this.client.chat.completions.create({
                model: this.model,
                messages: messages,
                temperature: options?.temperature || 0.7,
                response_format: (options?.jsonMode && !this.ignoreJsonMode) ? { type: "json_object" } : undefined
            });

            return response.choices[0]?.message?.content || '';
        } catch (error) {
            console.error('OpenAI Provider Error:', error);
            throw error;
        }
    }
}


import OpenAI from 'openai';
import { ILLMProvider, LLMMessage } from './interfaces';
import { logger } from '../../utils/logger';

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
            logger.debug(`Sending request to OpenAI compatible provider`, {
                model: this.model,
                baseUrl: this.client.baseURL,
                messageCount: messages.length,
                jsonMode: options?.jsonMode
            });

            const response = await this.client.chat.completions.create({
                model: this.model,
                messages: messages,
                temperature: options?.temperature || 0.7,
                response_format: (options?.jsonMode && !this.ignoreJsonMode) ? { type: "json_object" } : undefined
            });

            const content = response.choices[0]?.message?.content || '';
            logger.debug('Received response from OpenAI provider', {
                contentLength: content.length,
                finishReason: response.choices[0]?.finish_reason
            });

            return content;
        } catch (error) {
            logger.error('OpenAI Provider Error:', error);
            throw error;
        }
    }
}

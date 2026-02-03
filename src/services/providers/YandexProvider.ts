
import axios from 'axios';
import { ILLMProvider, LLMMessage } from './interfaces';

export class YandexProvider implements ILLMProvider {
    private apiKey: string;
    private folderId: string;
    private model: string;

    constructor(apiKey: string, folderId: string, model: string) {
        this.apiKey = apiKey;
        this.folderId = folderId;
        this.model = model;
    }

    async chat(messages: LLMMessage[], options?: { temperature?: number, jsonMode?: boolean }): Promise<string> {
        const url = 'https://llm.api.cloud.yandex.net/foundationModels/v1/completion';

        // YandexGPT ожидает modelUri вида "gpt://folderId/modelName"
        // Если model пришел уже полный, используем его, иначе собираем
        const modelUri = this.model.startsWith('gpt://')
            ? this.model
            : `gpt://${this.folderId}/${this.model}`;

        const body = {
            modelUri: modelUri,
            completionOptions: {
                stream: false,
                temperature: options?.temperature || 0.6,
                maxTokens: "2000"
            },
            messages: messages.map(m => ({
                role: m.role,
                text: m.content
            }))
        };

        try {
            const response = await axios.post(url, body, {
                headers: {
                    'Authorization': `Api-Key ${this.apiKey}`,
                    'Content-Type': 'application/json'
                }
            });

            // Ответ YandexGPT
            return response.data?.result?.alternatives?.[0]?.message?.text || '';
        } catch (error: any) {
            console.error('Yandex Provider Error:', error);
            if (axios.isAxiosError(error)) {
                console.error('Response data:', error.response?.data);
            }
            throw error;
        }
    }
}

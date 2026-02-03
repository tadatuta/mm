
export interface LLMMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export interface ILLMProvider {
    chat(messages: LLMMessage[], options?: { temperature?: number, jsonMode?: boolean }): Promise<string>;
}


import axios from 'axios';
import { config } from '../config/env';
import { logger } from '../utils/logger';

export class YandexSTT {
    private static readonly STT_URL = 'https://stt.api.cloud.yandex.net/speech/v1/stt:recognize';

    /**
     * Recognizes speech from audio buffer.
     * @param audioBuffer The audio content.
     * @param languageCode Language code (default: ru-RU).
     * @returns Transcribed text.
     */
    static async recognize(audioBuffer: Buffer, languageCode: string = 'ru-RU'): Promise<string> {
        if (!config.yandex.apiKey && !config.yandex.folderId) {
            throw new Error("Yandex STT requires API Key or IAM Token (folderId + token). Currently implementation supports API Key primarily or raw request.");
        }

        // Determining auth header: API Key is simplest for server-side.
        // If using IAM token, it should be passed differently. 
        // Assuming API Key is available as per config/env.ts structure which has apiKey.

        const headers: Record<string, string> = {};
        if (config.yandex.apiKey) {
            headers['Authorization'] = `Api-Key ${config.yandex.apiKey}`;
        } else {
            // Fallback or other auth methods if needed, but per env.ts we have apiKey
            throw new Error("Yandex API Key is missing in config.");
        }

        // Set params
        // topic: general
        // profanityFilter: false
        // format: oggopus (Telegram voice usually)
        const params = new URLSearchParams({
            topic: 'general',
            lang: languageCode,
            format: 'oggopus', // Telegram voice messages are usually OGG Opus
        });

        try {
            logger.debug(`Sending ${audioBuffer.length} bytes to Yandex STT...`);
            const response = await axios.post(
                `${this.STT_URL}?${params.toString()}`,
                audioBuffer,
                {
                    headers: {
                        ...headers,
                        'Content-Type': 'application/octet-stream',
                    },
                    responseType: 'json' // Axios parses JSON by default
                }
            );

            // Yandex STT response format: { "result": "текст" }
            const result = response.data?.result;

            if (!result) {
                logger.warn("Yandex STT returned empty result", { data: response.data });
                return "";
            }

            logger.info(`Yandex STT recognized: "${result}"`);
            return result;

        } catch (error: unknown) {
            if (axios.isAxiosError(error)) {
                logger.error("Yandex STT Axios Error:", {
                    status: error.response?.status,
                    data: error.response?.data
                });
            } else {
                logger.error("Yandex STT Error:", error);
            }
            throw new Error("Failed to process voice message.");
        }
    }
}

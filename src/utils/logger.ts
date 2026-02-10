export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

const VALID_LEVELS: LogLevel[] = ['DEBUG', 'INFO', 'WARN', 'ERROR'];

class Logger {
    private level: LogLevel;

    constructor() {
        const envLevel = (process.env.LOG_LEVEL || 'INFO').toUpperCase() as LogLevel;
        this.level = VALID_LEVELS.includes(envLevel) ? envLevel : 'INFO';
    }

    private format(level: LogLevel, message: string, meta?: unknown): string {
        const timestamp = new Date().toISOString();
        const metaStr = meta ? `\nMetadata: ${JSON.stringify(meta, null, 2)}` : '';
        return `[${timestamp}] [${level}] ${message}${metaStr}`;
    }

    debug(message: string, meta?: unknown) {
        if (this.level === 'DEBUG') {
            console.debug(this.format('DEBUG', message, meta));
        }
    }

    info(message: string, meta?: unknown) {
        if (this.level === 'DEBUG' || this.level === 'INFO') {
            console.info(this.format('INFO', message, meta));
        }
    }

    warn(message: string, meta?: unknown) {
        if (this.level !== 'ERROR') {
            console.warn(this.format('WARN', message, meta));
        }
    }

    error(message: string, meta?: unknown) {
        console.error(this.format('ERROR', message, meta));
    }
}

export const logger = new Logger();

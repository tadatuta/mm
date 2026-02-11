import { describe, it, expect } from 'vitest';
import { splitMessage, escapeMarkdown, sanitizeForTelegram } from '../../utils/telegram';

describe('splitMessage', () => {
    it('returns single-element array when text is within limit', () => {
        const text = 'Hello, world!';
        expect(splitMessage(text, 100)).toEqual([text]);
    });

    it('returns original text if exactly at limit', () => {
        const text = 'a'.repeat(4096);
        expect(splitMessage(text)).toEqual([text]);
    });

    it('splits at newlines when possible', () => {
        const line1 = 'a'.repeat(50);
        const line2 = 'b'.repeat(50);
        const text = `${line1}\n${line2}`;
        const result = splitMessage(text, 60);

        expect(result).toHaveLength(2);
        expect(result[0]).toBe(line1);
        expect(result[1]).toBe(line2);
    });

    it('hard-splits lines longer than limit', () => {
        const text = 'x'.repeat(250);
        const result = splitMessage(text, 100);

        expect(result.length).toBeGreaterThanOrEqual(2);
        result.forEach(chunk => {
            expect(chunk.length).toBeLessThanOrEqual(100);
        });
        // All chars preserved
        expect(result.join('')).toBe(text);
    });

    it('handles empty text', () => {
        expect(splitMessage('')).toEqual(['']);
    });

    it('handles multi-line text with mixed lengths', () => {
        const lines = [
            'Short line',
            'a'.repeat(80),
            'Another short line',
            'b'.repeat(80),
        ];
        const text = lines.join('\n');
        const result = splitMessage(text, 100);

        // All text should be preserved
        expect(result.join('\n')).toBe(text);
    });
});

describe('escapeMarkdown', () => {
    it('escapes underscore', () => {
        expect(escapeMarkdown('hello_world')).toBe('hello\\_world');
    });

    it('escapes asterisk', () => {
        expect(escapeMarkdown('*bold*')).toBe('\\*bold\\*');
    });

    it('escapes brackets', () => {
        expect(escapeMarkdown('[link](url)')).toBe('\\[link\\](url)');
    });

    it('escapes backtick', () => {
        expect(escapeMarkdown('`code`')).toBe('\\`code\\`');
    });

    it('escapes backslash', () => {
        expect(escapeMarkdown('a\\b')).toBe('a\\\\b');
    });

    it('returns empty string for empty input', () => {
        expect(escapeMarkdown('')).toBe('');
    });

    it('returns empty string for falsy input', () => {
        expect(escapeMarkdown(undefined as unknown as string)).toBe('');
    });

    it('does not modify text without special characters', () => {
        expect(escapeMarkdown('hello world 123')).toBe('hello world 123');
    });
});

describe('sanitizeForTelegram', () => {
    it('preserves fenced code blocks', () => {
        const text = '```js\nconst x = 1;\n```';
        expect(sanitizeForTelegram(text)).toBe(text);
    });

    it('preserves inline code', () => {
        const text = 'Use `npm install` to install';
        const result = sanitizeForTelegram(text);
        expect(result).toContain('`npm install`');
    });

    it('preserves markdown links', () => {
        const text = 'Visit [Google](https://google.com) now';
        const result = sanitizeForTelegram(text);
        expect(result).toContain('[Google](https://google.com)');
    });

    it('converts **bold** to *bold*', () => {
        const text = 'This is **bold** text';
        const result = sanitizeForTelegram(text);
        expect(result).toContain('*bold*');
        expect(result).not.toContain('**');
    });

    it('replaces bullet asterisks with •', () => {
        const text = '* Item 1\n* Item 2';
        const result = sanitizeForTelegram(text);
        expect(result).toContain('•');
        expect(result).not.toMatch(/^\*/m);
    });

    it('escapes underscores in regular text', () => {
        const text = 'snake_case variable';
        const result = sanitizeForTelegram(text);
        expect(result).toContain('\\_');
    });

    it('returns empty string for empty input', () => {
        expect(sanitizeForTelegram('')).toBe('');
    });

    it('handles mixed content — code + bold + regular text', () => {
        const text = 'Use `code` and **bold** with some_var';
        const result = sanitizeForTelegram(text);
        expect(result).toContain('`code`');
        expect(result).toContain('*bold*');
        expect(result).toContain('\\_');
    });
});

import { describe, it, expect } from 'vitest';
import { extractJson } from '../../services/llm';

describe('extractJson', () => {
    it('parses plain JSON object', () => {
        const input = '{"experts": []}';
        expect(extractJson(input)).toEqual({ experts: [] });
    });

    it('parses plain JSON array', () => {
        const input = '["fact1", "fact2"]';
        expect(extractJson(input)).toEqual(['fact1', 'fact2']);
    });

    it('extracts JSON from ```json fence', () => {
        const input = '```json\n{"experts": [{"name": "Test"}]}\n```';
        expect(extractJson(input)).toEqual({ experts: [{ name: 'Test' }] });
    });

    it('extracts JSON from ``` fence without json label', () => {
        const input = '```\n{"questions": ["Вопрос 1"]}\n```';
        expect(extractJson(input)).toEqual({ questions: ['Вопрос 1'] });
    });

    it('extracts JSON with surrounding text', () => {
        const input = 'Here is the result:\n{"experts": []}\nHope this helps!';
        expect(extractJson(input)).toEqual({ experts: [] });
    });

    it('skips invalid fragments and parses the next valid JSON block', () => {
        const input = 'Noise {not: json} then valid {"experts": [{"name": "A"}]}';
        expect(extractJson(input)).toEqual({ experts: [{ name: 'A' }] });
    });

    it('handles JSON with whitespace', () => {
        const input = '  \n  { "experts": [] }  \n  ';
        expect(extractJson(input)).toEqual({ experts: [] });
    });

    it('throws on completely invalid input', () => {
        expect(() => extractJson('not json at all')).toThrow();
    });

    it('throws on empty string', () => {
        expect(() => extractJson('')).toThrow();
    });

    it('handles nested JSON structures', () => {
        const input = '{"experts": [{"name": "Коуч", "description": "Помогает", "system_prompt": "Ты коуч"}]}';
        const result = extractJson(input) as Record<string, unknown>;
        expect(Array.isArray(result.experts)).toBe(true);
        expect((result.experts as Array<Record<string, string>>)[0].name).toBe('Коуч');
    });
});

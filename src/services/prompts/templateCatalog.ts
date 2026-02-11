export type PromptTemplateKey =
  | 'suggestExperts'
  | 'refineExperts'
  | 'extractFacts'
  | 'expertGoal'
  | 'summary';

export type PromptTemplateMap = Record<PromptTemplateKey, string>;

export const PROMPT_TEMPLATE_KEYS: PromptTemplateKey[] = [
  'suggestExperts',
  'refineExperts',
  'extractFacts',
  'expertGoal',
  'summary',
];

export function isPromptTemplateKey(value: string): value is PromptTemplateKey {
  return PROMPT_TEMPLATE_KEYS.includes(value as PromptTemplateKey);
}

export class PromptTemplateCatalog {
  constructor(private readonly templates: PromptTemplateMap) {}

  render(key: PromptTemplateKey, variables: Record<string, string> = {}): string {
    const template = this.templates[key];
    return template.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, token: string) => {
      return variables[token] ?? '';
    }).trim();
  }
}

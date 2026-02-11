import { describe, expect, it } from 'vitest';

import { PromptTemplateCatalog } from '../../../services/prompts/templateCatalog';

describe('PromptTemplateCatalog', () => {
  const catalog = new PromptTemplateCatalog({
    suggestExperts: 'Facts:\n{{factsBlock}}',
    refineExperts: 'Current:\n{{currentExpertsJson}}',
    extractFacts: 'Existing:\n{{existingFactsBlock}}',
    expertGoal: 'Expert: {{expertName}} / {{expertSystemPrompt}} / {{problem}} / {{factsBlock}}',
    summary: 'Problem={{problem}}\nContext={{contextText}}',
  });

  it('renders template variables', () => {
    const output = catalog.render('suggestExperts', { factsBlock: 'Fact A' });
    expect(output).toContain('Fact A');
  });

  it('replaces missing variables with empty string', () => {
    const output = catalog.render('expertGoal', { expertName: 'Коуч' });
    expect(output).toContain('Expert: Коуч');
    expect(output).not.toContain('{{');
  });

  it('trims final output', () => {
    const output = catalog.render('summary', { problem: 'P', contextText: 'C' });
    expect(output).toBe('Problem=P\nContext=C');
  });
});

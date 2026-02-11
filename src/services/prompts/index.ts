import fs from 'fs';
import path from 'path';

import type { ExpertRole } from '../../domain/expert';
import { config } from '../../config/env';
import { logger } from '../../utils/logger';
import { DEFAULT_PROMPT_TEMPLATES, TELEGRAM_FORMATTING_CONTEXT } from './defaultTemplates';
import {
  isPromptTemplateKey,
  PromptTemplateCatalog,
  PromptTemplateMap,
} from './templateCatalog';

function buildFactsBlock(facts: string): string {
  if (!facts) return '';
  return `ИЗВЕСТНЫЕ ФАКТЫ О ПОЛЬЗОВАТЕЛЕ:\n${facts}\n`;
}

function loadTemplateOverrides(templatesPath?: string): Partial<PromptTemplateMap> {
  if (!templatesPath) return {};

  const resolvedPath = path.resolve(templatesPath);
  if (!fs.existsSync(resolvedPath)) {
    logger.warn('Prompt templates override file does not exist', { templatesPath: resolvedPath });
    return {};
  }

  try {
    const raw = fs.readFileSync(resolvedPath, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const overrides: Partial<PromptTemplateMap> = {};

    for (const [key, value] of Object.entries(parsed)) {
      if (!isPromptTemplateKey(key)) continue;
      if (typeof value !== 'string' || value.trim().length === 0) continue;
      overrides[key] = value;
    }

    logger.info('Prompt template overrides loaded', {
      templatesPath: resolvedPath,
      templatesCount: Object.keys(overrides).length,
    });

    return overrides;
  } catch (error) {
    logger.error('Failed to load prompt template overrides', { templatesPath: resolvedPath, error });
    return {};
  }
}

const promptCatalog = new PromptTemplateCatalog({
  ...DEFAULT_PROMPT_TEMPLATES,
  ...loadTemplateOverrides(config.prompts.templatesPath),
});

export function buildSuggestExpertsPrompt(facts: string): string {
  return promptCatalog.render('suggestExperts', {
    factsBlock: buildFactsBlock(facts),
  });
}

export function buildRefineExpertsPrompt(currentExperts: ExpertRole[]): string {
  return promptCatalog.render('refineExperts', {
    currentExpertsJson: JSON.stringify(currentExperts),
  });
}

export function buildExtractFactsPrompt(existingFacts: string): string {
  return promptCatalog.render('extractFacts', {
    existingFactsBlock: existingFacts || '(нет фактов)',
  });
}

export function buildExpertGoalPrompt(expert: ExpertRole, problem: string, facts: string): string {
  return promptCatalog.render('expertGoal', {
    expertName: expert.name,
    expertSystemPrompt: expert.system_prompt,
    problem,
    factsBlock: buildFactsBlock(facts),
    telegramFormattingContext: TELEGRAM_FORMATTING_CONTEXT,
  });
}

export function buildSummaryPrompt(problem: string, contextText: string): string {
  return promptCatalog.render('summary', {
    problem,
    contextText,
    telegramFormattingContext: TELEGRAM_FORMATTING_CONTEXT,
  });
}


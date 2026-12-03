import type { Locale } from '@/lib/i18n';

export const stageIds = ['operations', 'measurement', 'goals', 'perspectives', 'information', 'performance', 'recognition', 'growth'] as const;
export type StageId = typeof stageIds[number];
export const industryIds = ['restaurants', 'retail', 'staffing', 'multisite'] as const;
export type IndustryId = typeof industryIds[number];
export type Scenario = { title: string; body: string; items: string[] };
export type TransformationStage = {
  id: StageId;
  title: string;
  discipline: string;
  question: string;
  summary: string;
  before: Scenario;
  after: Scenario;
  value: string;
  steps: { title: string; body: string }[];
  example: { label: string; detail: string };
  next: string;
};
export type IndustryChapter = {
  id: StageId;
  beforeTitle: string;
  beforeText: string;
  afterTitle: string;
  afterText: string;
  value: string;
  example: string;
};
export type IndustryStory = {
  id: IndustryId;
  title: string;
  eyebrow: string;
  lead: string;
  current: string;
  potential: string;
  chapters: IndustryChapter[];
};
export type StageLibrary = Record<Locale, TransformationStage[]>;
export type IndustryLibrary = Record<Locale, Record<IndustryId, IndustryStory>>;

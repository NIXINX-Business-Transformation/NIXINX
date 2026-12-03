import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StagePage } from '@/components/transformation-experience';
import { isLocale } from '@/lib/i18n';
import { transformationStages } from '@/lib/transformation-copy';
import { industryIds, stageIds, type IndustryId, type StageId } from '@/lib/transformation-types';

type Props = {
  params: Promise<{ locale: string; stage: string }>;
  searchParams: Promise<{ industry?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, stage } = await params;
  if (!isLocale(locale)) return {};
  const content = transformationStages[locale].find(item => item.id === stage);
  if (!content) return {};
  return {
    title: content.title,
    description: content.summary,
    alternates: { canonical: `/${locale}/transformation/${stage}`, languages: { en: `/en/transformation/${stage}`, es: `/es/transformation/${stage}`, fr: `/fr/transformation/${stage}` } },
  };
}

export default async function Page({ params, searchParams }: Props) {
  const { locale, stage } = await params;
  if (!isLocale(locale) || !stageIds.includes(stage as StageId)) notFound();
  const query = await searchParams;
  const industry = typeof query.industry === 'string' && industryIds.includes(query.industry as IndustryId) ? query.industry as IndustryId : undefined;
  return <StagePage locale={locale} stageId={stage as StageId} industry={industry} />;
}

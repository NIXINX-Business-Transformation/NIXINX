import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { JourneyPage } from '@/components/transformation-experience';
import { isLocale, locales } from '@/lib/i18n';
import { industryJourneys } from '@/lib/industry-journey-copy';
import { industryIds, type IndustryId } from '@/lib/transformation-types';

export function generateStaticParams() {
  return locales.flatMap(locale => industryIds.map(id => ({ locale, id })));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
  const { locale, id } = await params;
  if (!isLocale(locale) || !industryIds.includes(id as IndustryId)) return {};
  const content = industryJourneys[locale][id as IndustryId];
  return {
    title: content.title,
    description: content.lead,
    alternates: { canonical: `/${locale}/industries/${id}`, languages: { en: `/en/industries/${id}`, es: `/es/industries/${id}`, fr: `/fr/industries/${id}` } },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  // Preserve links shared with earlier preview versions.
  if (/^[0-3]$/.test(id)) redirect(`/${locale}/industries/${industryIds[Number(id)]}`);
  if (!industryIds.includes(id as IndustryId)) notFound();
  return <JourneyPage locale={locale} industry={id as IndustryId} />;
}

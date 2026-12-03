import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JourneyPage } from '@/components/transformation-experience';
import { isLocale, locales } from '@/lib/i18n';
import { journeyUi } from '@/lib/journey-ui';

export function generateStaticParams() {
  return locales.map(locale => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return {
    title: journeyUi[locale].transformation,
    description: journeyUi[locale].introduction,
    alternates: { canonical: `/${locale}/transformation`, languages: { en: '/en/transformation', es: '/es/transformation', fr: '/fr/transformation' } },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <JourneyPage locale={locale} />;
}

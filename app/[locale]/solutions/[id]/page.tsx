import { notFound, redirect } from 'next/navigation';
import { isLocale } from '@/lib/i18n';

// Original capability links now lead to the relevant transformation chapter.
const chapters = ['operations', 'operations', 'information', 'measurement', 'performance', 'growth'] as const;

export default async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !/^[0-5]$/.test(id)) notFound();
  redirect(`/${locale}/transformation/${chapters[Number(id)]}`);
}

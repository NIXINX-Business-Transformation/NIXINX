'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BrandMark, Wordmark } from '@/components/brand';
import type { Locale } from '@/lib/i18n';
import { journeyUi } from '@/lib/journey-ui';
import type { IndustryId } from '@/lib/transformation-types';

export default function MarketingHeader({ locale, industry }: { locale: Locale; industry?: IndustryId }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const c = journeyUi[locale];
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  const links = [[`/${locale}/transformation`, c.transformation], [`/${locale}/industries`, c.industries], [`/${locale}#begin`, c.begin]];
  return <header className="site-header">
    <div className="nav-wrap">
      <Link className="logo" href={`/${locale}`} aria-label="NIXINX"><BrandMark /><Wordmark /></Link>
      <nav id="main-navigation" className={open ? 'main-nav is-open' : 'main-nav'} aria-label={c.navigation}>
        {links.map(([href, label]) => <Link href={href} key={href} onClick={() => setOpen(false)} aria-current={pathname?.startsWith(href) ? 'page' : undefined}>{label}</Link>)}
        <Link className="nav-assessment" href={`/${locale}#contact`} onClick={() => setOpen(false)}>{c.contact}</Link>
      </nav>
      <div className="nav-side">
        <Link className="nav-login" href={`/${locale}/account`} aria-label={c.portal}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.5" /><path d="M5 20v-1a7 7 0 0 1 14 0v1" /></svg><span>{c.portal}</span></Link>
        <div className="lang" aria-label="Language / Idioma / Langue">
          {(['en', 'es', 'fr'] as Locale[]).map(code => <Link key={code} href={(pathname ? pathname.replace(/^\/(en|es|fr)(?=\/|$)/, `/${code}`) : `/${code}`) + (industry ? `?industry=${industry}` : '')} aria-current={code === locale ? 'page' : undefined} hrefLang={code} lang={code} onClick={() => { document.cookie = `nixinx_locale=${code}; Path=/; Max-Age=31536000; SameSite=Lax`; }}>{code.toUpperCase()}</Link>)}
        </div>
        <Link className="nav-action" href={`/${locale}#contact`}>{c.startCta} <span aria-hidden="true">↗</span></Link>
        <button className="menu-trigger" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="main-navigation" aria-label={c.menu}>{open ? '✕' : '☰'}</button>
      </div>
    </div>
  </header>;
}

'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { PillarIcon, Wordmark } from '@/components/brand';
import MarketingHeader from '@/components/marketing-header';
import TransformationVisual from '@/components/transformation-visual';
import { useJourneyMotion } from '@/components/use-journey-motion';
import { transformationStages } from '@/lib/transformation-copy';
import { industryJourneys } from '@/lib/industry-journey-copy';
import { journeyUi, stageIcons, stagePhoto, photoAlt } from '@/lib/journey-ui';
import { industryIds, stageIds, type IndustryId, type StageId, type TransformationStage } from '@/lib/transformation-types';
import type { Locale } from '@/lib/i18n';
import './transformation-experience.css';

const number = (index: number) => String(index + 1).padStart(2, '0');
const industryPhotos: Record<IndustryId, string> = { restaurants: 'operations', retail: 'retail', staffing: 'staffing', multisite: 'multisite' };
const industryShort = {
  es: { restaurants: 'Restaurantes', retail: 'Retail y mayoreo', staffing: 'Staffing y servicios', multisite: 'Multisucursal' },
  en: { restaurants: 'Restaurants', retail: 'Retail & wholesale', staffing: 'Staffing & services', multisite: 'Multi-location' },
  fr: { restaurants: 'Restauration', retail: 'Commerce', staffing: 'Personnel et services', multisite: 'Multisites' },
};

function Arrow({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 48 24" fill="none" aria-hidden="true"><path d="M2 12h42M34 3l10 9-10 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function LinkArrow() {
  return <svg className="nx-link-arrow" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 18 12-12M6 6h12v12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function Photo({ id, locale, industry, priority = false }: { id: StageId; locale: Locale; industry?: IndustryId; priority?: boolean }) {
  const alt = industry ? `${photoAlt[locale][id]} ${industryShort[locale][industry]}.` : photoAlt[locale][id];
  return <figure className="nx-photo" data-journey-reveal="photo">
    <Image src={stagePhoto(id, industry)} alt={alt} fill sizes="(max-width: 740px) 100vw, (max-width: 1100px) 42vw, 36vw" priority={priority} quality={82} />
    <figcaption>{journeyUi[locale].photoNote}</figcaption>
  </figure>;
}

function IndustryLinks({ locale, stage }: { locale: Locale; stage?: StageId }) {
  const c = journeyUi[locale];
  return <div className="nx-industry-links">{industryIds.map(id => <Link key={id} href={`/${locale}/industries/${id}${stage ? `#stage-${stage}` : ''}`}><span>{industryShort[locale][id]}</span><span aria-hidden="true"><LinkArrow /></span></Link>)}</div>;
}

function Chapter({ stage, index, locale, industry, detail = false }: { stage: TransformationStage; index: number; locale: Locale; industry?: IndustryId; detail?: boolean }) {
  const c = journeyUi[locale];
  const context = industry ? industryJourneys[locale][industry].chapters.find(item => item.id === stage.id) : undefined;
  const [variant, setVariant] = useState<'routine' | 'orders'>('routine');
  const ordersLabels = locale === 'es' ? ['Comandas en papel y llamadas', 'Handheld y cocina coordinados'] : locale === 'fr' ? ['Bons papier et appels', 'Terminal mobile et cuisine coordonnés'] : ['Paper tickets and calls', 'Handheld and coordinated kitchen'];
  const showVariants = stage.id === 'operations' && (!industry || industry === 'restaurants');
  const useOrders = showVariants && variant === 'orders';
  const titles = useOrders ? ordersLabels : [context?.beforeTitle ?? stage.before.title, context?.afterTitle ?? stage.after.title];
  const stageHref = `/${locale}/transformation/${stage.id}${industry ? `?industry=${industry}` : ''}`;
  const Heading = detail ? 'h1' : 'h2';
  return <section className={`nx-chapter${detail ? ' nx-chapter-detail' : ''}`} id={`stage-${stage.id}`} data-stage={stage.id} aria-labelledby={`title-${stage.id}`}>
    <div className="nx-chapter-heading" data-journey-reveal="heading">
      <div className="nx-chapter-title"><span className="nx-kicker"><b>{number(index)}</b><span>{stage.discipline}</span></span><Heading id={`title-${stage.id}`}>{stage.title}</Heading></div>
      <p className="nx-chapter-summary">{stage.summary}</p>
    </div>
    <div className="nx-chapter-layout">
      <Photo id={stage.id} locale={locale} industry={industry} priority={detail} />
      <div className="nx-comparison-wrap" data-journey-reveal="comparison">
        {showVariants && <div className="nx-view-options" role="group" aria-label={c.compare}><button type="button" aria-pressed={variant === 'routine'} onClick={() => setVariant('routine')}>{c.routine}</button><button type="button" aria-pressed={variant === 'orders'} onClick={() => setVariant('orders')}>{c.orders}</button></div>}
        <div className="nx-comparison" aria-label={c.compare}>
          <article className="nx-current"><span className="nx-scenario-label">{c.before}</span><h3>{titles[0]}</h3><TransformationVisual stage={stage.id} after={false} locale={locale} industry={industry} variant={variant} /></article>
          <div className="nx-transition" aria-label={c.change}><Arrow /><span>{c.change}</span></div>
          <article className="nx-possible"><span className="nx-scenario-label">{c.after}</span><h3>{titles[1]}</h3><TransformationVisual stage={stage.id} after locale={locale} industry={industry} variant={variant} /></article>
        </div>
        <p className="nx-demo-note">{c.dataNote}</p>
      </div>
    </div>
    <div className="nx-chapter-value" data-journey-reveal="value"><div><span className="nx-kicker">{c.addedValue}</span><p>{context?.value ?? stage.value}</p></div>{!detail && <Link className="nx-text-link" href={stageHref}>{c.detail}<span aria-hidden="true"><LinkArrow /></span></Link>}</div>
  </section>;
}

function ChapterRail({ locale, active, industry, reduced, setReduced }: { locale: Locale; active: StageId; industry?: IndustryId; reduced: boolean; setReduced: (value: boolean) => void }) {
  const c = journeyUi[locale];
  return <div className="nx-chapter-rail"><div className="nx-rail-inner">
    <Link className="nx-rail-origin" href={industry ? `/${locale}/industries` : `/${locale}`}><span aria-hidden="true">←</span><span>{industry ? industryShort[locale][industry] : c.overview}</span></Link>
    <nav aria-label={c.currentChapter}>{transformationStages[locale].map((stage, i) => <a key={stage.id} href={`#stage-${stage.id}`} className={active === stage.id ? 'is-active' : ''} aria-current={active === stage.id ? 'step' : undefined} aria-label={`${c.stage} ${i + 1}: ${stage.title}`} title={stage.title}><span>{number(i)}</span><span className="nx-rail-label">{stage.discipline}</span></a>)}</nav>
    <button className="nx-motion-toggle" type="button" onClick={() => setReduced(!reduced)} aria-pressed={reduced} aria-label={reduced ? c.resume : c.pause} title={reduced ? c.resume : c.pause}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">{reduced ? <path d="m9 5 11 7-11 7Z" /> : <><path d="M9 5v14M15 5v14" /><circle cx="12" cy="12" r="10" /></>}</svg></button>
  </div></div>;
}

export function JourneyHome({ locale }: { locale: Locale }) {
  const ref = useRef<HTMLDivElement>(null);
  useJourneyMotion(ref, false, locale);
  const c = journeyUi[locale];
  const stages = transformationStages[locale];
  return <div className="nx-experience nx-home" ref={ref}>
    <section className="nx-intro nx-shell" id="approach">
      <div data-journey-reveal="heading"><span className="nx-kicker">{c.eyebrow}</span><h2>{c.headline}</h2><p className="nx-lead">{c.introduction}</p></div>
      <div className="nx-intro-art"><Photo id="goals" locale={locale} /><div className="nx-photo-caption"><span>{locale === 'es' ? 'DEL DÍA A DÍA' : locale === 'fr' ? 'DU QUOTIDIEN' : 'FROM DAILY WORK'}</span><Arrow /><strong>{locale === 'es' ? 'A la dirección del negocio' : locale === 'fr' ? 'Au pilotage de l’entreprise' : 'To business leadership'}</strong></div></div>
    </section>
    <section className="nx-path-section nx-shell" id="capabilities"><div className="nx-section-top" data-journey-reveal="heading"><div><span className="nx-kicker">{c.overview}</span><h2>{c.choose}</h2></div><p>{c.chooseText}</p></div>
      <div className="nx-path-grid"><Link className="nx-path nx-path-transformation" href={`/${locale}/transformation`} data-journey-reveal="heading"><span className="nx-path-number">01 / 08</span><PillarIcon name="scale" /><span className="nx-kicker">{c.transformation}</span><h3>{c.pathOne}</h3><p>{c.pathOneText}</p><span className="nx-path-cta">{c.explore}<Arrow /></span></Link><Link className="nx-path nx-path-industry" href={`/${locale}/industries`} data-journey-reveal="comparison"><Image src="/images/journey/operations.webp" alt={photoAlt[locale].operations} fill sizes="(max-width: 740px) 100vw, 50vw" /><div><span className="nx-kicker">{c.industries}</span><h3>{c.pathTwo}</h3><p>{c.pathTwoText}</p><span className="nx-path-cta">{c.exploreIndustry}<Arrow /></span></div></Link></div>
    </section>
    <section className="nx-stage-map-section nx-shell"><div className="nx-section-top" data-journey-reveal="heading"><div><span className="nx-kicker">{c.transformation}</span><h2>{c.chapters}</h2></div><p>{c.chaptersText}</p></div><div className="nx-stage-map">{stages.map((stage, i) => <Link key={stage.id} href={`/${locale}/transformation/${stage.id}`} className="nx-map-item" data-journey-reveal="heading"><span className="nx-map-number">{number(i)}</span><PillarIcon name={stageIcons[stage.id]} /><h3>{stage.title}</h3><p>{stage.value}</p><span className="nx-map-action" aria-hidden="true"><LinkArrow /></span></Link>)}</div></section>
    <section className="nx-context-section nx-shell" id="industries"><div data-journey-reveal="heading"><span className="nx-kicker">{c.industries}</span><h2>{c.context}</h2><p className="nx-lead">{c.contextText}</p></div><IndustryLinks locale={locale} /></section>
    <section className="nx-accompany nx-shell" id="begin"><div className="nx-section-top" data-journey-reveal="heading"><div><span className="nx-kicker">NIXINX</span><h2>{c.accompany}</h2></div><p>{c.accompanyText}</p></div><div className="nx-method">{c.methodSteps.map(([title, text], i) => <article key={title} data-journey-reveal="heading"><span>{number(i)}</span><h3>{title}</h3><p>{text}</p></article>)}</div></section>
    <section className="nx-start nx-shell" id="results" data-journey-reveal="heading"><div><span className="nx-kicker">{c.firstStep}</span><h2>{c.startHeadline}</h2><p>{c.startText}</p></div><div className="nx-start-actions"><a className="button primary" href="#contact">{c.startCta}<span aria-hidden="true"><LinkArrow /></span></a><Link className="nx-text-link" href={`/${locale}/assessment`}>{c.assessment}<span aria-hidden="true">→</span></Link></div></section>
  </div>;
}

export function JourneyPage({ locale, industry }: { locale: Locale; industry?: IndustryId }) {
  const ref = useRef<HTMLElement>(null);
  const [reduced, setReduced] = useState(false);
  const [active, setActive] = useState<StageId>('operations');
  useJourneyMotion(ref, reduced, `${locale}:${industry ?? 'all'}`);
  const c = journeyUi[locale];
  const stages = transformationStages[locale];
  const context = industry ? industryJourneys[locale][industry] : undefined;
  useEffect(() => {
    const root = ref.current;
    if (!root || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) setActive((entry.target as HTMLElement).dataset.stage as StageId); }, { rootMargin: '-25% 0px -55% 0px', threshold: 0 });
    root.querySelectorAll<HTMLElement>('[data-stage]').forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [locale, industry]);
  return <><MarketingHeader locale={locale} /><main ref={ref} className="nx-experience nx-journey-page" id="top">
    <section className="nx-page-intro nx-shell"><div><div className="nx-breadcrumb"><Link href={`/${locale}`}>NIXINX</Link><span aria-hidden="true">/</span><span>{context?.title ?? c.transformation}</span></div><span className="nx-kicker">{context?.eyebrow ?? c.eyebrow}</span><h1>{context?.title ?? c.chapters}</h1><p className="nx-lead">{context?.lead ?? c.introduction}</p></div><div className="nx-intro-aside"><span className="nx-big-number">08</span><p>{c.chaptersText}</p><a className="nx-text-link" href="#stage-operations">{c.explore}<span aria-hidden="true">↓</span></a></div></section>
    {context && <div className="nx-context-line nx-shell"><span>{context.current}</span><Arrow /><strong>{context.potential}</strong></div>}
    <ChapterRail locale={locale} active={active} industry={industry} reduced={reduced} setReduced={setReduced} />
    <div className="nx-chapters">{stages.map((stage, i) => <Chapter key={stage.id} stage={stage} index={i} locale={locale} industry={industry} />)}</div>
    <section className="nx-end nx-shell"><div data-journey-reveal="heading"><span className="nx-kicker">{c.closing}</span><h2>{c.startHeadline}</h2><p>{c.closingText}</p><Link className="button primary" href={`/${locale}#contact`}>{c.startCta}<span aria-hidden="true"><LinkArrow /></span></Link></div><div><span className="nx-kicker">{industry ? c.related : c.seeContext}</span><IndustryLinks locale={locale} /></div></section>
  </main><MarketingFooter locale={locale} /></>;
}

export function StagePage({ locale, stageId, industry }: { locale: Locale; stageId: StageId; industry?: IndustryId }) {
  const ref = useRef<HTMLElement>(null);
  useJourneyMotion(ref, false, `${locale}:${stageId}:${industry ?? 'all'}`);
  const c = journeyUi[locale];
  const stages = transformationStages[locale];
  const index = stages.findIndex(stage => stage.id === stageId);
  const stage = stages[index];
  const context = industry ? industryJourneys[locale][industry].chapters.find(chapter => chapter.id === stageId) : undefined;
  const route = industry ? `/${locale}/industries/${industry}` : `/${locale}/transformation`;
  const detailHref = (id: StageId) => `/${locale}/transformation/${id}${industry ? `?industry=${industry}` : ''}`;
  return <><MarketingHeader locale={locale} industry={industry} /><main ref={ref} className="nx-experience nx-stage-page" id="top">
    <div className="nx-breadcrumb nx-shell"><Link href={`/${locale}`}>NIXINX</Link><span aria-hidden="true">/</span><Link href={route}>{industry ? industryShort[locale][industry] : c.transformation}</Link><span aria-hidden="true">/</span><span>{number(index)}</span></div>
    <Chapter stage={stage} index={index} locale={locale} industry={industry} detail />
    <section className="nx-understand nx-shell"><div className="nx-question" data-journey-reveal="heading"><span className="nx-kicker">{c.question}</span><h2>{stage.question}</h2></div><div className="nx-scenario-detail"><article data-journey-reveal="heading"><span className="nx-kicker">{c.before}</span><p>{context?.beforeText ?? stage.before.body}</p><ul>{stage.before.items.map(item => <li key={item}>{item}</li>)}</ul></article><article data-journey-reveal="comparison"><span className="nx-kicker">{c.after}</span><p>{context?.afterText ?? stage.after.body}</p><ul>{stage.after.items.map(item => <li key={item}>{item}</li>)}</ul></article></div></section>
    <section className="nx-build nx-shell"><div className="nx-section-top" data-journey-reveal="heading"><div><span className="nx-kicker">{stage.discipline}</span><h2>{c.practical}</h2></div></div><div className="nx-build-steps">{stage.steps.map((step, i) => <article key={step.title} data-journey-reveal="heading"><span className="nx-step-index">{number(i)}</span><h3>{step.title}</h3><p>{step.body}</p></article>)}</div></section>
    <section className="nx-example nx-shell"><PillarIcon name={stageIcons[stage.id]} /><div data-journey-reveal="heading"><span className="nx-kicker">{c.example}</span><h2>{context ? industryShort[locale][industry!] : stage.example.label}</h2><p>{context?.example ?? stage.example.detail}</p></div></section>
    {stage.id === 'operations' && <section className="nx-tools nx-shell"><h2>{c.operationTools}</h2><div className="nx-scenario-detail"><article data-journey-reveal="heading"><span className="nx-step-index">01</span><h3>{c.market}</h3><p>{c.marketText}</p></article><article data-journey-reveal="comparison"><span className="nx-step-index">02</span><h3>{c.own}</h3><p>{c.ownText}</p></article></div></section>}
    <section className="nx-connect nx-shell"><div data-journey-reveal="heading"><span className="nx-kicker">{c.connection}</span><h2>{index < 7 ? stages[index + 1].title : c.closing}</h2><p>{stage.next}</p>{index < 7 ? <Link className="button primary" href={detailHref(stageIds[index + 1])}>{c.next}<span aria-hidden="true">→</span></Link> : <Link className="button primary" href={`/${locale}#contact`}>{c.startCta}<span aria-hidden="true"><LinkArrow /></span></Link>}</div><div><span className="nx-kicker">{c.seeContext}</span><IndustryLinks locale={locale} stage={stage.id} /></div></section>
    <nav className="nx-detail-nav nx-shell" aria-label={c.currentChapter}>{index > 0 ? <Link href={detailHref(stageIds[index - 1])}>← {c.previous}</Link> : <span />}<Link href={`${route}#stage-${stageId}`}>{c.all}</Link><span>{number(index)} / 08</span></nav>
  </main><MarketingFooter locale={locale} /></>;
}

export function IndustryIndex({ locale }: { locale: Locale }) {
  const ref = useRef<HTMLElement>(null);
  useJourneyMotion(ref, false, locale);
  const c = journeyUi[locale];
  return <><MarketingHeader locale={locale} /><main className="nx-experience nx-industry-index" ref={ref} id="top"><section className="nx-page-intro nx-shell"><div><div className="nx-breadcrumb"><Link href={`/${locale}`}>NIXINX</Link><span aria-hidden="true">/</span><span>{c.industries}</span></div><span className="nx-kicker">{c.industries}</span><h1>{c.industryHeadline}</h1><p className="nx-lead">{c.industryIntroduction}</p></div></section><section className="nx-industry-cards nx-shell">{industryIds.map((id, i) => { const story = industryJourneys[locale][id]; return <Link key={id} href={`/${locale}/industries/${id}`} className="nx-industry-card" data-journey-reveal="photo"><div className="nx-industry-card-photo"><Image src={`/images/journey/${industryPhotos[id]}.webp`} alt={story.title} fill sizes="(max-width: 740px) 100vw, 50vw" priority={i < 2} /></div><div className="nx-industry-card-copy"><span className="nx-kicker">{number(i)} / {c.industries}</span><h2>{story.title}</h2><p>{story.lead}</p><span className="nx-path-cta">{c.industryLink}<Arrow /></span></div></Link>; })}</section><section className="nx-start nx-shell"><div><span className="nx-kicker">{c.transformation}</span><h2>{c.chapters}</h2><p>{c.contextText}</p></div><Link className="button primary" href={`/${locale}/transformation`}>{c.explore}<span aria-hidden="true">→</span></Link></section></main><MarketingFooter locale={locale} /></>;
}

export function MarketingFooter({ locale }: { locale: Locale }) {
  const c = journeyUi[locale];
  return <footer className="footer nx-footer"><div><span className="footer-word"><Wordmark /></span><p>{c.footer}</p></div><div className="footer-links"><Link href={`/${locale}/privacy`}>{c.privacy}</Link><a href="#top" aria-label={c.top}>↑</a></div><small>© {new Date().getFullYear()} NIXINX</small></footer>;
}

'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import type { Locale } from '@/lib/i18n';
import { words } from '@/lib/i18n';
import { PillarIcon } from '@/components/brand';
import MarketingHeader from '@/components/marketing-header';
import { JourneyHome, MarketingFooter } from '@/components/transformation-experience';
import { executiveCopy } from '@/lib/executive-copy';
import { heroJourney, stageIcons } from '@/lib/journey-ui';
import { stageIds } from '@/lib/transformation-types';
import { usePublicStory } from '@/components/use-public-story';
import './public-story.css';
import './hero-journey.css';

type TurnstileClient={render:(element:HTMLElement,settings:Record<string,unknown>)=>string;reset?:()=>void};
declare global {interface Window {turnstile?:TurnstileClient}}

function LeadForm({locale}:{locale:Locale}){
  const t=words[locale];const [status,setStatus]=useState<'idle'|'sending'|'sent'|'failed'|'rate'|'validation'|'unavailable'>('idle');
  const [token,setToken]=useState('');
  const siteKey=process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const address=process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  const errors={failed:t.failed,rate:t.rate,validation:t.validation,unavailable:t.unavailable};
  async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(status==='sending')return;const form=e.currentTarget;const d=new FormData(form);
    const body={name:String(d.get('name')||''),email:String(d.get('email')||''),company:String(d.get('company')||''),intent:String(d.get('intent')||'unsure'),message:String(d.get('message')||''),website:String(d.get('website')||''),consent:d.get('consent')==='yes',locale,turnstileToken:token};
    setStatus('sending');
    try{const res=await fetch('/api/leads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
      if(res.ok){setStatus('sent');form.reset();window.turnstile?.reset?.();setToken('');return;}
      const data=await res.json().catch(()=>({error:'SAVE_UNAVAILABLE'})) as {error?:string};
      setStatus(res.status===429?'rate':data.error==='FORM_NOT_CONFIGURED'?'unavailable':res.status===400?'validation':'failed');
    }catch{setStatus('failed')}
  }
  return <form className="lead-form" onSubmit={submit} aria-label={t.contactTitle}>
    <div className="form-grid"><label>{t.formName}<input type="text" name="name" maxLength={100} minLength={2} required autoComplete="name" placeholder={t.placeholders[0]}/></label><label>{t.formEmail}<input type="email" name="email" maxLength={254} required autoComplete="email" placeholder={t.placeholders[1]}/></label></div>
    <label>{t.formCompany}<input type="text" name="company" maxLength={150} autoComplete="organization" placeholder={t.placeholders[2]}/></label>
    <label>{t.formIntent}<select name="intent" defaultValue="unsure">{t.intents.map(([id,value])=><option value={id} key={id}>{value}</option>)}</select></label>
    <label>{t.formMessage}<textarea name="message" minLength={10} maxLength={2500} required rows={4} placeholder={t.placeholders[3]}/></label>
    <div className="robot-field" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off"/></label></div>
    <label className="consent"><input type="checkbox" name="consent" value="yes" required/><span>{t.formConsent} <Link href={`/${locale}/privacy`}>{t.privacyLabel}</Link>.</span></label>
    {siteKey&&<><div id="nixinx-turnstile" className="turnstile-slot"/><Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={()=>{const node=document.getElementById('nixinx-turnstile');if(node&&window.turnstile&&node.children.length===0){window.turnstile.render(node,{sitekey:siteKey,callback:(v:unknown)=>setToken(String(v)), 'expired-callback':()=>setToken('')});}}}/></>}
    <button className="button primary wide" disabled={status==='sending'||status==='sent'||(!!siteKey&&!token)} type="submit">{status==='sending'?t.sending:status==='sent'?t.sent:t.submit} <span aria-hidden="true">↗</span></button>
    {status==='sent'&&<p className="feedback good" role="status">{t.sent}</p>}
    {status!=='idle'&&status!=='sending'&&status!=='sent'&&<p className="feedback bad" role="alert">{errors[status]}</p>}
    {address&&<p className="email-line"><a href={`mailto:${address}`}>{address}</a></p>}
  </form>
}
export default function Site({locale}:{locale:Locale}){
  const t=words[locale];const e=executiveCopy[locale];const journey=heroJourney[locale];
  const story=useRef<HTMLElement>(null);
  usePublicStory(story,locale);
  useEffect(()=>{document.documentElement.lang=locale},[locale]);
  return <>
    <MarketingHeader locale={locale}/>
    <main className="public-story" ref={story}>
      <section className="hero executive-hero" id="top">
        <div className="hero-facade" aria-hidden="true"/>
        <div className="hero-copy"><div className="eyebrow"><span className="hero-rule"/>BUSINESS TRANSFORMATION</div>
          <h1>{e.a}<br/><em>{e.b}</em></h1><p className="hero-lead">{journey.lead}</p>
          <div className="hero-actions"><Link className="button primary" href={`/${locale}/transformation`}>{journey.explore} <span aria-hidden="true">→</span></Link><Link className="button subtle" href={`/${locale}/industries`}>{journey.industry}</Link></div>
          <a className="hero-contact" href="#contact">{t.heroCta} ↗</a>
        </div>
        <div className="nx-hero-map">
          <div className="nx-hero-map-heading"><strong id="hero-stages-title">{journey.title}</strong><span>{journey.note}</span></div>
          <nav className="hero-pillars nx-hero-stages" aria-labelledby="hero-stages-title">{stageIds.map((id,i)=><Link className="hero-pillar" key={id} href={`/${locale}/transformation/${id}`}><span className="nx-hero-stage-icon"><small>{String(i+1).padStart(2,'0')}</small><PillarIcon name={stageIcons[id]}/></span><strong>{journey.stages[i]}</strong></Link>)}</nav>
        </div>
      </section>
      <JourneyHome locale={locale}/>
      <section className="section contact" id="contact"><div><span className="tag">{t.contactTag}</span><h2>{t.contactTitle}</h2><p>{t.contactDesc}</p><div className="contact-deco"><div className="contact-pulse"/>NIXINX <span>·</span> BUSINESS TRANSFORMATION</div></div><LeadForm locale={locale}/></section>
    </main><MarketingFooter locale={locale}/>
  </>;
}

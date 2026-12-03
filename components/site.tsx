'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import type { Locale } from '@/lib/i18n';
import { words } from '@/lib/i18n';
import {BrandMark,Wordmark,PillarIcon} from '@/components/brand';
import {executiveCopy} from '@/lib/executive-copy';
import {usePublicStory} from '@/components/use-public-story';
import './public-story.css';

type TurnstileClient={render:(element:HTMLElement,settings:Record<string,unknown>)=>string;reset?:()=>void};
declare global {interface Window {turnstile?:TurnstileClient}}
const clientCopy={
en:{tag:'YOUR BUSINESS, BEFORE AND AFTER',title:'From daily friction to confident management.',before:'Today',after:'With NIXINX',rows:[['Disconnected reports','A consistent view of business performance'],['Manual purchasing and follow-up','Structured workflows and clear responsibilities'],['Decisions based on intuition','Relevant indicators and regular management reviews']],more:'Explore the solution',back:'Back to overview',scope:'Scope and availability are agreed after evaluation. On-site work requires separate confirmation.',example:'Illustrative scenario — not a guaranteed result',cta:'Discuss your needs'},
es:{tag:'TU NEGOCIO, ANTES Y DESPUÉS',title:'De la complejidad diaria a una gestión con claridad.',before:'Hoy',after:'Con NIXINX',rows:[['Reportes dispersos','Una visión consistente del desempeño'],['Compras y seguimiento manuales','Procesos estructurados y responsabilidades claras'],['Decisiones basadas en intuición','Indicadores relevantes y revisiones periódicas']],more:'Explorar solución',back:'Volver al resumen',scope:'El alcance y la disponibilidad se acuerdan tras una evaluación. El trabajo presencial requiere confirmación independiente.',example:'Escenario ilustrativo, no un resultado garantizado',cta:'Conversemos sobre tu negocio'},
fr:{tag:'VOTRE ENTREPRISE, AVANT ET APRÈS',title:'Des défis quotidiens à une gestion éclairée.',before:'Aujourd’hui',after:'Avec NIXINX',rows:[['Rapports dispersés','Une vision cohérente de la performance'],['Achats et suivis manuels','Processus structurés et responsabilités claires'],['Décisions intuitives','Indicateurs pertinents et revues régulières']],more:'Explorer la solution',back:'Retour au sommaire',scope:'La portée et la disponibilité sont convenues après évaluation. Les interventions sur place nécessitent une confirmation distincte.',example:'Scénario illustratif, sans garantie de résultat',cta:'Parlons de vos besoins'}
};
const sections=['approach','capabilities','industries','results','business','contact'];
const icons=['◈','⌘','◇','✳','◉','↗'];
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
  const t=words[locale];const e=executiveCopy[locale];const c=clientCopy[locale];const [menu,setMenu]=useState(false);
  const story=useRef<HTMLElement>(null);
  usePublicStory(story,locale);
  useEffect(()=>{document.documentElement.lang=locale},[locale]);
  return <>
    <header className="site-header"><div className="nav-wrap"><Link className="logo" href={`/${locale}`} aria-label="NIXINX"><BrandMark/><Wordmark/></Link>
      <nav id="main-navigation" className={menu?'main-nav is-open':'main-nav'} aria-label="Main navigation">{t.nav.map((name,i)=><a key={sections[i]} onClick={()=>setMenu(false)} href={`#${sections[i]}`}>{name}</a>)}<Link className="nav-assessment" href={`/${locale}/assessment`} onClick={()=>setMenu(false)}>{t.assessment.nav}</Link></nav>
      <div className="nav-side"><Link className="nav-login" href={`/${locale}/account`} onClick={()=>setMenu(false)} aria-label={locale==='es'?'Portal del cliente':locale==='fr'?'Portail client':'Client portal'}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></svg><span>{locale==='es'?'Portal del cliente':locale==='fr'?'Portail client':'Client portal'}</span></Link><div className="lang" aria-label="Language selection">{(['en','es','fr'] as Locale[]).map(code=><Link key={code} href={`/${code}`} aria-current={code===locale?'page':undefined} hrefLang={code} lang={code} onClick={()=>{document.cookie=`nixinx_locale=${code}; Path=/; Max-Age=31536000; SameSite=Lax`;}}>{code.toUpperCase()}</Link>)}</div><a className="nav-action" href="#contact">{t.cta} <span>↗</span></a><button className="menu-trigger" onClick={()=>setMenu(!menu)} aria-expanded={menu} aria-controls="main-navigation" aria-label={locale==='es'?'Abrir o cerrar menú':locale==='fr'?'Ouvrir ou fermer le menu':'Toggle menu'}>{menu?'✕':'☰'}</button></div></div></header>
    <main className="public-story" ref={story}>
      <section className="hero executive-hero" id="top">
        <div className="hero-facade" aria-hidden="true"/>
        <div className="hero-copy"><div className="eyebrow"><span className="hero-rule"/>BUSINESS TRANSFORMATION</div>
          <h1>{e.a}<br/><em>{e.b}</em></h1><p className="hero-lead">{e.lead}</p>
          <div className="hero-actions"><a className="button primary" href="#capabilities">{e.platform} <span aria-hidden="true">→</span></a><a className="button subtle" href="#approach">{e.how}</a></div>
          <a className="hero-contact" href="#contact">{t.heroCta} ↗</a>
        </div>
        <div className="hero-pillars">{e.pillars.map(([label,desc],i)=><div className="hero-pillar" key={label}><PillarIcon name={['integrate','optimize','measure','manage','scale'][i]}/><strong>{label}</strong><span>{desc}</span></div>)}</div>
      </section>
      <div className="section hero-continuity"><div><span className="tag">{t.heroEyebrow}</span><h2>{t.heroA} {t.heroB} {t.heroC}</h2><p>{t.heroText}</p></div><div className="continuity-actions"><a className="button primary" href="#contact">{t.heroCta} ↗</a><a className="button secondary" href="#approach">{t.heroLink} →</a><div className="hero-pills">{t.heroPills.map(item=><span key={item}><b>✓</b>{item}</span>)}</div></div></div>
      <section className="section vision" id="approach"><div><span className="tag">{t.visionTag}</span><h2>{t.visionTitle}</h2></div><div><p className="vision-lead">{t.visionLead}</p><p>{t.visionCopy}</p></div></section>
      <section className="section stages"><div className="section-heading"><div><span className="tag">{t.maturityTag}</span><h2>{t.maturityTitle}</h2></div><div className="heading-decoration">01—04</div></div><div className="stage-list">{t.maturity.map(([num,title,copy])=><article key={num} className="stage-item"><span>{num}</span><h3>{title}</h3><p>{copy}</p><b aria-hidden="true">↗</b></article>)}</div></section>
      <section className="section capabilities" id="capabilities"><div className="section-heading"><div><span className="tag">{t.capTag}</span><h2>{t.capTitle}</h2></div><p>{t.capIntro}</p></div><div className="capability-grid">{t.capabilities.map(([name,tag,desc],i)=><article key={name} className={'capability cap-'+i}><div className="cap-top"><span className="cap-icon">{icons[i]}</span><small>{tag}</small></div><div><h3>{name}</h3><p>{desc}</p></div><Link className="button secondary" href={`/${locale}/solutions/${i}`} style={{position:"relative",zIndex:2,alignSelf:"flex-start"}}>{c.more} →</Link><span className="cap-number">0{i+1}</span></article>)}</div></section>
      <section className="section" id="architecture" style={{background:'#F5F7F6'}}><span className="tag">{c.tag}</span><h2>{c.title}</h2><div style={{display:'grid',gap:12,maxWidth:1050}}>{c.rows.map(([before,after])=><div key={before} style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,260px),1fr))',gap:12}}><article style={{padding:24,background:'#fff',border:'1px solid #D8E5E0',borderRadius:12}}><span className="tag" style={{color:'#50625C'}}>{c.before}</span><h3>{before}</h3></article><article style={{padding:24,background:'#18282B',borderRadius:12,color:'#F6FAF9'}}><span className="tag" style={{color:'#83DFC7'}}>{c.after}</span><h3>{after}</h3></article></div>)}</div><p style={{marginTop:16}}>{c.example}</p></section>
      <section className="section industries" id="industries"><div className="industry-copy"><span className="tag">{t.industriesTag}</span><h2>{t.industriesTitle}</h2><p>{t.industriesDesc}</p><div className="radar"><div className="radar-ring one"/><div className="radar-ring two"/><div className="radar-center"><BrandMark/></div>{["Apps","MI","PM"].map((label,i)=><div key={label} className={"radar-point p"+(i+1)}><span className="orbit-badge"><span className="orbit-label">{label}</span></span></div>)}</div></div><div className="industry-list">{t.industries.map((label,i)=><div key={label}><span>0{i+1}</span><Link href={`/${locale}/industries/${i}`}><strong>{label}</strong></Link><span aria-hidden="true">↗</span></div>)}</div></section>
      <section className="section usecases" id="results"><span className="tag">{t.casesTag}</span><h2>{t.casesTitle}</h2><div className="usecase-grid">{t.cases.map(([name,desc],i)=><article key={name}><span className="usecase-icon">{['↗','≋','◎'][i]}</span><h3>{name}</h3><p>{desc}</p></article>)}</div></section>
      <section className="section assessment-promo"><div><span className="tag">{t.assessment.tag}</span><h2>{t.assessment.headline}</h2><p>{t.assessment.sub}</p></div><Link className="button primary" href={`/${locale}/assessment`}>{t.assessment.homeButton} <span aria-hidden="true">↗</span></Link></section>
      <section className="section commercial" id="business"><div className="section-heading"><div><span className="tag">{t.businessTag}</span><h2>{t.businessTitle}</h2></div></div><div className="revenue-grid">{t.revenue.map(([name,desc],i)=><article key={name}><div className="revenue-top"><span>0{i+1}</span><b aria-hidden="true">↗</b></div><h3>{name}</h3><p>{desc}</p></article>)}</div><p className="business-note">{t.businessNote}</p></section>
      <section className="section contact" id="contact"><div><span className="tag">{t.contactTag}</span><h2>{t.contactTitle}</h2><p>{t.contactDesc}</p><div className="contact-deco"><div className="contact-pulse"/>NIXINX <span>·</span> BUSINESS TRANSFORMATION</div></div><LeadForm locale={locale}/></section>
    </main><footer className="footer"><div><span className="footer-word"><Wordmark/></span><p>{t.footer}</p></div><div className="footer-links"><Link href={`/${locale}/privacy`}>{t.privacy}</Link><a href="#top">↑</a></div><small>© {new Date().getFullYear()} NIXINX. {t.copyright}</small></footer>
  </>;
}

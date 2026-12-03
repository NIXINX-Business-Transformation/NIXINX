# P01 — Commercial transformation journey, preview 04

## Scope approved in the conversation (3 December 2026)
Preview branch `preview/p01-commercial-20261203`, draft PR #68. This work does not authorize a merge, production promotion or changes to authentication, infrastructure, CRM or lead delivery. The AI advisor is deferred.

The commercial experience explains the value of moving from constant operational supervision toward structured management. It provides two connected entry points: business transformation and its application by industry.

## Information architecture
- `/[locale]`: original hero, introduction, two exploration paths, chapter map, industries and a first conversation.
- `/[locale]/transformation`: the complete eight-chapter journey.
- `/[locale]/transformation/[stage]`: scenario detail, three practical steps, an illustrative example, and connection to the next chapter.
- `/[locale]/transformation/[stage]?industry=[industry]`: preserves industry context while explaining the same management capability.
- `/[locale]/industries`: four entry points.
- `/[locale]/industries/[industry]`: all eight chapters in restaurants, retail and wholesale, staffing and services, or multi-location operations.
- Earlier numbered solution and industry links redirect to the relevant new route.

Locales: Spanish, English and French. Each industry follows the same order while changing the operational situations, indicators and decision examples.

## Chapter sequence
1. Operations: standard processes, roles and execution; market software and focused NIXINX applications are enabling tools.
2. Measurement: a few reliable indicators make routine completion and exceptions visible.
3. Goals: agreed targets, periods, owners and budgets turn intentions into a plan.
4. Perspectives: financial, customer, operational and people considerations connect the whole business.
5. Information: consolidate reliable measurements into an intelligible management view.
6. Performance: examine variances, understand causes, agree actions and review their effect.
7. Recognition: evaluate contribution with balanced criteria, context and development opportunities.
8. Growth: use evidence and resource constraints to set priorities and build a repeatable operating model.

## Visual acceptance criteria
The homepage building photo, N composition, headline styling, brand components and global hero styles remain unchanged. Alain subsequently authorized adapting the introductory text and replacing the five bottom pillars with eight stage shortcuts. The hero now explains that the stages apply across industries and that visitors can start with the capability they need to improve, without completing every stage. The eight shortcuts preserve the agreed sequence and link directly to their detailed explanation. Original photo SHA-256:
`42198be285a00fa0e05c9debeeb8ddc0ccf12ededb1267c89216a4abcdf3ca25`.

Each journey chapter pairs a professional photographic scene with an explicitly labelled current scenario, an arrow, a possible future scenario, and one statement of added value. The central idea fits a typical laptop viewport; supporting explanation has its own page. At narrow widths the layout flows vertically without clipping.

Animation uses the production easing with moderate 24–32 px entrances and 780 ms transitions, normal document scrolling, visible fallback content, the system reduced-motion preference and an explicit pause control on the journey. It does not require scrolling to finish an animation.

## Photographic assets
The eleven images are AI-generated illustrative scenes, not clients, testimonials or documented results. Chapter captions disclose this. Interfaces and figures are labelled as illustrative. The original hero is not regenerated.

Output: `public/images/journey/*.webp`, 1280 px wide, WebP quality 82. Original images were retained in the generation workspace; only optimized web assets are committed.

Shared visual brief: natural professional editorial photography, approachable small-business settings, landscape format, slate/mint/neutral palette, soft daylight, realistic people and hands, no readable logos, no product promises, no staged handshakes or exaggerated celebrations. Generation used the built-in image tool; resizing and compression only were applied for web delivery.

### Scene briefs
- **operations**: A candid, professional editorial photograph of a manager in a contemporary independent restaurant at opening time, wearing a dark charcoal apron over a light shirt, checking a task on a smartphone while a colleague sets a table. A clipboard with a small paper checklist is subtly visible on the counter. The contrast between everyday work and clear coordination should feel natural. Human subjects at left/center, hands anatomically correct, nobody looks at the camera.
- **measurement**: A candid, professional editorial photograph of a small business team lead observing a neatly organized service operation, holding a tablet at waist level, with colleagues calmly fulfilling orders in the softly focused background. The photograph conveys seeing what is happening without following every person. Natural facial expressions, human subjects, focus on attentive observation, no exaggerated celebration.
- **goals**: A candid professional editorial photograph of two small business partners at a light oak meeting table, one indicating a simple paper planning sheet with a pencil, the other looking thoughtfully at it, a laptop half open beside them. Warm natural daylight, intentional planning and resource allocation, no text or numerals readable. Natural clothing, not suits, not a corporate stock-photo handshake.
- **perspectives**: A candid professional editorial photograph of a diverse team of four small business managers having an engaged discussion around a round table in a contemporary workspace. A restaurant service area is subtly visible through glass. Each contributes a different perspective, composed and professional, natural expressions, no one presenting to the camera. Include a laptop, modest notebooks, no readable words.
- **information**: A candid professional editorial photograph, three-quarter angle over the shoulder of a business owner reviewing a large desktop monitor and a laptop in a calm small office overlooking a real service operation. Displays contain softly focused abstract charts with no readable labels or numbers. Person and context are primary; the theme is understanding the whole business, not a software advertisement.
- **performance**: A candid professional editorial photograph of a calm coaching conversation between a restaurant manager and a colleague at a quiet table after service. They review a tablet together and discuss next steps; a single notebook and pen nearby. Empathy, mutual attention and accountability, no confrontation, no staged thumbs up, casual professional clothing.
- **recognition**: A candid professional editorial photograph of a senior team member teaching a newer colleague how to coordinate a service station in a contemporary restaurant, with a supportive manager listening. The moment conveys growth, contribution and recognition through trust, no certificates, no money, no trophies, no staged applause. Natural expressions and light.
- **growth**: A professional editorial photograph of two small business leaders standing together near tall windows in a contemporary urban workspace, looking out toward a lively Canadian city street and discussing a folder. Candid side view, thoughtful optimism, human-scale business expansion, natural materials and architecture, not a skyscraper fantasy. No logos or readable text.
- **staffing**: A candid professional editorial photograph of a staffing coordinator in smart casual clothing at a small operations desk, reviewing shift assignments on a tablet with two adult workers before their shift. Background: a clean contemporary light industrial workplace, subtly visible safety vests hanging, approachable and organized, no posing, no readable text.
- **retail**: A candid professional editorial photograph inside a contemporary independent retail store. A shop owner and colleague check a product stock shelf together using a handheld device, subtle stock labels not readable, pale oak shelves and neatly arranged neutral merchandise, natural daylight, business casual clothing, a real working moment.
- **multisite**: A candid professional editorial photograph of a small business regional manager visiting one of several local shops, in discussion with the location manager across a counter with a tablet. Contemporary storefront windows, natural daylight, warm neutral materials, sense of shared standards and local context, not corporate boardroom posing.

## Validation
The existing public website QA workflow is updated for the new navigation and chapters. It checks the rendered journey, working links, responsive overflow, laptop composition, normal scrolling, motion completion, reduced motion, mobile navigation, and touch rotation in Chromium and WebKit. It blocks calls to external APIs during browser tests.

TypeScript/build and deployed-preview results are recorded in the implementation report after they run. A preview URL is only considered ready after Vercel reports READY for the matching commit. No production promotion is part of this task.

### Local checks, 3 December 2026
- `npm run typecheck`: passed.
- `npm run build`: passed; 37 static pages. The pre-existing global stylesheet emits an Autoprefixer warning about `end` versus `flex-end`; the stylesheet is unchanged.
- HTTP checks against the built local app: 45 rendered routes across three languages passed, with one H1 per page, all eight chapters and their photographic elements present on each journey, legacy redirects resolving, and unknown chapter/industry paths returning 404.
- In the initial complete preview, the original hero JSX and LeadForm matched the previous commit verbatim. The later, explicitly requested hero introduction, CTAs and eight shortcuts are scoped in `hero-journey.css`; the original facade, main headline, global hero styles, LeadForm and brand components are unchanged.
- Browser QA and deployed visual review follow the preview build. They do not submit forms or call customer APIs.

### Deployed visual review
The first complete journey deployment reached READY for commit `e4c09edc5187fed0219c106bf53ae32c904cf9e6`. The corporate build workflow passed. Browser review verified the original homepage composition, the operational checklist and kitchen-order comparison, and the dedicated management-information explanation.

The review identified a doubled anchor offset: document scroll padding and chapter scroll margin both reserved the full header area. Chapter anchors now account for the existing document padding and the sticky chapter rail. Link arrows use SVG to render consistently with the existing line icons. The browser gate checks actual chapter-link navigation as well as laptop composition.

## Contextual advisor — next integration
During preview review, Alain specified that the future advisor must follow the visitor's current subject and industry. This is a requirement for the subsequent advisor integration; this preview does not activate an AI service or consumption.

- Context is explicit: locale, current page, active chapter and selected industry. The eight stage IDs and four industry IDs already provide stable identifiers.
- Operational efficiency discussions focus on processes, roles, coordination and traceability. Indicator discussions explain what to measure, the measurement period and the management question being answered. Restaurant discussions use restaurant scenarios and the relevant chapter together.
- A route or chapter change updates the current context without discarding the ongoing conversation. The advisor can connect the previous topic to the next stage, while respecting an explicit question from the visitor.
- Responses draw on approved commercial content for that context. Missing evidence triggers clarification or referral; the advisor must not invent product capabilities, client results, prices, delivery dates or contractual commitments.
- The interface identifies the current context and offers a few useful starter questions. It remains unobtrusive and does not start audio or a conversation automatically.
- Acceptance examples: opening measurement inside restaurants combines the measurement concept with kitchen/service examples; switching to staffing preserves the discussion while changing the examples; a request for an unapproved price produces a referral rather than an invented quote.


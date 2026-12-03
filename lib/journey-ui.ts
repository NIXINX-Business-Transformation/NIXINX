import type { Locale } from '@/lib/i18n';
import type { StageId, IndustryId } from '@/lib/transformation-types';

export const heroJourney = {
  es: {
    lead: 'Ocho etapas para fortalecer la operación y la gestión de tu negocio, aplicables a distintas industrias. Empieza por la capacidad que necesitas mejorar.',
    explore: 'Explorar las ocho etapas', industry: 'Ver mi industria', title: 'Elige tu punto de partida', note: 'Las etapas se conectan. No necesitas recorrerlas todas.',
    stages: ['Eficiencia operativa', 'Indicadores', 'Metas y presupuestos', 'Perspectivas', 'Tableros', 'Desempeño', 'Reconocimiento', 'Estrategia y crecimiento'],
  },
  en: {
    lead: 'Eight stages to strengthen how your business operates and is managed, across different industries. Start with the capability you need to improve.',
    explore: 'Explore the eight stages', industry: 'See my industry', title: 'Choose your starting point', note: 'The stages connect. You do not need to go through all of them.',
    stages: ['Operational efficiency', 'Indicators', 'Goals and budgets', 'Perspectives', 'Dashboards', 'Performance', 'Recognition', 'Strategy and growth'],
  },
  fr: {
    lead: 'Huit étapes pour renforcer les opérations et la gestion de votre entreprise, dans différents secteurs. Commencez par la capacité que vous souhaitez améliorer.',
    explore: 'Explorer les huit étapes', industry: 'Voir mon secteur', title: 'Choisissez votre point de départ', note: 'Les étapes sont reliées. Toutes ne sont pas nécessaires à votre parcours.',
    stages: ['Efficacité opérationnelle', 'Indicateurs', 'Objectifs et budgets', 'Perspectives', 'Tableaux de bord', 'Performance', 'Reconnaissance', 'Stratégie et croissance'],
  },
} as const;

export const journeyUi = {
  es: {
    transformation: 'Transformación empresarial', industries: 'Por industria', begin: 'Cómo empezamos', contact: 'Hablemos', portal: 'Portal del cliente', navigation: 'Navegación principal', menu: 'Abrir o cerrar menú',
    eyebrow: 'EL VALOR ESTÁ EN LO QUE TU EMPRESA PUEDE HACER', headline: 'Una operación que funciona. Una empresa que sabe hacia dónde va.', introduction: 'Descubre cómo conectar el trabajo diario con metas, información y decisiones. Empieza por el punto en el que se encuentra tu negocio.',
    choose: 'Dos formas de encontrar tu siguiente paso.', chooseText: 'Puedes explorar el camino completo o reconocerlo en situaciones de tu propia industria. Ambos recorridos se conectan.',
    pathOne: 'Entiende el cambio', pathOneText: 'Ocho capacidades que conectan la operación con la dirección del negocio.', pathTwo: 'Míralo en tu negocio', pathTwoText: 'Situaciones que conoces. Una manera distinta de resolverlas y de gestionar.',
    explore: 'Recorrer la transformación', exploreIndustry: 'Explorar mi industria', overview: 'El recorrido', chapters: 'Ocho capacidades, una empresa más preparada.', chaptersText: 'Cada etapa añade una capacidad. Puedes recorrerlas en orden o empezar donde hoy está el reto.',
    before: 'HOY · ESCENARIO ACTUAL', after: 'DESPUÉS · ESCENARIO POSIBLE', change: 'La transformación', addedValue: 'EL VALOR QUE GANAS', detail: 'Entender esta etapa', next: 'Siguiente etapa', previous: 'Etapa anterior', all: 'Ver el recorrido completo',
    photoNote: 'Escena ilustrativa generada con IA.', dataNote: 'Interfaces y cifras ilustrativas; no son resultados de clientes.',
    stage: 'Etapa', of: 'de', currentChapter: 'Etapas de transformación', practical: 'Cómo se construye esta capacidad', example: 'Un ejemplo para aterrizarlo', question: 'Una pregunta para tu negocio', connection: 'Lo que hace posible después',
    context: 'La transformación toma sentido en tu contexto.', contextText: 'La lógica es compartida. Los procesos, los indicadores y las decisiones cambian según tu negocio.', seeContext: 'Ver esta etapa en', industryLink: 'Explorar este negocio',
    startHeadline: 'Antes de elegir una herramienta, entendamos qué necesitas cambiar.', startText: 'Conversamos sobre tu operación, identificamos el punto de partida y acordamos una primera prioridad que tenga sentido para tu empresa.', startCta: 'Hablemos de tu negocio', assessment: 'Explorar el diagnóstico',
    firstStep: 'Un comienzo concreto', firstStepText: 'Una necesidad, una prioridad y un alcance acordado. A partir de ahí, construimos el siguiente paso contigo.',
    accompany: 'De entender tu operación a sostener el cambio.', accompanyText: 'Procesos, herramientas, información y hábitos de gestión se trabajan juntos. La combinación depende del punto de partida y de la capacidad que quieras desarrollar.',
    methodSteps: [['Entender', 'Reconocer el trabajo real y el resultado que buscas.'], ['Priorizar', 'Elegir el cambio que más sentido tiene ahora.'], ['Implementar', 'Acordar procesos, herramientas y responsabilidades.'], ['Acompañar', 'Revisar la adopción, aprender y ajustar.']],
    operationTools: 'Dos maneras de habilitar una operación mejor', market: 'Aprovechar herramientas existentes', marketText: 'Cuando una plataforma del mercado cubre el proceso, evaluamos cómo encaja en la operación y en los sistemas que ya utilizas.', own: 'Resolver necesidades específicas', ownText: 'Cuando el proceso requiere otro enfoque, evaluamos las aplicaciones de NIXINX y el alcance que pueden cubrir. La solución se elige a partir de la necesidad.',
    routine: 'Rutinas del equipo', orders: 'Pedidos y cocina', compare: 'Comparación de escenarios', pause: 'Reducir movimiento', resume: 'Activar movimiento', exploreMore: 'Sigue explorando', related: 'El mismo cambio, en otro contexto', back: 'Volver',
    industryHeadline: 'Tu negocio tiene su propia forma de transformarse.', industryIntroduction: 'Elige un contexto y sigue su evolución: desde las tareas de cada día hasta la capacidad de dirigir y crecer.',
    closing: 'Una empresa puede avanzar por etapas.', closingText: 'El recorrido ayuda a identificar prioridades. El alcance, los tiempos y las condiciones se definen a partir de tu operación.',
    footer: 'Operación, información y desempeño conectados.', privacy: 'Privacidad', top: 'Volver arriba',
  },
  en: {
    transformation: 'Business transformation', industries: 'By industry', begin: 'Getting started', contact: 'Let’s talk', portal: 'Client portal', navigation: 'Main navigation', menu: 'Toggle menu',
    eyebrow: 'THE VALUE IS IN WHAT YOUR BUSINESS CAN DO', headline: 'Operations that work. A company that knows where it is going.', introduction: 'Discover how to connect daily work with goals, information and decisions. Start where your business is today.',
    choose: 'Two ways to find your next step.', chooseText: 'Explore the full journey or recognize it in situations from your industry. Both paths are connected.',
    pathOne: 'Understand the change', pathOneText: 'Eight capabilities connecting operations with business leadership.', pathTwo: 'See it in your business', pathTwoText: 'Familiar situations. A different way to address them and manage the business.',
    explore: 'Explore the transformation', exploreIndustry: 'Explore my industry', overview: 'The journey', chapters: 'Eight capabilities. A better prepared business.', chaptersText: 'Each stage adds a capability. Follow the journey in order or start with the challenge you face today.',
    before: 'TODAY · CURRENT SCENARIO', after: 'AFTER · POSSIBLE SCENARIO', change: 'The transformation', addedValue: 'THE VALUE YOU GAIN', detail: 'Understand this stage', next: 'Next stage', previous: 'Previous stage', all: 'View the full journey',
    photoNote: 'Illustrative AI-generated scene.', dataNote: 'Illustrative interfaces and figures; not customer results.',
    stage: 'Stage', of: 'of', currentChapter: 'Transformation stages', practical: 'How this capability is built', example: 'A practical example', question: 'A question for your business', connection: 'What it makes possible next',
    context: 'Transformation makes sense in your context.', contextText: 'The logic is shared. Processes, indicators and decisions change with your business.', seeContext: 'See this stage in', industryLink: 'Explore this business',
    startHeadline: 'Before choosing a tool, understand what needs to change.', startText: 'We discuss your operations, identify your starting point and agree on an initial priority that makes sense for your company.', startCta: 'Let’s talk about your business', assessment: 'Explore the assessment',
    firstStep: 'A concrete starting point', firstStepText: 'One need, one priority and an agreed scope. We build the next step with you from there.',
    accompany: 'From understanding operations to sustaining change.', accompanyText: 'Processes, tools, information and management habits develop together. The combination depends on your starting point and the capability you want to build.',
    methodSteps: [['Understand', 'See how work happens and what outcome matters.'], ['Prioritize', 'Choose the change that makes most sense now.'], ['Implement', 'Agree on processes, tools and responsibilities.'], ['Support', 'Review adoption, learn and adjust.']],
    operationTools: 'Two ways to enable better operations', market: 'Use existing platforms', marketText: 'When an available platform fits the process, we assess its fit with your operations and the systems you already use.', own: 'Address specific needs', ownText: 'When a process needs a different approach, we assess NIXINX applications and the scope they can cover. The need guides the choice.',
    routine: 'Team routines', orders: 'Orders and kitchen', compare: 'Scenario comparison', pause: 'Reduce motion', resume: 'Enable motion', exploreMore: 'Keep exploring', related: 'The same change, in another context', back: 'Back',
    industryHeadline: 'Your business has its own path to transformation.', industryIntroduction: 'Choose a context and follow its evolution: from daily tasks to the ability to lead and grow.',
    closing: 'A business can move forward in stages.', closingText: 'The journey helps identify priorities. Scope, timing and conditions are defined around your operations.',
    footer: 'Connected operations, information and performance.', privacy: 'Privacy', top: 'Back to top',
  },
  fr: {
    transformation: 'Transformation des entreprises', industries: 'Par secteur', begin: 'Pour commencer', contact: 'Parlons-en', portal: 'Portail client', navigation: 'Navigation principale', menu: 'Ouvrir ou fermer le menu',
    eyebrow: 'LA VALEUR SE TROUVE DANS VOS CAPACITÉS', headline: 'Des opérations qui fonctionnent. Une entreprise qui sait où elle va.', introduction: 'Découvrez comment relier le travail quotidien aux objectifs, à l’information et aux décisions. Partez de votre réalité actuelle.',
    choose: 'Deux façons de trouver votre prochaine étape.', chooseText: 'Explorez le parcours complet ou reconnaissez-le dans votre secteur. Les deux chemins sont reliés.',
    pathOne: 'Comprendre le changement', pathOneText: 'Huit capacités reliant les opérations au pilotage de l’entreprise.', pathTwo: 'Le voir dans votre entreprise', pathTwoText: 'Des situations familières. Une autre façon de les aborder et de gérer.',
    explore: 'Explorer la transformation', exploreIndustry: 'Explorer mon secteur', overview: 'Le parcours', chapters: 'Huit capacités, une entreprise mieux préparée.', chaptersText: 'Chaque étape ajoute une capacité. Suivez le parcours ou commencez par votre défi actuel.',
    before: 'AUJOURD’HUI · SITUATION ACTUELLE', after: 'DEMAIN · SITUATION POSSIBLE', change: 'La transformation', addedValue: 'LA VALEUR AJOUTÉE', detail: 'Comprendre cette étape', next: 'Étape suivante', previous: 'Étape précédente', all: 'Voir le parcours complet',
    photoNote: 'Scène illustrative générée par IA.', dataNote: 'Interfaces et chiffres illustratifs; ce ne sont pas des résultats de clients.',
    stage: 'Étape', of: 'sur', currentChapter: 'Étapes de transformation', practical: 'Comment bâtir cette capacité', example: 'Un exemple concret', question: 'Une question pour votre entreprise', connection: 'Ce que cela rend possible ensuite',
    context: 'La transformation prend son sens dans votre contexte.', contextText: 'La logique est commune. Les processus, les indicateurs et les décisions varient selon votre entreprise.', seeContext: 'Voir cette étape dans', industryLink: 'Explorer ce contexte',
    startHeadline: 'Avant de choisir un outil, comprenons ce qui doit changer.', startText: 'Nous discutons de vos opérations, identifions votre point de départ et convenons d’une première priorité adaptée à votre entreprise.', startCta: 'Parlons de votre entreprise', assessment: 'Explorer le diagnostic',
    firstStep: 'Un point de départ concret', firstStepText: 'Un besoin, une priorité et une portée convenue. Nous construisons ensuite la prochaine étape avec vous.',
    accompany: 'Comprendre les opérations et soutenir le changement.', accompanyText: 'Processus, outils, information et habitudes de gestion évoluent ensemble. La combinaison dépend de votre point de départ et de la capacité recherchée.',
    methodSteps: [['Comprendre', 'Observer le travail réel et le résultat recherché.'], ['Prioriser', 'Choisir le changement pertinent aujourd’hui.'], ['Implanter', 'Convenir des processus, outils et responsabilités.'], ['Accompagner', 'Revoir l’adoption, apprendre et ajuster.']],
    operationTools: 'Deux façons de soutenir les opérations', market: 'Utiliser les plateformes existantes', marketText: 'Lorsqu’une plateforme disponible convient au processus, nous évaluons son adéquation avec vos opérations et vos systèmes.', own: 'Répondre aux besoins particuliers', ownText: 'Lorsqu’un processus demande une autre approche, nous évaluons les applications NIXINX et leur portée. Le besoin guide le choix.',
    routine: 'Routines de l’équipe', orders: 'Commandes et cuisine', compare: 'Comparaison des situations', pause: 'Réduire les animations', resume: 'Activer les animations', exploreMore: 'Poursuivre l’exploration', related: 'Le même changement, dans un autre contexte', back: 'Retour',
    industryHeadline: 'Votre entreprise a son propre parcours de transformation.', industryIntroduction: 'Choisissez un contexte et suivez son évolution : des tâches quotidiennes à la capacité de diriger et de grandir.',
    closing: 'Une entreprise peut progresser par étapes.', closingText: 'Le parcours aide à identifier les priorités. La portée, les délais et les conditions sont définis selon vos opérations.',
    footer: 'Opérations, information et performance reliées.', privacy: 'Confidentialité', top: 'Retour en haut',
  },
} as const;

export const stageIcons: Record<StageId, string> = { operations: 'integrate', measurement: 'measure', goals: 'manage', perspectives: 'integrate', information: 'measure', performance: 'optimize', recognition: 'manage', growth: 'scale' };
export const industryIndex: IndustryId[] = ['restaurants', 'retail', 'staffing', 'multisite'];
export function stagePhoto(id: StageId, industry?: IndustryId) {
  if (industry && industry !== 'restaurants' && ['operations', 'measurement', 'performance', 'recognition'].includes(id)) return `/images/journey/${industry}.webp`;
  return `/images/journey/${id}.webp`;
}
export const photoAlt: Record<Locale, Record<StageId, string>> = {
  es: { operations: 'Equipo coordinando las actividades de apertura de un negocio.', measurement: 'Responsable observando el cumplimiento de la operación.', goals: 'Socios planificando objetivos y recursos.', perspectives: 'Equipo compartiendo distintas perspectivas del negocio.', information: 'Responsable revisando información para tomar decisiones.', performance: 'Conversación de seguimiento y mejora con el equipo.', recognition: 'Acompañamiento y desarrollo de una persona del equipo.', growth: 'Líderes preparando el siguiente paso de su empresa.' },
  en: { operations: 'Team coordinating business opening tasks.', measurement: 'Team lead observing operational completion.', goals: 'Business partners planning goals and resources.', perspectives: 'Team sharing different business perspectives.', information: 'Business owner reviewing information to make decisions.', performance: 'Team discussing follow-up and improvement.', recognition: 'Coaching and developing a team member.', growth: 'Business leaders preparing their company’s next step.' },
  fr: { operations: 'Équipe coordonnant les activités d’ouverture.', measurement: 'Responsable observant le suivi des opérations.', goals: 'Partenaires planifiant objectifs et ressources.', perspectives: 'Équipe partageant différentes perspectives.', information: 'Responsable examinant l’information pour décider.', performance: 'Discussion de suivi et d’amélioration en équipe.', recognition: 'Accompagnement et développement d’une personne.', growth: 'Dirigeants préparant la prochaine étape de leur entreprise.' },
};

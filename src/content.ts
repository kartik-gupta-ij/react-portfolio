export const profile = {
  name: 'Kartik Gupta',
  role: 'Full-stack deployment engineer',
  company: 'Voicing AI',
  email: 'kartikgupta7267@gmail.com',
  github: 'https://github.com/kartik-gupta-ij',
  linkedin: 'https://www.linkedin.com/in/kartik-gupta-ij/',
  blog: '/blog',
  location: 'Lucknow, India',
  tagline: 'I ship AI into the real world, and stay on the call until it works.',
};

/** Each chapter is a gate on the ski run, in order down the mountain. */
export type Chapter = {
  year: string;
  org: string;
  title: string;
  body: string;
  points: string[];
};

export const chapters: Chapter[] = [
  {
    year: '2023',
    org: 'Google Summer of Code · Qdrant',
    title: 'Student developer',
    body: 'Built the web UI for exploring and visualising vector data that became the official qdrant-web-ui.',
    points: ['Vector visualisation with dimension reduction', 'Query console with custom autocomplete'],
  },
  {
    year: '2023',
    org: 'Parseable',
    title: 'SDE intern',
    body: 'Built the log-analytics console in React and TypeScript: query editor, live tail, OAuth, roles and alerts.',
    points: ['49 merged PRs', 'Daily concurrent users doubled'],
  },
  {
    year: '2023 – 2025',
    org: 'Qdrant',
    title: 'Junior software engineer',
    body: 'Vector search demos and core features of the Qdrant web console, used by the open-source community.',
    points: ['Semantic search over 2.8M records in under 300 ms', 'qdrant-web-ui 441★ · autocomplete-openapi 10K+ npm downloads a year'],
  },
  {
    year: '2025 – 2026',
    org: 'Questt',
    title: 'Software development engineer',
    body: 'Enterprise data and AI platforms for retail, FMCG and finance customers.',
    points: ['Data lake and MCP agent for House of Anita Dongre', 'LangGraph email bot handling 2,000+ emails a day for Motilal Oswal'],
  },
  {
    year: '2026 – now',
    org: 'Voicing AI',
    title: 'Software development engineer 2',
    body: 'Real-time speech translation, deployed inside enterprise contact centres, plus the unified agent platform.',
    points: ['Live at Great American Insurance Group on Genesys and Teams', 'Amazon Connect and ServiceNow integration for Amadeus'],
  },
];

export const stats = [
  { value: '0.72 s', label: 'median latency, end of speech to translated audio' },
  { value: '25', label: 'concurrent calls in a production load test' },
  { value: '2,380+', label: 'live production calls' },
  { value: '111K', label: 'translated turns, 98.9% complete' },
];

export type Project = { tag: string; title: string; body: string; stack: string[]; link?: string };

export const projects: Project[] = [
  {
    tag: 'Production',
    title: 'Real-time speech translation',
    body: 'A Pipecat STT → MT → TTS pipeline in 60 languages, integrated into Genesys Cloud BYOC and Microsoft Teams Direct Routing. Serves 215 agents at Great American Insurance Group.',
    stack: ['Python', 'FastAPI', 'Redis', 'PostgreSQL', 'Asterisk', 'React'],
  },
  {
    tag: 'Embedded deployment',
    title: 'Amadeus on Amazon Connect',
    body: 'Contact flows, AWS Lambda, API Gateway and a ServiceNow live-translation panel. Verified Spanish, French and Italian on live calls.',
    stack: ['Amazon Connect', 'Lambda', 'ServiceNow', 'WebRTC'],
  },
  {
    tag: 'Field debugging',
    title: 'Haitian Creole over phone audio',
    body: 'Showed that the audio capture path, not the models, caused 6 of 20 customer QA defects. Fully correct lines went from 12% to 56%.',
    stack: ['Gladia', 'DeepL', 'ElevenLabs', 'Measurement'],
  },
  {
    tag: 'Desktop',
    title: 'RTT Desktop',
    body: 'Translates any meeting app at the OS audio layer. Ships with our own macOS virtual audio driver, echo cancellation and device hot-swap.',
    stack: ['Python', 'CoreAudio', 'PyInstaller'],
  },
  {
    tag: 'Platform',
    title: 'Unified agent platform and Voicing Lens',
    body: '480+ merged PRs. One OpenTelemetry trace contract, voice release gates judged by an LLM, and a fix loop that turns a failing trace into a tested fix.',
    stack: ['TypeScript', 'OpenTelemetry', 'AWS ECS', 'OpenTofu'],
  },
  {
    tag: 'Open source',
    title: 'Qdrant web UI and demos',
    body: 'Core features of qdrant-web-ui (441★), the semantic search demo (196★) and the code search demo.',
    stack: ['React', 'Qdrant', 'FastAPI'],
    link: 'https://github.com/qdrant/qdrant-web-ui',
  },
];

export const skills = [
  { group: 'AI systems', items: 'LLM agents (LangGraph, LangChain, DSPy), RAG, MCP, LLM-as-judge evaluation, STT/TTS/MT' },
  { group: 'Data and backend', items: 'Python, TypeScript, FastAPI, Node.js, PostgreSQL, Redis, DuckDB, Qdrant, OpenTelemetry' },
  { group: 'Cloud', items: 'AWS (ECS, Lambda, API Gateway, Amazon Connect), Azure, OpenTofu, Docker, Kubernetes' },
  { group: 'Integrations', items: 'Genesys Cloud, Microsoft Teams, ServiceNow, Twilio, Okta, SIP, RTP, Asterisk, WebRTC' },
];

import type { auth as source } from '../zh-CN/auth'

export const auth: typeof source = {
  header: {
    docs: 'Docs',
    langLabel: 'EN',
    switchLanguage: 'Switch to Chinese',
  },
  legal: {
    text: 'By continuing, you agree to the Argus <terms>Terms of Service</terms> and <privacy>Privacy & Data Isolation Policy</privacy>',
  },
  form: {
    title: 'Sign in to your research workspace',
    subtitle: 'Multi-agent deep research reports · AI insight engine for engineers and researchers',
    github: 'Continue with GitHub',
    google: 'Continue with Google Workspace',
    divider: 'Or use work email / SSO',
    emailLabel: 'Work email',
    send: 'Send',
    errors: {
      accessDenied: 'You canceled GitHub authorization. You can sign in again.',
      providerUnavailable: 'Can’t reach GitHub right now. Please try again later.',
      providerRejected: 'GitHub rejected this sign-in. Please try again.',
      unknown: 'Sign-in didn’t complete. Please try again.',
    },
  },
  sso: {
    toggle: 'Use a dedicated SAML 2.0 / Okta / Azure AD enterprise channel',
    subdomainLabel: 'SSO subdomain',
    jump: 'Continue to SSO',
  },
  badges: {
    isolation: 'End-to-end isolation',
    zeroRetention: 'Zero-retention model training',
    soc2: 'SOC2 Type II audit in progress',
  },
  probes: {
    ready: '14 distributed probe nodes ready',
    uptime: '99.98% uptime',
  },
  dag: {
    collaborators: '5 agents collaborating',
    latency: '7ms streaming',
    running: 'Running',
    agents: {
      search: {
        title: 'Search probe',
        desc: 'Deep retrieval across ArXiv + SEC',
        meta: '42 papers parsed',
      },
      verify: {
        title: 'Cross-check',
        desc: 'Evidence-chain consistency check',
        meta: 'Confidence: 98.4%',
      },
      report: {
        title: 'Report writer',
        desc: 'Fitting conclusions and decision matrix',
        meta: 'Queued for synthesis',
      },
    },
    metrics: {
      speedup: 'Faster literature extraction',
      leakage: 'External data egress',
      researchers: 'Researchers onboard',
    },
  },
  terminal: {
    live: '● Writing live',
    agentLine:
      'After comparing earnings reports from 12 major foundries with the latest IEEE microarchitecture benchmarks, 3nm GAA leakage-suppression metrics have converged.',
    systemLine: 'Generating architecture-evolution decision radar; final report review in about 2.4s...',
  },
  testimonial: {
    quote:
      '“Argus lets our architecture team automatically distill key decision points from thousands of SEC filings and ArXiv papers. A report cycle that used to take two weeks now takes two hours — more than a 10x gain in research efficiency.”',
    author: 'Chief Architect, a leading semiconductor lab',
  },
}

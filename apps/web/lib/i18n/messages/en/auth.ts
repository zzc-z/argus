import type { auth as source } from '../zh-CN/auth'

export const auth: typeof source = {
  panel: {
    files: {
      pdf: 'Internal tech-selection notes.pdf',
      docx: 'Rerank model comparison log.docx',
      md: 'Vector search selection (team weekly).md',
      web: 'pgvector release notes (web archive)',
      txt: 'Hybrid retrieval launch retro.txt',
      search: 'Vector database benchmarks',
    },
    rejected: 'No supporting source, not cited',
    conclusionLabel: 'Conclusion first',
    conclusion: 'Transactions and permissions can stay on the existing database',
    supported: 'Source found',
    where: 'Internal tech-selection notes.pdf, p. 4',
    headlineLead: 'Hand it your documents,',
    headlineMain: 'every claim cites a <mark>source</mark>',
    description:
      'Argus finds evidence in your documents and on the web, checks every sentence, and writes it up as a report. Claims without a source never make it into the conclusion.',
  },
  form: {
    title: 'Sign in to Argus',
    subtitle: 'Pick up your research where you left off',
    github: 'Continue with GitHub',
    legal: 'By continuing, you agree to the <em>Terms of Service</em> and <em>Privacy Policy</em>',
    language: '中文',
    switchLanguage: 'Switch to Chinese',
  },
}

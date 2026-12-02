// 登录页（screens/login/Login.dc.html）。左侧说明面板里的文件名与结论是演示内容。
export const auth = {
  panel: {
    files: {
      pdf: '内部技术选型纪要.pdf',
      docx: 'Rerank 模型对比实验记录.docx',
      md: '向量检索选型讨论（团队周会）.md',
      web: 'pgvector 发布说明（网页存档）',
      txt: '混合检索上线复盘.txt',
      search: '向量数据库性能对比',
    },
    rejected: '没有原文支持，不引用',
    conclusionLabel: '结论先行',
    conclusion: '事务与权限可以沿用现有数据库',
    supported: '找到原文支持',
    where: '内部技术选型纪要.pdf 第 4 页',
    headlineLead: '把资料交给它，',
    headlineMain: '结论都带着<mark>出处</mark>',
    description: 'Argus 从你的资料和公开网络里找证据，逐句核对后写成报告。找不到原文的说法，不会写进结论。',
  },
  form: {
    title: '登录 Argus',
    subtitle: '继续上次的研究',
    github: '使用 GitHub 继续',
    legal: '继续即表示你同意 <em>服务条款</em> 和 <em>隐私政策</em>',
    language: 'English',
    switchLanguage: '切换到英文',
  },
}

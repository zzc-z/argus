export const auth = {
  header: {
    docs: '文档中心',
    langLabel: '简中',
    switchLanguage: '切换到英文',
  },
  legal: {
    text: '继续操作即表示您已阅读并同意 Argus 的<terms>《服务条款》</terms>与<privacy>《隐私政策与数据隔离承诺》</privacy>',
  },
  form: {
    title: '登录您的研究工作台',
    subtitle: '多智能体深度研报 · 面向工程师与研究员的 AI 洞察引擎',
    github: '使用 GitHub 账号继续',
    google: '使用 Google Workspace 账号继续',
    divider: '或通过企业邮箱 / SSO',
    emailLabel: '工作邮箱地址',
    send: '发送',
    errors: {
      accessDenied: '你取消了 GitHub 授权，可以重新发起登录。',
      providerUnavailable: '暂时连不上 GitHub，请稍后重试。',
      providerRejected: 'GitHub 拒绝了这次登录，请重新发起。',
      unknown: '登录未完成，请重试。',
    },
  },
  sso: {
    toggle: '使用 SAML 2.0 / Okta / Azure AD 专属企业通道',
    subdomainLabel: '企业专属接入域名 (SSO Subdomain)',
    jump: '跳转认证',
  },
  badges: {
    isolation: '端到端隔离环境',
    zeroRetention: '零保留模型训练',
    soc2: 'SOC2 Type II 审计中',
  },
  probes: {
    ready: '14 个分布式探针节点就绪',
    uptime: '99.98% 正常运行时间',
  },
  dag: {
    collaborators: '5 智能体协作中',
    latency: '7ms 流式响应',
    running: '运行中',
    agents: {
      search: {
        title: '搜索探针',
        desc: 'ArXiv + SEC 深度检索',
        meta: '42 篇论文已解析',
      },
      verify: {
        title: '交叉验证',
        desc: '证据链一致性核对',
        meta: '置信度: 98.4%',
      },
      report: {
        title: '研报生成',
        desc: '结论与决策矩阵拟合',
        meta: '排队待汇总',
      },
    },
    metrics: {
      speedup: '文献提取提速',
      leakage: '外部数据外流',
      researchers: '研究员已接入',
    },
  },
  terminal: {
    live: '● 实时写入中',
    agentLine:
      '经对比 12 家主流 Foundry 财报与 IEEE 最新微架构测试基准，3nm GAA 漏电抑制指标已收敛。',
    systemLine: '自动生成架构演进决策雷达图，预计 2.4s 后完成研报终审...',
  },
  testimonial: {
    quote:
      '「Argus 让我们的架构师团队从数千篇 SEC 报告与 ArXiv 论文中自动化提炼关键决策点，原本需要两周的研报周期缩短到了两个小时，研究效率提升了 10 倍以上。」',
    author: '某头部半导体实验室首席架构师',
  },
}

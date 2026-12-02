# Argus 设计交付包

Argus 桌面端（1440×900，macOS 风格）的全部设计源文件，供开发直接读取。三页：研究页、资料库、设置；四个共用组件；亮色和暗色两套主题。

先读这三样：

1. `docs/design-spec.md`：设计说明（风格、配色、字体、每页结构和状态、动效与文案规则）。
2. `tokens/tokens.css`：亮色、暗色两套设计变量。开发时用这套变量，不要从设计文件里抄色值。
3. 下面的“文件格式”一节：设计文件里模板语法的意思。

## 目录

```
argus-design-handoff/
  README.md
  docs/design-spec.md        设计说明
  tokens/tokens.css          设计变量（亮色默认，[data-theme="dark"] 为暗色）
  components/                共用组件，所有页面引用同一份
  screens/research/          研究页
  screens/library/           资料库
  screens/settings/          设置
  screens/login/             登录
  dark/                      暗色版（由亮色版按 tokens 换色生成，只作对照）
  canvas.json                设计画布的排布和画板标题
```

## 组件

| 文件 | 组件 | 参数（props） |
| --- | --- | --- |
| `components/Sidebar.dc.html` | 侧边栏，宽 228px | `active`: research / reports / library / topics / settings；传别的值则不高亮 |
| `components/Toolbar.dc.html` | 顶部工具栏，高 54px | `title`、`chevron`、`share`、`search`、`searchPlaceholder`、`addLabel`（为空不显示添加按钮） |
| `components/CardV3.dc.html` | 研究进度卡 | `phase`: running / done；`expanded`: 布尔，点标题行切换 |
| `components/SaveBar.dc.html` | 设置页底部保存条 | `kind`: dirty / saved / nochange / failed；`count`；`onSave`、`onDiscard` 回调 |
| `components/SaveBarStates.dc.html` | 保存条四种结果并排展示 | 无 |

## 页面与状态

| 文件 | 内容 | 参数 / 交互 |
| --- | --- | --- |
| `screens/research/MacV3.dc.html` | 研究进行中（主稿） | 引用角标 [1][2][3] 悬停或聚焦弹出来源卡，被引句子同时铺荧光笔底色；`pinPreview` 只用于画布演示 |
| `screens/research/ResearchDone.dc.html` | 研究完成 | “2 处存疑”按钮切换存疑句高亮；报告末尾有来源清单 |
| `screens/research/ResearchEmpty.dc.html` | 新研究（空状态） | `menu`: 模板菜单是否打开 |
| `screens/research/State*.dc.html` | 进度卡四种状态 | 进行中或已完成，展开或收起 |
| `screens/library/LibList.dc.html` | 资料列表 | 行可展开（版本、引用它的研究）；`selecting`: 批量选择；`confirm`: 删除确认 |
| `screens/library/LibAdd.dc.html` | 添加资料弹窗 | 上传队列四种状态：解析中、建立检索索引中、可引用了、失败 |
| `screens/library/LibEmpty.dc.html` | 资料库空状态 | 无 |
| `screens/library/LibBatch.dc.html` | 批量删除 | 即 LibList 带 `selecting` 和 `confirm` |
| `screens/settings/SettingsPage.dc.html` | 设置整页 | `state`: normal / editing / saved / warn；密钥框可显示或隐藏、直接编辑 |
| `screens/settings/Set*.dc.html` | 设置三个状态 | 即 SettingsPage 带不同 `state` |
| `screens/login/Login.dc.html` | 登录（两步：选择方式，再输入密码） | `state`: email / password / error / loading；输入邮箱点“用邮箱继续”进入第二步，“修改”返回 |
| `screens/login/Login*.dc.html` | 登录三个状态 | 即 Login 带不同 `state` |
| `dark/LoginDark.dc.html` | 登录暗色版 | 同 Login |

建议路由：研究页 `/explore`，资料库 `/library`，设置 `/settings`（只有 `/explore` 来自简报，后两个是建议）。

## 文件格式（.dc.html）

每个文件是一张画板，用的是设计画布的模板格式，不能脱离画布直接在浏览器打开（缺少画布运行库 `support.js`）。按下面的对应关系当作组件源码读即可：

- `<x-dc>` 里是组件的 DOM。样式基本都是内联 `style`，`<helmet>` 里是字体链接和少量 CSS（动画、hover、减少动态效果）。
- `{{name}}`：取值，来自底部脚本 `renderVals()` 的返回值，或组件的 props。
- `<sc-if value="{{x}}">…</sc-if>`：条件渲染。`hint-placeholder-val` 只是画布占位，可以忽略。
- `<sc-for list="{{items}}" as="s">…</sc-for>`：列表渲染，里面用 `{{s.label}}` 取字段。
- `<dc-import name="Sidebar" active="library">`：引用另一个组件。属性名是 kebab-case，对应 camelCase 的 props；`"{{ true }}"` 表示布尔值 true。
- 底部 `<script type="text/x-dc">`：`class Component extends DCLogic`，相当于一个 React 类组件。`this.state` 和 `setState` 管理本地状态，`renderVals()` 返回模板要用的值和事件回调（`onClick="{{toggle}}"`）。`data-props` 声明 props 及其默认值。

用 React 实现时，基本可以一对一翻译：模板写成 JSX，`renderVals` 的逻辑放进组件函数体，`sc-if` 和 `sc-for` 换成条件表达式和 `map`。

## 实现时要守的规矩

- 证据绿是唯一强调色，表示可用、已核对、可引用；琥珀色只表示存疑或需要处理。
- 不用中点拼接的信息串（“A · B · C”）、等宽小标签、全大写眉题、百分比进度条。
- 设计稿里的 `[N]`、`[日期]`、`[用时]`、`[原文片段待接入]` 是占位，接真实数据，不要换成编的数字。
- 文案用用户听得懂的动作（“拆成段落”“建立检索索引”），不出现内部术语。智能体英文名（Researcher、Writer 等）只出现在悬停提示里。
- 动效只用在入场（上移 6px 加淡入，依次错开约 50ms）和操作反馈（展开收起 0.24 秒）。系统开启减少动态效果时全部直接切换。
- 暗色主题不要照抄 `dark/` 里的色值，用 `tokens.css` 的变量切换。`dark/` 只用来对照效果。

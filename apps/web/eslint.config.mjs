import js from '@eslint/js'
import next from 'eslint-config-next'
import tseslint from 'typescript-eslint'

/**
 * Flat config（ESLint 9 原生格式）。
 *
 * 为什么不用 `next lint`：该命令在 Next 16 已废弃，package.json 里的
 * `next lint` 实际会把 "lint" 当成目录名报错——即项目的 lint 从未真正跑过，
 * 这是 §16.8 那批 useCallback 滥用长期没被发现的原因。
 *
 * 为什么必须用 typescript-eslint：ESLint 内置的 no-unused-vars / no-undef
 * 不认 TS 语法，会把 `import * as React`、类型注解、双重声明全判成「未使用」。
 * 实测误报 84 处，直接把 lint 信号淹掉。换成 typescript-eslint 后归零。
 */
export default [
  // ignore 必须独立成块且放最前，否则不生效（.next 构建产物会被扫进去）
  {
    ignores: ['.next/**', 'node_modules/**', 'out/**', 'next-env.d.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...next,
  {
    rules: {
      // 关掉内置的两条——已由 typescript-eslint 的同名规则接管
      'no-unused-vars': 'off',
      'no-undef': 'off',

      // §16.8 Hook 使用规则
      // 依赖数组必须诚实——闭包里读了什么就写什么，禁止靠 disable 蒙混
      'react-hooks/exhaustive-deps': 'error',
      'react-hooks/rules-of-hooks': 'error',

      // i18n：在渲染时翻译，不在写入时翻译。`t` 切语言会换引用——
      // effect 依赖它会白白重拉数据；把 t() 的结果存进 state，切语言后文案不变。
      // useMemo 依赖 t 是对的（派生文案随语言重算），所以只拦 effect。
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'CallExpression:matches([callee.name=/^use(Layout)?Effect$/], [callee.property.name=/^use(Layout)?Effect$/]) > ArrayExpression > Identifier[name=/^(t|locale)$/]',
          message:
            'effect 不依赖 t / locale：兜底文案放到渲染处（message || t(...)），否则切语言会重跑 effect、重新请求。',
        },
        {
          selector: "CallExpression[callee.name=/^set[A-Z]/] CallExpression[callee.name='t']",
          message:
            'state 里不存 t() 的成品文案：存原始数据、错误码或 { key, 参数 }，在渲染处再 t()，否则切语言后文案不变。',
        },
      ],
    },
  },
]
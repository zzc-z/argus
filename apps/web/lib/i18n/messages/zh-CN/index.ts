import { common } from './common'
import { meta } from './meta'
import { auth } from './auth'
import { shell } from './shell'
import { argus } from './argus'
import { settings } from './settings'
import { research } from './research'
import { library } from './library'
import { spaces } from './spaces'
import { graph } from './graph'
import { overview } from './overview'
import { dashboard } from './dashboard'
import { notifications } from './notifications'
import { errorPages } from './errorPages'
import { api } from './api'

// 中文是类型的来源：英文字典少写、多写或写错 key，tsc 都会报错。
export const zhCN = {
  common,
  meta,
  auth,
  shell,
  argus,
  settings,
  research,
  library,
  spaces,
  graph,
  overview,
  dashboard,
  notifications,
  errorPages,
  api,
}

export type Messages = typeof zhCN

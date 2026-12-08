import type { SourceV } from '../lib/api/sources'
import { json, mockKey } from './fixtures/mockApi'
import { expect, test, waitForHydration } from './fixtures/test'

/**
 * 资料库（`app/(dashboard)/library`）。
 */

/** 一份资料。只填列表与队列会读的字段。 */
function source(id: number, overrides: Partial<SourceV> = {}): SourceV {
  return {
    id,
    title: `资料-${id}.pdf`,
    source_type: 'pdf',
    status: 'indexed',
    url: null,
    size_bytes: 1024,
    chunk_count: 10,
    char_count: 5000,
    credibility_score: 0.8,
    error_message: null,
    created_at: `2026-12-07T00:00:${String(id).padStart(2, '0')}Z`,
    citation_count: 0,
    group_id: id,
    version_no: 1,
    is_active: true,
    auto_activate: true,
    version_label: '',
    ...overrides,
  }
}

test.describe('添加资料弹窗', () => {
  /**
   * 队列里有失败行时，行内「重新选择文件」的视觉隐藏 input 曾经逃出内层滚动区、
   * 把弹窗本身撑高；焦点一落到它上面，弹窗整体上滚，标题被推出视口、底部空出一块
   * （2026-12-07 上传 8 份资料时出现）。
   *
   * 只断言「标题可见」会放过这个 bug——不聚焦时弹窗看起来完全正常。
   */
  test('失败行的文件输入获得焦点时，弹窗本身不滚动', async ({ page, api }) => {
    const items = [
      ...Array.from({ length: 8 }, (_, i) => source(i + 2)),
      source(1, { status: 'failed', chunk_count: 0, error_message: '嵌入服务暂时不可用' }),
    ]
    api.handlers[mockKey('GET', '/api/v1/sources')] = json({ items, total: items.length })
    // 入场动画进行中时每行都带 transform，input 被困在行内、不溢出；动画结束才会。
    // 关掉动画让队列直接落到终态，否则聚焦得早就测不到。
    await page.emulateMedia({ reducedMotion: 'reduce' })

    await page.goto('/library')
    await waitForHydration(page)
    await page.getByRole('button', { name: '添加资料' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('alert').filter({ hasText: '嵌入服务暂时不可用' })).toBeVisible()
    await dialog.getByLabel('重新选择文件').focus()

    expect(await dialog.evaluate((el) => el.scrollTop)).toBe(0)
    await expect(dialog.getByRole('heading', { name: '添加资料' })).toBeInViewport()
  })
})

import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { test, expect } from './runtime'

async function tab(page: Page, name: string) {
  await page.getByRole('tab', { name, exact: true }).click()
  await expect(page.getByRole('tabpanel', { name })).toBeVisible()
}
async function save(page: Page) {
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByRole('button', { name: '保存済み', exact: true })).toBeVisible()
}

test('設計の通し確認：2つの要求、共有テーブル、MCP、承認、未解決事項、再起動、ZIP', async ({
  app,
  page,
}, testInfo) => {
  const c1 = await app.mcp(),
    c2 = await app.mcp()
  await c1.call('project_context', {}, /操作対象を指定/)
  await page.goto(app.url)
  await page.getByText('新規プロジェクト', { exact: true }).click()
  await page.getByLabel('プロジェクト名').fill('ログイン検証')
  await page.getByPlaceholder('~/Projects/book-notes').fill(join(app.home, 'repo'))
  await page.getByText('作成する', { exact: true }).click()
  const md = page.getByLabel('機能一覧 Markdown')
  await md.fill('## ユーザー認証\n- ログインしたい\n- ログアウトしたい')
  await save(page)
  await page.getByRole('button', { name: 'MCP 接続設定' }).click()
  await page.getByRole('button', { name: /「ログイン検証」を操作対象にする/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const ctx = await c1.call('project_context')
  const projectId = ctx.project.id
  expect(ctx.docs[0].data.items[0].id).toBe('FN-001')
  for (const [i, name] of ['ログイン', 'ログアウト'].entries()) {
    const num = '00' + (i + 1)
    const id = 'REQ-' + num
    const ref = 'SCR-' + num
    const other = i ? 'SCR-001' : 'SCR-002'
    const apiId = 'API-' + num
    const c = i ? c2 : c1
    const version = ''
    const spec = {
      id: 'SPEC-' + num,
      text: name + 'できる',
      screens: [ref],
      apis: [apiId],
      tables: ['TBL-001'],
    }
    await c.call('save_requirement', {
      projectId,
      id,
      version,
      data: {
        featureId: 'FN-001',
        title: name + 'したい',
        reason: 'テスト',
        sections: [{ id: 'SUB-' + num, title: name, reason: 'テスト', specs: [spec] }],
      },
    })
    await c.call('save_mockup', {
      projectId,
      id: ref,
      version,
      data: { title: name, html: '<a href="' + other + '.html">' + name + '</a>' },
    })
    await c.call('save_graph', {
      projectId,
      id,
      version,
      data: {
        nodes: [
          { type: 'screen', id: ref, name },
          { type: 'api', id: apiId, name, method: 'POST', path: i ? '/logout' : '/login', summary: name },
          { type: 'table', id: 'TBL-001', name: 'ユーザー' },
        ],
        edges: [
          { from: ref, to: apiId, label: '送信' },
          { from: apiId, to: 'TBL-001', label: '参照' },
        ],
      },
    })
  }
  await c1.call('save_table', {
    projectId,
    id: 'TBL-001',
    version: '',
    data: {
      name: 'ユーザー',
      columns: [{ id: 'COL-001', name: 'ユーザーID', type: '整数', pk: true, required: true, unique: true }],
    },
  })
  await expect(page.getByText('ログインしたい', { exact: true })).toBeVisible()
  await tab(page, '画面モック')
  await page.getByText('箇所を選択', { exact: true }).click()
  await page.frameLocator('iframe').getByRole('link', { name: 'ログイン' }).click()
  await page.getByLabel('依頼内容').fill('ログインと表示するリンクを修正')
  await page.getByRole('button', { name: '依頼を登録', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const [task] = (await c2.call('project_context')).tickets
  expect(task.target).toContain('ログイン')
  await c2.call('set_request_status', { projectId, requestId: task.id, status: 'working' })
  const mock = await c2.call('read_document', { projectId, kind: 'mockup', id: 'SCR-001' })
  mock.data.html = mock.data.html.replace('ログイン', 'ログインする')
  await c2.call('save_mockup', {
    projectId,
    id: mock.id,
    data: mock.data,
    version: mock.version,
    requestId: task.id,
  })
  for (const id of ['REQ-001', 'REQ-002']) {
    const { version, data } = await c2.call('read_document', { projectId, id, kind: 'requirement' })
    data.reason = id === 'REQ-001' ? '承認した設計' : '変更案のみ'
    await c2.call('save_requirement', { projectId, id, version, data, requestId: task.id }, /依頼対象外/)
    await c2.call('propose_change', {
      projectId,
      kind: 'requirement',
      id,
      version,
      data,
      text: '変更の理由 ' + id,
    })
  }
  await c2.call('set_request_status', { projectId, requestId: task.id, status: 'done' })
  await c1.call('report_finding', {
    projectId,
    kind: 'mockup',
    id: 'SCR-002',
    target: 'リンク',
    text: '異常時の表示を検討',
  })
  await expect(page.frameLocator('iframe').getByText('ログインする')).toBeVisible()
  expect(await app.file('requirements/REQ-001.yaml')).not.toContain('承認した設計')
  await page.locator('.statusbar').getByText('変更提案').click()
  await page.locator('article').filter({ hasText: '変更の理由 REQ-001' }).getByText('承認して反映').click()
  await expect(page.locator('.ticket')).toHaveCount(1)
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  await page.locator('.statusbar').getByText('修正依頼').click()
  await page.getByRole('button', { name: '確認完了' }).click()
  await expect(page.locator('.ticket')).toHaveCount(0)
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  expect(await app.file('requirements/REQ-001.yaml')).toContain('承認した設計')
  expect(await app.file('requirements/REQ-002.yaml')).not.toContain('変更案のみ')
  await app.stop()
  await c1.call('project_context', {}, /手動で起動/)
  await app.start()
  await page.goto(app.url)
  await page.locator('.project-open').first().click()
  await expect(page.locator('.linked')).toHaveText('ログイン検証')
  await page.getByText('資料出力', { exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByText('ZIP を出力').click()
  const file = testInfo.outputPath('project.zip')
  await (await download).saveAs(file)
  expect(execFileSync('unzip', ['-tq', file]).toString()).toMatch(/No errors/)
  const readme = await app.file('docs/README.md')
  expect(readme).toContain('変更の理由 REQ-002')
  expect(readme).toContain('異常時の表示を検討')
  expect(readme).not.toContain('変更の理由 REQ-001')
  const feature = await app.file('docs/features/ユーザー認証.md')
  expect(feature).toContain('承認した設計')
  expect(feature).toContain('ログアウトしたい')
  expect(feature).not.toContain('変更案のみ')
  expect((await app.file('docs/database.md')).match(/## TBL-001/g)).toHaveLength(1)
})

test('モックの画面遷移、タブ、モーダル、仕様への逆引き、入力の保持', async ({ page, app }) => {
  await page.goto(app.url)
  await page.getByText('サンプルで試す').click()
  await tab(page, '要求整理')
  const reason = page.getByLabel('要求の理由', { exact: true })
  await reason.fill('手元の編集を維持')
  await page.getByRole('button', { name: 'SCR-001', exact: true }).first().click()
  const frame = page.frameLocator('iframe')
  await frame.getByText('ログイン', { exact: true }).click()
  await frame.getByText('読みたい', { exact: true }).click()
  await expect(frame.getByText('森の記憶')).toBeVisible()
  await frame.getByText('ログアウト', { exact: true }).click()
  await expect(frame.getByRole('dialog')).toBeVisible()
  await frame.getByText('ログアウトする', { exact: true }).click()
  await expect(frame.getByText('おかえりなさい')).toBeVisible()
  await page.getByText('メールアドレスとパスワードで本人を確認する').click()
  await expect(reason).toHaveValue('手元の編集を維持')
  await save(page)
  await page.reload()
  await tab(page, '要求整理')
  await expect(reason).toHaveValue('手元の編集を維持')
})

test('図の直接編集、全体表示、再読込、外部ファイル変更', async ({ page, app }) => {
  const p = await app.api('example')
  await page.goto(app.url)
  await page.locator('.project-open').click()
  await tab(page, '要件定義')
  const scope = page.getByLabel('図の表示範囲')
  await scope.selectOption('*')
  await expect(page.locator('.object.api')).toHaveCount(2)
  await page.locator('.filter.api').click()
  await expect(page.locator('.object.api')).toHaveCount(0)
  await scope.selectOption('REQ-001')
  await page.locator('.object.api').click()
  await page.getByRole('textbox', { name: '概要', exact: true }).fill('登録済みの利用者を照合')
  await save(page)
  await page.getByText('要素を追加', { exact: true }).click()
  await page.getByLabel('種類').selectOption('external')
  await page.getByLabel('名称', { exact: true }).last().fill('通知サービス')
  await page.getByText('追加する', { exact: true }).click()
  await page.getByRole('button', { name: '接続', exact: true }).click()
  await page.getByLabel('接続先').selectOption('EXT-001')
  await page.getByLabel('ラベル').fill('通知')
  await save(page)
  await tab(page, 'テーブル設計')
  await page.locator('.entity').filter({ hasText: 'ユーザーID' }).first().click()
  await page.getByText('カラムを追加').click()
  await page.getByLabel('カラム論理名').fill('ふりがな')
  await save(page)
  await page.reload()
  await tab(page, 'テーブル設計')
  await expect(page.locator('.entity').getByText('ふりがな')).toBeVisible()
  await tab(page, '要件定義')
  await expect(page.locator('.object.external')).toHaveText(/通知サービス/)
  await expect(page.locator('.react-flow__edge-text').filter({ hasText: '通知' })).toHaveCount(1)
  await writeFile(join(p.path, 'architecture', 'database', 'TBL-001.yaml'), 'name: ユーザー\ncolumns: []\n')
  await page.locator('.statusbar').getByText('設計チェック').click()
  await expect(page.locator('dialog')).toContainText('外部キーの参照先')
})

test('編集中に別のクライアントが同じファイルを保存したら競合を表示', async ({ page, app }) => {
  const p = await app.api('example')
  await app.api('target', { projectId: p.id })
  await page.goto(app.url)
  await page.locator('.project-open').click()
  const md = page.getByLabel('機能一覧 Markdown')
  await md.fill('## 変更前の下書き')
  const client = await app.mcp()
  const { version } = await client.call('read_document', {
    kind: 'features',
    id: 'features',
    projectId: p.id,
  })
  await client.call('save_features', {
    projectId: p.id,
    version,
    id: 'features',
    data: { markdown: '## 最新の機能' },
  })
  await page.getByText('差分を確認').click()
  await expect(page.locator('.diff')).toContainText('変更前の下書き')
  await expect(page.locator('.diff')).toContainText('最新の機能')
  await page.getByRole('button', { name: '手元の編集を続ける' }).click()
  await expect(md).toHaveValue('## 変更前の下書き')
  await md.fill('## 最新の機能\n- 変更を統合')
  await save(page)
  await expect(md).toHaveValue('## 最新の機能\n- 変更を統合')
})

test('一覧から切り替え・再登録・機能名変更と MCP 操作対象の分離', async ({ page, app }) => {
  const p = await app.api('example')
  const q = await app.api('create', { name: '別のプロジェクト', path: join(app.home, 'other') })
  await app.api('target', { projectId: p.id })
  const client = await app.mcp()
  const features = (await client.call('project_context')).docs[0]
  await page.goto(app.url)
  await page.locator('.project-open').filter({ hasText: q.name }).click()
  const text = page.getByLabel('機能一覧 Markdown')
  await text.fill('## 別件の下書き')
  await page.getByRole('button', { name: 'プロジェクト一覧', exact: true }).click()
  await page.getByText('既存を開く', { exact: true }).click()
  await page.getByPlaceholder('~/Projects/book-notes').fill(p.path)
  await page.getByRole('button', { name: '開く', exact: true }).click()
  await expect(text).toHaveValue(/ユーザー認証/)
  await text.fill(
    (await text.inputValue()).replace('ユーザー認証', 'アカウント管理') + '\n## 読書の記録\n- 本を登録する',
  )
  await save(page)
  await expect(page.locator('.outline-group').first()).toContainText('FN-001')
  await expect(page.locator('.outline-link')).toHaveCount(2)
  expect((await client.call('project_context')).docs[0].data.items.map((x: { id: string }) => x.id)).toEqual([
    'FN-001',
    'FN-002',
  ])
  await page.getByRole('button', { name: 'プロジェクト一覧', exact: true }).click()
  await expect(page.locator('.project-row')).toHaveCount(2)
  await page.locator('.project-open').filter({ hasText: q.name }).click()
  await expect(text).toHaveValue('## 別件の下書き')
  expect((await client.call('project_context')).project.id).toBe(p.id)
  await page.getByRole('button', { name: 'プロジェクト一覧', exact: true }).click()
  await page.locator('.project-row').filter({ hasText: q.name }).getByText('MCP 操作対象にする').click()
  await expect(page.locator('.linked')).toHaveText(q.name)
  await client.call(
    'save_features',
    { projectId: p.id, id: 'features', version: features.version, data: { markdown: '## 古い更新' } },
    /対象が変わりました/,
  )
  expect((await client.call('project_context')).docs[0].data.markdown).toBe('')
})

test('指摘一覧から5つのタブの対象へ移動し、修正箇所を再表示できる', async ({ page, app }) => {
  const p = await app.api('example')
  await app.api('target', { projectId: p.id })
  const client = await app.mcp()
  await page.goto(app.url)
  await page.locator('.project-open').click()
  for (const [kind, id, target, label] of [
    ['features', 'features', 'FN-001', '機能一覧'],
    ['requirement', 'REQ-002', 'SPEC-004', '要求整理'],
    ['mockup', 'SCR-001', 'ログイン', '画面モック'],
    ['graph', 'REQ-001', 'API-001', '要件定義'],
    ['table', 'TBL-002', 'COL-002', 'テーブル設計'],
  ]) {
    const text = label + 'の指摘を確認する'
    await client.call('report_finding', { projectId: p.id, kind, id, target, text })
    await page.locator('.statusbar').getByText('設計チェック').click()
    await page
      .locator('article')
      .filter({ hasText: text })
      .getByText(label + 'へ')
      .click()
    await expect(page.getByRole('tabpanel', { name: label })).toBeVisible()
    await expect(page.locator('.checkbar')).toContainText(text)
    if (kind === 'features') await expect(page.getByLabel('機能一覧 Markdown')).toBeFocused()
    if (kind === 'requirement') await expect(page.locator('.usdm .focused')).toContainText(target)
    if (kind === 'mockup')
      await expect(page.frameLocator('iframe').locator('[data-mag-selected]')).toHaveText('ログイン')
    if (kind === 'graph') await expect(page.getByLabel('パス', { exact: true })).toHaveValue('/login')
    if (kind === 'table') await expect(page.getByLabel('参照テーブル')).toHaveValue('TBL-001')
  }
  await page.locator('.statusbar').getByText('設計チェック').click()
  await page.locator('article').filter({ hasText: 'テーブル設計の指摘' }).getByText('解決済みにする').click()
  await expect(page.locator('article')).toHaveCount(4)
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  await expect(page.locator('.checkbar')).toHaveCount(0)
  await tab(page, '画面モック')
  await page.getByText('箇所を選択', { exact: true }).click()
  const frame = page.frameLocator('iframe')
  await frame.getByText('ログイン', { exact: true }).click()
  await page.getByLabel('依頼内容').fill('色を調整する')
  await page.getByText('依頼を登録', { exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await tab(page, '要求整理')
  await page.locator('.statusbar').getByText('修正依頼').click()
  await page.locator('.ticket').getByText('画面モックへ').click()
  await expect(frame.locator('[data-mag-selected]')).toHaveText('ログイン')
})

test('USDM の行と関連設計の追加、ER図でカラムと多重度の直接編集、仕様へ逆引き', async ({ page, app }) => {
  const p = await app.api('example')
  await page.goto(app.url)
  await page.locator('.project-open').click()
  await tab(page, '要求整理')
  await page.getByRole('button', { name: '要求を追加', exact: true }).click()
  await page.getByLabel('要求名', { exact: true }).fill('本人確認したい')
  await page.getByText('下位要求を追加', { exact: true }).click()
  await page.getByLabel('下位要求名', { exact: true }).fill('確認先を登録する')
  await page.getByText('仕様を追加', { exact: true }).click()
  await page.getByLabel('仕様の内容').fill('利用者と送付先を関連付ける')
  await page.getByLabel('参照を追加').click()
  await page.locator('dialog').getByText('テーブル', { exact: true }).click()
  await page.getByRole('button', { name: '新しい ID を割り当て' }).click()
  await save(page)
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'TBL-003', exact: true }).click()
  await page.getByLabel('テーブル論理名').fill('送付先')
  await page.getByText('カラムを追加').click()
  await page.getByLabel('カラム論理名').fill('利用者番号')
  await page.getByLabel('論理型').fill('整数')
  await page.getByLabel('一意').check()
  await page.getByLabel('必須', { exact: true }).check()
  await page.getByLabel('参照テーブル').selectOption('TBL-001')
  await page.getByLabel('多重度').selectOption('1:1')
  await save(page)
  await page.reload()
  await tab(page, '要求整理')
  await page.locator('.doc-list').getByText('本人確認したい').click()
  await page.getByRole('button', { name: 'TBL-003', exact: true }).click()
  await expect(page.locator('.entity.selected')).toContainText('利用者番号')
  await expect(page.locator('.entity.selected')).toContainText('FK UK')
  await expect(page.locator('.react-flow__edge-text').filter({ hasText: '1:1' })).toHaveCount(1)
  await page.getByText('利用者と送付先を関連付ける', { exact: false }).click()
  await expect(page.locator('.usdm .focused')).toContainText('SPEC-005')
  const current = await app.api('snapshot', { projectId: p.id })
  expect(current.issues).toEqual([])
})

test('対応済み、未承認、指摘を残した出力と再修正、承認前の競合', async ({ page, app }) => {
  const p = await app.api('example')
  await app.api('target', { projectId: p.id })
  const client = await app.mcp()
  const projectId = p.id
  const task = await app.api('request', {
    projectId,
    kind: 'features',
    docId: 'features',
    text: '見出しを確認',
  })
  await client.call('set_request_status', { projectId, requestId: task.id, status: 'working' })
  const req = await client.call('read_document', { projectId, kind: 'requirement', id: 'REQ-001' })
  req.data.reason = '未承認の新しい理由'
  await client.call('propose_change', { projectId, ...req, text: '理由を変更' })
  await client.call('report_finding', {
    projectId,
    kind: 'requirement',
    id: 'REQ-001',
    target: 'SPEC-001',
    text: '例外を確認',
  })
  await client.call('set_request_status', { projectId, requestId: task.id, status: 'done' })
  await page.goto(app.url)
  await page.locator('.project-open').click()
  await page.getByText('資料出力', { exact: true }).click()
  const event = page.waitForEvent('download')
  await page.getByText('ZIP を出力').click()
  await event
  const index = await readFile(join(p.path, 'architecture/docs/README.md'), 'utf8')
  for (const label of ['確認待ち', '見出しを確認', '承認待ち', '理由を変更', '例外を確認'])
    expect(index).toContain(label)
  const docs = await readFile(join(p.path, 'architecture/docs/features/ユーザー認証.md'), 'utf8')
  expect(docs).not.toContain('未承認の新しい理由')
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  await page.locator('.statusbar').getByText('修正依頼').click()
  await page.getByText('再修正を依頼').click()
  await expect(page.locator('article .tag')).toHaveText('未対応')
  await page.getByText('取り下げ').click()
  await expect(page.locator('article')).toHaveCount(0)
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  await tab(page, '要求整理')
  await page.getByLabel('要求の理由', { exact: true }).fill('ブラウザからの訂正')
  await save(page)
  await page.locator('.statusbar').getByText('変更提案').click()
  await expect(page.locator('article')).toContainText('提案後に更新されました')
  await expect(page.getByRole('button', { name: '承認して反映' })).toBeDisabled()
  await page.getByText('却下', { exact: true }).click()
  await expect(page.locator('article')).toHaveCount(0)
  expect((await client.call('read_document', { projectId, kind: req.kind, id: req.id })).data.reason).toBe(
    'ブラウザからの訂正',
  )
})

test('モックの JavaScript から外部データを取得せず、ボタンの遷移はプレビュー内で処理', async ({
  page,
  app,
}) => {
  const p = await app.api('example')
  const doc = await app.api('read', { projectId: p.id, kind: 'mockup', docId: 'SCR-001' })
  const received: string[] = []
  await page.route('**/dummy-data*', (r) => {
    received.push(r.request().url())
    return r.fulfill({ body: 'dummy' })
  })
  doc.data.html = `<h1>プレビュー</h1>
 <img src="${app.url}/dummy-data/image">
 <button onclick="location.href = 'SCR-002.html';">本棚を開く</button>
 <output></output>
 <script>
   fetch("${app.url}/dummy-data/api").then(()=>document.querySelector("output").textContent="エラー").catch(()=>document.querySelector("output").textContent="通信なし")
 </script>`
  await app.api('save', { projectId: p.id, change: doc })
  await page.goto(app.url)
  await page.locator('.project-open').click()
  await tab(page, '画面モック')
  const frame = page.frameLocator('iframe')
  await expect(frame.locator('output')).toHaveText('通信なし')
  await frame.getByRole('button', { name: '本棚を開く' }).click()
  await expect(frame.getByText('わたしの本棚')).toBeVisible()
  expect(received).toEqual([])
})

test('MCP設定例には現在の実行ファイルとカスタム保存先が入る', async ({ page, app }) => {
  await page.goto(app.url)
  await page.getByRole('button', { name: 'MCP 接続設定' }).click()
  const config = page.locator('pre.config')
  const claude = JSON.parse(await config.innerText()).mcpServers['make-architecture-gpt']
  expect(claude.args).toEqual(['mcp'])
  expect(claude.command).toMatch(/\/make-architecture-gpt$/)
  expect(claude.env.MAG_HOME).toBe(app.home)
  await page.getByRole('button', { name: 'Codex Desktop' }).click()
  await expect(config).toContainText('env = { MAG_HOME = ' + JSON.stringify(app.home) + ' }')
  await expect(config).toContainText('command = ' + JSON.stringify(claude.command))
  const notices = await page.request.get(app.url + '/notices.txt')
  expect(notices.ok()).toBe(true)
  expect(await notices.text()).toContain('github.com/modelcontextprotocol/go-sdk')
})

test('仕様で確保した未作成の画面IDは他の新規画面に再利用しない', async ({ page, app }) => {
  const p = await app.api('example')
  const doc = await app.api('read', { projectId: p.id, kind: 'requirement', docId: 'REQ-001' })
  doc.data.sections[0].specs[0].screens.push('SCR-003')
  await app.api('save', { projectId: p.id, change: doc })
  await page.goto(app.url)
  await page.locator('.project-open').click()
  await tab(page, '画面モック')
  await page.getByRole('button', { name: '画面を追加' }).click()
  await page.getByRole('button', { name: '別の画面を新規作成' }).click()
  await expect(page.locator('.doc-list .current')).toContainText('SCR-004')
  await page.getByLabel('画面名').fill('別の画面')
  await save(page)
  await page.getByRole('button', { name: '画面を追加' }).click()
  await page.locator('dialog').getByRole('button', { name: 'SCR-003' }).click()
  await expect(page.locator('.doc-list .current')).toContainText('SCR-003')
  await page.getByLabel('画面名').fill('候補から作成')
  await save(page)
  await tab(page, '要求整理')
  await page.getByRole('button', { name: 'SCR-003', exact: true }).click()
  await expect(page.getByLabel('画面名')).toHaveValue('候補から作成')
})

test('図上の要素をドラッグして保存し、要素ごとの依頼と接続の変更・削除を確認', async ({ page, app }) => {
  const p = await app.api('example')
  await page.goto(app.url)
  await page.locator('.project-open').click()
  await tab(page, '要件定義')
  const user = page.locator('.object.actor')
  await user.hover()
  const box = await user.boundingBox()
  if (!box) throw new Error('利用者が表示されていません')
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 85, y + 15, { steps: 12 })
  await page.mouse.up()
  await save(page)
  const graph = async () => (await app.api('read', { projectId: p.id, kind: 'graph', docId: 'REQ-001' })).data
  const position = (await graph()).nodes.find((n: { id: string }) => n.id === 'ACT-001').position
  expect(Number.isFinite(position.x)).toBeTruthy()
  await page.reload()
  await tab(page, '要件定義')
  await page.locator('.object.api').click()
  await page.locator('.tools').getByRole('button', { name: '修正依頼', exact: true }).click()
  await expect(page.locator('.request-target')).toContainText('API-001')
  await page.getByText('キャンセル', { exact: true }).click()
  await page.getByRole('button', { name: '接続', exact: true }).click()
  await page.getByLabel('接続元').selectOption('CTL-001')
  await page.getByLabel('接続先').selectOption('SCR-001')
  await page.getByLabel('ラベル').fill('失敗')
  await save(page)
  const updated = await graph()
  expect(updated.nodes.find((n: { id: string }) => n.id === 'ACT-001').position).toEqual(position)
  expect(updated.edges.at(-1)).toEqual({ from: 'CTL-001', to: 'SCR-001', label: '失敗' })
  await page.getByText('接続を削除', { exact: true }).click()
  await save(page)
  expect((await graph()).edges).toHaveLength(updated.edges.length - 1)
})

test('自分の保存通知が先に届いても競合を表示せず、保存中の追記を保持する', async ({ app, page }) => {
  const p = await app.api('example')
  await page.goto(app.url)
  await page.locator('.project-open').click()
  const md = page.getByLabel('機能一覧 Markdown')
  await md.fill('## 先に保存する変更')
  let resume!: () => void
  const gate = new Promise<void>((resolve) => (resume = resolve))
  let delayed = false
  await page.route('**/api', async (route) => {
    if (delayed || route.request().postDataJSON().op !== 'save') return route.continue()
    delayed = true
    const response = await route.fetch()
    await gate
    await route.fulfill({ response })
  })
  const event = page.waitForResponse(async (r) => {
    if (!r.url().endsWith('/api') || r.request().postDataJSON().op !== 'snapshot') return false
    const state = await r.json()
    return state.docs[0].data.markdown === '## 先に保存する変更'
  })
  try {
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await event
    await md.fill('## 先に保存する変更\n- 保存中に追記')
    await expect(page.locator('.alertbar')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  } finally {
    resume()
  }
  await expect(page.getByRole('button', { name: '保存', exact: true })).toBeEnabled()
  await expect(md).toHaveValue(/保存中に追記/)
  await save(page)
  const saved = await app.api('read', { projectId: p.id, kind: 'features', docId: 'features' })
  expect(saved.data.markdown).toBe('## 先に保存する変更\n- 保存中に追記')
})

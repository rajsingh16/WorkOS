import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

// Real HTTP, cookie rotation and PostgreSQL. Restrict cleanup to this run's generated identity.
test('WorkOS browser against the isolated API', async (t) => {
  process.env.NODE_ENV = 'test'
  const { env } = await import('../../api/src/config/env.ts')
  assert.equal(new URL(env.DATABASE_URL).pathname, '/workos_test')
  assert.equal(env.NODE_ENV, 'test')
  const { default: app } = await import('../../api/src/app.ts')
  const { db } = await import('../../api/src/prisma/db.ts')
  const guestEmail = 'day7b-guest-' + randomUUID() + '@example.test'
  const email = 'day7b-' + randomUUID() + '@example.test',
    password = randomUUID()
  const api = app.listen(0, '127.0.0.1')
  await once(api, 'listening')
  const address = api.address()
  assert.ok(address && typeof address !== 'string')
  const root = fileURLToPath(new URL('../', import.meta.url))
  const vite = await createServer({
    root,
    configFile: false,
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      proxy: { '/api': 'http://127.0.0.1:' + address.port },
    },
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api/v1') },
  })
  t.after(async () => {
    await vite.close()
    api.close()
    try {
      for (const address of [email, guestEmail]) {
        const u = await db.orm.public.User.where({ email: address }).first()
        if (u) {
          const org = await db.orm.public.Organization.where({
            ownerId: u.id,
            name: 'Day 7B Test Studio',
          }).first()
          if (org) await db.orm.public.Organization.where({ id: org.id, ownerId: u.id }).deleteFirst()
          await db.orm.public.User.where({ id: u.id, email: address }).deleteFirst()
        }
      }
    } finally {
      await db.close()
    }
  })
  await vite.listen()
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
  page.setDefaultTimeout(6000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.name))
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (s: string) =>
    ['Workflow status', 'Priority', 'Status', 'Assignee', 'Destination'].includes(s)
      ? page.getByRole('combobox', { name: s, exact: true })
      : page.getByLabel(s, { exact: true })
  const click = async (s: string) => btn(s).click()
  const shot = async (name: string) => {
    if (process.env.WORKOS_SHOTS)
      await page.screenshot({ path: process.env.WORKOS_SHOTS + '/' + name + '.png' })
  }
  const layout = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.goto(vite.resolvedUrls!.local[0])
  try {
    await btn('Sign in').waitFor()
    await shot('login')
    await click('Create account')
    await field('Full name').fill('Rowan Lee')
    await field('Organization name').fill('Day 7B Test Studio')
    await field('Email address').fill(email)
    await field('Password').fill(password)
    await click('Create account')
    await click('New workspace')
    await field('Name').fill('Product design')
    await click('Create workspace')
    await click('New project')
    await field('Name').fill('Website launch')
    await click('Create project')
    await btn('Initialize board').waitFor()
    assert.match(page.url(), /\/projects\/.+/)
    await click('Initialize board')
    await click('Rename board')
    await field('Board name').fill('Launch board')
    await click('Save name')
    await page.getByText('Launch board', { exact: true }).waitFor()
    await click('Add column')
    await field('Column name').fill('Ready')
    await field('Workflow status').selectOption('todo')
    await field('Work in progress limit').fill('1')
    await field('Color').fill('#a756d2')
    await click('Create column')
    await click('Ready settings')
    await click('Move left')
    await page.locator('dialog').waitFor({ state: 'hidden' })
    async function create(title: string, column: string, priority: string) {
      await click('Add task to ' + column)
      await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
      await field('Priority').selectOption(priority)
      await field('Assignee').selectOption({ index: 1 })
      await field('Due date').fill('2026-02-12T15:00')
      await click('Create task')
      await page.getByText(title, { exact: true }).waitFor()
    }
    await create('Revise onboarding copy', 'To Do', 'medium')
    await create('Review navigation states', 'In Progress', 'high')
    await create('Prepare launch checklist', 'Ready', 'low')
    await create('Check mobile breakpoints', 'Ready', 'urgent')
    await create('Approve final illustrations', 'Done', 'medium')
    await page.getByText('Above WIP limit').waitFor()
    await page.reload()
    await page.getByText('Revise onboarding copy').waitFor()
    await layout()
    await shot('board')
    await click('Add column')
    await field('Column name').fill('Spare')
    await click('Create column')
    await click('Spare settings')
    await field('Column name').fill('Holding')
    await click('Save changes')
    await click('Holding settings')
    await click('Archive column')
    await click('View archive')
    await click('Restore')
    await page.getByText('No archived columns.').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.lanes').evaluate((el) => (el.scrollLeft = 0))
    const lane = (name: string) => page.getByRole('region', { name, exact: true })
    const title = 'Revise onboarding copy'
    const grip = btn('Move ' + title)
    const drag = async () => {
      const from = await grip.boundingBox(),
        to = await lane('In Progress').boundingBox()
      assert.ok(from && to)
      await page.mouse.move(from.x + 12, from.y + 12)
      await page.mouse.down()
      await page.mouse.move(to.x + 50, to.y + 250, { steps: 18 })
      await page.mouse.up()
    }
    // Hold the reply until the optimistic card is visible, then force stale state.
    let reject!: () => void
    const gate = new Promise<void>((resolve) => {
      reject = resolve
    })
    await page.route(
      '**/tasks/*/move',
      async (route) => {
        await gate
        await route.fulfill({ status: 409, json: { success: false, message: 'Task changed.' } })
      },
      { times: 1 },
    )
    await drag()
    try {
      await lane('In Progress').getByText(title).waitFor()
    } finally {
      reject()
    }
    await page.getByRole('alert').filter({ hasText: 'workflow changed' }).waitFor()
    await lane('To Do').getByText(title).waitFor()
    assert.equal(await page.getByText(title).count(), 1)
    await drag()
    await lane('In Progress').getByText(title).waitFor()
    await grip.focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Enter')
    await lane('To Do').getByText(title).waitFor()
    await btn('Move ' + title).focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await lane('In Progress').getByText(title).waitFor()
    await page.getByText(title).click()
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Revise website copy')
    await field('Priority').selectOption('urgent')
    await field('Assignee').selectOption({ index: 0 })
    await field('Status').selectOption('in_review')
    await click('Save changes')
    await lane('In Review').getByText('Revise website copy').waitFor()
    await field('Search tasks or ID').fill('Revise')
    assert.equal(await page.locator('.grip').count(), 0)
    await click('Clear')
    await page.setViewportSize({ width: 390, height: 844 })
    await layout()
    await shot('mobile')
    await page.getByText('Revise website copy').click()
    await layout()
    await shot('drawer')
    await click('Move task')
    await field('Destination').selectOption({ label: 'To Do' })
    await page.locator('dialog').getByRole('button', { name: 'Move task' }).click()
    await lane('To Do').getByText('Revise website copy').waitFor()
    await page.getByText('Revise website copy').click()
    await click('Archive task')
    await click('View archive')
    await click('Restore')
    await page.getByText('No archived tasks.').waitFor()
    await page.keyboard.press('Escape')
    await click('Account')
    await click('Sign out')
    await btn('Sign in').waitFor()
    await field('Email address').fill(email)
    await field('Password').fill(password)
    await click('Sign in')
    await page.getByText('Launch board').waitFor()
    await page.setViewportSize({ width: 1024, height: 768 })
    await layout()
    await click('Dark theme')
    await shot('tablet')
    // Provision the second identity only under the random fixture organization.
    const prefix = 'http://127.0.0.1:' + address.port + '/api/v1'
    async function fixtureCall(path: string, data: unknown, token?: string, method = 'POST') {
      const response = await fetch(prefix + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(data),
      })
      assert.ok(response.ok, 'Fixture setup ' + path + ' returned ' + response.status)
      return (await response.json()).data
    }
    const owner = await fixtureCall('/auth/login', { email, password })
    const guest = await fixtureCall('/auth/register', {
      email: guestEmail,
      password,
      name: 'Casey Test',
      organizationName: 'Day 7B Test Studio',
    })
    const projectPath = new URL(page.url()).pathname.replace(/\/board$/, '')
    const orgPath = projectPath.split('/workspaces/')[0]
    const org = await db.orm.public.Organization.where({ ownerId: owner.user.id }).first()
    assert.ok(org && orgPath === '/organizations/' + org.id)
    const userId = guest.user.id
    await db.orm.public.Membership.create({ organizationId: org.id, userId, role: 'member' })
    await fixtureCall(projectPath.split('/projects/')[0] + '/members', { userId }, owner.accessToken)
    await fixtureCall(
      projectPath + '/tasks',
      { title: 'Member card', assigneeId: userId },
      owner.accessToken,
    )
    await click('Account')
    await click('Sign out')
    await field('Email address').fill(guestEmail)
    await field('Password').fill(password)
    await click('Sign in')
    await field('Organization').selectOption(org.id)
    await page.getByText('Member card').waitFor()
    await btn('Move Member card').waitFor()
    assert.equal(await page.locator('.grip').count(), 1)
    assert.equal(await btn('Add column').count(), 0)
    await page.getByText('Member card').click()
    await click('Move task')
    assert.equal(await page.locator('dialog option').filter({ hasText: 'To Do' }).count(), 0)
    await field('Destination').selectOption({ label: 'Ready' })
    await page.locator('dialog').getByRole('button', { name: 'Move task' }).click()
    await lane('Ready').getByText('Member card').waitFor()
    await btn('Move Member card').waitFor()
    for (const role of ['manager', 'admin']) {
      await fixtureCall(orgPath + '/members/' + userId + '/role', { role }, owner.accessToken, 'PATCH')
      await page.reload()
      await btn('Add column').waitFor()
      assert.equal(await page.locator('.grip').count(), 6)
    }
    await fixtureCall(projectPath + '/archive', {}, owner.accessToken)
    await click('Refresh board')
    await page.getByText(/Read only/).waitFor()
    assert.equal(await page.locator('.grip').count(), 0)
    assert.equal(await btn('Add column').count(), 0)
    await page.route('**/api/v1/auth/refresh', (r) =>
      r.fulfill({ status: 401, json: { success: false } }),
    )
    await page.route('**/board', (r) => r.fulfill({ status: 401, json: { success: false } }))
    await click('Refresh board')
    await btn('Sign in').waitFor()
    assert.equal(await page.locator('.card').count(), 0)
    assert.deepEqual(errors, [])
  } catch (e) {
    await shot('failed')
    console.log('UI errors:', errors, await page.getByRole('alert').allTextContents())
    throw e
  }
})

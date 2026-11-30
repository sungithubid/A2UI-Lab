import { test, expect } from '../../web/e2e-fixtures'

test('new runs use A2UI 1.0 in both directions and preserve the saved UI on reload', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByText('A2UI 1.0', { exact: true })).toBeVisible()
  await page.getByLabel('Scenario', { exact: true }).selectOption('server-health')
  await page.getByRole('button', { name: 'New run', exact: true }).click()
  const requestPromise = page.waitForRequest(
    (r) => r.method() === 'POST' && /\/api\/runs\/[^/]+\/a2ui$/.test(r.url()),
  )
  await page.getByRole('button', { name: 'View errors', exact: true }).click()
  const request = await requestPromise
  expect(request.headers()['content-type']).toBe('application/a2ui+json')
  expect(request.postDataJSON()).toEqual({
    version: '1.0',
    action: {
      name: 'view_errors',
      surfaceId: 'main',
      sourceComponentId: 'view-errors',
      timestamp: expect.any(String),
      context: {},
    },
  })
  await expect(page.locator('.agent-bubble')).toContainText('Recent errors:')
  const id = await page.getByLabel('Run history').inputValue()
  const events = await (await page.request.get(`/api/runs/${id}/events`)).json()
  expect(
    events.items
      .filter((e: { kind: string }) => e.kind === 'a2ui.message')
      .every((e: { payload: { version: string } }) => e.payload.version === '1.0'),
  ).toBe(true)
  expect(events.items.filter((e: { kind: string }) => e.kind === 'a2ui.action')).toHaveLength(1)
  expect(events.items.some((e: { kind: string }) => e.kind === 'validation.error')).toBe(false)
  await page.reload()
  await page.getByLabel('Run history').selectOption(id)
  await expect(page.locator('.agent-bubble')).toContainText('Recent errors:')
  expect(await (await page.request.get(`/api/runs/${id}/events`)).json()).toEqual(events)
})

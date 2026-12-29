/**
 * SPDX-FileCopyrightText: 2024 Ferdinand Thiessen <opensource@fthiessen.de>
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect } from '@playwright/test'
import { test } from '../support/fixtures/random-user'
import { createWhiteboard, drawRectangle, getCanvasForInteraction, openFilesApp, waitForCanvas } from '../support/utils'

test.beforeEach(async ({ page }) => {
	await openFilesApp(page)
})

test('test whiteboard server is reachable', async ({ page }) => {
	await page.goto('http://localhost:3002')
	await expect(page.locator('body')).toContainText('Nextcloud Whiteboard Collaboration Server')
})

test('open a whiteboard', async ({ page }) => {
	const boardName = `Viewer ${Date.now()}`
	await createWhiteboard(page, { name: boardName })

	await page.getByTitle('Text — T or').locator('div').click()
	const canvas = await getCanvasForInteraction(page)
	await canvas.click({
		position: {
			x: 534,
			y: 249,
		},
	})
	await page.locator('textarea').fill('Test')
	await canvas.click({
		position: {
			x: 683,
			y: 214,
		},
	})
	await page.getByTestId('main-menu-trigger').click()
	await expect(page.getByText('Canvas backgroundExport image')).toBeVisible()
	await page.getByTestId('main-menu-trigger').click()

	await page.getByTestId('dropdown-menu-button').click()

	// Assert that we hide the embeddable toolbar button
	await expect(page.locator('[data-testid="toolbar-embeddable"]').filter({ hasText: 'Web Embed' })).toBeHidden()
})

test('a board opened outside Files is saved to the server', async ({ page, user }) => {
	test.setTimeout(60000)
	const folderUrl = `/remote.php/dav/files/${user.userId}`
	const boardUrl = `${folderUrl}/Outside.whiteboard`
	// Up to Nextcloud 35 the personal settings load the viewer to show this PDF,
	// from Nextcloud 36 on every page has it.
	for (const url of [`${folderUrl}/Reasons to use Nextcloud.pdf`, boardUrl]) {
		const stored = await page.evaluate(async (url) => {
			const headers = { requesttoken: (window as any).OC.requestToken }
			return (await fetch(url, { method: 'PUT', headers })).ok
		}, url)
		expect(stored).toBe(true)
	}

	await page.goto('settings/user')
	await page.waitForFunction(() => Boolean((window as any).OCA?.Viewer?.open))
	await page.evaluate(() => (window as any).OCA.Viewer.open({ path: '/Outside.whiteboard' }))
	await waitForCanvas(page)
	await drawRectangle(page, { x: 300, y: 450 })

	await expect.poll(async () => page.evaluate(async (url) => {
		return (await fetch(url, { cache: 'no-store' })).text()
	}, boardUrl), { timeout: 30000 }).toMatch(/"type":\s*"rectangle"/)
})

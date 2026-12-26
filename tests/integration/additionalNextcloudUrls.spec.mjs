/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('NEXTCLOUD_ADDITIONAL_URLS', () => {
	const loadConfig = async () => (await import('../../websocket_server/Utilities/ConfigUtility.js')).default
	const saved = {}

	beforeEach(() => {
		vi.resetModules()
		for (const key of ['NEXTCLOUD_URL', 'NEXTCLOUD_ADDITIONAL_URLS']) {
			saved[key] = process.env[key]
		}
		process.env.NEXTCLOUD_URL = 'https://cloud.example/nextcloud'
		delete process.env.NEXTCLOUD_ADDITIONAL_URLS
	})

	afterEach(() => {
		for (const [key, value] of Object.entries(saved)) {
			if (value === undefined) {
				delete process.env[key]
			} else {
				process.env[key] = value
			}
		}
		vi.restoreAllMocks()
	})

	it('allows only NEXTCLOUD_URL when it is not set', async () => {
		const Config = await loadConfig()

		expect(Config.NEXTCLOUD_ADDITIONAL_URLS).toEqual([])
		expect(Config.CORS_ORIGINS).toEqual(['https://cloud.example/nextcloud', 'https://cloud.example'])
	})

	it('adds the URL and origin of each entry without duplicates', async () => {
		process.env.NEXTCLOUD_ADDITIONAL_URLS = ' https://cloud.internal/ , https://cloud.example/nextcloud,http://10.0.0.5:8080 '
		const Config = await loadConfig()

		expect(Config.CORS_ORIGINS).toEqual([
			'https://cloud.example/nextcloud',
			'https://cloud.example',
			'https://cloud.internal',
			'http://10.0.0.5:8080',
		])
	})

	it('skips entries that are not http or https URLs instead of throwing', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		process.env.NEXTCLOUD_ADDITIONAL_URLS = 'cloud.internal,ftp://cloud.internal,https://cloud.internal'
		const Config = await loadConfig()

		expect(Config.NEXTCLOUD_ADDITIONAL_URLS).toEqual(['https://cloud.internal'])
		expect(() => Config.CORS_ORIGINS).not.toThrow()
		expect(Config.CORS_ORIGINS).toEqual(['https://cloud.example/nextcloud', 'https://cloud.example', 'https://cloud.internal'])

		// Warned once per entry, not on every request
		Config.CORS_ORIGINS
		expect(warn).toHaveBeenCalledTimes(2)
	})
})

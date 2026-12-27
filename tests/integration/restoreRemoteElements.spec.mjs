/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, it, vi } from 'vitest'

// Like Excalidraw 0.18.0, marks an empty text as deleted in a newer version
vi.mock('@nextcloud/excalidraw', () => ({
	restoreElements: (elements) => elements.map((element) => element.type === 'text' && !element.text && !element.isDeleted
		? { ...element, isDeleted: true, version: element.version + 1 }
		: { ...element }),
}))

const { restoreRemoteElements } = await import('../../src/utils/restoreRemoteElements.ts')

describe('restoring the elements of another client', () => {
	it('leaves out a text that is still empty instead of deleting it', () => {
		const rectangle = { id: 'rectangle', type: 'rectangle', version: 2, isDeleted: false }

		expect(restoreRemoteElements([{ id: 'text', type: 'text', text: '', version: 3, isDeleted: false }, rectangle])).toEqual([rectangle])
	})

	it('takes the text once it has content', () => {
		const text = { id: 'text', type: 'text', text: 'A', version: 4, isDeleted: false }

		expect(restoreRemoteElements([text])).toEqual([text])
	})

	it('takes the deletion of a text its author left empty', () => {
		const text = { id: 'text', type: 'text', text: '', version: 4, isDeleted: true }

		expect(restoreRemoteElements([text])).toEqual([text])
	})
})

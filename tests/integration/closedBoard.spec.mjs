/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 * @vitest-environment jsdom
 */

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBoardDataManager } from '../../src/hooks/useBoardDataManager.ts'
import { useCollaboration } from '../../src/hooks/useCollaboration.ts'
import { useReadOnlyState } from '../../src/hooks/useReadOnlyState.ts'
import { useCollaborationStore } from '../../src/stores/useCollaborationStore.ts'
import { useJWTStore } from '../../src/stores/useJwtStore.ts'
import { useWhiteboardConfigStore } from '../../src/stores/useWhiteboardConfigStore.ts'

vi.mock('@nextcloud/router', () => ({ generateUrl: (path) => path }))
vi.mock('../../src/database/db.ts', () => ({ db: { get: async () => undefined, put: async () => {} } }))
const io = vi.hoisted(() => vi.fn(() => ({ on: vi.fn(), off: vi.fn(), emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), removeAllListeners: vi.fn() })))
vi.mock('socket.io-client', () => ({ io }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('a board closed while it loads', () => {
	const roots = []

	function open(hook, config) {
		useWhiteboardConfigStore.setState({ fileId: 1, isVersionPreview: false, versionSource: null, isReadOnly: false, collabBackendUrl: 'http://localhost:3002', ...config })
		const Board = () => {
			hook()
			return null
		}
		const root = createRoot(document.createElement('div'))
		roots.push(root)
		return act(async () => root.render(createElement(Board)))
	}

	const close = () => act(async () => roots.pop().unmount())

	const shown = () => {
		const callback = vi.fn()
		useWhiteboardConfigStore.getState().initialDataPromise.then(callback)
		return callback
	}

	beforeEach(() => {
		vi.useFakeTimers()
		useCollaborationStore.getState().resetStore()
	})

	afterEach(async () => {
		while (roots.length) {
			await close()
		}
		vi.useRealTimers()
		vi.unstubAllGlobals()
	})

	it.each([
		['its drawing', {}, { json: async () => ({ data: { elements: [{ id: 'of board 1', version: 1 }] } }) }],
		['an old version of it', { isVersionPreview: true, versionSource: '/version' }, { text: async () => '{"elements":[{"id":"of board 1"}]}' }],
	])('does not show %s on the board opened next', async (_case, config, response) => {
		let answer
		vi.stubGlobal('fetch', () => new Promise((resolve) => {
			answer = () => resolve({ ok: true, ...response })
		}))
		useJWTStore.setState({ getJWT: async () => 'token' })

		await open(useBoardDataManager, config)
		const answerBoard1 = answer
		await close()
		await open(useBoardDataManager, { fileId: 2 })
		const board2 = shown()
		await act(async () => answerBoard1())
		await act(async () => vi.advanceTimersByTime(100))

		expect(board2).not.toHaveBeenCalled()
	})

	it('does not connect to the collaboration server', async () => {
		let answer
		useJWTStore.setState({ getJWT: () => new Promise((resolve) => {
			answer = resolve
		}) })

		await open(useCollaboration)
		const answerBoard1 = answer
		await close()
		await act(async () => answerBoard1('token'))

		expect(io).not.toHaveBeenCalled()
		expect(useCollaborationStore.getState().status).toBe('offline')
	})

	it('does not change the permissions of the board opened next', async () => {
		const answers = []
		useJWTStore.setState({
			getJWT: () => new Promise((resolve) => answers.push(resolve)),
			parseJwt: () => ({ isFileReadOnly: true }),
		})

		await open(useReadOnlyState)
		await close()
		const ofBoard1 = answers.splice(0)
		await open(useReadOnlyState, { fileId: 2 })
		await act(async () => ofBoard1.forEach((resolve) => resolve('token')))

		expect(useWhiteboardConfigStore.getState().isReadOnly).toBe(false)
	})
})

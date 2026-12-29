/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The parts of a page that React needs to run a component that renders nothing
const { io, container } = vi.hoisted(() => {
	const node = { nodeType: 9, oninput: null, addEventListener: () => {}, createElement: () => ({ style: {} }) }
	globalThis.window = globalThis
	globalThis.document = node
	globalThis.HTMLIFrameElement = class {}
	globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
	const socket = () => ({ on: vi.fn(), off: vi.fn(), emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), removeAllListeners: vi.fn() })
	return { io: vi.fn(socket), container: () => ({ ...node, nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: node }) }
})

vi.mock('@nextcloud/axios', () => ({ default: {} }))
vi.mock('@nextcloud/excalidraw', () => ({}))
vi.mock('@nextcloud/initial-state', () => ({ loadState: (_app, _key, fallback) => fallback }))
vi.mock('@nextcloud/router', () => ({ generateUrl: (path) => path }))
vi.mock('../../src/database/db.ts', () => ({ db: { get: async () => undefined, put: async () => {} } }))
vi.mock('socket.io-client', () => ({ io }))

const { createRoot } = await import('react-dom/client')
const { useBoardDataManager } = await import('../../src/hooks/useBoardDataManager.ts')
const { useCollaboration } = await import('../../src/hooks/useCollaboration.ts')
const { useReadOnlyState } = await import('../../src/hooks/useReadOnlyState.ts')
const { useCollaborationStore } = await import('../../src/stores/useCollaborationStore.ts')
const { useJWTStore } = await import('../../src/stores/useJwtStore.ts')
const { useWhiteboardConfigStore } = await import('../../src/stores/useWhiteboardConfigStore.ts')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('a board closed while it loads', () => {
	const roots = []

	function open(hook, config) {
		useWhiteboardConfigStore.setState({ fileId: 1, isVersionPreview: false, versionSource: null, isReadOnly: false, collabBackendUrl: 'http://localhost:3002', ...config })
		const Board = () => {
			hook()
			return null
		}
		const root = createRoot(container())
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

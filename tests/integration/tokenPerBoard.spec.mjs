/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => {
	globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
	globalThis.window = globalThis
	return vi.fn()
})
vi.mock('@nextcloud/axios', () => ({ default: { get } }))
vi.mock('@nextcloud/router', () => ({ generateUrl: (path) => path }))

const { useJWTStore } = await import('../../src/stores/useJwtStore.ts')
const { useWhiteboardConfigStore } = await import('../../src/stores/useWhiteboardConfigStore.ts')
const { useCollaborationStore } = await import('../../src/stores/useCollaborationStore.ts')

function createToken(fileId, isFileReadOnly = false) {
	const now = Math.floor(Date.now() / 1000)
	const payload = { userid: 'alice', fileId, isFileReadOnly, user: { id: 'alice', name: 'Alice' }, iat: now, exp: now + 900 }
	return ['header', btoa(JSON.stringify(payload)), 'signature'].join('.')
}

function openBoard(fileId) {
	useWhiteboardConfigStore.setState({ fileId, publicSharingToken: null })
}

describe('token of the open board', () => {
	beforeEach(() => {
		for (const method of ['log', 'warn', 'error']) {
			vi.spyOn(console, method).mockImplementation(() => {})
		}
		vi.useFakeTimers()
	})

	afterEach(() => {
		useJWTStore.getState().clearTokens()
		useCollaborationStore.getState().clearAuthError()
		get.mockReset()
		vi.useRealTimers()
		vi.restoreAllMocks()
	})

	it('requests an own token for a board opened while the token of another board loads', async () => {
		const answers = {}
		get.mockImplementation((url) => new Promise((resolve) => {
			answers[url] = resolve
		}))

		openBoard(1)
		const first = useJWTStore.getState().getJWT()
		openBoard(2)
		const second = useJWTStore.getState().getJWT()
		const secondAgain = useJWTStore.getState().getJWT()
		answers['apps/whiteboard/1/token']({ data: { token: createToken(1) } })
		answers['apps/whiteboard/2/token']({ data: { token: createToken(2) } })

		const { parseJwt } = useJWTStore.getState()
		expect(await first).toBeNull()
		expect(parseJwt(await second).fileId).toBe(2)
		expect(await secondAgain).toBe(await second)
		expect(get).toHaveBeenCalledTimes(2)
	})

	it('keeps no token and no refresh timer for a board closed while its token loads', async () => {
		let answer
		get.mockReturnValue(new Promise((resolve) => {
			answer = resolve
		}))

		openBoard(1)
		const token = useJWTStore.getState().getJWT()
		openBoard(2)
		answer({ data: { token: createToken(1) } })

		expect(await token).toBeNull()
		expect(useJWTStore.getState().tokens).toEqual({})
		expect(vi.getTimerCount()).toBe(0)
	})

	it('stops refreshing a board that is closed while its token is refreshed', async () => {
		get.mockResolvedValueOnce({ data: { token: createToken(1) } })
		openBoard(1)
		await useJWTStore.getState().getJWT()

		let answer
		get.mockReturnValue(new Promise((resolve) => {
			answer = resolve
		}))
		await vi.runOnlyPendingTimersAsync()
		expect(get).toHaveBeenCalledTimes(2)
		openBoard(2)
		answer({ data: { token: createToken(1) } })
		await vi.runAllTimersAsync()

		expect(get).toHaveBeenCalledTimes(2)
		expect(vi.getTimerCount()).toBe(0)
	})

	it.each([
		['a token to edit', true, (board) => board.resolve({ data: { token: createToken(1, false) } })],
		['a view-only token', false, (board) => board.resolve({ data: { token: createToken(1, true) } })],
		['a refusal', false, (board) => board.reject(Object.assign(new Error('Request failed'), { response: { status: 401 } }))],
	])('keeps the permissions of the open board when a closed board gets %s late', async (_case, isFileReadOnly, answer) => {
		const closed = {}
		get.mockImplementation((url) => url === 'apps/whiteboard/1/token'
			? new Promise((resolve, reject) => Object.assign(closed, { resolve, reject }))
			: Promise.resolve({ data: { token: createToken(2, isFileReadOnly) } }))

		openBoard(1)
		const first = useJWTStore.getState().getJWT()
		openBoard(2)
		await useJWTStore.getState().getJWT()
		answer(closed)
		await first

		expect(useWhiteboardConfigStore.getState().isReadOnly).toBe(isFileReadOnly)
		expect(useCollaborationStore.getState().authError.consecutiveFailures).toBe(0)
	})
})

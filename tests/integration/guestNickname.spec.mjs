/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const axiosGet = vi.hoisted(() => vi.fn())
const guest = vi.hoisted(() => ({ nickname: null }))
const setGuestNickname = vi.hoisted(() => vi.fn())

vi.mock('@nextcloud/axios', () => ({ default: { get: axiosGet } }))
vi.mock('@nextcloud/router', () => ({ generateUrl: (url) => url }))
vi.mock('@nextcloud/auth', () => ({
	getCurrentUser: () => null,
	getGuestNickname: () => guest.nickname,
	setGuestNickname,
}))

const { useJWTStore } = await import('../../src/stores/useJwtStore.ts')
const { useCollaborationStore } = await import('../../src/stores/useCollaborationStore.ts')
const { useWhiteboardConfigStore } = await import('../../src/stores/useWhiteboardConfigStore.ts')
const { PLAIN_TEXT, isPublicLinkUser, takeGuestNicknameFromOtherTab, userDisplayName } = await import('../../src/utils/guestName.ts')
const { t } = await import('@nextcloud/l10n')

const GUEST_ID = 'shared_AbC12dEf34_0123456789abcdef'

function token() {
	const now = Math.floor(Date.now() / 1000)
	const encode = (part) => btoa(JSON.stringify(part)).replace(/=+$/, '')
	const payload = { userid: GUEST_ID, fileId: 1, isFileReadOnly: false, user: { id: GUEST_ID, name: 'Jane' }, iat: now, exp: now + 15 * 60 }
	return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`
}

describe('token request of a board', () => {
	beforeEach(() => {
		guest.nickname = null
		axiosGet.mockReset()
		axiosGet.mockImplementation(async () => ({ data: { token: token() } }))
		useWhiteboardConfigStore.setState({ fileId: 1, publicSharingToken: 'AbC12dEf34', isReadOnly: false })
		useCollaborationStore.getState().clearAuthError()
		useJWTStore.getState().clearTokens()
	})

	afterEach(() => {
		useJWTStore.getState().clearTokens()
	})

	it('sends the nickname of a guest in a header, not in the URL', async () => {
		guest.nickname = 'Иван Петров & Co'

		await useJWTStore.getState().getJWT()

		const [url, config] = axiosGet.mock.calls[0]
		expect(url).toBe('apps/whiteboard/1/token?publicSharingToken=AbC12dEf34')
		expect(config.headers).toEqual({ 'X-NC-Nickname': encodeURIComponent('Иван Петров & Co') })
	})

	it('sends no nickname header without a nickname', async () => {
		await useJWTStore.getState().getJWT()

		expect(axiosGet.mock.calls[0][1].headers).toEqual({})
	})

	it('sends no nickname header without a public link', async () => {
		guest.nickname = 'Jane'
		useWhiteboardConfigStore.setState({ publicSharingToken: null })

		await useJWTStore.getState().getJWT()

		expect(axiosGet.mock.calls[0][0]).toBe('apps/whiteboard/1/token')
		expect(axiosGet.mock.calls[0][1].headers).toEqual({})
	})

	it('reuses the token while the nickname stays the same', async () => {
		guest.nickname = 'Jane'
		await useJWTStore.getState().getJWT()
		await useJWTStore.getState().getJWT()

		expect(axiosGet).toHaveBeenCalledTimes(1)
	})

	it('asks for a new token on a new page of a public link, the visitor may have logged in since', async () => {
		guest.nickname = 'Jane'
		await useJWTStore.getState().getJWT()

		// A new page has the stored tokens, but has not asked for one itself
		useJWTStore.setState({ pageTokens: {} })
		await useJWTStore.getState().getJWT()

		expect(axiosGet).toHaveBeenCalledTimes(2)
	})

	it('reuses a stored token on a new page without a public link', async () => {
		useWhiteboardConfigStore.setState({ publicSharingToken: null })
		await useJWTStore.getState().getJWT()

		useJWTStore.setState({ pageTokens: {} })
		await useJWTStore.getState().getJWT()

		expect(axiosGet).toHaveBeenCalledTimes(1)
	})

	it('does not keep which tokens this page asked for', () => {
		const persisted = useJWTStore.persist.getOptions().partialize(useJWTStore.getState())
		expect(persisted).not.toHaveProperty('pageTokens')
	})

	it('asks for a new token once the guest changed their nickname', async () => {
		guest.nickname = 'Jane'
		await useJWTStore.getState().getJWT()

		guest.nickname = 'Jane Doe'
		await useJWTStore.getState().getJWT()

		expect(axiosGet).toHaveBeenCalledTimes(2)
		expect(axiosGet.mock.calls[1][1].headers).toEqual({ 'X-NC-Nickname': 'Jane%20Doe' })
		expect(useJWTStore.getState().tokenNicknames[1]).toBe('Jane Doe')
	})
})

describe('names shown to others', () => {
	it('marks a guest of a public link as a guest', () => {
		expect(isPublicLinkUser(GUEST_ID)).toBe(true)
		expect(userDisplayName(GUEST_ID, 'Jane')).toBe('Jane (guest)')
	})

	it('leaves the names of accounts as they are', () => {
		expect(isPublicLinkUser('alice')).toBe(false)
		expect(isPublicLinkUser('shared_alice')).toBe(false)
		expect(userDisplayName('alice', 'Alice')).toBe('Alice')
	})

	it('shows a name with characters of HTML as it is', () => {
		const name = userDisplayName(GUEST_ID, "O'Brien & <Co>")
		expect(name).toBe("O'Brien & <Co> (guest)")
		// The presenter banner and the table lock message put the name in a text of their own
		expect(t('whiteboard', '{presenterName} is presenting', { presenterName: name }, undefined, PLAIN_TEXT))
			.toBe("O'Brien & <Co> (guest) is presenting")
	})

	it('leaves an empty name empty, so that the caller can fall back', () => {
		expect(userDisplayName(GUEST_ID, '')).toBe('')
	})
})

describe('a guest who changes their nickname while the board is open', () => {
	beforeEach(async () => {
		guest.nickname = 'Jane'
		axiosGet.mockReset()
		axiosGet.mockImplementation(async () => ({ data: { token: token() } }))
		useWhiteboardConfigStore.setState({ fileId: 1, publicSharingToken: 'AbC12dEf34', isReadOnly: false })
		useCollaborationStore.getState().clearAuthError()
		useJWTStore.getState().clearTokens()
		await useJWTStore.getState().getJWT()
	})

	it('needs a new token for the nickname the event carries', () => {
		// getGuestNickname() may still give the old nickname when the event arrives
		expect(useJWTStore.getState().isTokenForOtherGuestNickname('Jane Doe')).toBe(true)
	})

	it('needs no new token for the same nickname', () => {
		expect(useJWTStore.getState().isTokenForOtherGuestNickname('Jane')).toBe(false)
	})

	it('needs no new token without a public link', () => {
		useWhiteboardConfigStore.setState({ publicSharingToken: null })
		expect(useJWTStore.getState().isTokenForOtherGuestNickname('Jane Doe')).toBe(false)
	})
})

describe('a nickname changed in another tab', () => {
	const KEY = 'nextcloud_per_cHVibGlj_guestNickname'
	const change = (key, newValue, storageArea = localStorage) => new StorageEvent('storage', { key, newValue, storageArea })

	beforeEach(() => {
		guest.nickname = 'Jane'
		setGuestNickname.mockReset()
	})

	it('is given to the guest of this tab', () => {
		takeGuestNicknameFromOtherTab(change(KEY, 'Jane Doe'))
		expect(setGuestNickname).toHaveBeenCalledWith('Jane Doe')
	})

	it('is left alone when this tab knows it already', () => {
		takeGuestNicknameFromOtherTab(change(KEY, 'Jane'))
		expect(setGuestNickname).not.toHaveBeenCalled()
	})

	it('is not taken when it was removed, the guest keeps the last one', () => {
		takeGuestNicknameFromOtherTab(change(KEY, null))
		takeGuestNicknameFromOtherTab(change(KEY, ''))
		takeGuestNicknameFromOtherTab(change(KEY, '  '))
		expect(setGuestNickname).not.toHaveBeenCalled()
	})

	it('is not taken from other keys or the session storage', () => {
		takeGuestNicknameFromOtherTab(change('nextcloud_per_cHVibGlj_guestUid', 'x'))
		takeGuestNicknameFromOtherTab(change(KEY, 'Jane Doe', sessionStorage))
		expect(setGuestNickname).not.toHaveBeenCalled()
	})
})

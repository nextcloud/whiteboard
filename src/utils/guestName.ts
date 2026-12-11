/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { getGuestNickname, setGuestNickname } from '@nextcloud/auth'
import { t } from '@nextcloud/l10n'

// Options of t() for text that holds a name and is shown as plain text, not as HTML
export const PLAIN_TEXT = { escape: false, sanitize: false }

// Users of a public link get the id shared_<share token>_<16 hex digits> from the server
const PUBLIC_LINK_USER_ID = /^shared_.+_[0-9a-f]{16}$/

/**
 * Whether the user came through a public link, as a guest
 *
 * @param userId - Id of the user, from the token of the board
 */
export function isPublicLinkUser(userId: string | null | undefined): boolean {
	return typeof userId === 'string' && PUBLIC_LINK_USER_ID.test(userId)
}

/**
 * The name of a user as this client shows it: a guest of a public link is marked
 * as a guest in the language of the one who looks at the board, like in Talk,
 * so that they cannot pass for an account
 *
 * @param userId - Id of the user, from the token of the board
 * @param name - Name of the user, from the token of the board
 */
export function userDisplayName(userId: string | null | undefined, name: string): string {
	if (name === '' || !isPublicLinkUser(userId)) {
		return name
	}
	// The name is shown as plain text, so it must not be escaped for HTML
	return t('whiteboard', '{name} (guest)', { name }, undefined, PLAIN_TEXT)
}

// Where @nextcloud/auth keeps the nickname of a guest: the persistent browser storage of the scope "public"
const GUEST_NICKNAME_KEY = `nextcloud_per_${btoa('public')}_guestNickname`

/**
 * Takes the nickname a guest gave in another tab, for example in Talk. The guest of
 * `@nextcloud/auth` in this tab keeps its nickname until told, and telling it emits
 * user:info:changed here as well, like a change in this tab
 *
 * @param event - Change of the browser storage made by another tab
 */
export function takeGuestNicknameFromOtherTab(event: StorageEvent): void {
	if (event.key !== GUEST_NICKNAME_KEY || event.storageArea !== window.localStorage) {
		return
	}
	const nickname = event.newValue ?? ''
	// A removed nickname is not passed on: @nextcloud/auth does not take an empty one
	if (nickname.trim() !== '' && nickname !== (getGuestNickname() ?? '')) {
		setGuestNickname(nickname)
	}
}

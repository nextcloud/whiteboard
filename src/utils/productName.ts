/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The name of this instance as set in theming, for texts that name the server
 *
 * @return the themed name, or "Nextcloud" outside a Nextcloud page
 */
export function productName(): string {
	return globalThis.window?.OC?.theme?.name || 'Nextcloud'
}

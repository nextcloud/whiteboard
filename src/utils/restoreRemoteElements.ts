/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { ExcalidrawElement } from '@excalidraw/excalidraw/types/element/types'

import { restoreElements } from '@nextcloud/excalidraw'

/**
 * Restores the elements another client sent, without the texts that are still empty.
 * Their author is about to type, but restoreElements() turns an empty text into a newer,
 * deleted one, which goes back to the author and can win over what they typed.
 *
 * @param remoteElements - The elements as received
 */
export function restoreRemoteElements(remoteElements: readonly ExcalidrawElement[]): ExcalidrawElement[] {
	return restoreElements(
		remoteElements.filter((element) => element.type !== 'text' || element.isDeleted || element.text !== ''),
		null,
	) as ExcalidrawElement[]
}

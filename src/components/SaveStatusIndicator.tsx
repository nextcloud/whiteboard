/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { BoardSyncStatus } from '../sync/boardSync.ts'

import { mdiCloudAlertOutline, mdiCloudCheckOutline, mdiCloudSyncOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { getCanonicalLocale, t } from '@nextcloud/l10n'
import { memo, useEffect, useId, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useBoardStatusStore } from '../stores/useBoardStatusStore.ts'
import { useWhiteboardConfigStore } from '../stores/useWhiteboardConfigStore.ts'
import { UNSAVED_LATE_AFTER } from '../sync/boardSync.ts'
import { productName } from '../utils/productName.ts'

function time(timestamp: number): string {
	return new Date(timestamp).toLocaleTimeString(getCanonicalLocale(), { hour: '2-digit', minute: '2-digit' })
}

/**
 * What happens to changes that did not reach Nextcloud, and what the person can do
 *
 * @param reason why the last save did not reach Nextcloud, if known
 * @param since when the oldest of them was made
 */
function notSavedDescription(reason: BoardSyncStatus['reason'], since: string): string {
	switch (reason) {
		case 'unauthorized':
			return t('whiteboard', 'Changes made since {time} were not saved because {productName} no longer accepts this session. They are kept on this device. Log in again, then reload the board.', { time: since, productName: productName() })
		case 'forbidden':
			return t('whiteboard', 'Changes made since {time} were not saved because you can no longer edit this board. They are kept on this device. Ask the owner for edit access, then reload the board.', { time: since })
		case 'gone':
			return t('whiteboard', 'Changes made since {time} were not saved because this board was deleted or is no longer shared with you. They are kept on this device. If it was deleted, restore it from Deleted files and open it again.', { time: since })
		case 'tooLarge':
			return t('whiteboard', 'Changes made since {time} were not saved because they are too large for the server. They are kept on this device. Remove or shrink large images, or ask your administrator to raise the upload limit.', { time: since })
		case 'imageTooLarge':
			return t('whiteboard', 'The image added at {time} was not saved because it is too large for the server. Your other changes are saved. The image is kept on this device. Use a smaller image, or ask your administrator to raise the upload limit.', { time: since })
		case 'upgrade':
			return t('whiteboard', 'Changes made since {time} were not saved because this board needs a newer version of Whiteboard. They are kept on this device. Reload the page to update.', { time: since })
		default:
			return t('whiteboard', 'Changes made since {time} have not reached {productName} yet. They are kept on this device and saved once {productName} can be reached. Keep this page open until then.', { time: since, productName: productName() })
	}
}

/** Whether the changes of this tab reached Nextcloud, so people know when it is safe to leave */
export const SaveStatusIndicator = memo(function SaveStatusIndicator() {
	const { fileId, isReadOnly, isVersionPreview } = useWhiteboardConfigStore(useShallow((state) => ({
		fileId: state.fileId,
		isReadOnly: state.isReadOnly,
		isVersionPreview: state.isVersionPreview,
	})))
	const status = useBoardStatusStore((state) => state.fileId === fileId ? state.status : null)
	const [now, setNow] = useState(() => Date.now())
	const [expanded, setExpanded] = useState(false)
	const textId = useId()
	const descriptionId = useId()

	const unsavedSince = status?.unsavedSince ?? null
	useEffect(() => {
		if (unsavedSince === null) {
			return
		}
		setNow(Date.now())
		const timer = setInterval(() => setNow(Date.now()), 5_000)
		return () => clearInterval(timer)
	}, [unsavedSince])

	if (!status || status.unavailable || isReadOnly || isVersionPreview) {
		return null
	}

	const notSaved = unsavedSince !== null && (status.failed || now - unsavedSince >= UNSAVED_LATE_AFTER)
	const state = notSaved
		? {
				name: 'not-saved',
				icon: mdiCloudAlertOutline,
				text: status.reason === 'imageTooLarge'
					? t('whiteboard', 'Image added at {time} is not saved', { time: time(unsavedSince) })
					: t('whiteboard', 'Not saved since {time}', { time: time(unsavedSince) }),
				description: status.notKept
					? t('whiteboard', 'Changes made since {time} have not reached {productName}, and this device could not keep them, for example because its storage is full. They are lost if you close or reload this page.', { time: time(unsavedSince), productName: productName() })
					: notSavedDescription(status.reason, time(unsavedSince)),
			}
		: unsavedSince !== null || status.saving
			? {
					name: 'saving',
					icon: mdiCloudSyncOutline,
					text: t('whiteboard', 'Saving…'),
					description: t('whiteboard', 'Saving your changes to {productName}…', { productName: productName() }),
				}
			: {
					name: 'saved',
					icon: mdiCloudCheckOutline,
					text: t('whiteboard', 'Saved'),
					description: status.savedAt
						? t('whiteboard', 'All changes are saved to {productName} (last save at {time}).', { time: time(status.savedAt), productName: productName() })
						: t('whiteboard', 'All changes are saved to {productName}.', { productName: productName() }),
				}
	const open = expanded || notSaved

	return (
		<>
			<button
				type="button"
				className={`save-status save-status--${state.name} ${open ? 'save-status--expanded' : ''} ${expanded ? 'save-status--described' : ''}`}
				aria-expanded={expanded}
				aria-labelledby={textId}
				aria-describedby={descriptionId}
				onClick={() => setExpanded((value) => !value)}
			>
				<span className="save-status__icon-container">
					<Icon path={state.icon} size={0.9} aria-hidden="true" />
				</span>
				<span className="save-status__content">
					<span id={textId} className="save-status__text">{state.text}</span>
					<span id={descriptionId} className={`save-status__description ${expanded ? '' : 'hidden-visually'}`}>{state.description}</span>
				</span>
			</button>
			{/* Only that changes are not saved is announced, not every save */}
			<span className="hidden-visually" role="status">{notSaved ? `${state.text}. ${state.description}` : ''}</span>
		</>
	)
})

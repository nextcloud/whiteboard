/**
 * SPDX-FileCopyrightText: 2020 Excalidraw, 2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: MIT
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { spawnDialog } from '@nextcloud/vue/functions/dialog'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import LibrariesDialog from './components/LibrariesDialog.vue'
import { getCurrentUser } from '@nextcloud/auth'
import { translate as t } from '@nextcloud/l10n'
import { loadState } from '@nextcloud/initial-state'
import { generateUrl } from '@nextcloud/router'
import { Excalidraw as ExcalidrawComponent, useHandleLibrary, Sidebar, isElementLink } from '@nextcloud/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { ClipboardData } from '@nextcloud/excalidraw/clipboard'
import type { ExcalidrawImperativeAPI, LibraryItems, SocketId } from '@nextcloud/excalidraw/types'
import { useExcalidrawStore } from './stores/useExcalidrawStore'
import { useWhiteboardConfigStore } from './stores/useWhiteboardConfigStore'
import { useThemeHandling } from './hooks/useThemeHandling'
import { useCollaboration } from './hooks/useCollaboration'
import { useSmartPicker } from './hooks/useSmartPicker'
import { useTableInsertion } from './hooks/useTableInsertion'
import { useReadOnlyState } from './hooks/useReadOnlyState'
import { ExcalidrawMenu } from './components/ExcalidrawMenu'
import Embeddable from './components/Embeddable'
import { useLangStore } from './stores/useLangStore'
import { NetworkStatusIndicator } from './components/NetworkStatusIndicator'
import { AuthErrorNotification } from './components/AuthErrorNotification'
import { useSync } from './hooks/useSync'
import { useLibrary } from './hooks/useLibrary'
import { useLibraryCatalog } from './hooks/useLibraryCatalog'
import { useCanvasTemplate } from './hooks/useCanvasTemplate'
import { SaveScopedDialog } from './components/SaveScopedDialog'
import type { SaveScope } from './components/SaveScopedDialog'
import type { OrgLibraryEntry } from './hooks/useLibraryCatalog.ts'
import { useShallow } from 'zustand/react/shallow'
import { showError, showSuccess } from '@nextcloud/dialogs'
import { useBoardDataManager } from './hooks/useBoardDataManager'
import { useAssistant } from './hooks/useAssistant'
import { filesFitCollabMessages, imageOptionsFor } from './utils/collabServerLimits.ts'
import logger from './utils/logger'
import { prepareDuplicatedElements } from './utils/mergeElementsWithMetadata.ts'
import { isFromOrgLibrary, resolveOrgLibraryItems } from './utils/orgLibraryItems.ts'
import { saveErrorMessage } from './utils/saveErrorMessage.ts'
import { useRecording } from './hooks/useRecording'
import { RecordingOverlay } from './components/Recording'
import { usePresentation } from './hooks/usePresentation'
import { PresentationOverlay } from './components/Presentation'
import { useTimer } from './hooks/useTimer'
import { TimerOverlay } from './components/Timer'
import { useCollaborationStore } from './stores/useCollaborationStore'
import { useElementCreatorTracking } from './hooks/useElementCreatorTracking'
import { useFollowedUser } from './hooks/useFollowedUser'
import { CreatorDisplay } from './components/CreatorDisplay'
import { useCreatorDisplayStore } from './stores/useCreatorDisplayStore'
import type { ExcalidrawElement } from '@nextcloud/excalidraw/element/types'
import type { ElementCreatorInfo } from './types/whiteboard'
import { VersionPreviewBanner } from './components/VersionPreviewBanner'
import { useVersionPreview } from './hooks/useVersionPreview'
import { subscribe, unsubscribe } from '@nextcloud/event-bus'
import { useComment } from './hooks/useComment'
import { CommentSidebar } from './components/CommentSidebar'
import { useEmojiPicker } from './hooks/useEmojiPicker'
import { VotingSidebar } from './components/VotingSidebar'
import { useVoting } from './hooks/useVoting'
import { useContextMenuFilter } from './hooks/useContextMenuFilter'
import { useDisableExternalLibraries } from './hooks/useDisableExternalLibraries'
import { callMobileMessage } from './utils/mobileInterface'

const Excalidraw = memo(ExcalidrawComponent)

const MemoizedNetworkStatusIndicator = memo(NetworkStatusIndicator)
const MemoizedAuthErrorNotification = memo(AuthErrorNotification)
const MemoizedExcalidrawMenu = memo(ExcalidrawMenu)

export interface WhiteboardAppProps {
	fileId: number
	fileName: string
	isEmbedded: boolean
	publicSharingToken: string | null
	collabBackendUrl: string
	versionSource: string | null
	fileVersion: string | null
}

export default function App({
	fileId,
	isEmbedded,
	fileName,
	publicSharingToken,
	collabBackendUrl,
	versionSource,
	fileVersion,
}: WhiteboardAppProps) {
	const normalizedFileId = Number.isFinite(fileId) ? fileId : Number(fileId)
	const fileNameWithoutExtension = useMemo(() => fileName.split('.').slice(0, -1).join('.'), [fileName])
	const maxImageSizeMb = useMemo(() => {
		const rawValue = Number(loadState('whiteboard', 'maxFileSize', 10))
		if (!Number.isFinite(rawValue) || rawValue <= 0) {
			return null
		}
		return rawValue
	}, [])
	const maxImageSizeBytes = useMemo(() => (
		maxImageSizeMb ? maxImageSizeMb * 1024 * 1024 : null
	), [maxImageSizeMb])

	const { excalidrawAPI, setExcalidrawAPI, resetExcalidrawAPI } = useExcalidrawStore(useShallow(state => ({
		excalidrawAPI: state.excalidrawAPI,
		setExcalidrawAPI: state.setExcalidrawAPI,
		resetExcalidrawAPI: state.resetExcalidrawAPI,
	})))

	const {
		setConfig,
		gridModeEnabled,
		initialDataPromise,
		resetInitialDataPromise,
		resetStore,
		setGridModeEnabled,
		collabMaxMessageBytes,
	} = useWhiteboardConfigStore(useShallow(state => ({
		setConfig: state.setConfig,
		gridModeEnabled: state.gridModeEnabled,
		initialDataPromise: state.initialDataPromise,
		resetInitialDataPromise: state.resetInitialDataPromise,
		resetStore: state.resetStore,
		setGridModeEnabled: state.setGridModeEnabled,
		collabMaxMessageBytes: state.collabMaxMessageBytes,
	})))
	const imageOptions = useMemo(() => imageOptionsFor(collabMaxMessageBytes, maxImageSizeBytes), [collabMaxMessageBytes, maxImageSizeBytes])

	const { lang, updateLang } = useLangStore(useShallow(state => ({
		lang: state.lang,
		updateLang: state.updateLang,
	})))

	const { theme, themeAttributes } = useThemeHandling(excalidrawAPI)
	const { renderSmartPicker } = useSmartPicker()
	const { renderTable } = useTableInsertion()
	const { renderAssistant } = useAssistant()
	const { renderEmojiPicker } = useEmojiPicker()
	const { onChange: onChangeSync, onPointerUpdate } = useSync()
	const { fetchLibraryItems, updateLibraryItems, isLibraryLoaded, setIsLibraryLoaded } = useLibrary()
	const { fetchLibraries, resolveLibrary, setOrgLibraryVisibility, saveLibrary } = useLibraryCatalog()
	const { publishCanvasTemplate } = useCanvasTemplate()
	// Org saves need admin rights and a server (30+) whose picker can
	// actually surface org templates.
	const canSaveOrg = useMemo(() => loadState<boolean>('whiteboard', 'isAdmin', false)
		&& loadState<boolean>('whiteboard', 'orgTemplatesSupported', true), [])
	const [libraryDialogOpen, setLibraryDialogOpen] = useState(false)
	const [canvasTemplateDialogOpen, setCanvasTemplateDialogOpen] = useState(false)
	const [saveDialogError, setSaveDialogError] = useState<string | null>(null)
	const [isSavingDialog, setIsSavingDialog] = useState(false)
	const [orgLibraries, setOrgLibraries] = useState<OrgLibraryEntry[] | null>(null)
	// Items captured when "Save as library" is triggered from the library ⋯ menu.
	const libraryItemsRef = useRef<LibraryItems>([])
	useCollaboration()
	const { isReadOnly, refreshReadOnlyState } = useReadOnlyState()

	const {
		isVersionPreview,
		versionLabel,
		versionSourceLabel,
		exitVersionPreview,
		handleRestoreVersion,
		handleExternalRestore,
		isRestoringVersion,
	} = useVersionPreview({
		fileId: normalizedFileId,
		versionSource,
		fileVersion,
		excalidrawAPI,
		refreshReadOnlyState,
		isReadOnly,
	})

	if (!normalizedFileId && !isVersionPreview) {
		logger.warn('[App] Invalid fileId during initialization:', fileId)

		return <div className="App-error">{t('whiteboard', 'Invalid whiteboard ID. Please try again.')}</div>
	}

	// Creator tracking
	const creatorDisplaySettings = useCreatorDisplayStore(state => state.settings)
	useElementCreatorTracking({ excalidrawAPI, enabled: true })
	useFollowedUser({ excalidrawAPI, fileId: normalizedFileId })

	useContextMenuFilter(excalidrawAPI)
	useDisableExternalLibraries()

	useEffect(() => {
		const handleVideoError = (e: Event) => {
			const target = e.target as HTMLElement
			if (target?.tagName === 'VIDEO') {
				logger.error('[App] Caught video embed error:', e)
				e.stopPropagation()
				e.stopImmediatePropagation()
				e.preventDefault()
			}
		}

		window.addEventListener('error', handleVideoError, true)

		return () => {
			window.removeEventListener('error', handleVideoError, true)
		}
	}, [])

	const recordingState = useRecording({ fileId: normalizedFileId })
	const presentationState = usePresentation({ fileId: normalizedFileId })
	const timerState = useTimer({ fileId: normalizedFileId })
	const [isTimerPinned, setIsTimerPinned] = useState(false)
	const [isTimerDismissed, setIsTimerDismissed] = useState(false)
	const isTimerActive = timerState.status !== 'idle'
	const isTimerVisible = isTimerPinned || (isTimerActive && !isTimerDismissed)

	useEffect(() => {
		if (!isTimerActive) {
			setIsTimerDismissed(false)
		}
	}, [isTimerActive])

	const handleToggleTimer = useCallback(() => {
		if (isTimerVisible) {
			setIsTimerPinned(false)
			if (isTimerActive) {
				setIsTimerDismissed(true)
			}
			return
		}

		setIsTimerDismissed(false)
		if (!isTimerActive) {
			setIsTimerPinned(true)
		}
	}, [isTimerVisible, isTimerActive])

	// Voting
	const { startVoting, vote, endVoting } = useVoting()
	const votings = useCollaborationStore(state => state.votings)
	const followedUserId = useCollaborationStore((state) => state.followedUserId)

	// Delay handling addLibrary fragments until the initial library load has
	// finished: that load replaces the library (merge: false) and would wipe
	// a library that was just imported from the URL.
	useHandleLibrary({
		excalidrawAPI: isLibraryLoaded ? excalidrawAPI : null,
	})

	useEffect(() => {
		if (!excalidrawAPI) return

		const preventEmbedWheelPropagation = () => {
			document.querySelectorAll('.excalidraw__embeddable-container').forEach(container => {
				if (!container.dataset.wheelPrevented) {
					container.addEventListener('wheel', (e) => e.stopPropagation())
					container.dataset.wheelPrevented = 'true'
				}
			})
		}

		preventEmbedWheelPropagation()

		const observer = new MutationObserver(preventEmbedWheelPropagation)
		const wrapper = document.querySelector('.excalidraw')

		if (wrapper) {
			observer.observe(wrapper, { childList: true })
		}

		return () => observer.disconnect()
	}, [excalidrawAPI])

	useEffect(() => {
		const onRestoreRequested = (payload: any) => {
			// Nextcloud 33 and later send the file as a node
			const payloadFileId = Number(payload?.fileInfo?.id ?? payload?.node?.fileid)
			const mimetype = payload?.fileInfo?.mimetype ?? payload?.node?.mime
			const fileName = payload?.fileInfo?.name ?? payload?.node?.basename ?? ''
			const source = payload?.version?.source ?? payload?.version?.url ?? null
			const versionId = payload?.version?.fileVersion ?? null

			const isWhiteboard = mimetype === 'application/vnd.excalidraw+json'
				|| (typeof fileName === 'string' && fileName.toLowerCase().endsWith('.whiteboard'))

			if (!payload || !isWhiteboard) {
				return
			}

			if (!Number.isFinite(payloadFileId) || payloadFileId !== normalizedFileId) {
				return
			}

			if (!source) {
				logger.error('[App] Missing version source for whiteboard restore request', { payload })
				return
			}

			if (payload && typeof payload === 'object') {
				payload.preventDefault = true
			}

			handleExternalRestore(source, versionId).catch(error => {
				logger.error('[App] Failed to handle whiteboard restore from sidebar', { error, source, versionId })
			})
		}

		subscribe('files_versions:restore:requested', onRestoreRequested)

		return () => {
			unsubscribe('files_versions:restore:requested', onRestoreRequested)
		}
	}, [handleExternalRestore, normalizedFileId])

	// Use the board data manager hook
	const {
		isLoading,
	} = useBoardDataManager()

	useEffect(() => {
		if (!isLoading && loadState('whiteboard', 'directEditing', false)) {
			callMobileMessage('loaded')
		}
	}, [isLoading])

	// Effect to handle fileId changes - cleanup previous board data
	useEffect(() => {
		setIsLibraryLoaded(false)

		// Clear any existing Excalidraw data when fileId changes
		if (excalidrawAPI) {
			excalidrawAPI.resetScene()
		}

		// Reset the initialDataPromise to ensure clean state
		resetInitialDataPromise()
	}, [normalizedFileId, excalidrawAPI, resetInitialDataPromise, setIsLibraryLoaded])

	useEffect(() => {
		window.name = fileName

		// Load the library only once per file/editor instance. This effect
		// replaces the library wholesale (merge: false), so a re-run would
		// wipe items imported or added after the initial load. File changes
		// reset isLibraryLoaded via the effect above.
		if (isLoading || !excalidrawAPI || isLibraryLoaded) {
			return
		}

		let cancelled = false
		;(async () => {
			try {
				// Authoritative palette (merge:false): the writable "My library"
				// (untagged) plus, if this board was created from a saved library,
				// that library's CURRENT items resolved live, plus every organization
				// library (tagged libraryName -> rendered as a read-only section,
				// never written back into My library).
				const myLibrary = (await fetchLibraryItems()) ?? []
				const ref = useWhiteboardConfigStore.getState().libraryRef
				let refItems: LibraryItems = []
				if (ref) {
					try {
						refItems = await resolveLibrary(ref.scope, ref.name)
					} catch (error) {
						showError(t('whiteboard', 'Could not load the library "{name}".', { name: ref.name }))
						logger.error('[App] Error resolving library reference:', error)
					}
				}
				const { org } = await fetchLibraries()
				const orgItems = await resolveOrgLibraryItems(org.filter((library) => library.visible), ref, resolveLibrary)
				if (cancelled) {
					return
				}
				setOrgLibraries(org)
				await excalidrawAPI.updateLibrary({
					libraryItems: [...myLibrary, ...refItems, ...orgItems],
					merge: false,
				})
				setIsLibraryLoaded(true)
			} catch (error) {
				logger.error('[App] Error updating library items:', error)
			}
		})()

		return () => {
			cancelled = true
		}
	}, [
		fileName,
		fetchLibraryItems,
		fetchLibraries,
		resolveLibrary,
		isLoading,
		excalidrawAPI,
		normalizedFileId,
		setIsLibraryLoaded,
		isLibraryLoaded,
	])

	useEffect(() => {
		return () => {
			// Reset all stores
			resetStore()
			resetExcalidrawAPI()
		}
	}, [resetStore, resetExcalidrawAPI])

	const [activeCommentThreadId, setActiveCommentThreadId] = useState<string | null>(null)
	const [commentSidebarDocked, setCommentSidebarDocked] = useState(false)
	const { renderComment, commentThreads, panToThread, deleteThread } = useComment({
		activeCommentThreadId,
		isReadOnly,
		onCommentThreadClick: (commentThreadId) => {
			setActiveCommentThreadId(commentThreadId)
			if (commentThreadId) {
				excalidrawAPI?.toggleSidebar({ name: 'commentSidebar', tab: 'comments', force: true })
			}
		},
		onOpenSidebar: () => {
			excalidrawAPI?.toggleSidebar({ name: 'commentSidebar', tab: 'comments', force: true })
		},
	})

	useLayoutEffect(() => {
		setConfig({
			fileId: normalizedFileId,
			fileName,
			publicSharingToken,
			isEmbedded,
			collabBackendUrl,
		})
	}, [setConfig, normalizedFileId, fileName, publicSharingToken, isEmbedded, collabBackendUrl])

	// UI Initialization Effect
	useEffect(() => {

		updateLang()
		const renderCustomElements = () => {
			renderSmartPicker()
			renderTable()
			renderAssistant()
			renderComment()
			renderEmojiPicker()
		}

		renderCustomElements()

		const excalidrawElement = document.querySelector('.excalidraw')
		if (!excalidrawElement) return

		const observer = new MutationObserver(renderCustomElements)
		observer.observe(excalidrawElement, { attributes: true, attributeFilter: ['class'] })

		return () => observer.disconnect()
	}, [updateLang, renderSmartPicker, renderAssistant, renderComment, renderEmojiPicker, renderTable])

	const onLibraryChange = useCallback(async (items: LibraryItems) => {
		if (!isLibraryLoaded) {
			// Skip updating library items on first load
			return
		}
		try {
			await updateLibraryItems(items)
		} catch (error) {
			logger.error('[App] Error syncing library items:', error)
		}
	}, [isLibraryLoaded, updateLibraryItems])

	const handleLibrarySaveAs = useCallback((items: LibraryItems) => {
		if (isReadOnly || isVersionPreview) {
			return
		}
		libraryItemsRef.current = items ?? []
		setSaveDialogError(null)
		setLibraryDialogOpen(true)
	}, [isReadOnly, isVersionPreview])

	const closeSaveDialogs = useCallback(() => {
		setLibraryDialogOpen(false)
		setCanvasTemplateDialogOpen(false)
		setSaveDialogError(null)
	}, [])

	const clearSaveDialogError = useCallback(() => {
		setSaveDialogError(null)
	}, [])

	const submitLibraryDialog = useCallback(async (scope: SaveScope, name: string) => {
		if (name === '') {
			setSaveDialogError(t('whiteboard', 'Enter a library name.'))
			return
		}
		const items = libraryItemsRef.current ?? []
		if (items.length === 0) {
			setSaveDialogError(t('whiteboard', 'Add at least one shape to your library first.'))
			return
		}
		setIsSavingDialog(true)
		setSaveDialogError(null)
		try {
			await saveLibrary(scope, name, items)
			showSuccess(scope === 'org'
				? t('whiteboard', 'Organization library saved.')
				: t('whiteboard', 'Library saved.'))
			setLibraryDialogOpen(false)
		} catch (error) {
			const message = saveErrorMessage(
				error,
				t('whiteboard', 'A canvas template with this name already exists. Choose a different name.'),
				t('whiteboard', 'Could not save library.'),
			)
			setSaveDialogError(message)
			showError(message)
			logger.error('[App] Error saving library:', error)
		} finally {
			setIsSavingDialog(false)
		}
	}, [saveLibrary])

	const toggleOrgLibrary = useCallback(async (name: string, visible: boolean): Promise<boolean> => {
		if (!excalidrawAPI) {
			return false
		}
		try {
			await setOrgLibraryVisibility(name, visible)
		} catch (error) {
			showError(t('whiteboard', 'Could not update your organization libraries.'))
			logger.error('[App] Error updating organization library visibility:', error)
			return false
		}
		setOrgLibraries((libraries) => libraries && libraries.map((library) => (library.name === name ? { ...library, visible } : library)))

		const ref = useWhiteboardConfigStore.getState().libraryRef
		if (ref?.scope === 'org' && ref.name === name) {
			return true
		}
		try {
			const items = visible ? await resolveLibrary('org', name) : []
			await excalidrawAPI.updateLibrary({
				libraryItems: (current) => [...current.filter((item) => !isFromOrgLibrary(item, name)), ...items],
				merge: false,
			})
		} catch (error) {
			showError(t('whiteboard', 'Could not load the library "{name}".', { name }))
			logger.error('[App] Error loading organization library:', error)
		}
		return true
	}, [excalidrawAPI, setOrgLibraryVisibility, resolveLibrary])

	const renderLibraryBrowseButton = useMemo(() => {
		if (!orgLibraries?.length) {
			return undefined
		}
		const openLibrariesDialog = (libraryUrl: string) => spawnDialog(LibrariesDialog, {
			libraries: orgLibraries,
			libraryUrl: loadState('whiteboard', 'disableExternalLibraries', false) ? null : libraryUrl,
			onToggle: toggleOrgLibrary,
		}).catch(() => {})
		return (libraryUrl: string) => (
			<button type="button" className="library-menu-browse-button" onClick={() => openLibrariesDialog(libraryUrl)}>
				{t('whiteboard', 'Manage libraries')}
			</button>
		)
	}, [orgLibraries, toggleOrgLibrary])

	const libraryMenuEmptyHint = loadState('whiteboard', 'disableExternalLibraries', false)
		? t('whiteboard', 'Select an item on the canvas to add it here, or switch on organization libraries in Manage libraries below.')
		: t('whiteboard', 'Select an item on the canvas to add it here, or find organization and community libraries in Manage libraries below.')

	const handleSaveAsCanvasTemplate = useCallback(() => {
		if (isReadOnly || isVersionPreview) {
			return
		}
		setSaveDialogError(null)
		setCanvasTemplateDialogOpen(true)
	}, [isReadOnly, isVersionPreview])

	const submitCanvasTemplateDialog = useCallback(async (scope: SaveScope, name: string) => {
		if (name === '') {
			setSaveDialogError(t('whiteboard', 'Enter a canvas name.'))
			return
		}
		const api = useExcalidrawStore.getState().excalidrawAPI
		if (!api) {
			return
		}
		const elements = api.getSceneElements()
		if (elements.length === 0) {
			setSaveDialogError(t('whiteboard', 'This whiteboard has no content to save as a canvas.'))
			return
		}
		// Only ship file blobs still referenced by an image element.
		const allFiles = api.getFiles()
		const files: typeof allFiles = {}
		for (const element of elements) {
			const fileId = (element as { fileId?: string | null }).fileId
			if (element.type === 'image' && fileId && allFiles[fileId]) {
				files[fileId] = allFiles[fileId]
			}
		}
		const data = {
			elements,
			files,
			appState: { viewBackgroundColor: api.getAppState().viewBackgroundColor },
		}
		if (JSON.stringify(data).length > 15 * 1024 * 1024) {
			setSaveDialogError(t('whiteboard', 'Canvas is too large (max 15 MB).'))
			return
		}
		setIsSavingDialog(true)
		setSaveDialogError(null)
		try {
			await publishCanvasTemplate(scope, name, data)
			showSuccess(scope === 'org'
				? t('whiteboard', 'Organization canvas published.')
				: t('whiteboard', 'Canvas saved to your Templates folder.'))
			setCanvasTemplateDialogOpen(false)
		} catch (error) {
			const message = saveErrorMessage(
				error,
				t('whiteboard', 'A library with this name already exists. Choose a different name.'),
				t('whiteboard', 'Could not save canvas.'),
			)
			setSaveDialogError(message)
			showError(message)
			logger.error('[App] Error saving canvas template:', error)
		} finally {
			setIsSavingDialog(false)
		}
	}, [publishCanvasTemplate])

	// The library browser (libraries.excalidraw.com) navigates back to this
	// URL with an "addLibrary" fragment when the user installs a library.
	// Inside the Files app viewer the current URL is the Files app, which does
	// not mount an editor that could handle the fragment, so point at the
	// standalone editor page instead. Public shares have no session to
	// authenticate the standalone page with, so keep the share URL there.
	const standaloneLibraryUrl = window.location.origin + generateUrl(`apps/whiteboard/standalone/${normalizedFileId}`)
	const libraryReturnUrl = encodeURIComponent(publicSharingToken ? window.location.href : standaloneLibraryUrl)

	// Data loading is now handled by useBoardDataManager

	const onLinkOpen = useCallback((element: any, event: any) => {
		const link = element.link
		if (!link) {
			return
		}
		const { nativeEvent } = event.detail
		const isNewTab = nativeEvent.ctrlKey || nativeEvent.metaKey
		const isNewWindow = nativeEvent.shiftKey
		const isInternalLink = link.startsWith('/') || link.includes(window.location.origin)

		if (isElementLink(link) && !isNewTab && !isNewWindow) {
			event.preventDefault()
			excalidrawAPI?.setViewport({ target: link })
			return
		}

		if (isInternalLink && !isNewTab && !isNewWindow) {
			event.preventDefault()
			window.open(link, '_blank')
		}
	}, [excalidrawAPI])

	const generateIdForFile = useCallback(async (file: File): Promise<string> => {
		if (maxImageSizeBytes && file.size > maxImageSizeBytes) {
			const maxSizeMb = maxImageSizeMb ?? 0
			throw new Error(t('whiteboard', 'Max image size is {max} MB', { max: maxSizeMb }))
		}

		// must return an id, excalidraws id generator only runs when the callback prop is not set
		return Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
	}, [maxImageSizeBytes, maxImageSizeMb])

	// Elements copied from another board bring their files, which skip Excalidraw's size check
	const onPaste = useCallback((data: ClipboardData) => {
		if (filesFitCollabMessages(data.files)) {
			return true
		}
		excalidrawAPI?.setToast({
			message: t('whiteboard', 'This image is too large to share with others'),
			closable: true,
			duration: 5000,
		})
		return false
	}, [excalidrawAPI])

	const handleOnChange = useCallback(() => {
		if (isVersionPreview) {
			return
		}
		if (!excalidrawAPI || !normalizedFileId || isLoading) return
		onChangeSync()
	}, [excalidrawAPI, normalizedFileId, isLoading, onChangeSync, isVersionPreview])

	const canvasActions = useMemo(() => {
		if (isVersionPreview) {
			return {
				changeViewBackgroundColor: false,
				clearCanvas: false,
				export: false,
				loadScene: false,
				saveAsImage: false,
				saveToActiveFile: false,
				toggleTheme: false,
			}
		}

		return {
			loadScene: false,
			toggleTheme: true,
		}
	}, [isVersionPreview])

	const appClassName = useMemo(() => (
		isVersionPreview ? 'App App--version-preview' : 'App'
	), [isVersionPreview])

	const onExcalidrawAPI = useCallback((api: ExcalidrawImperativeAPI | null) => {
		if (api) {
			setExcalidrawAPI(api)
			return
		}

		resetExcalidrawAPI()
	}, [resetExcalidrawAPI, setExcalidrawAPI])

	if (isLoading) {
		return (
			<div className="App" style={{ display: 'flex', flexDirection: 'column' }}>
				<div className="App-loading" style={{
					flex: 1,
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'center',
				}}>
					Loading whiteboard...
				</div>
			</div>
		)
	}

	const beforeElementCreated = (el: ExcalidrawElement) => {
		const user = getCurrentUser()
		if (!user) {
			if (el.customData) {
				delete el.customData.creator
				delete el.customData.creatorProof
			}
			return el
		}
		const creatorInfo: ElementCreatorInfo = {
			uid: user.uid,
			displayName: user.displayName || user.uid,
			createdAt: Date.now(),
		}
		if (!el.customData) {
			el.customData = {
				creator: creatorInfo,
				lastModifiedAt: Date.now(),
			}
		} else {
			el.customData.creator = creatorInfo
			delete el.customData.creatorProof
			el.customData.lastmodifiedAt = Date.now()
		}
		return el
	}

	// The editor only highlights and toggles follow mode for the user the host reports
	const userToFollow = followedUserId
		? {
				socketId: followedUserId as SocketId,
				username: excalidrawAPI?.getAppState().collaborators.get(followedUserId as SocketId)?.username ?? '',
			}
		: null

	const handleDuplicate = (
		nextElements: readonly ExcalidrawElement[],
		previousElements: readonly ExcalidrawElement[],
	) => prepareDuplicatedElements(nextElements, previousElements, beforeElementCreated)

	return (
		<div className={appClassName} style={{ display: 'flex', flexDirection: 'column' }} {...themeAttributes}>
			<div className="excalidraw-wrapper" style={{ flex: 1, height: '100%', position: 'relative' }}>
				{!isVersionPreview && <MemoizedNetworkStatusIndicator />}
				<MemoizedAuthErrorNotification />
				{isVersionPreview && (
					<VersionPreviewBanner
						versionLabel={versionLabel}
						sourceLabel={versionSourceLabel}
						onExit={exitVersionPreview}
						onRestore={handleRestoreVersion}
						isRestoring={isRestoringVersion}
					/>
				)}
				<Excalidraw
					validateEmbeddable={() => true}
					renderEmbeddable={Embeddable}
					beforeElementCreated={beforeElementCreated}
					onDuplicate={handleDuplicate}
					onExcalidrawAPI={onExcalidrawAPI}
					userToFollow={userToFollow}
					initialData={initialDataPromise}
					generateIdForFile={generateIdForFile}
					imageOptions={imageOptions}
					onPaste={onPaste}
					onPointerUpdate={onPointerUpdate}
					onChange={handleOnChange}
					viewModeEnabled={isReadOnly}
					gridModeEnabled={gridModeEnabled}
					theme={theme}
					name={fileNameWithoutExtension}
					UIOptions={{
						canvasActions,
						...(isVersionPreview ? { tools: { image: false } } : {}),
					}}
					onLinkOpen={onLinkOpen}
					onLibraryChange={onLibraryChange}
					langCode={lang}
					libraryReturnUrl={libraryReturnUrl}
					libraryMenuTitle={t('whiteboard', 'My library')}
					libraryMenuEmptyHint={orgLibraries?.length ? libraryMenuEmptyHint : undefined}
					renderLibraryBrowseButton={renderLibraryBrowseButton}
					onLibrarySaveAs={(isReadOnly || isVersionPreview) ? undefined : handleLibrarySaveAs}
					onSaveAsCanvasTemplate={(isReadOnly || isVersionPreview) ? undefined : handleSaveAsCanvasTemplate}
				>
					<Sidebar name="commentSidebar" docked={commentSidebarDocked} onDock={setCommentSidebarDocked}>
						<Sidebar.Header>
							{t('whiteboard', 'Comments')}
						</Sidebar.Header>
						<Sidebar.Tabs style={{ padding: '0.5rem' }}>
							<Sidebar.Tab tab="comments">
								<CommentSidebar
									threads={commentThreads}
									activeThreadId={activeCommentThreadId}
									isReadOnly={isReadOnly}
									onThreadClick={panToThread}
									onDeleteThread={(threadId) => {
										activeCommentThreadId === threadId && setActiveCommentThreadId(null)
										deleteThread(threadId)
									}}
								/>
							</Sidebar.Tab>
						</Sidebar.Tabs>
					</Sidebar>
					<Sidebar name="custom">
						<Sidebar.Header>
							{t('whiteboard', 'Voting')}
						</Sidebar.Header>
						<Sidebar.Tabs style={{ padding: '0.5rem' }}>
							<Sidebar.Tab tab="voting">
								<VotingSidebar
									votings={votings}
									onVote={vote}
									onEndVoting={endVoting}
									onStartVoting={startVoting}
									excalidrawAPI={excalidrawAPI}
									isReadOnly={isReadOnly}
								/>
							</Sidebar.Tab>
						</Sidebar.Tabs>
					</Sidebar>
					{!isVersionPreview && (
						<MemoizedExcalidrawMenu
							fileNameWithoutExtension={fileNameWithoutExtension}
							recordingState={recordingState}
							presentationState={presentationState}
							isTimerVisible={isTimerVisible}
							onToggleTimer={handleToggleTimer}
							gridModeEnabled={gridModeEnabled}
							onToggleGrid={() => setGridModeEnabled(!gridModeEnabled)}
						/>
					)}
				</Excalidraw>
				{!isVersionPreview && (
					<RecordingOverlay
						{...recordingState}
						otherRecordingUsers={recordingState.otherUsers}
						hasOtherRecordingUsers={recordingState.hasOtherRecordingUsers}
						resetError={recordingState.resetError}
						dismissSuccess={recordingState.dismissSuccess}
						dismissUnavailableInfo={recordingState.dismissUnavailableInfo}
					/>
				)}
				{!isVersionPreview && (
					<PresentationOverlay
						presentationState={presentationState}
					/>
				)}
				{!isVersionPreview && isTimerVisible && (
					<TimerOverlay
						timer={timerState}
					/>
				)}
				{!isVersionPreview && (
					<CreatorDisplay
						excalidrawAPI={excalidrawAPI}
						settings={creatorDisplaySettings}
					/>
				)}
				{libraryDialogOpen && (
					<SaveScopedDialog
						title={t('whiteboard', 'Save as library')}
						hint={t('whiteboard', 'Save your current library as a reusable, named library. New whiteboards can start from it, and updates reach every board using it.')}
						nameLabel={t('whiteboard', 'Library name')}
						isAdmin={canSaveOrg}
						isSaving={isSavingDialog}
						error={saveDialogError}
						onClose={closeSaveDialogs}
						onSubmit={submitLibraryDialog}
						onErrorClear={clearSaveDialogError}
					/>
				)}
				{canvasTemplateDialogOpen && (
					<SaveScopedDialog
						title={t('whiteboard', 'Save as canvas')}
						hint={t('whiteboard', 'Save a copy of this whiteboard as a canvas. New whiteboards created from it start with its content.')}
						nameLabel={t('whiteboard', 'Canvas name')}
						isAdmin={canSaveOrg}
						isSaving={isSavingDialog}
						error={saveDialogError}
						onClose={closeSaveDialogs}
						onSubmit={submitCanvasTemplateDialog}
						onErrorClear={clearSaveDialogError}
					/>
				)}
			</div>
		</div>
	)
}

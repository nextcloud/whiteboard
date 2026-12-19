/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/* eslint-disable no-console */
/* eslint-disable @typescript-eslint/no-explicit-any */

import { getGuestNickname } from '@nextcloud/auth'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'
import { useWhiteboardConfigStore } from './useWhiteboardConfigStore'
import { useCollaborationStore } from './useCollaborationStore'

const TOKEN_REFRESH_BUFFER = 90
const REFRESH_RETRY_DELAY = 30_000
// JWTConsts::EXPIRATION_TIME in Nextcloud, RECORDING_TOKEN_LIFETIME_SECONDS in the collaboration server
const TOKEN_LIFETIME = 15 * 60
// Every board request waits for the token, so a request that never ends must not hold them all
const TOKEN_REQUEST_TIMEOUT = 30_000

function isTokenFormatValid(token: string): boolean {
	const parts = token.split('.')
	return parts.length === 3 && !!parts[0] && !!parts[1] && !!parts[2]
}

/**
 * When a token expires by this device's clock. The times in the token come
 * from the server clock, which can differ from the device clock. A recording
 * token is issued a minute in the past, so exp - iat is longer than it lasts.
 *
 * @param payload - Payload of the token, received just now
 */
export function localTokenExpiry(payload: Pick<JwtPayload, 'iat' | 'exp'>): number {
	return Math.floor(Date.now() / 1000) + Math.min(payload.exp - payload.iat, TOKEN_LIFETIME)
}

/**
 * The nickname a guest gave in Talk or on the share page, sent with the token
 * request on a public link. The server ignores it for logged-in users.
 *
 * @param publicSharingToken - Token of the public link, if the board is opened through one
 */
function guestNicknameFor(publicSharingToken: string | null | undefined): string {
	return publicSharingToken ? (getGuestNickname() ?? '') : ''
}

/**
 * Asks Nextcloud for a token for a board; fails when the request does
 * not end within TOKEN_REQUEST_TIMEOUT
 *
 * @param fileId
 * @param publicSharingToken the share the board is open with
 * @param guestNickname guest display name sent in a header on a public link
 */
export async function requestBoardToken(
	fileId: number | string,
	publicSharingToken?: string | null,
	guestNickname = guestNicknameFor(publicSharingToken),
): Promise<string | null> {
	const url = generateUrl(`apps/whiteboard/${fileId}/token`) + (publicSharingToken ? `?publicSharingToken=${encodeURIComponent(publicSharingToken)}` : '')
	const controller = new AbortController()
	const timeout = setTimeout(() => controller.abort(), TOKEN_REQUEST_TIMEOUT)
	const response = await axios.get(url, {
		withCredentials: true,
		signal: controller.signal,
		headers: guestNickname ? { 'X-NC-Nickname': encodeURIComponent(guestNickname) } : {},
	}).finally(() => clearTimeout(timeout))
	const { token } = response.data as { token?: unknown }
	return typeof token === 'string' ? token : null
}

interface JwtPayload {
	userid: string
	fileId: number
	isFileReadOnly: boolean
	user: {
		id: string
		name: string
	}
	iat: number
	exp: number
}

interface JWTStore {
	tokens: Record<string, string>
	tokenExpiries: Record<string, number>
	// The guest nickname each token was requested with, a changed nickname needs a new token
	tokenNicknames: Record<string, string>
	// Tokens requested by this page. On a public link a stored token of an earlier page is not reused:
	// the server decides who the visitor is, and the visitor may have logged in since
	pageTokens: Record<string, boolean>
	autoRefreshTimers: Record<string, number>
	refreshPromise: Promise<string | null> | null

	getJWT: () => Promise<string | null>
	refreshJWT: () => Promise<string | null>
	executeWithJWT: <T>(apiCall: (token: string) => Promise<T>) => Promise<T>
	isTokenExpired: (roomId: string) => boolean
	isTokenForOtherGuestNickname: (nickname: string) => boolean
	parseJwt: (token: string) => JwtPayload | null
	validateJwtIntegrity: (token: string) => boolean
	setupAutoRefresh: (roomId: string, afterFailure?: boolean) => void
	clearAutoRefresh: (roomId: string) => void
	clearTokens: () => void
	dropToken: (roomId: string) => void
}

export const useJWTStore = create<JWTStore>()(
	persist(
		(set, get) => ({
			tokens: {},
			tokenExpiries: {},
			tokenNicknames: {},
			pageTokens: {},
			autoRefreshTimers: {},
			refreshPromise: null,
			parseJwt: (token) => {
				try {
					if (!isTokenFormatValid(token)) {
						console.error('[JWTStore] Invalid token format')
						return null
					}

					const base64Url = token.split('.')[1]
					const base64 = base64Url
						.replace(/-/g, '+')
						.replace(/_/g, '/')
					const jsonPayload = decodeURIComponent(
						atob(base64)
							.split('')
							.map(
								(c) =>
									'%'
									+ ('00' + c.charCodeAt(0).toString(16)).slice(
										-2,
									),
							)
							.join(''),
					)

					const payload = JSON.parse(jsonPayload)

					if (!payload || typeof payload !== 'object') {
						console.error('[JWTStore] Invalid token payload structure')
						return null
					}

					if (!payload.exp || !payload.iat || !payload.userid || payload.fileId === undefined) {
						console.error('[JWTStore] Token missing required fields', payload)
						return null
					}

					return payload
				} catch (e) {
					console.error('[JWTStore] Error parsing JWT:', e)
					return null
				}
			},

			validateJwtIntegrity: (token) => {
				try {
					if (!isTokenFormatValid(token)) {
						return false
					}

					const payload = get().parseJwt(token)
					if (!payload) {
						return false
					}

					// Check required fields are present and valid
					if (!payload.userid || typeof payload.userid !== 'string') {
						console.warn('[JWTStore] Token validation failed: invalid userid')
						return false
					}

					if (payload.fileId === undefined || typeof payload.fileId !== 'number') {
						console.warn('[JWTStore] Token validation failed: invalid fileId')
						return false
					}

					return true
				} catch (e) {
					console.error('[JWTStore] Error validating JWT integrity:', e)
					return false
				}
			},

			isTokenForOtherGuestNickname: (nickname) => {
				const { fileId, publicSharingToken } = useWhiteboardConfigStore.getState()
				return !!publicSharingToken && !!get().tokens[fileId] && (get().tokenNicknames[fileId] ?? '') !== nickname
			},

			isTokenExpired: (roomId) => {
				const { tokens, tokenExpiries } = get()
				const token = tokens[roomId]
				const expiry = tokenExpiries[roomId]

				if (!token || !expiry) {
					return true
				}

				const now = Math.floor(Date.now() / 1000)
				return now >= expiry - TOKEN_REFRESH_BUFFER
			},

			getJWT: async () => {
				const { fileId, publicSharingToken } = useWhiteboardConfigStore.getState()

				// Check if we have a persistent auth error - if so, don't try to get/refresh tokens
				const { authError } = useCollaborationStore.getState()

				if (authError.isPersistent) {
					console.warn('[JWTStore] Persistent auth error detected, working in local-only mode')
					useWhiteboardConfigStore.getState().setReadOnly(true)
					return null
				}

				const { tokens, isTokenExpired, setupAutoRefresh, validateJwtIntegrity } = get()
				const token = tokens[fileId]
				const fileIdStr = String(fileId)

				if (token) {
					// Use comprehensive validation instead of just parsing
					const isValid = validateJwtIntegrity(token)

					if (!isValid) {
						console.error('[JWTStore] Stored token failed integrity validation')
						console.log('[JWTStore] Clearing invalid token and refreshing')

						// Clear the invalid token immediately
						set((state) => {
							const newTokens = { ...state.tokens }
							const newExpiries = { ...state.tokenExpiries }
							delete newTokens[fileId]
							delete newExpiries[fileId]
							return {
								tokens: newTokens,
								tokenExpiries: newExpiries,
							}
						})

						// This could indicate JWT secret mismatch
						useCollaborationStore.getState().incrementAuthFailure(
							'jwt_secret_mismatch',
							'Stored JWT token failed integrity validation',
						)

						console.warn('[JWTStore] Invalid token cleared, enforcing read-only mode until refresh completes')
						useWhiteboardConfigStore.getState().setReadOnly(true)
						// Continue to refresh flow below
					} else if (!isTokenExpired(fileIdStr)
						&& (!publicSharingToken || get().pageTokens[fileId])
						&& (get().tokenNicknames[fileId] ?? '') === guestNicknameFor(publicSharingToken)) {
						// Token is valid and not expired, parse it to get payload
						const payload = get().parseJwt(token)

						if (!payload) {
							console.error('[JWTStore] Failed to parse valid token')
							useWhiteboardConfigStore.getState().setReadOnly(true)
						} else if (payload.fileId === fileId) {
							setupAutoRefresh(fileIdStr)

							if (payload.isFileReadOnly !== undefined) {
								console.log(`[JWTStore] Setting permissions from valid token: ${payload.isFileReadOnly ? 'read-only' : 'write'} access`)
								useWhiteboardConfigStore.getState().setReadOnly(payload.isFileReadOnly)
							}

							return token
						} else {
							console.error(`[JWTStore] Stored token is for fileId ${payload.fileId}, but requested fileId is ${fileId}`)
							// Clear mismatched token
							set((state) => {
								const newTokens = { ...state.tokens }
								const newExpiries = { ...state.tokenExpiries }
								delete newTokens[fileId]
								delete newExpiries[fileId]
								return {
									tokens: newTokens,
									tokenExpiries: newExpiries,
								}
							})
							useWhiteboardConfigStore.getState().setReadOnly(true)
						}
					} else {
						console.log('[JWTStore] Token is expired, was issued for another guest nickname or by an earlier page of a public link, clearing and refreshing')
						// Clear expired token to force refresh
						set((state) => {
							const newTokens = { ...state.tokens }
							const newExpiries = { ...state.tokenExpiries }
							delete newTokens[fileId]
							delete newExpiries[fileId]
							return {
								tokens: newTokens,
								tokenExpiries: newExpiries,
							}
						})
						console.warn('[JWTStore] Expired token cleared, enforcing read-only mode until refresh completes')
						useWhiteboardConfigStore.getState().setReadOnly(true)
					}
				}

				if (get().refreshPromise) {
					console.log('[JWTStore] Token refresh already in progress, waiting for it to complete')
					return get().refreshPromise
				}

				const refreshPromise = get().refreshJWT()
				set({ refreshPromise })

				try {
					const newToken = await refreshPromise
					if (newToken) {

						setupAutoRefresh(fileIdStr)
					}
					return newToken
				} finally {

					set({ refreshPromise: null })
				}
			},

			refreshJWT: async () => {
				const { fileId, publicSharingToken }
					= useWhiteboardConfigStore.getState()

				// Check if we have a persistent auth error - if so, don't try to refresh
				const { authError } = useCollaborationStore.getState()

				if (authError.isPersistent) {
					console.warn('[JWTStore] Persistent auth error detected, skipping token refresh')
					useWhiteboardConfigStore.getState().setReadOnly(true)
					return null
				}

				try {
					console.log(`[JWTStore] Refreshing JWT for room ${fileId}`)

					// Guests are shown with the name they gave in Talk or on the share page.
					// It goes in a header, so that it does not end up in access logs
					const guestNickname = guestNicknameFor(publicSharingToken)
					const token = await requestBoardToken(fileId, publicSharingToken, guestNickname)

					if (!token) {
						console.error(
							'[JWTStore] No token received from server',
						)
						return null
					}

					// Validate the token integrity
					const isValid = get().validateJwtIntegrity(token)
					if (!isValid) {
						console.error('[JWTStore] Refreshed token failed integrity validation')

						// This strongly suggests JWT secret mismatch between PHP and Node.js
						useCollaborationStore.getState().incrementAuthFailure(
							'jwt_secret_mismatch',
							'Refreshed JWT token failed integrity validation - possible secret mismatch',
						)

						// Set read-only mode immediately
						useWhiteboardConfigStore.getState().setReadOnly(true)
						return null
					}

					const payload = get().parseJwt(token)
					if (!payload) {
						console.error('[JWTStore] Failed to parse validated token')
						return null
					}

					// Validate that the token is for the correct file
					if (payload.fileId !== fileId) {
						console.error(
							`[JWTStore] Token fileId (${payload.fileId}) doesn't match requested fileId (${fileId})`,
						)
						return null
					}

					const expiry = localTokenExpiry(payload)
					set((state) => ({
						tokens: {
							...state.tokens,
							[fileId]: token,
						},
						tokenExpiries: {
							...state.tokenExpiries,
							[fileId]: expiry,
						},
						tokenNicknames: {
							...state.tokenNicknames,
							[fileId]: guestNickname,
						},
						pageTokens: {
							...state.pageTokens,
							[fileId]: true,
						},
					}))

					console.log(
						`[JWTStore] JWT refreshed for room ${fileId}, expires at ${new Date(expiry * 1000).toISOString()}`,
					)

					// Only clear auth errors if this was not a JWT secret mismatch
					// If it was a JWT secret mismatch, the new token will also fail validation
					const { authError } = useCollaborationStore.getState()
					if (authError.type !== 'jwt_secret_mismatch') {
						useCollaborationStore.getState().clearAuthError()
					}

					// Update read-only state based on the new JWT
					if (payload.isFileReadOnly !== undefined) {
						console.log(`[JWTStore] JWT indicates ${payload.isFileReadOnly ? 'read-only' : 'write'} access`)
						useWhiteboardConfigStore.getState().setReadOnly(payload.isFileReadOnly)
					}

					return token
				} catch (error) {
					console.error('[JWTStore] Error refreshing JWT:', error)

					// Track authentication failures for better error detection
					if (error instanceof Error && 'response' in error && error.response) {
						const status = (error.response as any).status
						if (status === 404) {
							// Stops every further token request for a board that was deleted or is no longer shared,
							// unless another board was opened while this request ran
							if (useWhiteboardConfigStore.getState().fileId === fileId) {
								useCollaborationStore.getState().setAuthError({
									type: 'not_found',
									message: 'Whiteboard not found during token refresh',
									isPersistent: true,
								})
								useWhiteboardConfigStore.getState().setReadOnly(true)
							}
							return null
						}
						if (status === 401 || status === 403) {
							console.warn('[JWTStore] Authentication error during token refresh')
							useCollaborationStore.getState().incrementAuthFailure(
								'unauthorized',
								'Authentication failed during token refresh',
							)
						}
					}

					// Log network errors but continue with the same error handling
					if (error instanceof Error
						&& (error.message.includes('Network Error')
						 || error.message.includes('Failed to fetch')
						 || error.message.includes('timeout'))) {
						console.log('[JWTStore] Network error detected during token refresh')
					}

					// Return existing token if available, with proper validation
					const existingToken = get().tokens[fileId]
					if (existingToken) {
						// Always validate the token before using it after a refresh failure
						const payload = get().parseJwt(existingToken)
						if (!payload) {
							console.warn('[JWTStore] Invalid token after refresh failure, enforcing read-only mode')
							useWhiteboardConfigStore.getState().setReadOnly(true)
						} else {
							// Token is structurally valid, apply its permissions
							if (payload.isFileReadOnly !== undefined) {
								console.log(`[JWTStore] Setting permissions from fallback token: ${payload.isFileReadOnly ? 'read-only' : 'write'} access`)
								useWhiteboardConfigStore.getState().setReadOnly(payload.isFileReadOnly)
							}
						}
						console.log('[JWTStore] Using existing token after refresh failure')
						return existingToken
					}

					// No token available, default to read-only mode
					console.warn('[JWTStore] No token available after refresh failure, enforcing read-only mode')
					useWhiteboardConfigStore.getState().setReadOnly(true)
					return null
				}
			},

			executeWithJWT: async (apiCall) => {
				try {
					const token = await get().getJWT()

					if (!token) {
						// Default to read-only mode if no token is available
						console.warn('[JWTStore] No token available for API call, enforcing read-only mode')
						useWhiteboardConfigStore.getState().setReadOnly(true)
						throw new Error('Failed to obtain JWT token')
					}

					const result = await apiCall(token)

					// Only clear auth errors if this was not a JWT secret mismatch
					const { authError } = useCollaborationStore.getState()
					if (authError.type !== 'jwt_secret_mismatch') {
						useCollaborationStore.getState().clearAuthError()
					}

					return result
				} catch (error) {
					// Handle authentication errors (401/403)
					if (
						error instanceof Error
						&& 'response' in error
						&& error.response
						&& (error.response as any).status !== undefined
						&& ((error.response as any).status === 401
							|| (error.response as any).status === 403)
					) {
						// Authentication error indicates the token is invalid
						// Set read-only mode as a security precaution
						console.warn('[JWTStore] Authentication error, enforcing read-only mode')
						useWhiteboardConfigStore.getState().setReadOnly(true)

						// Track authentication failure for better error detection
						const status = (error.response as any).status
						const errorType = status === 401 ? 'token_expired' : 'unauthorized'
						useCollaborationStore.getState().incrementAuthFailure(
							errorType,
							`Authentication failed with status ${status}`,
						)

						// Check if we have a persistent auth error before attempting refresh
						const { authError } = useCollaborationStore.getState()
						if (authError.isPersistent) {
							console.warn('[JWTStore] Persistent auth error detected, not attempting token refresh')
							useWhiteboardConfigStore.getState().setReadOnly(true)
							throw new Error('Persistent authentication error - working in local-only mode')
						}

						// Always attempt to refresh the token regardless of connection state
						console.log(
							'[JWTStore] Token expired or invalid, refreshing and retrying...',
						)

						// If a refresh is already in progress, wait for it to complete
						if (get().refreshPromise) {
							console.log('[JWTStore] Token refresh already in progress, waiting for it to complete')
							const newToken = await get().refreshPromise
							if (!newToken) {
								throw new Error('Failed to refresh JWT token')
							}
							return await apiCall(newToken)
						}

						// Start a new refresh
						const refreshPromise = get().refreshJWT()
						set({ refreshPromise })

						try {
							const newToken = await refreshPromise
							if (!newToken) {
								throw new Error('Failed to refresh JWT token')
							}
							return await apiCall(newToken)
						} finally {
							// Clear the promise when done
							set({ refreshPromise: null })
						}
					}

					throw error
				}
			},

			setupAutoRefresh: (roomId, afterFailure = false) => {
				const { autoRefreshTimers, tokenExpiries, refreshJWT } = get()

				// Clear any existing timer for this room
				if (autoRefreshTimers[roomId]) {
					clearTimeout(autoRefreshTimers[roomId])
				}

				// Get expiry time for this token
				const expiry = tokenExpiries[roomId]
				if (!expiry) {
					console.log(`[JWTStore] No expiry found for room ${roomId}, skipping auto-refresh setup`)
					return
				}

				// Calculate time until refresh (expiry - buffer)
				const now = Math.floor(Date.now() / 1000)
				const timeUntilRefresh = afterFailure
					? REFRESH_RETRY_DELAY
					: Math.max(0, (expiry - TOKEN_REFRESH_BUFFER - now) * 1000)

				console.log(`[JWTStore] Setting up auto-refresh for room ${roomId} in ${Math.round(timeUntilRefresh / 1000)} seconds (at ${new Date(Date.now() + timeUntilRefresh).toISOString()})`)

				// Set up the timer
				const timerId = window.setTimeout(async () => {
					console.log(`[JWTStore] Auto-refresh timer triggered for room ${roomId}`)

					// Check if we have a persistent auth error before auto-refreshing
					const { authError } = useCollaborationStore.getState()
					if (authError.isPersistent) {
						console.warn('[JWTStore] Persistent auth error detected, skipping auto-refresh')
						return
					}

					await refreshJWT()

					// A failed refresh keeps the old expiry, which would fire this timer again right away
					get().setupAutoRefresh(roomId, get().tokenExpiries[roomId] === expiry)
				}, timeUntilRefresh)

				// Store the timer ID
				set((state) => ({
					autoRefreshTimers: {
						...state.autoRefreshTimers,
						[roomId]: timerId,
					},
				}))
			},

			clearAutoRefresh: (roomId) => {
				const { autoRefreshTimers } = get()

				// Clear the timer if it exists
				if (autoRefreshTimers[roomId]) {
					clearTimeout(autoRefreshTimers[roomId])

					// Remove the timer from state
					set((state) => {
						const newTimers = { ...state.autoRefreshTimers }
						delete newTimers[roomId]
						return { autoRefreshTimers: newTimers }
					})

					console.log(`[JWTStore] Cleared auto-refresh timer for room ${roomId}`)
				}
			},

			dropToken: (roomId) => {
				set((state) => {
					const tokens = { ...state.tokens }
					const tokenExpiries = { ...state.tokenExpiries }
					const tokenNicknames = { ...state.tokenNicknames }
					const pageTokens = { ...state.pageTokens }
					delete tokens[roomId]
					delete tokenExpiries[roomId]
					delete tokenNicknames[roomId]
					delete pageTokens[roomId]
					return { tokens, tokenExpiries, tokenNicknames, pageTokens }
				})
			},

			clearTokens: () => {
				const { autoRefreshTimers } = get()

				// Clear all auto-refresh timers
				Object.values(autoRefreshTimers).forEach(timerId => {
					clearTimeout(timerId)
				})

				// Reset the store state
				set({
					tokens: {},
					tokenExpiries: {},
					tokenNicknames: {},
					pageTokens: {},
					autoRefreshTimers: {},
				})

				console.log('[JWTStore] All tokens and timers cleared')
			},
		}),
		{
			name: 'jwt-storage',
			storage: createJSONStorage(() => localStorage),
			version: 3, // Increment this to invalidate old stored tokens
			partialize: (state) => ({
				tokens: state.tokens,
				tokenExpiries: state.tokenExpiries,
				tokenNicknames: state.tokenNicknames,
				// Don't persist timer IDs or refresh promises as they're not valid across sessions
				autoRefreshTimers: {},
				refreshPromise: null,
			}),
			migrate: (persistedState: any, version: number) => {
				// Clear tokens if version changes
				if (version < 3) {
					console.log('[JWTStore] Storage version changed, clearing old tokens')
					return {
						tokens: {},
						tokenExpiries: {},
						tokenNicknames: {},
						autoRefreshTimers: {},
						refreshPromise: null,
					}
				}
				return persistedState
			},
		},
	),
)

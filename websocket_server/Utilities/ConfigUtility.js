/**
 * SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/* eslint-disable no-console */

import dotenv from 'dotenv'
import fs from 'fs'
import {
	DEFAULT_NEXTCLOUD_URL,
	DEFAULT_PORT,
	DEFAULT_STORAGE_STRATEGY,
	DEFAULT_FORCE_CLOSE_TIMEOUT,
	DEFAULT_REDIS_URL,
	DEFAULT_CACHED_TOKEN_TTL,
	DEFAULT_COMPRESSION_ENABLED,
	DEFAULT_HOST,
	DEFAULT_SESSION_TTL,
	DEFAULT_RECORDING_DISCONNECT_GRACE_MS,
	DEFAULT_RECORDING_ENABLED,
} from './ConstantsUtility.js'
import GeneralUtility from './GeneralUtility.js'
import { createRequire } from 'module'

dotenv.config()

const require = createRequire(import.meta.url)

let jwtSecretFromFile = null

/**
 * Read the JWT secret from JWT_SECRET_KEY_FILE, for example a Docker secret
 */
function readJwtSecretFile() {
	if (jwtSecretFromFile === null) {
		const path = process.env.JWT_SECRET_KEY_FILE
		let secret
		try {
			secret = fs.readFileSync(path, 'utf8').replace(/[\r\n]+$/, '')
		} catch (error) {
			throw new Error(`[FATAL] Cannot read JWT_SECRET_KEY_FILE ${path}: ${error.message}`, { cause: error })
		}
		if (!secret) {
			throw new Error(`[FATAL] JWT_SECRET_KEY_FILE ${path} is empty.`)
		}
		jwtSecretFromFile = secret
	}
	return jwtSecretFromFile
}

/**
 * Parse the comma separated NEXTCLOUD_ADDITIONAL_URLS. An invalid entry is reported and left out,
 * so a typo does not break every request.
 *
 * @param {string} value Value of the environment variable
 * @return {string[]} Normalized http(s) URLs
 */
function parseAdditionalUrls(value) {
	return value
		.split(',')
		.map((url) => url.trim())
		.filter((url) => url !== '')
		.filter((url) => {
			const valid = URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol)
			if (!valid) {
				console.warn(`[Config] Ignoring invalid entry in NEXTCLOUD_ADDITIONAL_URLS, expected an http:// or https:// URL: ${url}`)
			}
			return valid
		})
		.map((url) => GeneralUtility.normalizeUrlPath(url))
}

const Config = {
	IS_TEST_ENV: process.env.NODE_ENV === 'test',

	PORT: process.env.PORT || DEFAULT_PORT,

	HOST: process.env.HOST || DEFAULT_HOST,

	USE_TLS: GeneralUtility.parseBooleanFromEnv(process.env.TLS),

	TLS_KEY_PATH: process.env.TLS_KEY || null,

	TLS_CERT_PATH: process.env.TLS_CERT || null,

	STORAGE_STRATEGY: process.env.STORAGE_STRATEGY || DEFAULT_STORAGE_STRATEGY,

	REDIS_URL: process.env.REDIS_URL || DEFAULT_REDIS_URL,

	FORCE_CLOSE_TIMEOUT: process.env.FORCE_CLOSE_TIMEOUT || DEFAULT_FORCE_CLOSE_TIMEOUT,

	METRICS_TOKEN: process.env.METRICS_TOKEN || null,

	MAX_UPLOAD_FILE_SIZE: process.env.MAX_UPLOAD_FILE_SIZE * (1e6) || 2e6,

	CACHED_TOKEN_TTL: Number(process.env.CACHED_TOKEN_TTL || DEFAULT_CACHED_TOKEN_TTL),

	SESSION_TTL: Number(process.env.SESSION_TTL || DEFAULT_SESSION_TTL),

	// WebSocket compression setting
	COMPRESSION_ENABLED: process.env.COMPRESSION_ENABLED !== undefined
		? GeneralUtility.parseBooleanFromEnv(process.env.COMPRESSION_ENABLED)
		: DEFAULT_COMPRESSION_ENABLED,

	get JWT_SECRET_KEY() {
		if (process.env.JWT_SECRET_KEY && process.env.JWT_SECRET_KEY_FILE) {
			throw new Error('[FATAL] Set either JWT_SECRET_KEY or JWT_SECRET_KEY_FILE, not both.')
		}

		const secret = process.env.JWT_SECRET_KEY_FILE ? readJwtSecretFile() : process.env.JWT_SECRET_KEY
		if (!secret) {
			throw new Error(
				'[FATAL] JWT_SECRET_KEY environment variable is required but not set. '
				+ 'Generate one with: openssl rand -hex 32',
			)
		}

		return secret
	},

	get NEXTCLOUD_URL() {
		return GeneralUtility.normalizeUrlPath(process.env.NEXTCLOUD_URL || DEFAULT_NEXTCLOUD_URL)
	},

	// Other hostnames of the same Nextcloud, comma separated (e.g. an internal and an external name)
	NEXTCLOUD_ADDITIONAL_URLS: parseAdditionalUrls(process.env.NEXTCLOUD_ADDITIONAL_URLS || ''),

	get CORS_ORIGINS() {
		const origins = []
		for (const url of [this.NEXTCLOUD_URL, ...this.NEXTCLOUD_ADDITIONAL_URLS]) {
			const fullUrl = new URL(url)
			const baseOrigin = `${fullUrl.protocol}//${fullUrl.host}`
			for (const origin of [url, baseOrigin]) {
				if (!origins.includes(origin)) {
					origins.push(origin)
				}
			}
		}

		return origins
	},

	// Recording configuration
	RECORDING_ENABLED: process.env.RECORDING_ENABLED !== undefined
		? GeneralUtility.parseBooleanFromEnv(process.env.RECORDING_ENABLED)
		: DEFAULT_RECORDING_ENABLED,
	NEXTCLOUD_UPLOAD_ENABLED: GeneralUtility.parseBooleanFromEnv(process.env.NEXTCLOUD_UPLOAD_ENABLED),
	CLEANUP_LOCAL_RECORDINGS: GeneralUtility.parseBooleanFromEnv(process.env.CLEANUP_LOCAL_RECORDINGS),
	RECORDINGS_DIR: process.env.RECORDINGS_DIR || null,
	RECORDING_DISCONNECT_GRACE_MS: Number.isFinite(Number(process.env.RECORDING_DISCONNECT_GRACE_MS))
		? Number(process.env.RECORDING_DISCONNECT_GRACE_MS)
		: DEFAULT_RECORDING_DISCONNECT_GRACE_MS,

	// Chrome detection for puppeteer-core
	get CHROME_EXECUTABLE_PATH() {
		// If explicitly set via environment variable, use it
		if (process.env.CHROME_EXECUTABLE_PATH) {
			return process.env.CHROME_EXECUTABLE_PATH
		}

		// Common Chrome/Chromium installation paths by platform
		const platform = process.platform
		const possiblePaths = []

		if (platform === 'darwin') {
			// macOS
			possiblePaths.push(
				'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
				'/Applications/Chromium.app/Contents/MacOS/Chromium',
				'/usr/bin/google-chrome-stable',
				'/usr/bin/chromium-browser',
			)
		} else if (platform === 'linux') {
			// Linux
			possiblePaths.push(
				'/usr/bin/google-chrome-stable',
				'/usr/bin/google-chrome',
				'/usr/bin/chromium-browser',
				'/usr/bin/chromium',
				'/snap/bin/chromium',
				'/opt/google/chrome/chrome',
			)
		} else if (platform === 'win32') {
			// Windows
			possiblePaths.push(
				'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
				'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
				'C:\\Program Files\\Chromium\\Application\\chromium.exe',
				'C:\\Program Files (x86)\\Chromium\\Application\\chromium.exe',
				'C:\\Users\\' + process.env.USERNAME + '\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
			)
		}

		// Check each path and return the first one that exists
		for (const chromePath of possiblePaths) {
			if (fs.existsSync(chromePath)) {
				console.log(`[Config] Found Chrome at: ${chromePath}`)
				return chromePath
			}
		}

		// Fallback to Playwright Chromium if installed
		try {
			const { chromium } = require('playwright-core')
			const pwPath = chromium.executablePath()
			if (pwPath && fs.existsSync(pwPath)) {
				console.log(`[Config] Using Playwright Chromium at: ${pwPath}`)
				return pwPath
			}
		} catch (error) {
			console.warn('[Config] Playwright Chromium lookup failed:', error?.message || error)
		}

		console.warn('[Config] No Chromium found. Set CHROME_EXECUTABLE_PATH to a valid browser binary.')
		return undefined
	},
}

export default Config

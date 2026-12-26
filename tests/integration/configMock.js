const defaultMockValues = {
	IS_TEST_ENV: true,
	USE_TLS: false,
	TLS_KEY_PATH: null,
	TLS_CERT_PATH: null,
	STORAGE_STRATEGY: 'lru',
	REDIS_URL: null,
	FORCE_CLOSE_TIMEOUT: 60 * 1000,
	METRICS_TOKEN: null,
	JWT_SECRET_KEY: null,
	MAX_UPLOAD_FILE_SIZE: 2e6,
	PORT: '3002',
	HOST: '0.0.0.0',
	NEXTCLOUD_URL: 'http://localhost:3002',
	NEXTCLOUD_ADDITIONAL_URLS: [],
	CACHED_TOKEN_TTL: 10 * 60 * 1000,
	// WebSocket compression setting
	COMPRESSION_ENABLED: true,
	SESSION_TTL: 6 * 60 * 60 * 1000,
	NEXTCLOUD_UPLOAD_ENABLED: false,
	CLEANUP_LOCAL_RECORDINGS: false,
	RECORDINGS_DIR: null,
	RECORDING_ENABLED: true,
}

export function createConfigMock(customValues = {}) {
	const mockValues = { ...defaultMockValues, ...customValues }

	const computedProperties = {
		get JWT_SECRET_KEY() {
			return mockValues.JWT_SECRET_KEY
		},
		get NEXTCLOUD_URL() {
			return mockValues.NEXTCLOUD_URL
		},
		get CORS_ORIGINS() {
			const origins = []
			for (const url of [mockValues.NEXTCLOUD_URL, ...mockValues.NEXTCLOUD_ADDITIONAL_URLS]) {
				try {
					const fullUrl = new URL(url)
					for (const origin of [url, `${fullUrl.protocol}//${fullUrl.host}`]) {
						if (!origins.includes(origin)) {
							origins.push(origin)
						}
					}
				} catch {
					origins.push(url)
				}
			}
			return origins
		},
	}

	const mockConfig = {
		...mockValues,
		...computedProperties,
	}

	return mockConfig
}

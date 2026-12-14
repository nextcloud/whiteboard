/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// Deletes the field only while it still holds the expected value, so an entry
// rewritten since it was read is kept. It touches one key, as Redis Cluster needs.
const DELETE_INDEX_ENTRY_IF_EQUALS = `
if redis.call('HGET', KEYS[1], ARGV[1]) == ARGV[2] then
	return redis.call('HDEL', KEYS[1], ARGV[1])
end
return 0
`

export default class RoomStateStore {

	constructor({ redisClient = null, prefix = 'state_', defaultTtlMs = null } = {}) {
		this.redisClient = redisClient
		this.prefix = prefix
		this.defaultTtlMs = defaultTtlMs
		this.memoryStore = new Map()
		this.memoryHashes = new Map()
		this.memoryIndexes = new Map()
	}

	shouldUseRedis() {
		return !!this.redisClient
	}

	#fullKey(key) {
		return `${this.prefix}${key}`
	}

	#expiresAt(ttlMs) {
		if (!ttlMs) return null
		return Date.now() + ttlMs
	}

	#ttlSeconds(ttlMs) {
		if (!ttlMs) return null
		return Math.max(1, Math.ceil(ttlMs / 1000))
	}

	#isExpired(expiresAt) {
		return expiresAt !== null && Date.now() >= expiresAt
	}

	#stringify(value) {
		return JSON.stringify(value)
	}

	#parse(value) {
		try {
			return JSON.parse(value)
		} catch (e) {
			return null
		}
	}

	async setIndexEntry(key, field, value) {
		const fullKey = this.#fullKey(key)
		const raw = this.#stringify(value)

		if (this.shouldUseRedis()) {
			try {
				await this.redisClient.hSet(fullKey, String(field), raw)
				return
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					return
				}
				throw error
			}
		}

		const entries = this.memoryIndexes.get(fullKey) || new Map()
		entries.set(String(field), raw)
		this.memoryIndexes.set(fullKey, entries)
	}

	async getIndexEntryRaw(key, field) {
		const fullKey = this.#fullKey(key)

		if (this.shouldUseRedis()) {
			try {
				return await this.redisClient.hGet(fullKey, String(field)) ?? null
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					return null
				}
				throw error
			}
		}

		return this.memoryIndexes.get(fullKey)?.get(String(field)) ?? null
	}

	async getIndexEntries(key) {
		const fullKey = this.#fullKey(key)
		let raws

		if (this.shouldUseRedis()) {
			try {
				raws = Object.entries(await this.redisClient.hGetAll(fullKey))
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					return []
				}
				throw error
			}
		} else {
			raws = Array.from(this.memoryIndexes.get(fullKey) || [])
		}

		return raws
			.map(([field, raw]) => ({ field, raw, value: this.#parse(raw) }))
			.filter((entry) => entry.value !== null)
	}

	async deleteIndexEntryIfEquals(key, field, expectedRaw) {
		const fullKey = this.#fullKey(key)

		if (this.shouldUseRedis()) {
			try {
				const removed = await this.redisClient.eval(DELETE_INDEX_ENTRY_IF_EQUALS, {
					keys: [fullKey],
					arguments: [String(field), expectedRaw],
				})
				return removed === 1
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					return false
				}
				throw error
			}
		}

		const entries = this.memoryIndexes.get(fullKey)
		if (entries?.get(String(field)) !== expectedRaw) {
			return false
		}
		entries.delete(String(field))
		if (entries.size === 0) {
			this.memoryIndexes.delete(fullKey)
		}
		return true
	}

	async getValue(key, { isStale } = {}) {
		const fullKey = this.#fullKey(key)

		if (this.shouldUseRedis()) {
			try {
				const raw = await this.redisClient.get(fullKey)
				if (!raw) return null
				const value = this.#parse(raw)
				if (isStale && value && await isStale(value)) {
					await this.redisClient.del(fullKey)
					return null
				}
				return value
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					return null
				}
				throw error
			}
		}

		const entry = this.memoryStore.get(fullKey)
		if (!entry || this.#isExpired(entry.expiresAt)) {
			this.memoryStore.delete(fullKey)
			return null
		}
		if (isStale && entry.value && await isStale(entry.value)) {
			this.memoryStore.delete(fullKey)
			return null
		}
		return entry.value
	}

	async setValue(key, value, { ttlMs } = {}) {
		const fullKey = this.#fullKey(key)
		const ttlToUse = ttlMs || this.defaultTtlMs

		if (this.shouldUseRedis()) {
			try {
				const serialized = this.#stringify(value)
				const ttlSeconds = this.#ttlSeconds(ttlToUse)
				if (ttlSeconds) {
					await this.redisClient.set(fullKey, serialized, { EX: ttlSeconds })
				} else {
					await this.redisClient.set(fullKey, serialized)
				}
				return
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					console.error('Client closed during setValue')
					return
				}
				throw error
			}
		}

		this.memoryStore.set(fullKey, {
			value,
			expiresAt: this.#expiresAt(ttlToUse),
		})
	}

	async deleteValue(key) {
		const fullKey = this.#fullKey(key)

		if (this.shouldUseRedis()) {
			try {
				await this.redisClient.del(fullKey)
				return
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					console.error('Client closed during deleteValue')
					return
				}
				throw error
			}
		}

		this.memoryStore.delete(fullKey)
	}

	async setValueIfNotExists(key, value, { ttlMs } = {}) {
		const fullKey = this.#fullKey(key)
		const ttlToUse = ttlMs || this.defaultTtlMs

		if (this.shouldUseRedis()) {
			try {
				const serialized = this.#stringify(value)
				const ttlSeconds = this.#ttlSeconds(ttlToUse)
				const options = { NX: true }
				if (ttlSeconds) {
					options.EX = ttlSeconds
				}
				const result = await this.redisClient.set(fullKey, serialized, options)
				return result === 'OK'
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					return false
				}
				throw error
			}
		}

		if (this.memoryStore.has(fullKey)) {
			const entry = this.memoryStore.get(fullKey)
			if (!this.#isExpired(entry.expiresAt)) {
				return false
			}
		}

		this.memoryStore.set(fullKey, {
			value,
			expiresAt: this.#expiresAt(ttlToUse),
		})
		return true
	}

	async getHash(key, { isStale } = {}) {
		const fullKey = this.#fullKey(key)

		if (this.shouldUseRedis()) {
			try {
				const raw = await this.redisClient.hGetAll(fullKey)
				const parsed = {}
				const staleFields = []

				for (const [field, value] of Object.entries(raw)) {
					const parsedValue = this.#parse(value)
					if (isStale && parsedValue && await isStale(parsedValue, field)) {
						staleFields.push(field)
						continue
					}
					if (parsedValue !== null) {
						parsed[field] = parsedValue
					}
				}

				if (staleFields.length > 0) {
					await this.redisClient.hDel(fullKey, staleFields)
				}

				return parsed
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					return {}
				}
				throw error
			}
		}

		const entry = this.memoryHashes.get(fullKey)
		if (!entry || this.#isExpired(entry.expiresAt)) {
			this.memoryHashes.delete(fullKey)
			return {}
		}

		const result = {}
		const staleFields = []
		for (const [field, value] of entry.map.entries()) {
			if (isStale && value && await isStale(value, field)) {
				staleFields.push(field)
				continue
			}
			result[field] = value
		}
		staleFields.forEach(field => entry.map.delete(field))
		return result
	}

	async setHash(key, entries, { ttlMs } = {}) {
		const fullKey = this.#fullKey(key)
		const ttlToUse = ttlMs || this.defaultTtlMs

		if (this.shouldUseRedis()) {
			try {
				const serialized = {}
				for (const [field, value] of Object.entries(entries || {})) {
					serialized[field] = this.#stringify(value)
				}
				if (Object.keys(serialized).length > 0) {
					await this.redisClient.hSet(fullKey, serialized)
					const ttlSeconds = this.#ttlSeconds(ttlToUse)
					if (ttlSeconds) {
						await this.redisClient.expire(fullKey, ttlSeconds)
					}
				} else {
					await this.redisClient.del(fullKey)
				}
				return
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					console.error('Client closed during setHash')
					return
				}
				throw error
			}
		}

		if (!entries || Object.keys(entries).length === 0) {
			this.memoryHashes.delete(fullKey)
			return
		}
		const map = new Map()
		for (const [field, value] of Object.entries(entries)) {
			map.set(field, value)
		}
		this.memoryHashes.set(fullKey, {
			map,
			expiresAt: this.#expiresAt(ttlToUse),
		})
	}

	async setHashEntry(key, field, value, { ttlMs } = {}) {
		const fullKey = this.#fullKey(key)
		const ttlToUse = ttlMs || this.defaultTtlMs

		if (this.shouldUseRedis()) {
			try {
				await this.redisClient.hSet(fullKey, field, this.#stringify(value))
				const ttlSeconds = this.#ttlSeconds(ttlToUse)
				if (ttlSeconds) {
					await this.redisClient.expire(fullKey, ttlSeconds)
				}
				return
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					console.error('Client closed during setHashEntry')
					return
				}
				throw error
			}
		}

		const entry = this.memoryHashes.get(fullKey) || {
			map: new Map(),
			expiresAt: null,
		}
		entry.map.set(field, value)
		entry.expiresAt = this.#expiresAt(ttlToUse)
		this.memoryHashes.set(fullKey, entry)
	}

	async deleteHashEntry(key, field) {
		const fullKey = this.#fullKey(key)

		if (this.shouldUseRedis()) {
			try {
				const removed = await this.redisClient.hDel(fullKey, field)
				const remaining = await this.redisClient.hLen(fullKey)
				if (remaining === 0) {
					await this.redisClient.del(fullKey)
				}
				return removed > 0
			} catch (error) {
				if (this.#isClientClosedError(error)) {
					return false
				}
				throw error
			}
		}

		const entry = this.memoryHashes.get(fullKey)
		if (!entry) return false
		const removed = entry.map.delete(field)
		if (entry.map.size === 0) {
			this.memoryHashes.delete(fullKey)
		}
		return removed
	}

	#isClientClosedError(error) {
		return error?.name === 'ClientClosedError' || error?.message?.includes('The client is closed')
	}

}

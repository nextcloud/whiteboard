/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/* eslint-disable no-console */

import crypto from 'crypto'

const ACTIVE_ENTRIES_KEY = 'cluster:active'

export default class ClusterService {

	constructor({
		redisClient,
		roomStateStore,
		nodeId,
		sessionTtl,
		heartbeatTtlMs = 15000,
		heartbeatKeyPrefix = 'node:',
	} = {}) {
		this.redisClient = redisClient
		this.roomStateStore = roomStateStore
		this.nodeId = nodeId
		this.sessionTtl = sessionTtl
		this.heartbeatTtlMs = heartbeatTtlMs
		this.heartbeatKeyPrefix = heartbeatKeyPrefix
		this.onSweep = null

		this.heartbeatKey = this.buildHeartbeatKey(this.nodeId)
		this.heartbeatInterval = null
		this.stateSweepInterval = null
	}

	shouldUseRedis() {
		return !!this.redisClient
	}

	getPresentationKey(roomId) {
		return `room:${roomId}:presentation`
	}

	getRecordingKey(roomId) {
		return `room:${roomId}:recording`
	}

	getRoomSyncerKey(roomId) {
		return `room:${roomId}:syncer`
	}

	buildHeartbeatKey(nodeId) {
		return `${this.heartbeatKeyPrefix}${nodeId}:heartbeat`
	}

	isClientClosedError(error) {
		return error?.name === 'ClientClosedError' || error?.message?.includes('The client is closed')
	}

	setSweepHandler(handler) {
		this.onSweep = handler
	}

	async start() {
		await this.startHeartbeat()
		this.startStateSweeper()
	}

	async stop() {
		await this.stopStateSweeper()
		await this.stopHeartbeat()
	}

	async startHeartbeat() {
		if (!this.shouldUseRedis() || this.heartbeatInterval) {
			return
		}

		const ttlSeconds = Math.max(1, Math.ceil(this.heartbeatTtlMs / 1000))
		const writeHeartbeat = async () => {
			try {
				await this.redisClient.set(this.heartbeatKey, 'alive', { EX: ttlSeconds })
			} catch (error) {
				if (this.isClientClosedError(error)) {
					return
				}
				console.error('Failed to write heartbeat:', error)
			}
		}

		await writeHeartbeat()
		this.heartbeatInterval = setInterval(writeHeartbeat, Math.max(1000, this.heartbeatTtlMs / 3))
	}

	async stopHeartbeat() {
		if (this.heartbeatInterval) {
			clearInterval(this.heartbeatInterval)
			this.heartbeatInterval = null
		}
		if (this.shouldUseRedis()) {
			try {
				await this.redisClient.del(this.heartbeatKey)
			} catch (error) {
				if (this.isClientClosedError(error)) {
					return
				}
				console.error('Failed to remove heartbeat key:', error)
			}
		}
	}

	startStateSweeper() {
		if (!this.shouldUseRedis() || this.stateSweepInterval) {
			return
		}
		const intervalMs = Math.max(2000, Math.floor(this.heartbeatTtlMs / 2))
		this.stateSweepInterval = setInterval(() => {
			this.runSweep().catch((error) => {
				console.error('Failed to sweep cluster state:', error)
			})
		}, intervalMs)
	}

	async stopStateSweeper() {
		if (this.stateSweepInterval) {
			clearInterval(this.stateSweepInterval)
			this.stateSweepInterval = null
		}
	}

	async runSweep() {
		if (!this.shouldUseRedis()) return

		const lockKey = 'cluster:sweep:lock'
		const locked = await this.redisClient.set(lockKey, this.nodeId, {
			NX: true,
			EX: 30,
		})

		if (locked !== 'OK') {
			return
		}

		try {
			const results = await this.sweep()
			if (this.onSweep) {
				await this.onSweep(results)
			}
		} finally {
			await this.redisClient.del(lockKey).catch(() => {})
		}
	}

	async isNodeAlive(nodeId) {
		if (!this.shouldUseRedis() || !nodeId) {
			return true
		}
		try {
			const exists = await this.redisClient.exists(this.buildHeartbeatKey(nodeId))
			return exists === 1
		} catch (error) {
			if (this.isClientClosedError(error)) {
				console.error('Client closed during heartbeat check for', nodeId)
				return false
			}
			console.error('Failed to check node heartbeat:', error)
			return false
		}
	}

	async listActiveRooms() {
		const entries = await this.roomStateStore.getIndexEntries(ACTIVE_ENTRIES_KEY)
		return [...new Set(entries.map(({ value }) => value.r))]
	}

	#presentationField(roomId) {
		return `p:${roomId}`
	}

	#recordingField(roomId, userId) {
		return `r:${roomId}\0${userId}`
	}

	#syncerField(roomId) {
		return `s:${roomId}`
	}

	// Called after the state key is written. The fresh token makes the entry
	// differ from any copy read earlier, so a pending removal of that copy fails.
	async #trackEntry(field, { kind, roomId, userId, nodeId }) {
		await this.roomStateStore.setIndexEntry(ACTIVE_ENTRIES_KEY, field, {
			k: kind,
			r: String(roomId),
			...(userId === undefined ? {} : { u: String(userId) }),
			n: nodeId,
			e: this.sessionTtl ? Date.now() + this.sessionTtl : null,
			t: crypto.randomUUID(),
		})
	}

	async #untrackEntry(field, clearState) {
		const expected = await this.roomStateStore.getIndexEntryRaw(ACTIVE_ENTRIES_KEY, field)
		const result = await clearState()
		if (expected !== null) {
			await this.roomStateStore.deleteIndexEntryIfEquals(ACTIVE_ENTRIES_KEY, field, expected)
		}
		return result
	}

	async getPresentation(roomId) {
		return this.roomStateStore.getValue(this.getPresentationKey(roomId), {
			isStale: async (value) => value?.nodeId && !(await this.isNodeAlive(value.nodeId)),
		})
	}

	async setPresentation(roomId, session) {
		const payload = {
			...session,
			nodeId: session?.nodeId || this.nodeId,
		}
		await this.roomStateStore.setValue(this.getPresentationKey(roomId), payload, {
			ttlMs: this.sessionTtl,
		})
		await this.#trackEntry(this.#presentationField(roomId), {
			kind: 'presentation',
			roomId,
			nodeId: payload.nodeId,
		})
		return payload
	}

	async clearPresentation(roomId) {
		const key = this.getPresentationKey(roomId)
		await this.#untrackEntry(this.#presentationField(roomId), () => this.roomStateStore.deleteValue(key))
	}

	async getRecordingState(roomId) {
		return this.roomStateStore.getHash(this.getRecordingKey(roomId), {
			isStale: async (entry) => entry?.nodeId && !(await this.isNodeAlive(entry.nodeId)),
		})
	}

	async getRecordingEntry(roomId, userId) {
		const state = await this.getRecordingState(roomId)
		return state[userId]
	}

	async setRecordingEntry(roomId, userId, entry) {
		const payload = {
			...entry,
			userId,
			nodeId: entry?.nodeId || this.nodeId,
		}
		await this.roomStateStore.setHashEntry(this.getRecordingKey(roomId), userId, payload, {
			ttlMs: this.sessionTtl,
		})
		await this.#trackEntry(this.#recordingField(roomId, userId), {
			kind: 'recording',
			roomId,
			userId,
			nodeId: payload.nodeId,
		})
		return payload
	}

	async removeRecordingEntry(roomId, userId) {
		const key = this.getRecordingKey(roomId)
		return this.#untrackEntry(this.#recordingField(roomId, userId), () => this.roomStateStore.deleteHashEntry(key, userId))
	}

	async getSyncer(roomId) {
		return this.roomStateStore.getValue(this.getRoomSyncerKey(roomId), {
			isStale: async (entry) => entry?.nodeId && !(await this.isNodeAlive(entry.nodeId)),
		})
	}

	async setSyncer(roomId, userId) {
		await this.roomStateStore.setValue(
			this.getRoomSyncerKey(roomId),
			{ userId, nodeId: this.nodeId },
			{ ttlMs: this.sessionTtl },
		)
		await this.#trackEntry(this.#syncerField(roomId), { kind: 'syncer', roomId, nodeId: this.nodeId })
	}

	async trySetSyncer(roomId, userId) {
		const elected = await this.roomStateStore.setValueIfNotExists(
			this.getRoomSyncerKey(roomId),
			{ userId, nodeId: this.nodeId },
			{ ttlMs: this.sessionTtl },
		)
		if (elected) {
			await this.#trackEntry(this.#syncerField(roomId), { kind: 'syncer', roomId, nodeId: this.nodeId })
		}
		return elected
	}

	async clearSyncer(roomId) {
		const key = this.getRoomSyncerKey(roomId)
		await this.#untrackEntry(this.#syncerField(roomId), () => this.roomStateStore.deleteValue(key))
	}

	async sweep() {
		const alive = new Map()
		const isOwnerGone = async (nodeId) => {
			if (!alive.has(nodeId)) {
				alive.set(nodeId, this.isNodeAlive(nodeId))
			}
			return !(await alive.get(nodeId))
		}
		return this.#clearEntries(isOwnerGone, { pruneExpired: true })
	}

	async clearNodeState(nodeId) {
		return this.#clearEntries((ownerId) => ownerId === nodeId, { pruneExpired: false })
	}

	// Reads the index once. Only an entry whose node is gone, or whose time is
	// up, costs a read of its state key, so a sweep of healthy rooms costs one
	// heartbeat check per node.
	async #clearEntries(isOwnerGone, { pruneExpired }) {
		const presentationsCleared = []
		const recordingsCleared = []
		const syncersCleared = []

		for (const { field, raw, value: entry } of await this.roomStateStore.getIndexEntries(ACTIVE_ENTRIES_KEY)) {
			const ownerGone = !!entry.n && await isOwnerGone(entry.n)
			const expired = pruneExpired && !!entry.e && Date.now() >= entry.e
			if (!ownerGone && !expired) {
				continue
			}

			const roomId = entry.r
			if (entry.k === 'presentation') {
				const session = await this.roomStateStore.getValue(this.getPresentationKey(roomId))
				if (session?.nodeId && await isOwnerGone(session.nodeId)) {
					await this.roomStateStore.deleteValue(this.getPresentationKey(roomId))
					presentationsCleared.push({
						roomId,
						presenterId: session.presenterId,
						presenterName: session.presenterName,
					})
				} else if (session && !ownerGone) {
					continue
				}
			} else if (entry.k === 'recording') {
				const recording = (await this.roomStateStore.getHash(this.getRecordingKey(roomId)))[entry.u]
				if (recording?.nodeId && await isOwnerGone(recording.nodeId)) {
					await this.roomStateStore.deleteHashEntry(this.getRecordingKey(roomId), recording.userId)
					recordingsCleared.push({
						roomId,
						userId: recording.userId,
						username: recording.username,
					})
				} else if (recording && !ownerGone) {
					continue
				}
			} else if (entry.k === 'syncer') {
				const syncer = await this.roomStateStore.getValue(this.getRoomSyncerKey(roomId))
				if (syncer?.nodeId && await isOwnerGone(syncer.nodeId)) {
					await this.roomStateStore.deleteValue(this.getRoomSyncerKey(roomId))
					syncersCleared.push({
						roomId,
						userId: syncer.userId,
					})
				} else if (syncer && !ownerGone) {
					continue
				}
			}

			await this.roomStateStore.deleteIndexEntryIfEquals(ACTIVE_ENTRIES_KEY, field, raw)
		}

		return { presentationsCleared, recordingsCleared, syncersCleared }
	}

}

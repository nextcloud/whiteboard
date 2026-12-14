/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { RedisMemoryServer } from 'redis-memory-server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import RedisAdapter from '../../websocket_server/Adapters/RedisAdapter.js'
import ClusterService from '../../websocket_server/Services/ClusterService.js'
import RoomStateStore from '../../websocket_server/Stores/RoomStateStore.js'
import Config from '../../websocket_server/Utilities/ConfigUtility.js'

// enough keys that SCAN has to return them over several replies
const KEY_COUNT = 250
const NEXTCLOUD_CACHE_KEYS = 1000

describe('the Redis client on a real server', () => {
	const configuredUrl = Config.REDIS_URL
	let redisServer
	let client

	beforeAll(async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {})
		redisServer = new RedisMemoryServer()
		const host = await redisServer.getHost()
		const port = await redisServer.getPort()
		Config.REDIS_URL = `redis://${host}:${port}`
		client = RedisAdapter.createRedisClient()
		await client.connect()
	})

	afterAll(async () => {
		await client?.close()
		await redisServer?.stop()
		Config.REDIS_URL = configuredUrl
		vi.restoreAllMocks()
	})

	beforeEach(async () => {
		await client.flushAll()
	})

	it('speaks RESP2, which needs no HELLO from the server', async () => {
		expect(await client.sendCommand(['CLIENT', 'INFO'])).toMatch(/\bresp=2\b/)
	})

	it('leaves commands without a timeout, as redis 4 did', () => {
		expect(client.options.commandOptions).toHaveProperty('timeout', undefined)
	})

	it('clears every key under the adapter prefix and nothing else', async () => {
		const keys = Array.from({ length: KEY_COUNT }, (_, i) => `general_key${i}`)
		await Promise.all(keys.map((key) => client.set(key, '1')))
		await client.set('socket_kept', '1')

		await new RedisAdapter(client, { prefix: 'general_' }).clear()

		expect(await client.keys('general_*')).toEqual([])
		expect(await client.keys('*')).toEqual(['socket_kept'])
	})

	describe('the cluster sweep', () => {
		const presentation = (nodeId, presenterId = 'alice', presenterName = 'Alice') => ({ presenterId, presenterName, nodeId, startTime: 1 })
		const recording = (nodeId) => ({ username: 'Alice', status: 'recording', nodeId })
		const createNode = (nodeId, { redisClient = client, sessionTtl = 60 * 60 * 1000 } = {}) => new ClusterService({
			redisClient,
			roomStateStore: new RoomStateStore({ redisClient, prefix: 'socket_' }),
			nodeId,
			sessionTtl,
		})

		// the commands Redis ran since the last reset, minus the ones that read them
		const commandCalls = async () => {
			const calls = {}
			for (const line of (await client.info('commandstats')).split('\n')) {
				const [, command, count] = line.match(/^cmdstat_([^:]+):calls=(\d+)/) || []
				if (command && command !== 'info' && !command.startsWith('config')) {
					calls[command] = Number(count)
				}
			}
			return calls
		}
		const resetCommandCalls = () => client.sendCommand(['CONFIG', 'RESETSTAT'])

		beforeEach(async () => {
			// AIO keeps the Nextcloud cache in the same Redis database
			await client.mSet(Object.fromEntries(Array.from({ length: NEXTCLOUD_CACHE_KEYS }, (_, i) => [`nc:cache:${i}`, '1'])))
		})

		// the lock, one read of the index, one heartbeat check per node, the unlock
		it.each([
			[0, { set: 1, hgetall: 1, del: 1 }],
			[20, { set: 1, hgetall: 1, exists: 1, del: 1 }],
		])('sweeps %i healthy boards in a few commands, whatever else the database holds', async (boards, expected) => {
			const node = createNode('node-a')
			await node.startHeartbeat()
			try {
				for (let i = 0; i < boards; i++) {
					await node.setPresentation(`room-${i}`, presentation('node-a'))
					await node.setSyncer(`room-${i}`, 'alice')
				}
				await resetCommandCalls()

				await node.runSweep()

				expect(await commandCalls()).toEqual(expected)
				expect(await node.listActiveRooms()).toHaveLength(boards)
			} finally {
				await node.stopHeartbeat()
			}
		})

		it('clears what a crashed node left in the active rooms without walking the keyspace', async () => {
			const crashedClient = RedisAdapter.createRedisClient()
			await crashedClient.connect()
			const crashed = createNode('node-dead', { redisClient: crashedClient })
			const live = createNode('node-live')
			await live.startHeartbeat()
			try {
				await crashed.setPresentation('room-dead', presentation('node-dead'))
				await crashed.setRecordingEntry('room-dead', 'alice', recording('node-dead'))
				await crashed.setSyncer('room-dead', 'alice')
				crashedClient.destroy()
				await live.setPresentation('room-live', presentation('node-live', 'bob', 'Bob'))
				await live.setSyncer('room-live', 'bob')
				await resetCommandCalls()

				const results = await live.sweep()

				expect(await commandCalls()).not.toHaveProperty('scan')
				expect(results).toEqual({
					presentationsCleared: [{ roomId: 'room-dead', presenterId: 'alice', presenterName: 'Alice' }],
					recordingsCleared: [{ roomId: 'room-dead', userId: 'alice', username: 'Alice' }],
					syncersCleared: [{ roomId: 'room-dead', userId: 'alice' }],
				})
				expect(await live.getPresentation('room-live')).toMatchObject({ presenterId: 'bob' })
				expect(await live.listActiveRooms()).toEqual(['room-live'])
			} finally {
				await live.stopHeartbeat()
			}
		})

		it('forgets a room of a live node once its state has expired', async () => {
			const node = createNode('node-a')
			const shortLived = createNode('node-a', { sessionTtl: 1000 })
			await node.startHeartbeat()
			try {
				await shortLived.setSyncer('room-old', 'alice')
				await node.setSyncer('room-new', 'bob')
				expect((await node.listActiveRooms()).sort()).toEqual(['room-new', 'room-old'])

				await new Promise((resolve) => setTimeout(resolve, 1100))
				await resetCommandCalls()
				await node.sweep()

				expect(await commandCalls()).toMatchObject({ hgetall: 1, exists: 1, get: 1 })
				expect(await node.listActiveRooms()).toEqual(['room-new'])
			} finally {
				await node.stopHeartbeat()
			}
		})

		it('keeps a room across a presenter handoff and forgets it after the last teardown', async () => {
			const nodeA = createNode('node-a')
			const nodeB = createNode('node-b')
			await nodeB.startHeartbeat()
			try {
				await nodeA.setSyncer('room-1', 'alice')
				await nodeA.setPresentation('room-1', presentation('node-a'))
				await nodeA.clearPresentation('room-1')
				await nodeB.setPresentation('room-1', presentation('node-b', 'bob', 'Bob'))
				await nodeA.clearSyncer('room-1')

				expect(await nodeB.listActiveRooms()).toEqual(['room-1'])
				expect((await nodeB.sweep()).presentationsCleared).toEqual([])
				expect(await nodeB.getPresentation('room-1')).toMatchObject({ presenterId: 'bob' })

				await nodeB.clearPresentation('room-1')
				expect(await nodeB.listActiveRooms()).toEqual([])
			} finally {
				await nodeB.stopHeartbeat()
			}
		})

		it('keeps a room that gets a new syncer while the sweep forgets the old one', async () => {
			const sweeper = createNode('node-a')
			const live = createNode('node-b')
			await live.startHeartbeat()
			try {
				// node-c crashed and its syncer key already expired
				await createNode('node-c').setSyncer('room-1', 'alice')
				await sweeper.roomStateStore.deleteValue(sweeper.getRoomSyncerKey('room-1'))

				// bob takes over after the sweep has read the old syncer as gone
				const getValue = sweeper.roomStateStore.getValue.bind(sweeper.roomStateStore)
				const spy = vi.spyOn(sweeper.roomStateStore, 'getValue').mockImplementation(async (key, options) => {
					const value = await getValue(key, options)
					if (key === sweeper.getRoomSyncerKey('room-1')) {
						await live.trySetSyncer('room-1', 'bob')
					}
					return value
				})
				try {
					await sweeper.sweep()
				} finally {
					spy.mockRestore()
				}

				expect(await sweeper.listActiveRooms()).toEqual(['room-1'])
			} finally {
				await live.stopHeartbeat()
			}
			expect((await sweeper.sweep()).syncersCleared).toEqual([{ roomId: 'room-1', userId: 'bob' }])
		})

		it('clears only its own state on shutdown without walking the keyspace', async () => {
			const leaving = createNode('node-a')
			const staying = createNode('node-b')
			await leaving.setPresentation('room-1', presentation('node-a'))
			await leaving.setSyncer('room-1', 'alice')
			await staying.setRecordingEntry('room-1', 'bob', recording('node-b'))
			await resetCommandCalls()

			const results = await leaving.clearNodeState('node-a')

			expect(await commandCalls()).not.toHaveProperty('scan')
			expect(results).toEqual({
				presentationsCleared: [{ roomId: 'room-1', presenterId: 'alice', presenterName: 'Alice' }],
				recordingsCleared: [],
				syncersCleared: [{ roomId: 'room-1', userId: 'alice' }],
			})
			expect(await staying.listActiveRooms()).toEqual(['room-1'])
		})

		it('changes the index with scripts that touch one key, as Redis Cluster needs', async () => {
			const node = createNode('node-a')
			await node.setPresentation('room-1', presentation('node-a'))
			await node.setRecordingEntry('room-1', 'alice', recording('node-a'))
			await node.setSyncer('room-1', 'alice')
			const evalSpy = vi.spyOn(client, 'eval')
			try {
				await node.clearPresentation('room-1')
				await node.sweep()

				expect(evalSpy.mock.calls.map(([, options]) => options.keys)).toEqual(Array(3).fill(['socket_cluster:active']))
			} finally {
				evalSpy.mockRestore()
			}
			expect(await node.listActiveRooms()).toEqual([])
		})
	})

	describe.each([
		['on Redis', () => client],
		['in memory', () => null],
	])('the active room index %s', (_, redisClient) => {
		const createStore = () => new RoomStateStore({ redisClient: redisClient(), prefix: 'socket_' })

		it('tracks a numeric room id as the same room as its string', async () => {
			const node = new ClusterService({ redisClient: redisClient(), roomStateStore: createStore(), nodeId: 'node-a', sessionTtl: 60 * 60 * 1000 })

			await node.setSyncer(123, 'alice')
			expect(await node.listActiveRooms()).toEqual(['123'])

			await node.clearSyncer('123')
			expect(await node.listActiveRooms()).toEqual([])
		})

		it('keeps an entry rewritten since it was read and deletes one that was not', async () => {
			const store = createStore()
			await store.setIndexEntry('index', 'p:room-1', { t: 'first' })
			const first = await store.getIndexEntryRaw('index', 'p:room-1')
			await store.setIndexEntry('index', 'p:room-1', { t: 'second' })

			expect(await store.deleteIndexEntryIfEquals('index', 'p:room-1', first)).toBe(false)
			expect((await store.getIndexEntries('index')).map(({ value }) => value)).toEqual([{ t: 'second' }])

			const second = await store.getIndexEntryRaw('index', 'p:room-1')
			expect(await store.deleteIndexEntryIfEquals('index', 'p:room-1', second)).toBe(true)
			expect(await store.getIndexEntries('index')).toEqual([])
			expect(await store.getIndexEntryRaw('index', 'p:room-1')).toBeNull()
		})
	})
})

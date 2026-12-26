import jwt from 'jsonwebtoken'
import { RedisMemoryServer } from 'redis-memory-server'
import { io } from 'socket.io-client'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import ServerManagerModule from '../../websocket_server/Services/ServerService.js'
import ConfigModule from '../../websocket_server/Utilities/ConfigUtility.js'

const ServerService = ServerManagerModule

const configState = vi.hoisted(() => ({
	IS_TEST_ENV: true,
	USE_TLS: false,
	TLS_KEY_PATH: null,
	TLS_CERT_PATH: null,
	STORAGE_STRATEGY: 'redis',
	REDIS_URL: null,
	FORCE_CLOSE_TIMEOUT: 2000,
	METRICS_TOKEN: null,
	JWT_SECRET_KEY: 'secret',
	MAX_UPLOAD_FILE_SIZE: 2e6,
	CACHED_TOKEN_TTL: 5000,
	SESSION_TTL: 60 * 60 * 1000,
	COMPRESSION_ENABLED: false,
	PORT: '0',
	HOST: '127.0.0.1',
	NEXTCLOUD_URL: '',
	RECORDING_DISCONNECT_GRACE_MS: 0,
	RECORDING_ENABLED: true,
}))

vi.mock('../../websocket_server/Utilities/ConfigUtility.js', () => {
	const proxy = {}
	Object.keys(configState).forEach((key) => {
		Object.defineProperty(proxy, key, {
			get() {
				return configState[key]
			},
			set(value) {
				configState[key] = value
			},
		})
	})

	Object.defineProperty(proxy, 'CORS_ORIGINS', {
		get() {
			return configState.NEXTCLOUD_URL ? [configState.NEXTCLOUD_URL, new URL(configState.NEXTCLOUD_URL).origin] : []
		},
	})

	return { default: proxy }
})

const fakeRecorder = vi.hoisted(() => ({ stopDelayMs: 0 }))

vi.mock('../../websocket_server/Services/RecordingService.js', async () => {
	const { EventEmitter } = await import('events')
	class FakeRecordingService extends EventEmitter {
		async init() { return true }
		async startRecording() { return true }
		async stopRecording() {
			await new Promise((resolve) => setTimeout(resolve, fakeRecorder.stopDelayMs))
			return {
				localPath: '/tmp/fake-recording.webm',
				recordingData: [1, 2, 3],
			}
		}

		async updateToken() {}

		async cleanup() { return true }
	}
	return { default: FakeRecordingService }
})

const Config = ConfigModule

vi.setConfig({ testTimeout: 30000 })

function waitFor(socket, event, timeoutMs = 10000) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			const lastError = event === 'connect' && socket?.lastConnectError
				? `: ${socket.lastConnectError.message || socket.lastConnectError}`
				: ''
			reject(new Error(`Timeout waiting for ${event}${lastError}`))
		}, timeoutMs)
		socket.once(event, (data) => {
			clearTimeout(timer)
			resolve(data)
		})
	})
}

const activeSockets = []

describe('Multi node websocket cluster with redis streams', () => {
	let redisServer
	let serverA
	let serverB
	let redisUrl
	const serverAPort = 4010
	const serverBPort = 4011
	const serverAUrl = `http://127.0.0.1:${serverAPort}`
	const serverBUrl = `http://127.0.0.1:${serverBPort}`
	const restartServerA = async () => {
		if (serverA) {
			return
		}
		configState.PORT = serverAPort.toString()
		configState.NEXTCLOUD_URL = serverAUrl
		serverA = new ServerService()
		await serverA.start()
	}

	const createSocket = (url, token, authExtras = {}) => {
		const socket = io(url, {
			transports: ['websocket'],
			forceNew: true,
			reconnectionAttempts: 10,
			reconnectionDelay: 200,
			reconnectionDelayMax: 500,
			auth: { token, ...authExtras },
		})

		socket.on('connect_error', (error) => {
			socket.lastConnectError = error
		})

		activeSockets.push(socket)
		return socket
	}

	const buildToken = (roomID, user) => jwt.sign({ roomID, user }, Config.JWT_SECRET_KEY)
	const buildRecordingUrl = (uploadToken, roomID, userId) => {
		const url = new URL(`/index.php/apps/whiteboard/recording/${roomID}/${encodeURIComponent(userId)}`, Config.NEXTCLOUD_URL)
		url.searchParams.set('token', uploadToken)
		return url.toString()
	}
	const recordingRequest = (roomID, user) => {
		const uploadToken = jwt.sign({ userid: user.id, fileId: roomID, isFileReadOnly: false, user }, Config.JWT_SECRET_KEY)
		return { fileId: roomID, recordingUrl: buildRecordingUrl(uploadToken, roomID, user.id), uploadToken }
	}

	beforeAll(async () => {
		redisServer = new RedisMemoryServer()
		const host = await redisServer.getHost()
		const port = await redisServer.getPort()
		redisUrl = `redis://${host}:${port}`
		configState.REDIS_URL = redisUrl
		configState.HOST = '127.0.0.1'

		configState.PORT = serverAPort.toString()
		configState.NEXTCLOUD_URL = serverAUrl
		serverA = new ServerService()
		await serverA.start()

		configState.PORT = serverBPort.toString()
		configState.NEXTCLOUD_URL = serverBUrl
		serverB = new ServerService()
		await serverB.start()
	})

	afterEach(async () => {
		activeSockets.splice(0).forEach((socket) => {
			socket.disconnect()
		})
		await new Promise((resolve) => setTimeout(resolve, 100))
	})

	afterAll(async () => {
		if (serverA) {
			await serverA.gracefulShutdown()
		}
		if (serverB) {
			await serverB.gracefulShutdown()
		}
		if (redisServer) {
			await redisServer.stop()
		}
	})

	it('shares presentation state across nodes for late joiners', async () => {
		const roomID = 'room-presentation'
		const presenterToken = buildToken(roomID, { id: 'user-a', name: 'Presenter', displayName: 'Presenter' })
		const viewerToken = buildToken(roomID, { id: 'user-b', name: 'Viewer', displayName: 'Viewer' })

		const presenterSocket = createSocket(serverAUrl, presenterToken)
		await waitFor(presenterSocket, 'connect')
		presenterSocket.emit('join-room', roomID)
		await waitFor(presenterSocket, 'sync-designate')

		presenterSocket.emit('presentation-start', { fileId: roomID, userId: 'user-a' })
		await waitFor(presenterSocket, 'presentation-started')

		const viewerSocket = createSocket(serverBUrl, viewerToken)
		await waitFor(viewerSocket, 'connect')
		viewerSocket.emit('join-room', roomID)

		const presentationNotice = await waitFor(viewerSocket, 'user-started-presenting')
		expect(presentationNotice.userId).toBe('user-a')

		const viewportRequest = new Promise((resolve) => viewerSocket.once('request-presenter-viewport', resolve))
		viewerSocket.emit('request-presenter-viewport', { fileId: roomID })
		await viewportRequest

		presenterSocket.emit('presentation-stop', { fileId: roomID })
		const stoppedEvent = await waitFor(viewerSocket, 'user-stopped-presenting')
		expect(stoppedEvent.userId).toBe('user-a')
	})

	it('stops recording when recorder disconnects and clears state', async () => {
		const roomID = 'room-recording-disconnect'
		const recorderUser = { id: 'recorder', name: 'Recorder', displayName: 'Recorder' }
		const viewerUser = { id: 'viewer', name: 'Viewer', displayName: 'Viewer' }
		const recorderToken = buildToken(roomID, recorderUser)
		const viewerToken = buildToken(roomID, viewerUser)

		const recorderSocket = createSocket(serverAUrl, recorderToken)
		await waitFor(recorderSocket, 'connect')
		recorderSocket.emit('join-room', roomID)
		await waitFor(recorderSocket, 'sync-designate')

		const viewerSocket = createSocket(serverBUrl, viewerToken)
		await waitFor(viewerSocket, 'connect')
		viewerSocket.emit('join-room', roomID)
		await waitFor(viewerSocket, 'sync-designate')

		recorderSocket.emit('start-recording', recordingRequest(roomID, recorderUser))
		await waitFor(recorderSocket, 'recording-started')
		await waitFor(viewerSocket, 'user-started-recording')

		const stoppedNotice = waitFor(viewerSocket, 'user-stopped-recording')
		recorderSocket.disconnect()
		const stoppedPayload = await stoppedNotice
		expect(stoppedPayload.userId).toBe('recorder')

		const recordingKey = `${serverB.socketDataStorage.strategy.prefix}room:${roomID}:recording`
		const remaining = await serverB.redisClient.hLen(recordingKey)
		expect(remaining).toBe(0)

		const reconnectSocket = createSocket(serverBUrl, recorderToken)
		await waitFor(reconnectSocket, 'connect')
		reconnectSocket.emit('join-room', roomID)
		await waitFor(reconnectSocket, 'sync-designate')

		const noRecordingNotice = new Promise((resolve, reject) => {
			const timer = setTimeout(resolve, 1200)
			reconnectSocket.once('user-started-recording', () => {
				clearTimeout(timer)
				reject(new Error('Recording should have been stopped on disconnect'))
			})
		})

		await noRecordingNotice
	})

	it('keeps recording if the user reconnects during the grace period', async () => {
		const roomID = 'room-recording-grace'
		const recorderUser = { id: 'recorder', name: 'Recorder', displayName: 'Recorder' }
		const viewerUser = { id: 'viewer', name: 'Viewer', displayName: 'Viewer' }
		const recorderToken = buildToken(roomID, recorderUser)
		const viewerToken = buildToken(roomID, viewerUser)
		const previousGrace = configState.RECORDING_DISCONNECT_GRACE_MS

		configState.RECORDING_DISCONNECT_GRACE_MS = 300

		try {
			const recorderSocket = createSocket(serverAUrl, recorderToken)
			await waitFor(recorderSocket, 'connect')
			recorderSocket.emit('join-room', roomID)
			await waitFor(recorderSocket, 'sync-designate')

			const viewerSocket = createSocket(serverAUrl, viewerToken)
			await waitFor(viewerSocket, 'connect')
			viewerSocket.emit('join-room', roomID)
			await waitFor(viewerSocket, 'sync-designate')

			recorderSocket.emit('start-recording', recordingRequest(roomID, recorderUser))
			await waitFor(recorderSocket, 'recording-started')
			await waitFor(viewerSocket, 'user-started-recording')

			const stopUnexpected = new Promise((resolve, reject) => {
				const timer = setTimeout(resolve, 600)
				viewerSocket.once('user-stopped-recording', () => {
					clearTimeout(timer)
					reject(new Error('Recording should not stop during grace period'))
				})
			})

			recorderSocket.disconnect()
			await new Promise((resolve) => setTimeout(resolve, 100))

			const reconnectSocket = createSocket(serverAUrl, recorderToken)
			await waitFor(reconnectSocket, 'connect')
			reconnectSocket.emit('join-room', roomID)
			await waitFor(reconnectSocket, 'sync-designate')

			await stopUnexpected

			const recordingKey = `${serverA.socketDataStorage.strategy.prefix}room:${roomID}:recording`
			const remaining = await serverA.redisClient.hLen(recordingKey)
			expect(remaining).toBe(1)
		} finally {
			configState.RECORDING_DISCONNECT_GRACE_MS = previousGrace
		}
	})

	it('stops recording when only remaining socket is a recording agent', async () => {
		const roomID = 'room-recording-agent'
		const recorderUser = { id: 'recorder', name: 'Recorder', displayName: 'Recorder' }
		const recorderToken = buildToken(roomID, recorderUser)

		const recorderSocket = createSocket(serverAUrl, recorderToken)
		await waitFor(recorderSocket, 'connect')
		recorderSocket.emit('join-room', roomID)
		await waitFor(recorderSocket, 'sync-designate')

		const agentSocket = createSocket(serverAUrl, recorderToken, { clientType: 'recording' })
		await waitFor(agentSocket, 'connect')
		agentSocket.emit('join-room', roomID)
		await waitFor(agentSocket, 'sync-designate')

		recorderSocket.emit('start-recording', recordingRequest(roomID, recorderUser))
		await waitFor(recorderSocket, 'recording-started')

		const stoppedNotice = waitFor(agentSocket, 'user-stopped-recording')
		recorderSocket.disconnect()
		const stoppedPayload = await stoppedNotice
		expect(stoppedPayload.userId).toBe('recorder')

		const recordingKey = `${serverA.socketDataStorage.strategy.prefix}room:${roomID}:recording`
		const remaining = await serverA.redisClient.hLen(recordingKey)
		expect(remaining).toBe(0)
	})

	it('stops recording from another node for the same user', async () => {
		const roomID = 'room-recording-remote-stop'
		const recorderUser = { id: 'recorder', name: 'Recorder', displayName: 'Recorder' }
		const recorderToken = buildToken(roomID, recorderUser)

		const recorderSocket = createSocket(serverAUrl, recorderToken)
		await waitFor(recorderSocket, 'connect')
		recorderSocket.emit('join-room', roomID)
		await waitFor(recorderSocket, 'sync-designate')

		recorderSocket.emit('start-recording', recordingRequest(roomID, recorderUser))
		await waitFor(recorderSocket, 'recording-started')

		const controllerSocket = createSocket(serverBUrl, recorderToken)
		await waitFor(controllerSocket, 'connect')
		controllerSocket.emit('join-room', roomID)
		await waitFor(controllerSocket, 'sync-designate')

		const stoppedPromise = waitFor(controllerSocket, 'recording-stopped')
		controllerSocket.emit('stop-recording', roomID)
		const stoppedPayload = await stoppedPromise
		expect(jwt.verify(stoppedPayload.uploadToken, Config.JWT_SECRET_KEY)).toMatchObject({ userid: 'recorder', fileId: roomID, isFileReadOnly: false })

		const recordingKey = `${serverA.socketDataStorage.strategy.prefix}room:${roomID}:recording`
		const remaining = await serverA.redisClient.hLen(recordingKey)
		expect(remaining).toBe(0)
	})

	it('propagates viewport updates across nodes', async () => {
		const roomID = 'room-viewport'
		const presenterToken = buildToken(roomID, { id: 'presenter', name: 'Presenter', displayName: 'Presenter' })
		const viewerToken = buildToken(roomID, { id: 'viewer', name: 'Viewer', displayName: 'Viewer' })

		const presenterSocket = createSocket(serverAUrl, presenterToken)
		await waitFor(presenterSocket, 'connect')
		presenterSocket.emit('join-room', roomID)
		await waitFor(presenterSocket, 'sync-designate')

		const viewerSocket = createSocket(serverBUrl, viewerToken)
		await waitFor(viewerSocket, 'connect')
		viewerSocket.emit('join-room', roomID)
		await waitFor(viewerSocket, 'sync-designate')

		const viewportReceived = new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error('Timeout waiting for viewport update')), 2000)
			viewerSocket.once('client-broadcast', (data) => {
				clearTimeout(timer)
				try {
					let text
					if (typeof data === 'string') {
						text = data
					} else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
						text = new TextDecoder().decode(data)
					} else {
						throw new Error(`Unexpected client-broadcast payload type: ${typeof data}`)
					}
					const decoded = JSON.parse(text)
					resolve(decoded)
				} catch (error) {
					reject(error)
				}
			})
		})

		const viewportPayload = {
			type: 'VIEWPORT_UPDATE',
			payload: {
				scrollX: 10,
				scrollY: 20,
				zoom: 1.25,
			},
		}
		const encodedPayload = new TextEncoder().encode(JSON.stringify(viewportPayload))
		presenterSocket.emit('server-volatile-broadcast', roomID, encodedPayload)

		const decodedViewport = await viewportReceived
		expect(decodedViewport.type).toBe('VIEWPORT_UPDATE')
		expect(decodedViewport.payload).toMatchObject({
			userId: 'presenter',
			scrollX: 10,
			scrollY: 20,
			zoom: 1.25,
		})
	})

	it('broadcasts a presentation stop when the presenter node shuts down', async () => {
		const roomID = 'room-presenter-shutdown'
		const presenterToken = buildToken(roomID, { id: 'shutdown-presenter', name: 'Presenter', displayName: 'Presenter' })
		const viewerToken = buildToken(roomID, { id: 'shutdown-viewer', name: 'Viewer', displayName: 'Viewer' })

		const presenterSocket = createSocket(serverAUrl, presenterToken)
		await waitFor(presenterSocket, 'connect')
		presenterSocket.emit('join-room', roomID)
		await waitFor(presenterSocket, 'sync-designate')

		const viewerSocket = createSocket(serverBUrl, viewerToken)
		await waitFor(viewerSocket, 'connect')
		viewerSocket.emit('join-room', roomID)
		await waitFor(viewerSocket, 'sync-designate')

		const presentationStarted = waitFor(presenterSocket, 'presentation-started')
		const presentationNotice = waitFor(viewerSocket, 'user-started-presenting')
		presenterSocket.emit('presentation-start', { fileId: roomID, userId: 'shutdown-presenter' })
		await presentationStarted
		await presentationNotice

		const stoppedNotice = waitFor(viewerSocket, 'user-stopped-presenting')
		await serverA.gracefulShutdown()
		serverA = null

		const stoppedPayload = await stoppedNotice
		expect(stoppedPayload.userId).toBe('shutdown-presenter')

		await restartServerA()
	})

	it('keeps a recording whose host is still encoding when the user leaves from another node', async () => {
		const roomID = 'room-recording-slow-remote-stop'
		const recorderUser = { id: 'recorder', name: 'Recorder', displayName: 'Recorder' }
		const recorderToken = buildToken(roomID, recorderUser)
		const recordingKey = `${serverA.socketDataStorage.strategy.prefix}room:${roomID}:recording`
		fakeRecorder.stopDelayMs = 4000

		try {
			const hostTab = createSocket(serverAUrl, recorderToken)
			await waitFor(hostTab, 'connect')
			hostTab.emit('join-room', roomID)
			await waitFor(hostTab, 'sync-designate')
			hostTab.emit('start-recording', recordingRequest(roomID, recorderUser))
			await waitFor(hostTab, 'recording-started')

			const otherTab = createSocket(serverBUrl, recorderToken)
			await waitFor(otherTab, 'connect')
			otherTab.emit('join-room', roomID)
			await waitFor(otherTab, 'sync-designate')

			hostTab.disconnect()
			await new Promise((resolve) => setTimeout(resolve, 200))
			otherTab.disconnect()

			await new Promise((resolve) => setTimeout(resolve, 3500))
			expect(await serverA.redisClient.hLen(recordingKey)).toBe(1)
			await vi.waitFor(async () => expect(await serverA.redisClient.hLen(recordingKey)).toBe(0), { timeout: 3000 })
		} finally {
			fakeRecorder.stopDelayMs = 0
		}
	})

	it('reassigns syncer when the syncer\'s last editor node shuts down and only their read-only socket is left', async () => {
		const roomID = 'room-syncer-reassign-read-only'
		const teacher = { id: 'teacher', name: 'Teacher', displayName: 'Teacher' }
		const join = async (url, token) => {
			const socket = createSocket(url, token)
			await waitFor(socket, 'connect')
			socket.emit('join-room', roomID)
			return { socket, isSyncer: (await waitFor(socket, 'sync-designate')).isSyncer }
		}

		const firstStudent = await join(serverBUrl, buildToken(roomID, { id: 'student-1', name: 'Student 1' }))
		expect(firstStudent.isSyncer).toBe(true)
		const editor = await join(serverAUrl, buildToken(roomID, teacher))
		const bot = await join(serverBUrl, jwt.sign({ roomID, user: teacher, isFileReadOnly: true }, Config.JWT_SECRET_KEY))
		expect([editor.isSyncer, bot.isSyncer]).toEqual([false, false])

		// Node B elects the teacher, so the syncer entry belongs to node B
		const teacherPromoted = waitFor(editor.socket, 'sync-designate')
		firstStudent.socket.disconnect()
		expect(await teacherPromoted).toEqual({ isSyncer: true })

		const secondStudent = await join(serverBUrl, buildToken(roomID, { id: 'student-2', name: 'Student 2' }))
		expect(secondStudent.isSyncer).toBe(false)

		const newSyncerNotice = waitFor(secondStudent.socket, 'sync-designate', 10000)
		await serverA.gracefulShutdown()
		serverA = null

		expect(await newSyncerNotice).toEqual({ isSyncer: true })

		await restartServerA()
	})

	it('reassigns syncer to remaining users when the syncer node shuts down', async () => {
		const roomID = 'room-syncer-reassign'
		const syncerToken = buildToken(roomID, { id: 'syncer-a', name: 'SyncerA', displayName: 'SyncerA' })
		const followerToken = buildToken(roomID, { id: 'syncer-b', name: 'SyncerB', displayName: 'SyncerB' })

		const syncerSocket = createSocket(serverAUrl, syncerToken)
		await waitFor(syncerSocket, 'connect')
		syncerSocket.emit('join-room', roomID)
		const syncerDesignation = await waitFor(syncerSocket, 'sync-designate')
		expect(syncerDesignation.isSyncer).toBe(true)

		const followerSocket = createSocket(serverBUrl, followerToken)
		await waitFor(followerSocket, 'connect')
		followerSocket.emit('join-room', roomID)
		const followerDesignation = await waitFor(followerSocket, 'sync-designate')
		expect(followerDesignation.isSyncer).toBe(false)

		const newSyncerNotice = waitFor(followerSocket, 'sync-designate', 10000)
		await serverA.gracefulShutdown()
		serverA = null

		const updatedDesignation = await newSyncerNotice
		expect(updatedDesignation.isSyncer).toBe(true)

		await restartServerA()
	})

	it('removes stale presentation entries during the cluster sweep', async () => {
		const roomID = 'room-stale-presentation'
		await serverB.socketService.setPresentationSession(roomID, {
			presenterId: 'ghost',
			presenterName: 'Ghost',
			nodeId: 'ghost-node',
			startTime: Date.now() - 1000,
		})

		await serverB.socketService.runSweep()

		const remaining = await serverB.socketService.roomStateStore.getValue(`room:${roomID}:presentation`)
		expect(remaining).toBeNull()
	})

	it('does not wipe shared session state when a peer node restarts', async () => {
		const roomID = 'room-restart'
		const presenterToken = buildToken(roomID, { id: 'node-b-presenter', name: 'NodeB', displayName: 'NodeB' })

		const presenterSocket = createSocket(serverBUrl, presenterToken)
		await waitFor(presenterSocket, 'connect')
		presenterSocket.emit('join-room', roomID)
		await waitFor(presenterSocket, 'sync-designate')

		presenterSocket.emit('presentation-start', { fileId: roomID, userId: 'node-b-presenter' })
		await waitFor(presenterSocket, 'presentation-started')

		await serverA.gracefulShutdown()
		serverA = null

		const lateViewerToken = buildToken(roomID, { id: 'late', name: 'Late', displayName: 'Late' })
		const lateViewer = createSocket(serverBUrl, lateViewerToken)
		await waitFor(lateViewer, 'connect')
		lateViewer.emit('join-room', roomID)

		const presentationNotice = await waitFor(lateViewer, 'user-started-presenting')
		expect(presentationNotice.userId).toBe('node-b-presenter')

		await restartServerA()
	})

	it('ignores missing disconnect metadata while another user is presenting', async () => {
		const roomID = 'room-missing-disconnect-meta'
		const presenterToken = buildToken(roomID, { id: 'presenter', name: 'Presenter', displayName: 'Presenter' })
		const viewerToken = buildToken(roomID, { id: 'viewer', name: 'Viewer', displayName: 'Viewer' })

		const presenterSocket = createSocket(serverBUrl, presenterToken)
		await waitFor(presenterSocket, 'connect')
		presenterSocket.emit('join-room', roomID)
		await waitFor(presenterSocket, 'sync-designate')

		presenterSocket.emit('presentation-start', { fileId: roomID, userId: 'presenter' })
		await waitFor(presenterSocket, 'presentation-started')

		const viewerSocket = createSocket(serverAUrl, viewerToken)
		await waitFor(viewerSocket, 'connect')
		viewerSocket.emit('join-room', roomID)
		await waitFor(viewerSocket, 'sync-designate')
		await waitFor(viewerSocket, 'user-started-presenting')

		const serverSideViewer = serverA.socketService.io.sockets.sockets.get(viewerSocket.id)
		expect(serverSideViewer).toBeDefined()

		await serverA.socketService.sessionStore.clearSocketMeta(viewerSocket.id)

		const roomChangeNotice = waitFor(presenterSocket, 'room-user-change')
		await expect(serverA.socketService.roomLifecycleController.onDisconnecting(serverSideViewer, [roomID])).resolves.toBeUndefined()

		const roomUsers = await roomChangeNotice
		expect(roomUsers).toHaveLength(1)
		expect(roomUsers[0].userId).toBe('presenter')

		const presentationSession = await serverB.socketService.getPresentationSession(roomID)
		expect(presentationSession?.presenterId).toBe('presenter')
	})

	it('cleans stale recording and presentation entries from dead nodes before notifying joiners', async () => {
		const roomID = 'room-stale-recording'

		// written by an older server, which kept no index of active rooms
		await serverB.socketService.roomStateStore.setValue(`room:${roomID}:presentation`, {
			presenterId: 'ghost-user',
			presenterName: 'Ghost',
			nodeId: 'ghost-node',
			startTime: Date.now() - 2000,
		})

		await serverA.socketService.setRecordingEntry(roomID, 'ghost-user', {
			userId: 'ghost-user',
			username: 'Ghost',
			uploadToken: 'ghost-upload',
			status: 'recording',
			nodeId: 'ghost-node',
			startedAt: Date.now() - 2000,
		})

		const viewerToken = buildToken(roomID, { id: 'viewer', name: 'Viewer', displayName: 'Viewer' })
		const viewerSocket = createSocket(serverBUrl, viewerToken)
		await waitFor(viewerSocket, 'connect')
		viewerSocket.emit('join-room', roomID)
		await waitFor(viewerSocket, 'sync-designate')

		const noStaleNotice = new Promise((resolve, reject) => {
			const timer = setTimeout(resolve, 1200)
			viewerSocket.once('user-started-recording', () => {
				clearTimeout(timer)
				reject(new Error('Stale recording should not be emitted'))
			})
			viewerSocket.once('user-started-presenting', () => {
				clearTimeout(timer)
				reject(new Error('Stale presentation should not be emitted'))
			})
		})

		await noStaleNotice

		const prefix = serverB.socketDataStorage.strategy.prefix
		expect(await serverB.redisClient.hLen(`${prefix}room:${roomID}:recording`)).toBe(0)
		expect(await serverB.redisClient.exists(`${prefix}room:${roomID}:presentation`)).toBe(0)
	})
})

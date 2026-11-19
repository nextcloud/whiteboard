<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Controller;

use InvalidArgumentException;
use OCA\Whiteboard\Exception\InvalidUserException;
use OCA\Whiteboard\Exception\UnauthorizedException;
use OCA\Whiteboard\Model\AuthenticatedUser;
use OCA\Whiteboard\Service\Authentication\AuthenticateUserServiceFactory;
use OCA\Whiteboard\Service\ConfigService;
use OCA\Whiteboard\Service\File\GetFileServiceFactory;
use OCA\Whiteboard\Service\JWTService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Template\PublicTemplateResponse;
use OCP\AppFramework\Services\IInitialState;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IDateTimeZone;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserManager;
use OCP\Util;
use Psr\Log\LoggerInterface;
use RuntimeException;
use Throwable;

/**
 * @psalm-suppress MissingDependency
 * @psalm-suppress PossiblyInvalidArgument
 * @psalm-suppress UndefinedInterfaceMethod
 * @psalm-suppress UndefinedDocblockClass
 * @psalm-suppress ArgumentTypeCoercion
 * @psalm-suppress UnusedClass
 */
final class RecordingController extends Controller {
	private const EBML_HEADER = 0x1A45DFA3;
	private const EBML_DOC_TYPE = 0x4282;
	private const EBML_SEGMENT = 0x18538067;
	private const EBML_TRACKS = 0x1654AE6B;
	private const EBML_TRACK_ENTRY = 0xAE;
	private const EBML_TRACK_TYPE = 0x83;
	private const EBML_TRACK_TYPE_VIDEO = "\x01";
	private const EBML_CLUSTER = 0x1F43B675;
	/** SeekHead, Info, Tracks, Cluster, Cues, Chapters, Tags, Attachments, Void, CRC-32 */
	private const EBML_SEGMENT_CHILDREN = [0x114D9B74, 0x1549A966, 0x1654AE6B, 0x1F43B675, 0x1C53BB6B, 0x1043A770, 0x1254C367, 0x1941A469, 0xEC, 0xBF];
	/** Timestamp, SilentTracks, Position, PrevSize, SimpleBlock, BlockGroup, EncryptedBlock, Void, CRC-32 */
	private const EBML_CLUSTER_CHILDREN = [0xE7, 0x5854, 0xA7, 0xAB, 0xA3, 0xA0, 0xAF, 0xEC, 0xBF];

	public function __construct(
		IRequest $request,
		private IInitialState $initialState,
		private ConfigService $configService,
		private AuthenticateUserServiceFactory $authenticateUserServiceFactory,
		private GetFileServiceFactory $getFileServiceFactory,
		private JWTService $jwtService,
		private IUserManager $userManager,
		private IRootFolder $rootFolder,
		private IDateTimeZone $dateTimeZone,
		private IURLGenerator $urlGenerator,
		private LoggerInterface $logger,
	) {
		parent::__construct('whiteboard', $request);
	}

	/**
	 * @NoCSRFRequired
	 * @NoAdminRequired
	 * @PublicPage
	 * @return PublicTemplateResponse|Http\TemplateResponse
	 */
	public function recording(int $fileId, string $userId) {
		try {
			$jwt = $this->validateJWTToken();
			$jwtUserId = $this->jwtService->getUserIdFromJWT($jwt, $fileId);

			// Verify the JWT user matches the URL user
			if ($jwtUserId !== $userId) {
				throw new InvalidArgumentException('JWT user does not match URL user');
			}

			$this->initializeRecordingState($fileId, $jwt);
			return $this->createRecordingResponse();
		} catch (Throwable $e) {
			$this->logger->error($e);
			return new Http\TemplateResponse($this->appName, 'recording', [], Http\TemplateResponse::RENDER_AS_BLANK);
		}
	}

	/**
	 * @NoCSRFRequired
	 * @NoAdminRequired
	 * @PublicPage
	 */
	public function upload(int $fileId): JSONResponse {
		try {
			// Only authenticated users should use this endpoint
			$uploadToken = $this->validateUploadToken();
			$userId = $this->jwtService->getUserIdFromJWT($uploadToken, $fileId);

			// Authenticate user and validate file access
			try {
				$user = $this->authenticateUserServiceFactory->create(null)->authenticate();
				if ($user instanceof AuthenticatedUser && $user->getUID() !== $userId) {
					throw new InvalidArgumentException('Upload token user mismatch');
				}
			} catch (UnauthorizedException|InvalidUserException $e) {
				$user = $this->authenticateUserFromToken($userId);
			}
			$fileService = $this->getFileServiceFactory->create($user, $fileId);
			$board = $fileService->getFile();
			if ($fileService->isFileReadOnly() || $this->jwtService->isReadOnlyJWT($uploadToken)) {
				throw new NotPermittedException('Permission denied');
			}

			$uploadedFile = $this->validateUploadedFile();
			$content = $this->readUploadedFileContent($uploadedFile);
			if (!$this->isWebm($content)) {
				throw new InvalidArgumentException('Recording is not a WebM video');
			}

			$recordingsFolder = $this->getOrCreateRecordingsFolder($userId);
			$filename = $recordingsFolder->getNonExistingName($this->generateRecordingFilename($board->getName() ?: (string)$fileId));

			$file = $recordingsFolder->newFile($filename, $content);

			return new JSONResponse([
				'status' => 'success',
				'filename' => $filename,
				'fileUrl' => $this->urlGenerator->linkToRouteAbsolute('files.viewcontroller.showFile', ['fileid' => $file->getId()]),
			]);
		} catch (InvalidArgumentException $e) {
			return $this->handleError($e, Http::STATUS_BAD_REQUEST);
		} catch (UnauthorizedException $e) {
			return $this->handleError($e, Http::STATUS_UNAUTHORIZED);
		} catch (NotPermittedException $e) {
			return $this->handleError($e, Http::STATUS_FORBIDDEN);
		} catch (NotFoundException $e) {
			return $this->handleError($e, Http::STATUS_NOT_FOUND);
		} catch (Throwable $e) {
			return $this->handleError($e, Http::STATUS_INTERNAL_SERVER_ERROR);
		}
	}

	private function validateJWTToken(): string {
		$jwt = $this->request->getParam('token');
		if (!$jwt) {
			throw new InvalidArgumentException('JWT token is required');
		}
		return $jwt;
	}

	private function validateUploadToken(): string {
		$authHeader = $this->request->getHeader('Authorization');
		if (!$authHeader || !str_starts_with($authHeader, 'Bearer ')) {
			throw new InvalidArgumentException('Upload token is required');
		}
		return substr($authHeader, 7); // Remove "Bearer " prefix
	}

	private function authenticateUserFromToken(string $userId): AuthenticatedUser {
		$user = $this->userManager->get($userId);
		if ($user === null) {
			throw new InvalidArgumentException('User not found');
		}
		return new AuthenticatedUser($user);
	}

	private function initializeRecordingState(int $fileId, string $jwt): void {
		$this->initialState->provideInitialState('isRecording', true);
		$this->initialState->provideInitialState('file_id', $fileId);
		$this->initialState->provideInitialState('jwt', $jwt);
		$this->initialState->provideInitialState('collabBackendUrl', $this->configService->getCollabBackendUrl());
	}

	private function createRecordingResponse(): PublicTemplateResponse {
		$csp = new ContentSecurityPolicy();
		// NC34 removed allowEvalScript(), but the recording bundle still needs unsafe-eval.
		$csp->addAllowedScriptDomain('\'unsafe-eval\'');

		$response = new PublicTemplateResponse($this->appName, 'recording');
		$response->setFooterVisible();
		$response->setContentSecurityPolicy($csp);
		$response->cacheFor(0);

		Util::addScript('whiteboard', 'whiteboard-main');
		Util::addStyle('whiteboard', 'whiteboard-main');

		return $response;
	}

	private function validateUploadedFile(): array {
		$uploadedFile = $this->request->getUploadedFile('recording');
		if ($uploadedFile === null || !isset($uploadedFile['tmp_name'])) {
			throw new InvalidArgumentException('No recording file uploaded');
		}
		return $uploadedFile;
	}

	/**
	 * @throws NotPermittedException
	 * @throws NotFoundException
	 */
	private function getOrCreateRecordingsFolder(string $userId): Folder {
		$recordingsFolder = 'Whiteboard Recordings';
		$userFolder = $this->rootFolder->getUserFolder($userId);
		if (!$userFolder->nodeExists($recordingsFolder)) {
			$userFolder->newFolder($recordingsFolder);
		}
		$node = $userFolder->get($recordingsFolder);
		if (!$node instanceof Folder) {
			throw new RuntimeException('Recordings folder is not a folder');
		}
		return $node;
	}

	private function generateRecordingFilename(string $filename): string {
		$sanitizedName = preg_replace('/[^a-zA-Z0-9_\- ]/', '_', pathinfo($filename, PATHINFO_FILENAME)) ?: 'recording';
		$timestamp = (new \DateTimeImmutable('now', $this->dateTimeZone->getTimeZone(time())))
			->format('Y-m-d H-i');
		return sprintf('%s (%s).webm', $sanitizedName, $timestamp);
	}

	private function readUploadedFileContent(array $uploadedFile): string {
		$content = file_get_contents($uploadedFile['tmp_name']);
		if ($content === false) {
			throw new RuntimeException('Failed to read uploaded file');
		}
		return $content;
	}

	/**
	 * Whether the content is a WebM file with a video track. The element tree
	 * is walked to the last byte; frames are not decoded.
	 */
	private function isWebm(string $content): bool {
		$end = strlen($content);
		$header = $this->readElement($content, 0, $end);
		if ($header === null || $header['id'] !== self::EBML_HEADER || $header['end'] === null
			|| $this->childValue($content, $header, self::EBML_DOC_TYPE) !== 'webm') {
			return false;
		}

		$segment = $this->readElement($content, $header['end'], $end);
		if ($segment === null || $segment['id'] !== self::EBML_SEGMENT || ($segment['end'] ?? $end) !== $end) {
			return false;
		}

		$hasVideo = false;
		$hasCluster = false;
		$position = $segment['start'];
		while ($position < $end) {
			$element = $this->readElement($content, $position, $end);
			if ($element === null || !in_array($element['id'], self::EBML_SEGMENT_CHILDREN, true)) {
				return false;
			}
			if ($element['id'] === self::EBML_CLUSTER) {
				$hasCluster = true;
				$element['end'] ??= $this->endOfCluster($content, $element['start'], $end);
			}
			if ($element['end'] === null) {
				return false;
			}
			if ($element['id'] === self::EBML_TRACKS) {
				foreach ($this->children($content, $element) ?? [] as $track) {
					$hasVideo = $hasVideo || ($track['id'] === self::EBML_TRACK_ENTRY
						&& $this->childValue($content, $track, self::EBML_TRACK_TYPE) === self::EBML_TRACK_TYPE_VIDEO);
				}
			}
			$position = $element['end'];
		}

		return $hasVideo && $hasCluster;
	}

	/**
	 * Reads the element header at $position. `end` is null for an element of unknown size.
	 *
	 * @return array{id: int, start: int, end: ?int}|null null when the header or the element does not fit
	 */
	private function readElement(string $content, int $position, int $end): ?array {
		$id = $this->readVint($content, $position, $end, 4);
		if ($id === null) {
			return null;
		}
		$size = $this->readVint($content, $id['next'], $end, 8);
		if ($size === null) {
			return null;
		}
		$valueBits = 7 * $size['length'];
		$sizeValue = $size['value'] & ((1 << $valueBits) - 1);
		$elementEnd = $sizeValue === (1 << $valueBits) - 1 ? null : $size['next'] + $sizeValue;
		if ($elementEnd !== null && $elementEnd > $end) {
			return null;
		}
		return ['id' => $id['value'], 'start' => $size['next'], 'end' => $elementEnd];
	}

	/**
	 * Reads an EBML variable-length integer, keeping its length marker.
	 *
	 * @return array{value: int, length: int, next: int}|null
	 */
	private function readVint(string $content, int $position, int $end, int $maxLength): ?array {
		if ($position >= $end) {
			return null;
		}
		$first = ord($content[$position]);
		$length = 1;
		while ($length <= $maxLength && !($first & (0x80 >> ($length - 1)))) {
			$length++;
		}
		if ($length > $maxLength || $position + $length > $end) {
			return null;
		}
		$value = 0;
		for ($i = 0; $i < $length; $i++) {
			$value = ($value << 8) | ord($content[$position + $i]);
		}
		return ['value' => $value, 'length' => $length, 'next' => $position + $length];
	}

	/**
	 * @param array{id: int, start: int, end: ?int} $parent
	 * @return list<array{id: int, start: int, end: int}>|null null when a child does not fit or has no size
	 */
	private function children(string $content, array $parent): ?array {
		if ($parent['end'] === null) {
			return null;
		}
		$children = [];
		$position = $parent['start'];
		while ($position < $parent['end']) {
			$child = $this->readElement($content, $position, $parent['end']);
			if ($child === null || $child['end'] === null) {
				return null;
			}
			$children[] = $child;
			$position = $child['end'];
		}
		return $children;
	}

	/**
	 * @param array{id: int, start: int, end: ?int} $parent
	 */
	private function childValue(string $content, array $parent, int $id): ?string {
		foreach ($this->children($content, $parent) ?? [] as $child) {
			if ($child['id'] === $id) {
				return substr($content, $child['start'], $child['end'] - $child['start']);
			}
		}
		return null;
	}

	/**
	 * A cluster of unknown size ends where the next segment element starts.
	 */
	private function endOfCluster(string $content, int $position, int $end): ?int {
		while ($position < $end) {
			$element = $this->readElement($content, $position, $end);
			if ($element === null) {
				return null;
			}
			if (in_array($element['id'], self::EBML_SEGMENT_CHILDREN, true)) {
				return $position;
			}
			if ($element['end'] === null || !in_array($element['id'], self::EBML_CLUSTER_CHILDREN, true)) {
				return null;
			}
			$position = $element['end'];
		}
		return $end;
	}

	private function handleError(Throwable $e, int $status): JSONResponse {
		return new JSONResponse([
			'status' => 'error',
			'message' => $e->getMessage(),
		], $status);
	}
}

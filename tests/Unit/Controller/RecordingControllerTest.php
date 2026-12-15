<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Controller;

use Firebase\JWT\JWT;
use OCA\Whiteboard\Consts\JWTConsts;
use OCA\Whiteboard\Service\Authentication\AuthenticateUserServiceFactory;
use OCA\Whiteboard\Service\ConfigService;
use OCA\Whiteboard\Service\File\GetFileServiceFactory;
use OCA\Whiteboard\Service\JWTService;
use OCP\AppFramework\Http;
use OCP\AppFramework\Services\IAppConfig;
use OCP\AppFramework\Services\IInitialState;
use OCP\Constants;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\IConfig;
use OCP\IDateTimeZone;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Share\IManager as ShareManager;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use Psr\Log\LoggerInterface;
use Test\TestCase;

class RecordingControllerTest extends TestCase {
	private const SECRET = 'test-secret-at-least-32-bytes-long';
	private const UID = 'bob';

	private string $uploadedFile;

	private Folder&MockObject $recordings;

	private IInitialState&MockObject $initialState;

	private static function recording(string $name): string {
		return file_get_contents(__DIR__ . '/../../fixtures/recordings/' . $name);
	}

	protected function tearDown(): void {
		if (isset($this->uploadedFile)) {
			unlink($this->uploadedFile);
		}
		parent::tearDown();
	}

	private function makeController(
		?string $content = null,
		string $mimetype = 'application/vnd.excalidraw+json',
		array $jwtClaims = [],
		string $boardName = 'Board.whiteboard',
		int $permissions = Constants::PERMISSION_READ | Constants::PERMISSION_UPDATE,
	): RecordingController {
		$this->uploadedFile = tempnam(sys_get_temp_dir(), 'recording');
		file_put_contents($this->uploadedFile, $content ?? self::recording('seekable.webm'));

		$jwt = JWT::encode(array_filter($jwtClaims + ['userid' => self::UID, 'fileId' => 123, 'exp' => time() + 300], static fn ($claim) => $claim !== null), self::SECRET, JWTConsts::JWT_ALGORITHM);
		$request = $this->createMock(IRequest::class);
		$request->method('getHeader')->willReturnCallback(static fn (string $name): string => $name === 'Authorization' ? 'Bearer ' . $jwt : '');
		$request->method('getUploadedFile')->with('recording')->willReturn(['tmp_name' => $this->uploadedFile]);
		$request->method('getParam')->with('token')->willReturn($jwt);

		$board = $this->createMock(File::class);
		$board->method('getName')->willReturn($boardName);
		$board->method('getMimetype')->willReturn($mimetype);
		$board->method('getPermissions')->willReturn($permissions);

		$this->recordings = $this->createMock(Folder::class);
		$this->recordings->method('getNonExistingName')->willReturnCallback(static fn (string $name): string => str_replace('.webm', ' (2).webm', $name));

		$userFolder = $this->createMock(interface_exists(IUserFolder::class) ? IUserFolder::class : Folder::class);
		$userFolder->method('getFirstNodeById')->willReturn($board);
		$userFolder->method('getById')->willReturn([$board]);
		$userFolder->method('nodeExists')->with('Whiteboard Recordings')->willReturn(true);
		$userFolder->method('get')->with('Whiteboard Recordings')->willReturn($this->recordings);
		$rootFolder = $this->createMock(IRootFolder::class);
		$rootFolder->method('getUserFolder')->with(self::UID)->willReturn($userFolder);

		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn(self::UID);
		$userManager = $this->createMock(IUserManager::class);
		$userManager->method('get')->with(self::UID)->willReturn($user);

		$appConfig = $this->createMock(IAppConfig::class);
		$appConfig->method('getAppValueString')->willReturn(self::SECRET);
		$configService = new ConfigService($appConfig, $this->createMock(IConfig::class));
		$dateTimeZone = $this->createMock(IDateTimeZone::class);
		$dateTimeZone->method('getTimeZone')->willReturn(new \DateTimeZone('UTC'));
		$logger = $this->createMock(LoggerInterface::class);

		$this->initialState = $this->createMock(IInitialState::class);

		return new RecordingController(
			$request,
			$this->initialState,
			$configService,
			new AuthenticateUserServiceFactory($this->createMock(ShareManager::class), $this->createMock(IUserSession::class)),
			new GetFileServiceFactory($rootFolder, $this->createMock(ShareManager::class), $logger),
			new JWTService($configService),
			$userManager,
			$rootFolder,
			$dateTimeZone,
			$this->createMock(IURLGenerator::class),
			$logger,
		);
	}

	public static function recordings(): array {
		$streamed = self::recording('streamed.webm');
		$clusterSize = strpos($streamed, "\x1F\x43\xB6\x75") + 4;
		return [
			'WebM with known sizes' => [self::recording('seekable.webm')],
			'WebM of unknown length' => [$streamed],
			'WebM cluster of unknown length' => [substr_replace($streamed, "\xFF", $clusterSize, 1)],
		];
	}

	#[DataProvider('recordings')]
	public function testUploadKeepsAnEarlierRecordingWithTheSameName(string $recording): void {
		$controller = $this->makeController($recording);
		$this->recordings->expects($this->once())
			->method('newFile')
			->with($this->stringEndsWith(') (2).webm'), $recording)
			->willReturn($this->createMock(File::class));

		$response = $controller->upload(123);

		$this->assertSame(Http::STATUS_OK, $response->getStatus());
		$this->assertStringStartsWith('Board (', $response->getData()['filename']);
		$this->assertStringEndsWith(') (2).webm', $response->getData()['filename']);
	}

	public static function refusedUploads(): array {
		return [
			'HTML instead of a recording' => ['<html>not a recording</html>', 'application/vnd.excalidraw+json', [], Http::STATUS_BAD_REQUEST],
			'Matroska file that is not WebM' => [self::recording('matroska.mkv'), 'application/vnd.excalidraw+json', [], Http::STATUS_BAD_REQUEST],
			'WebM header followed by other content' => [substr(self::recording('seekable.webm'), 0, 0x24) . '<html>not a recording</html>', 'application/vnd.excalidraw+json', [], Http::STATUS_BAD_REQUEST],
			'WebM without video' => [self::recording('audio-only.webm'), 'application/vnd.excalidraw+json', [], Http::STATUS_BAD_REQUEST],
			'cut-off WebM' => [substr(self::recording('seekable.webm'), 0, -16), 'application/vnd.excalidraw+json', [], Http::STATUS_BAD_REQUEST],
			'WebM followed by other content' => [self::recording('seekable.webm') . '<html>not a recording</html>', 'application/vnd.excalidraw+json', [], Http::STATUS_BAD_REQUEST],
			'empty file' => ['', 'application/vnd.excalidraw+json', [], Http::STATUS_BAD_REQUEST],
			'board that is not a whiteboard' => [self::recording('seekable.webm'), 'application/json', [], Http::STATUS_NOT_FOUND, 'config.json'],
			'token issued for another file' => [self::recording('seekable.webm'), 'application/vnd.excalidraw+json', ['fileId' => 456], Http::STATUS_UNAUTHORIZED],
			'token without fileId' => [self::recording('seekable.webm'), 'application/vnd.excalidraw+json', ['fileId' => null], Http::STATUS_UNAUTHORIZED],
			'token issued for no board' => [self::recording('seekable.webm'), 'application/vnd.excalidraw+json', ['fileId' => 0], Http::STATUS_UNAUTHORIZED],
			'read-only token' => [self::recording('seekable.webm'), 'application/vnd.excalidraw+json', ['isFileReadOnly' => true], Http::STATUS_FORBIDDEN],
			'board the user may only read' => [self::recording('seekable.webm'), 'application/vnd.excalidraw+json', [], Http::STATUS_FORBIDDEN, 'Board.whiteboard', Constants::PERMISSION_READ],
		];
	}

	#[DataProvider('refusedUploads')]
	public function testUploadRefusesWhatIsNotARecordingOfTheBoard(string $content, string $mimetype, array $jwtClaims, int $status, string $boardName = 'Board.whiteboard', int $permissions = Constants::PERMISSION_READ | Constants::PERMISSION_UPDATE): void {
		$controller = $this->makeController($content, $mimetype, $jwtClaims, $boardName, $permissions);
		$this->recordings->expects($this->never())->method('newFile');

		$response = $controller->upload(123);

		$this->assertSame($status, $response->getStatus());
		$this->assertSame('error', $response->getData()['status']);
	}

	public function testUploadAnswersForABoardThatIsNotAWhiteboardAsForAMissingFile(): void {
		$controller = $this->makeController(mimetype: 'application/json', boardName: 'config.json');

		$response = $controller->upload(123);

		$this->assertSame('File not found', $response->getData()['message']);
	}

	public function testTheRecordingPageOpensWithATokenOfTheBoard(): void {
		$controller = $this->makeController();
		$this->initialState->expects($this->atLeastOnce())->method('provideInitialState');

		$controller->recording(123, self::UID);
	}

	public function testTheRecordingPageRefusesATokenOfAnotherBoard(): void {
		$controller = $this->makeController(jwtClaims: ['fileId' => 456]);
		$this->initialState->expects($this->never())->method('provideInitialState');

		$controller->recording(123, self::UID);
	}
}

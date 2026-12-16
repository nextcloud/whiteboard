<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Controller;

use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use OCA\Whiteboard\Consts\JWTConsts;
use OCA\Whiteboard\Service\Authentication\AuthenticateUserServiceFactory;
use OCA\Whiteboard\Service\ConfigService;
use OCA\Whiteboard\Service\ExceptionService;
use OCA\Whiteboard\Service\File\GetFileServiceFactory;
use OCA\Whiteboard\Service\JWTService;
use OCP\AppFramework\Services\IAppConfig;
use OCP\Constants;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;
use Psr\Log\LoggerInterface;
use Test\TestCase;

class JWTControllerTest extends TestCase {
	private const SECRET = 'test-secret-at-least-32-bytes-long';
	private const GENERATED_NAME = '/^(Anonymous|Mysterious|Incognito|Unknown|Unnamed) (User|Visitor|Guest|Collaborator|Participant)$/';

	/**
	 * The user in the token of a board opened through a public link
	 *
	 * @param array<string, string> $headers
	 * @return array{id: string, name: string}
	 */
	private function tokenUser(array $headers, ?IUser $sessionUser = null, array $params = ['publicSharingToken' => 'token']): array {
		$request = $this->createStub(IRequest::class);
		$request->method('getHeader')->willReturnCallback(static fn (string $name): string => $headers[$name] ?? '');
		$request->method('getParam')->willReturnCallback(static fn (string $key, $default = null) => $params[$key] ?? $default);

		$file = $this->createStub(File::class);
		$file->method('getId')->willReturn(123);
		$file->method('getName')->willReturn('Board.whiteboard');
		$file->method('getMimetype')->willReturn('application/vnd.excalidraw+json');
		$share = $this->createStub(IShare::class);
		$share->method('getNode')->willReturn($file);
		$share->method('getPermissions')->willReturn(Constants::PERMISSION_READ | Constants::PERMISSION_UPDATE);
		$shareManager = $this->createStub(ShareManager::class);
		$shareManager->method('getShareByToken')->willReturn($share);

		$userSession = $this->createStub(IUserSession::class);
		$userSession->method('getUser')->willReturn($sessionUser);

		$appConfig = $this->createStub(IAppConfig::class);
		$appConfig->method('getAppValueString')->willReturn(self::SECRET);
		$logger = $this->createStub(LoggerInterface::class);

		$controller = new JWTController(
			$request,
			new GetFileServiceFactory($this->createStub(IRootFolder::class), $shareManager, $logger),
			new JWTService(new ConfigService($appConfig, $this->createStub(IConfig::class))),
			new ExceptionService($logger),
			new AuthenticateUserServiceFactory($shareManager, $userSession),
			$userSession,
		);

		$response = $controller->getJWT(123);
		$this->assertSame(200, $response->getStatus(), json_encode($response->getData()));
		$payload = JWT::decode($response->getData()['token'], new Key(self::SECRET, JWTConsts::JWT_ALGORITHM));
		return (array)$payload->user;
	}

	public function testAGuestIsShownWithTheirNickname(): void {
		$user = $this->tokenUser(['X-NC-Nickname' => rawurlencode('Jane Doe')]);

		$this->assertSame('Jane Doe', $user['name']);
		$this->assertMatchesRegularExpression('/^shared_token_[0-9a-f]{16}$/', $user['id']);
	}

	public function testTheNicknameIsUrlDecoded(): void {
		$user = $this->tokenUser(['X-NC-Nickname' => rawurlencode('Иван Петров + 😀')]);

		$this->assertSame('Иван Петров + 😀', $user['name']);
	}

	public function testAGuestWithoutANicknameGetsAGeneratedName(): void {
		$this->assertMatchesRegularExpression(self::GENERATED_NAME, $this->tokenUser([])['name']);
	}

	public function testALoggedInUserOnAPublicLinkKeepsTheGeneratedName(): void {
		$user = $this->tokenUser(['X-NC-Nickname' => rawurlencode('Old guest name')], $this->createStub(IUser::class));

		$this->assertMatchesRegularExpression(self::GENERATED_NAME, $user['name']);
		$this->assertMatchesRegularExpression('/^shared_token_[0-9a-f]{16}$/', $user['id']);
	}

	public function testTheNicknameIsNotTakenFromTheUrl(): void {
		$user = $this->tokenUser([], null, ['publicSharingToken' => 'token', 'guestNickname' => 'Jane']);

		$this->assertMatchesRegularExpression(self::GENERATED_NAME, $user['name']);
	}
}

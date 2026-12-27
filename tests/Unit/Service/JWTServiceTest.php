<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Service;

use Firebase\JWT\JWT;
use OCA\Whiteboard\Consts\JWTConsts;
use OCA\Whiteboard\Exception\UnauthorizedException;
use OCP\AppFramework\Services\IAppConfig;
use OCP\IConfig;
use Test\TestCase;

final class JWTServiceTest extends TestCase {
	private const SECRET = 'a-secret-long-enough-for-hs256-tokens-0123456789';

	private function service(string $secret = self::SECRET): JWTService {
		$appConfig = $this->createMock(IAppConfig::class);
		$appConfig->method('getAppValueString')->willReturn($secret);
		return new JWTService(new ConfigService($appConfig, $this->createMock(IConfig::class)));
	}

	private function token(array $claims): string {
		return JWT::encode($claims + ['exp' => time() + 300], self::SECRET, JWTConsts::JWT_ALGORITHM);
	}

	public function testATokenOfTheBoardGivesItsUser(): void {
		$this->assertSame('alice', $this->service()->getUserIdFromJWT($this->token(['userid' => 'alice', 'fileId' => 7]), 7));
	}

	public function testATokenOfAnotherBoardIsRefused(): void {
		$this->expectException(UnauthorizedException::class);
		$this->service()->getUserIdFromJWT($this->token(['userid' => 'alice', 'fileId' => 8]), 7);
	}

	public function testATokenOfNoBoardIsRefusedForABoard(): void {
		// As the tokens of the admin settings
		$this->expectException(UnauthorizedException::class);
		$this->service()->getUserIdFromJWT($this->token(['userid' => 'alice']), 7);
	}

	public function testATokenWithoutAUserIsRefused(): void {
		$this->expectException(UnauthorizedException::class);
		$this->service()->getUserIdFromJWT($this->token(['fileId' => 7]), 7);
	}

	public function testAShortSecretSignsLikeTheWebsocketServer(): void {
		$service = $this->service('some-random-secret');
		$token = $service->generateJWTFromPayload(['userid' => 'alice', 'fileId' => 7]);

		[$header, $payload, $signature] = explode('.', $token);
		$this->assertSame(JWT::urlsafeB64Encode(hash_hmac('sha256', $header . '.' . $payload, 'some-random-secret', true)), $signature);
		$this->assertSame('alice', $service->getUserIdFromJWT($token, 7));
	}

	public function testWithoutASecretNoTokenIsAccepted(): void {
		$service = $this->service('');
		$token = $service->generateJWTFromPayload(['userid' => 'alice', 'fileId' => 7]);

		$this->expectException(UnauthorizedException::class);
		$service->getUserIdFromJWT($token, 7);
	}
}

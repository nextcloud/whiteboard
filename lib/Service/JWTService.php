<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Service;

use Exception;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use OCA\Whiteboard\Consts\JWTConsts;
use OCA\Whiteboard\Exception\UnauthorizedException;
use OCA\Whiteboard\Model\User;
use OCP\Files\File;
use OCP\Files\InvalidPathException;
use OCP\Files\NotFoundException;

final class JWTService {
	public function __construct(
		private ConfigService $configService,
	) {
	}

	/**
	 * @throws InvalidPathException
	 * @throws NotFoundException
	 */
	public function generateJWT(User $user, File $file, bool $isFileReadOnly = true): string {
		$issuedAt = time();
		$expirationTime = $issuedAt + JWTConsts::EXPIRATION_TIME;
		$payload = [
			'userid' => $user->getUID(),
			'fileId' => $file->getId(),
			'isFileReadOnly' => $isFileReadOnly,
			'user' => [
				'id' => $user->getUID(),
				'name' => $user->getDisplayName()
			],
			'iat' => $issuedAt,
			'exp' => $expirationTime
		];

		return $this->generateJWTFromPayload($payload);
	}

	/**
	 * @throws InvalidPathException
	 * @throws NotFoundException
	 */
	public function generateJWTFromPayload(array $payload): string {
		return JWT::encode($payload, $this->padSecret($this->configService->getJwtSecretKey()), JWTConsts::JWT_ALGORITHM);
	}

	public function isReadOnlyJWT(string $jwt): bool {
		try {
			$decoded = JWT::decode($jwt, $this->getVerificationKey());

			return (bool)($decoded->isFileReadOnly ?? false);
		} catch (Exception) {
			throw new UnauthorizedException();
		}
	}

	/**
	 * @param int|null $fileId the board the request is about; a token made for another board is refused
	 */
	public function getUserIdFromJWT(string $jwt, ?int $fileId = null): string {
		try {
			$decoded = JWT::decode($jwt, $this->getVerificationKey());
		} catch (Exception) {
			throw new UnauthorizedException();
		}
		// Only a token of the board may open it; tokens of the admin settings carry no board and no user
		if ($fileId !== null && (int)($decoded->fileId ?? 0) !== $fileId) {
			throw new UnauthorizedException();
		}
		$userId = $decoded->userid ?? null;
		if (!is_string($userId)) {
			throw new UnauthorizedException();
		}
		return $userId;
	}

	/**
	 * @throws UnauthorizedException without a secret, as anyone could sign a token then
	 */
	private function getVerificationKey(): Key {
		$secret = $this->configService->getJwtSecretKey();
		if ($secret === '') {
			throw new UnauthorizedException();
		}
		return new Key($this->padSecret($secret), JWTConsts::JWT_ALGORITHM);
	}

	/**
	 * php-jwt refuses HS256 keys below 32 bytes. HMAC fills short keys with zero bytes itself,
	 * so the padded secret gives the same signatures and the websocket server accepts them.
	 */
	private function padSecret(string $secret): string {
		return str_pad($secret, 32, "\0");
	}
}

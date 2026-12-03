<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Model;

use OCP\IL10N;

final class PublicSharingUser implements User {
	private const MAX_NICKNAME_LENGTH = 64;

	private ?string $displayName = null;

	public function __construct(
		private string $publicSharingToken,
	) {
	}

	/**
	 * The same guest with the nickname they gave in Talk or on the share page,
	 * marked as a guest so that it cannot pass for an account.
	 * An empty nickname keeps the generated name.
	 */
	public function withGuestNickname(string $nickname, IL10N $l10n): self {
		$nickname = trim((string)preg_replace('/\p{C}+/u', '', $nickname));
		if ($nickname === '') {
			return $this;
		}

		$user = clone $this;
		$user->displayName = $l10n->t('%s (guest)', [mb_substr($nickname, 0, self::MAX_NICKNAME_LENGTH)]);
		return $user;
	}

	#[\Override]
	public function getUID(): string {
		return $this->generateRandomUID();
	}

	#[\Override]
	public function getDisplayName(): string {
		return $this->displayName ?? $this->generateRandomDisplayName();
	}

	public function getPublicSharingToken(): string {
		return $this->publicSharingToken;
	}

	private function generateRandomUID(): string {
		return 'shared_' . $this->publicSharingToken . '_' . bin2hex(random_bytes(8));
	}

	private function generateRandomDisplayName(): string {
		$adjectives = ['Anonymous', 'Mysterious', 'Incognito', 'Unknown', 'Unnamed'];
		$nouns = ['User', 'Visitor', 'Guest', 'Collaborator', 'Participant'];

		$adjective = $adjectives[array_rand($adjectives)];
		$noun = $nouns[array_rand($nouns)];

		return $adjective . ' ' . $noun;
	}
}

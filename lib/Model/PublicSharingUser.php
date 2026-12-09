<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Model;

final class PublicSharingUser implements User {
	private const MAX_NICKNAME_LENGTH = 64;

	/**
	 * Control characters and the characters that change the direction of the text.
	 * Joiners and other format characters stay, emoji and many names need them.
	 */
	private const REMOVED_CHARACTERS = '/[\p{Cc}\x{061C}\x{200E}\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}]+/u';
	/**
	 * Letters and symbols that show as blanks: the Hangul fillers and the blank braille pattern
	 */
	private const BLANKS = '\x{115F}\x{1160}\x{3164}\x{FFA0}\x{2800}';
	private const OUTER_SPACES = '/^[\p{Z}\s\x{200B}\x{FEFF}' . self::BLANKS . ']+|[\p{Z}\s\x{200B}\x{FEFF}' . self::BLANKS . ']+$/u';
	private const NOTHING_VISIBLE = '/^[\p{Z}\p{Cf}\s' . self::BLANKS . ']*$/u';

	private ?string $nickname = null;

	public function __construct(
		private string $publicSharingToken,
	) {
	}

	/**
	 * The same guest with the nickname they gave in Talk or on the share page.
	 * The clients mark it as the name of a guest when they show it.
	 * A nickname with nothing visible in it keeps the generated name.
	 */
	public function withGuestNickname(string $nickname): self {
		$nickname = $this->trim((string)preg_replace(self::REMOVED_CHARACTERS, '', $nickname));
		$nickname = $this->trim(mb_substr($nickname, 0, self::MAX_NICKNAME_LENGTH));
		if (preg_match(self::NOTHING_VISIBLE, $nickname) !== 0) {
			return $this;
		}

		$user = clone $this;
		$user->nickname = $nickname;
		return $user;
	}

	#[\Override]
	public function getUID(): string {
		return $this->generateRandomUID();
	}

	#[\Override]
	public function getDisplayName(): string {
		return $this->nickname ?? $this->generateRandomDisplayName();
	}

	public function getPublicSharingToken(): string {
		return $this->publicSharingToken;
	}

	private function trim(string $text): string {
		return (string)preg_replace(self::OUTER_SPACES, '', $text);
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

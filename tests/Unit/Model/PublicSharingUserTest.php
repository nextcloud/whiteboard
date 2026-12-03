<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Model;

use OCP\IL10N;
use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

final class PublicSharingUserTest extends TestCase {
	private function l10n(): IL10N {
		$l10n = $this->createStub(IL10N::class);
		$l10n->method('t')->willReturnCallback(
			static fn (string $text, array $parameters = []): string => vsprintf($text, $parameters),
		);
		return $l10n;
	}

	public function testAGuestWithoutANicknameGetsAGeneratedName(): void {
		$name = (new PublicSharingUser('token'))->getDisplayName();
		$this->assertMatchesRegularExpression('/^(Anonymous|Mysterious|Incognito|Unknown|Unnamed) (User|Visitor|Guest|Collaborator|Participant)$/', $name);
	}

	public function testAGuestIsShownWithTheirNicknameMarkedAsGuest(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname('  Jane Doe ', $this->l10n());
		$this->assertSame('Jane Doe (guest)', $user->getDisplayName());
	}

	public function testTheNicknameKeepsTheSharingToken(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname('Jane', $this->l10n());
		$this->assertSame('token', $user->getPublicSharingToken());
		$this->assertStringStartsWith('shared_token_', $user->getUID());
	}

	public function testControlAndInvisibleCharactersAreRemoved(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname("Ja\u{202E}ne\n\t\u{200B}", $this->l10n());
		$this->assertSame('Jane (guest)', $user->getDisplayName());
	}

	public function testALongNicknameIsCut(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname(str_repeat('Я', 100), $this->l10n());
		$this->assertSame(str_repeat('Я', 64) . ' (guest)', $user->getDisplayName());
	}

	#[DataProvider('emptyNicknames')]
	public function testAnEmptyNicknameKeepsTheGeneratedName(string $nickname): void {
		$guest = new PublicSharingUser('token');
		$this->assertSame($guest, $guest->withGuestNickname($nickname, $this->l10n()));
	}

	public static function emptyNicknames(): array {
		return [
			'empty' => [''],
			'blank' => [" \n\t "],
			'invisible only' => ["\u{200B}\u{202E}"],
			'invalid UTF-8' => ["\xff\xfe"],
		];
	}
}

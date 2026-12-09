<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Model;

use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

final class PublicSharingUserTest extends TestCase {
	public function testAGuestWithoutANicknameGetsAGeneratedName(): void {
		$name = (new PublicSharingUser('token'))->getDisplayName();
		$this->assertMatchesRegularExpression('/^(Anonymous|Mysterious|Incognito|Unknown|Unnamed) (User|Visitor|Guest|Collaborator|Participant)$/', $name);
	}

	public function testAGuestIsShownWithTheirNickname(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname("\u{00A0} Jane Doe \u{3000}");
		$this->assertSame('Jane Doe', $user->getDisplayName());
	}

	public function testTheNicknameKeepsTheSharingToken(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname('Jane');
		$this->assertSame('token', $user->getPublicSharingToken());
		$this->assertStringStartsWith('shared_token_', $user->getUID());
	}

	public function testControlAndDirectionCharactersAreRemoved(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname("Ja\u{202E}ne\n\t\u{2066}\u{200F}\u{200B}");
		$this->assertSame('Jane', $user->getDisplayName());
	}

	#[DataProvider('namesWithJoiners')]
	public function testJoinersAndNewCharactersAreKept(string $nickname): void {
		$this->assertSame($nickname, (new PublicSharingUser('token'))->withGuestNickname($nickname)->getDisplayName());
	}

	public static function namesWithJoiners(): array {
		return [
			'zero width non-joiner' => ["علی\u{200C}رضا"],
			'emoji ZWJ sequence' => ["Jane \u{1F469}\u{200D}\u{1F4BB}"],
			'emoji tag sequence' => ["Jane \u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}"],
			'character not assigned yet' => ["Jane \u{1FAEA}"],
		];
	}

	public function testBlanksAroundTheNicknameAreRemoved(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname("\u{3164}Jane\u{2800}\u{3164}\u{FFA0}\u{115F}\u{1160}");
		$this->assertSame('Jane', $user->getDisplayName());
	}

	public function testALongNicknameIsCut(): void {
		$user = (new PublicSharingUser('token'))->withGuestNickname(str_repeat('Я', 100));
		$this->assertSame(str_repeat('Я', 64), $user->getDisplayName());
	}

	#[DataProvider('emptyNicknames')]
	public function testANicknameWithNothingVisibleKeepsTheGeneratedName(string $nickname): void {
		$guest = new PublicSharingUser('token');
		$this->assertSame($guest, $guest->withGuestNickname($nickname));
	}

	public static function emptyNicknames(): array {
		return [
			'empty' => [''],
			'blank' => [" \n\t "],
			'no-break spaces' => ["\u{00A0}\u{00A0}\u{202F}"],
			'invisible only' => ["\u{200B}\u{202E}\u{200D}\u{FEFF}"],
			'invalid UTF-8' => ["\xff\xfe"],
			'Hangul fillers' => ["\u{3164}\u{FFA0}\u{115F}\u{1160}"],
			'blank braille pattern' => ["\u{2800}\u{2800}"],
		];
	}
}

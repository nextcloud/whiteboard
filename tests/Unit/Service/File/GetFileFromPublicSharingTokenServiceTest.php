<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Service\File;

use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\NotFoundException;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;
use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

class GetFileFromPublicSharingTokenServiceTest extends TestCase {
	private function makeService(string $mimetype, bool $sharedAsFolder, string $name = 'Board.whiteboard'): GetFileFromPublicSharingTokenService {
		$file = $this->createMock(File::class);
		$file->method('getMimetype')->willReturn($mimetype);
		$file->method('getName')->willReturn($name);

		$node = $file;
		if ($sharedAsFolder) {
			$node = $this->createMock(Folder::class);
			$node->method('getFirstNodeById')->with(123)->willReturn($file);
		}

		$share = $this->createMock(IShare::class);
		$share->method('getNode')->willReturn($node);
		$shareManager = $this->createMock(ShareManager::class);
		$shareManager->method('getShareByToken')->with('token')->willReturn($share);

		return new GetFileFromPublicSharingTokenService($shareManager, 'token', 123);
	}

	public static function shares(): array {
		return [
			'shared file' => [false],
			'file in a shared folder' => [true],
		];
	}

	#[DataProvider('shares')]
	public function testReturnsWhiteboard(bool $sharedAsFolder): void {
		$file = $this->makeService('application/vnd.excalidraw+json', $sharedAsFolder)->getFile();

		$this->assertSame('application/vnd.excalidraw+json', $file->getMimetype());
	}

	#[DataProvider('shares')]
	public function testReturnsWhiteboardWithAStaleType(bool $sharedAsFolder): void {
		$file = $this->makeService('application/octet-stream', $sharedAsFolder)->getFile();

		$this->assertSame('Board.whiteboard', $file->getName());
	}

	#[DataProvider('shares')]
	public function testRefusesFileThatIsNotAWhiteboard(bool $sharedAsFolder): void {
		$this->expectException(NotFoundException::class);

		$this->makeService('application/json', $sharedAsFolder, 'config.json')->getFile();
	}
}

<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Tests\Teams;

use OCA\Whiteboard\AppInfo\Application;
use OCA\Whiteboard\Teams\TeamOwnedResourceProvider;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\Common\Exception\NotPermittedException;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IFilenameValidator;
use OCP\Files\IRootFolder;
use OCP\Files\ISetupManager;
use OCP\Files\IUserFolder;
use OCP\Files\NotPermittedException as FilesNotPermittedException;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserSession;
use OCP\Teams\ITeamFolderProvider;
use OCP\Teams\ITeamManager;
use OCP\Teams\ITeamOwnedResourceProvider;
use OCP\Teams\Team;
use OCP\Teams\TeamFolder;
use OCP\Teams\TeamResource;
use PHPUnit\Framework\TestCase;

final class TeamOwnedResourceProviderTest extends TestCase {
	public function testApplicationRegistersOwnedProviderAsResourceProvider(): void {
		if (!interface_exists(ITeamOwnedResourceProvider::class)) {
			$this->markTestSkipped('Requires the core owned resource provider API');
		}
		$context = $this->createMock(IRegistrationContext::class);
		$context->expects($this->once())->method('registerTeamResourceProvider')->with(TeamOwnedResourceProvider::class);
		$app = $this->getMockBuilder(Application::class)->disableOriginalConstructor()->onlyMethods([])->getMock();
		$app->register($context);
	}

	private function fixture(?ITeamManager $teams = null, ?IUserSession $session = null, ?ISetupManager $fileSetup = null, ?callable $onFolderLookup = null, bool $boardExists = false, bool $foldersExist = true, bool $creatable = true, bool $boardDeletable = true, bool $parentCreatable = true): array {
		$root = $this->createMock(IRootFolder::class);
		$home = $this->createMock(IUserFolder::class);
		$folder = $this->createMock(Folder::class);
		$child = $this->createMock(Folder::class);
		$systemFolder = $this->createMock(Folder::class);
		$whiteboardsFolder = $this->createMock(Folder::class);
		$board = $this->createMock(File::class);
		$outsideBoard = $this->createMock(File::class);
		$root->method('getUserFolder')->with('member')->willReturn($home);
		$home->method('getPath')->willReturn('/member/files');
		$home->method('get')->with('Team')->willReturnCallback(static function () use ($folder, $onFolderLookup) {
			if ($onFolderLookup !== null) {
				$onFolderLookup();
			}
			return $folder;
		});
		$home->method('getRelativePath')->willReturn('/Team/Sub/Sketch.whiteboard');
		$folder->method('getId')->willReturn(1);
		$folder->method('getDirectoryListing')->willReturn([$child]);
		$folder->method('isCreatable')->willReturn($creatable);
		$folder->method('nodeExists')->willReturn($foldersExist);
		$folder->method('newFolder')->with('.system')->willReturn($systemFolder);
		$folder->method('get')->with('.system')->willReturn($systemFolder);
		$systemFolder->method('nodeExists')->willReturn($foldersExist);
		$systemFolder->method('newFolder')->with('whiteboards')->willReturn($whiteboardsFolder);
		$systemFolder->method('get')->with('whiteboards')->willReturn($whiteboardsFolder);
		$whiteboardsFolder->method('isCreatable')->willReturn($parentCreatable);
		$child->method('getId')->willReturn(2);
		$child->method('isReadable')->willReturn(true);
		$child->method('getDirectoryListing')->willReturn([$outsideBoard]);
		$child->method('getPath')->willReturn('/member/files/Team/Sub');
		$board->method('getId')->willReturn(42);
		$board->method('getName')->willReturn('Sketch.whiteboard');
		$board->method('getPath')->willReturn('/member/files/Team/.system/whiteboards/Sketch.whiteboard');
		$board->method('isReadable')->willReturn(true);
		$board->method('isDeletable')->willReturn($boardDeletable);
		$board->method('getParent')->willReturn($whiteboardsFolder);
		$outsideBoard->method('getId')->willReturn(44);
		$outsideBoard->method('getName')->willReturn('Outside.whiteboard');
		$outsideBoard->method('isReadable')->willReturn(true);
		$whiteboardsFolder->method('getDirectoryListing')->willReturn([$board]);
		$filenames = $this->createMock(IFilenameValidator::class);
		$filenames->method('isFilenameValid')->willReturnCallback(static fn (string $name): bool => !str_contains($name, '/'));
		$l10n = $this->createMock(IL10N::class);
		$l10n->method('t')->willReturnArgument(0);
		$urls = $this->createMock(IURLGenerator::class);
		$urls->method('getAbsoluteURL')->willReturnCallback(static fn (string $path): string => 'https://cloud.example' . $path);
		$urls->method('linkToRouteAbsolute')->willReturnCallback(static fn (string $route, array $parameters): string => 'https://cloud.example/index.php/f/' . $parameters['fileid']);
		$whiteboardsFolder->method('nodeExists')->willReturnCallback(static fn (string $name): bool => $boardExists && in_array($name, ['New whiteboard.whiteboard', 'Team Name.whiteboard'], true));
		if ($teams === null) {
			$folderProvider = $this->createMock(ITeamFolderProvider::class);
			$folderProvider->method('getTeamFolder')->with('team')->willReturn(new TeamFolder(1, 'Team'));
			$teams = $this->createMock(ITeamManager::class);
			$teams->method('getTeamFolderProvider')->willReturn($folderProvider);
		}
		if ($session === null) {
			$user = $this->createMock(IUser::class);
			$user->method('getUID')->willReturn('member');
			$session = $this->createMock(IUserSession::class);
			$session->method('getUser')->willReturn($user);
		}
		$provider = new TeamOwnedResourceProvider($urls, $root, $fileSetup ?? $this->createMock(ISetupManager::class), $filenames, $l10n, $teams, $session);
		$context = ['team', 'Team Name', 'member', new TeamFolder(1, 'Team')];
		return [$provider, $context, $whiteboardsFolder, $board];
	}

	public function testOnlyListsBoardsFromTheWhiteboardsFolder(): void {
		[$provider, $context] = $this->fixture();
		$result = $provider->getOwnedByTeam($context[0], ['42']);
		$this->assertSame(['42'], array_map(static fn (TeamResource $resource) => $resource->getId(), $result));
		$this->assertSame('https://cloud.example/index.php/f/42', $result[0]->getUrl());
		$this->assertSame('https://cloud.example/f/42', $result[0]->getReferenceUrl());
		$this->assertSame([['id' => 'whiteboard', 'label' => 'Create whiteboard']], $provider->getCreateActions('team', 'member', $context[3]));
		$this->assertSame([], $provider->getCreateActions('team', 'member', null));
		$this->assertSame([], $provider->getCreateActions('team', 'other', $context[3]));
	}

	public function testMissingWhiteboardsFolderHasNoResources(): void {
		[$provider, $context] = $this->fixture(foldersExist: false);
		$this->assertSame([], $provider->getOwnedByTeam($context[0], ['42']));
	}

	public function testOnlyReturnsPinnedBoards(): void {
		[$provider, $context] = $this->fixture();
		$this->assertSame([], $provider->getOwnedByTeam($context[0], []));
		$this->assertSame(['42'], array_map(
			static fn (TeamResource $resource) => $resource->getId(),
			$provider->getOwnedByTeam($context[0], ['42']),
		));
	}

	public function testDoesNotListBoardsWithoutCurrentUser(): void {
		$session = $this->createMock(IUserSession::class);
		$teams = $this->createMock(ITeamManager::class);
		$teams->expects($this->never())->method('getTeamFolderProvider');
		[$provider] = $this->fixture($teams, $session);

		$this->assertSame([], $provider->getOwnedByTeam('team', ['42']));
	}

	public function testInitializesUserFilesystemBeforeResolvingTeamFolder(): void {
		$initialized = false;
		$fileSetup = $this->createMock(ISetupManager::class);
		$fileSetup->expects($this->once())->method('setupForPath')->with('/member/files', true)
			->willReturnCallback(static function () use (&$initialized): void {
				$initialized = true;
			});
		[$provider, $context] = $this->fixture(
			fileSetup: $fileSetup,
			onFolderLookup: function () use (&$initialized): void {
				$this->assertTrue($initialized, 'The filesystem must be initialized before looking up the team folder');
			},
		);
		$this->assertCount(1, $provider->getOwnedByTeam($context[0], ['42']));
	}

	public function testResourceProviderOnlyFindsBoardsInAccessibleTeams(): void {
		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('member');
		$session = $this->createMock(IUserSession::class);
		$session->method('getUser')->willReturn($user);
		$folderProvider = $this->createMock(ITeamFolderProvider::class);
		$folderProvider->expects($this->once())->method('getTeamFolder')->with('team')->willReturn(new TeamFolder(1, 'Team'));
		$teams = $this->createMock(ITeamManager::class);
		$teams->method('getTeam')->willReturnMap([['team', 'member', new Team('team', 'Team', null)], ['other', 'member', null]]);
		$teams->method('getTeamFolderProvider')->willReturn($folderProvider);
		[$provider] = $this->fixture($teams, $session);

		$this->assertTrue($provider->isSharedWithTeam('team', '42'));
		$this->assertFalse($provider->isSharedWithTeam('other', '42'));
	}

	public function testNeverClaimsOwnershipOfActivityObjects(): void {
		[$provider] = $this->fixture();

		$this->assertNull($provider->getOwningTeamId('files', '42'));
	}

	public function testCannotCreateBoardsForAnotherUser(): void {
		[$provider, , $folder] = $this->fixture();
		$folder->expects($this->never())->method('newFile');
		$this->expectException(NotPermittedException::class);
		$provider->createResourceForAction('whiteboard', 'team', 'Team', 'other', new TeamFolder(1, 'Team'));
	}

	public function testUnknownActionCannotCreateBoards(): void {
		[$provider, $context, $folder] = $this->fixture();
		$folder->expects($this->never())->method('newFile');
		$this->expectException(\InvalidArgumentException::class);
		$provider->createResourceForAction('unknown', ...$context);
	}

	public function testUnwritableTeamFolderCannotCreateBoards(): void {
		[$provider, $context, $folder] = $this->fixture(creatable: false);
		$folder->expects($this->never())->method('newFile');
		$this->assertSame([], $provider->getCreateActions('team', 'member', $context[3]));
		$this->expectException(NotPermittedException::class);
		$provider->createResourceForAction('whiteboard', ...$context);
	}

	public function testCreateReturnsItsNavigationEntry(): void {
		[$provider, $context, $folder] = $this->fixture(foldersExist: false);
		$new = $this->createMock(File::class);
		$new->method('getId')->willReturn(43);
		$new->method('getName')->willReturn('New whiteboard.whiteboard');
		$folder->expects($this->once())->method('getNonExistingName')->with('New whiteboard.whiteboard')->willReturn('New whiteboard.whiteboard');
		$folder->expects($this->once())->method('newFile')->with('New whiteboard.whiteboard', '')->willReturn($new);
		$resource = $provider->createResourceForAction('whiteboard', ...$context);
		$this->assertSame('43', $resource->getId());
		$this->assertSame('New whiteboard', $resource->getLabel());
	}

	public function testCreateDoesNotOverwriteExistingBoards(): void {
		[$provider, $context, $folder] = $this->fixture(boardExists: true, foldersExist: false);
		$folder->method('getNonExistingName')->with('New whiteboard.whiteboard')->willReturn('New whiteboard.whiteboard');
		$folder->expects($this->never())->method('newFile');
		$this->expectException(\InvalidArgumentException::class);
		$provider->createResourceForAction('whiteboard', ...$context);
	}

	public function testCreationUsesAnAvailableName(): void {
		[$provider, $context, $folder] = $this->fixture(foldersExist: false);
		$new = $this->createMock(File::class);
		$new->method('getId')->willReturn(43);
		$new->method('getName')->willReturn('New whiteboard (2).whiteboard');
		$folder->expects($this->once())->method('getNonExistingName')->with('New whiteboard.whiteboard')->willReturn('New whiteboard (2).whiteboard');
		$folder->expects($this->once())->method('newFile')->with('New whiteboard (2).whiteboard', '')->willReturn($new);
		$this->assertSame('43', $provider->createResourceForAction('whiteboard', ...$context)->getId());
	}

	public function testImplementsCoreProviderWithoutLoadingATeamsViewer(): void {
		if (!interface_exists(ITeamOwnedResourceProvider::class)) {
			$this->markTestSkipped('Requires the core Teams app provider API');
		}
		$urlGenerator = $this->createMock(IURLGenerator::class);
		$urlGenerator->expects($this->never())->method('linkTo');
		$provider = new TeamOwnedResourceProvider($urlGenerator, $this->createMock(IRootFolder::class), $this->createMock(ISetupManager::class), $this->createMock(IFilenameValidator::class), $this->createMock(IL10N::class), $this->createMock(ITeamManager::class), $this->createMock(IUserSession::class));
		$this->assertInstanceOf(ITeamOwnedResourceProvider::class, $provider);
		$this->assertSame('whiteboard', $provider->getId());
	}

	public function testRenameAndDeleteOwnedWhiteboard(): void {
		[$provider, , $folder, $board] = $this->fixture();
		$folder->method('getPath')->willReturn('/member/files/Team/.system/whiteboards');
		$renamed = $this->createMock(File::class);
		$renamed->method('getId')->willReturn(42);
		$renamed->method('getName')->willReturn('New.whiteboard');
		$board->expects($this->once())->method('move')->with('/member/files/Team/.system/whiteboards/New.whiteboard')->willReturn($renamed);
		$board->expects($this->once())->method('delete');

		$resource = $provider->renameResource('team', '42', 'member', 'New');
		$this->assertSame('New', $resource->getLabel());
		$this->assertTrue($resource->jsonSerialize()['canRename']);
		$this->assertTrue($resource->jsonSerialize()['canDelete']);
		$provider->deleteResource('team', '42', 'member');
	}

	public function testCannotDeleteWhiteboardWithoutFilePermission(): void {
		[$provider, , , $board] = $this->fixture(boardDeletable: false);
		$board->expects($this->never())->method('delete');
		$this->expectException(NotPermittedException::class);
		$provider->deleteResource('team', '42', 'member');
	}

	public function testCannotRenameWhiteboardWithoutTeamFolderCreatePermission(): void {
		[$provider, , , $board] = $this->fixture(parentCreatable: false);
		$board->expects($this->never())->method('move');
		$this->expectException(NotPermittedException::class);
		$provider->renameResource('team', '42', 'member', 'New');
	}

	public function testResourceCapabilitiesDescribeSupportedOperations(): void {
		[$provider, $context] = $this->fixture(boardDeletable: false);

		$resources = $provider->getOwnedByTeam($context[0], ['42']);
		$this->assertTrue($resources[0]->jsonSerialize()['canRename']);
		$this->assertTrue($resources[0]->jsonSerialize()['canDelete']);
	}

	#[\PHPUnit\Framework\Attributes\DataProvider('teamFolderResolutionFailures')]
	public function testUnavailableTeamFolderHasNoActionsOrResources(\Throwable $error): void {
		[$provider, $context] = $this->fixture(onFolderLookup: static function () use ($error): void {
			throw $error;
		});

		$this->assertSame([], $provider->getCreateActions('team', 'member', $context[3]));
		$this->assertSame([], $provider->getOwnedByTeam('team', ['42']));
	}

	public static function teamFolderResolutionFailures(): array {
		return [
			'missing folder' => [new \OCP\Files\NotFoundException('Team folder unavailable')],
			'inaccessible folder' => [new FilesNotPermittedException('Team folder access denied')],
		];
	}

	#[\PHPUnit\Framework\Attributes\DataProvider('filesystemOperations')]
	public function testFilesystemPermissionFailuresUseCommonException(string $operation): void {
		$error = new FilesNotPermittedException('Filesystem access denied');
		[$provider, $context] = $this->fixture(onFolderLookup: static function () use ($error): void {
			throw $error;
		});
		try {
			switch ($operation) {
				case 'actions':
					$provider->getCreateActions('team', 'member', $context[3]);
					break;
				case 'lookup':
					$provider->getOwnedByTeam('team', ['42']);
					break;
				case 'create':
					$provider->createResourceForAction('whiteboard', ...$context);
					break;
				case 'rename':
					$provider->renameResource('team', '42', 'member', 'New');
					break;
				case 'delete':
					$provider->deleteResource('team', '42', 'member');
					break;
			}
			$this->fail('Expected a permission exception');
		} catch (NotPermittedException $exception) {
			$this->assertSame($error, $exception->getPrevious());
		}
	}

	public static function filesystemOperations(): array {
		return [
			['create'],
			['rename'],
			['delete'],
		];
	}

	#[\PHPUnit\Framework\Attributes\DataProvider('filesystemMutations')]
	public function testFilesystemMutationPermissionFailuresUseCommonException(string $operation): void {
		[$provider, $context, $folder, $board] = $this->fixture(foldersExist: $operation !== 'create');
		$error = new FilesNotPermittedException('Filesystem access denied');
		if ($operation === 'create') {
			$folder->method('getNonExistingName')->willReturn('New.whiteboard');
			$folder->method('newFile')->willThrowException($error);
		} else {
			$board->method($operation === 'rename' ? 'move' : 'delete')->willThrowException($error);
		}
		try {
			if ($operation === 'create') {
				$provider->createResourceForAction('whiteboard', ...$context);
			} elseif ($operation === 'rename') {
				$provider->renameResource('team', '42', 'member', 'New');
			} else {
				$provider->deleteResource('team', '42', 'member');
			}
			$this->fail('Expected a permission exception');
		} catch (NotPermittedException $exception) {
			$this->assertSame($error, $exception->getPrevious());
		}
	}

	public static function filesystemMutations(): array {
		return [
			['create'],
			['rename'],
			['delete'],
		];
	}

	#[\PHPUnit\Framework\Attributes\DataProvider('filesystemMutations')]
	public function testMissingFilesystemNodeDuringMutationIsReported(string $operation): void {
		[$provider, $context, $folder, $board] = $this->fixture(foldersExist: $operation !== 'create');
		$error = new \OCP\Files\NotFoundException('Filesystem node not found');
		if ($operation === 'create') {
			$folder->method('getNonExistingName')->willReturn('New.whiteboard');
			$folder->method('newFile')->willThrowException($error);
		} else {
			$board->method($operation === 'rename' ? 'move' : 'delete')->willThrowException($error);
		}

		try {
			if ($operation === 'create') {
				$provider->createResourceForAction('whiteboard', ...$context);
			} elseif ($operation === 'rename') {
				$provider->renameResource('team', '42', 'member', 'New');
			} else {
				$provider->deleteResource('team', '42', 'member');
			}
			$this->fail('Expected an invalid argument exception');
		} catch (\InvalidArgumentException $exception) {
			$this->assertSame($error, $exception->getPrevious());
		}
	}

	public function testMissingTeamFolderDuringCreationIsReported(): void {
		$error = new \OCP\Files\NotFoundException('Team folder unavailable');
		[$provider, $context] = $this->fixture(onFolderLookup: static function () use ($error): void {
			throw $error;
		});

		try {
			$provider->createResourceForAction('whiteboard', ...$context);
			$this->fail('Expected an invalid argument exception');
		} catch (\InvalidArgumentException $exception) {
			$this->assertSame($error, $exception->getPrevious());
		}
	}

	#[\PHPUnit\Framework\Attributes\DataProvider('existingResourceMutations')]
	public function testMissingWhiteboardIsReported(string $operation): void {
		[$provider, , , $board] = $this->fixture();
		$board->expects($this->never())->method($operation === 'rename' ? 'move' : 'delete');
		try {
			if ($operation === 'rename') {
				$provider->renameResource('team', '44', 'member', 'New');
			} else {
				$provider->deleteResource('team', '44', 'member');
			}
			$this->fail('Expected an invalid argument exception');
		} catch (\InvalidArgumentException $exception) {
			$this->assertInstanceOf(\OCP\Files\NotFoundException::class, $exception->getPrevious());
		}
	}

	public static function existingResourceMutations(): array {
		return [
			['rename'],
			['delete'],
		];
	}

	public function testRenameDoesNotOverwriteExistingWhiteboard(): void {
		[$provider, , , $board] = $this->fixture(boardExists: true);
		$board->expects($this->never())->method('move');
		$this->expectException(\InvalidArgumentException::class);
		$provider->renameResource('team', '42', 'member', 'Team Name');
	}

	public function testRenameRejectsInvalidName(): void {
		[$provider, , , $board] = $this->fixture();
		$board->expects($this->never())->method('move');
		$this->expectException(\InvalidArgumentException::class);
		$provider->renameResource('team', '42', 'member', '../other');
	}
}

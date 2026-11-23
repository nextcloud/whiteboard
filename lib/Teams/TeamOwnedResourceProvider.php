<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Teams;

use InvalidArgumentException;
use OCP\Common\Exception\NotPermittedException;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IFilenameValidator;
use OCP\Files\IRootFolder;
use OCP\Files\ISetupManager;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException as FilesNotPermittedException;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Teams\ITeamManager;
use OCP\Teams\ITeamOwnedResourceProvider;
use OCP\Teams\TeamFolder;
use OCP\Teams\TeamResource;
use RuntimeException;

class TeamOwnedResourceProvider implements ITeamOwnedResourceProvider {
	/** @psalm-suppress PossiblyUnusedMethod */
	public function __construct(
		private IURLGenerator $urlGenerator,
		private IRootFolder $root,
		private ISetupManager $fileSetup,
		private IFilenameValidator $filenames,
		private IL10N $l10n,
		private ITeamManager $teamManager,
		private IUserSession $userSession,
	) {
	}

	#[\Override]
	public function getId(): string {
		return 'whiteboard';
	}

	#[\Override]
	public function getName(): string {
		return $this->l10n->t('Whiteboard');
	}

	#[\Override]
	public function getIconSvg(): string {
		return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M3 3H21V17H13V19H17V21H7V19H11V17H3V3M5 5V15H19V5H5Z"/></svg>';
	}

	#[\Override]
	public function getSharedWith(string $teamId): array {
		$userId = $this->userSession->getUser()?->getUID();
		if ($userId === null || $this->teamManager->getTeam($teamId, $userId) === null) {
			return [];
		}
		try {
			$folder = $this->teamManager->getTeamFolderProvider()?->getTeamFolder($teamId);
			return $this->resources($userId, $folder);
		} catch (NotFoundException|FilesNotPermittedException) {
			return [];
		}
	}

	#[\Override]
	public function isSharedWithTeam(string $teamId, string $resourceId): bool {
		foreach ($this->getSharedWith($teamId) as $resource) {
			if ($resource->getId() === $resourceId) {
				return true;
			}
		}
		return false;
	}

	#[\Override]
	public function getTeamsForResource(string $resourceId): array {
		$userId = $this->userSession->getUser()?->getUID();
		if ($userId === null) {
			return [];
		}
		$teamIds = [];
		foreach ($this->teamManager->getTeamsForUser($userId) as $team) {
			if ($this->isSharedWithTeam($team->getId(), $resourceId)) {
				$teamIds[] = $team->getId();
			}
		}
		return $teamIds;
	}

	#[\Override]
	public function getOwnedByTeam(string $teamId, array $resourceIds): array {
		$userId = $this->userSession->getUser()?->getUID();
		if ($userId === null) {
			return [];
		}
		try {
			$folder = $this->teamManager->getTeamFolderProvider()?->getTeamFolder($teamId);
			return $this->resources($userId, $folder, $resourceIds);
		} catch (NotFoundException|FilesNotPermittedException) {
			return [];
		}
	}

	#[\Override]
	public function getCreateActions(string $teamId, string $userId, ?TeamFolder $folder): array {
		if (!$this->isCurrentUser($userId)) {
			return [];
		}
		try {
			return $folder !== null && $this->teamFolder($userId, $folder)->isCreatable()
				? [['id' => 'whiteboard', 'label' => $this->l10n->t('Create whiteboard')]]
				: [];
		} catch (NotFoundException|FilesNotPermittedException) {
			return [];
		}
	}

	#[\Override]
	public function getOwningTeamId(string $objectType, string $objectId): ?string {
		// Whiteboards are plain files in the team folder, so their activities are
		// published by the files app, which is responsible for resolving the owning team.
		return null;
	}

	/** @return list<TeamResource> */
	private function resources(string $userId, ?TeamFolder $folder, ?array $resourceIds = null): array {
		return array_map(fn (File $board): TeamResource => $this->resource($board), $this->boards($userId, $folder, $resourceIds));
	}

	#[\Override]
	public function createResourceForAction(string $actionId, string $teamId, string $teamName, string $userId, ?TeamFolder $folder): TeamResource {
		if ($actionId !== 'whiteboard') {
			throw new InvalidArgumentException('Unknown Teams create action');
		}
		$this->requireCurrentUser($userId);
		$name = $this->name($this->l10n->t('New whiteboard'));
		try {
			if ($folder === null || !$this->teamFolder($userId, $folder)->isCreatable()) {
				throw new NotPermittedException('Cannot add a whiteboard to this team');
			}
			$folder = $this->whiteboardFolder($userId, $folder, true);
			if (!$folder->isCreatable()) {
				throw new NotPermittedException('Team whiteboards folder is not writable');
			}
			$name = $folder->getNonExistingName($name . '.whiteboard');
			if ($folder->nodeExists($name)) {
				throw new InvalidArgumentException('Whiteboard already exists');
			}
			$board = $folder->newFile($name, '');
			return $this->resource($board);
		} catch (NotFoundException $e) {
			throw new InvalidArgumentException('Team folder or whiteboard not found', 0, $e);
		} catch (FilesNotPermittedException $e) {
			throw new NotPermittedException($e->getMessage(), 0, $e);
		}
	}

	#[\Override]
	public function renameResource(string $teamId, string $resourceId, string $userId, string $name): TeamResource {
		$this->requireCurrentUser($userId);
		$name = $this->name($name) . '.whiteboard';
		try {
			$board = $this->ownedBoard($teamId, $resourceId, $userId);
			if ($board->getName() === $name) {
				return $this->resource($board);
			}
			$parent = $board->getParent();
			if (!$parent->isCreatable() || !$board->isDeletable()) {
				throw new NotPermittedException('Cannot rename this whiteboard');
			}
			if ($parent->nodeExists($name)) {
				throw new InvalidArgumentException('Whiteboard already exists');
			}
			$moved = $board->move($parent->getPath() . '/' . $name);
			if (!$moved instanceof File) {
				throw new RuntimeException('Renamed whiteboard is not a file');
			}
			return $this->resource($moved);
		} catch (NotFoundException $e) {
			throw new InvalidArgumentException('Team folder or whiteboard not found', 0, $e);
		} catch (FilesNotPermittedException $e) {
			throw new NotPermittedException($e->getMessage(), 0, $e);
		}
	}

	#[\Override]
	public function deleteResource(string $teamId, string $resourceId, string $userId): void {
		$this->requireCurrentUser($userId);
		try {
			$board = $this->ownedBoard($teamId, $resourceId, $userId);
			if (!$board->isDeletable()) {
				throw new NotPermittedException('Cannot delete this whiteboard');
			}
			$board->delete();
		} catch (NotFoundException $e) {
			throw new InvalidArgumentException('Team folder or whiteboard not found', 0, $e);
		} catch (FilesNotPermittedException $e) {
			throw new NotPermittedException($e->getMessage(), 0, $e);
		}
	}

	private function isCurrentUser(string $userId): bool {
		return $this->userSession->getUser()?->getUID() === $userId;
	}

	private function requireCurrentUser(string $userId): void {
		if (!$this->isCurrentUser($userId)) {
			throw new NotPermittedException('User does not match the current session');
		}
	}

	private function ownedBoard(string $teamId, string $resourceId, string $userId): File {
		$folder = $this->teamManager->getTeamFolderProvider()?->getTeamFolder($teamId);
		foreach ($this->boards($userId, $folder, [$resourceId]) as $board) {
			return $board;
		}
		throw new NotFoundException('Team whiteboard not found');
	}

	private function resource(File $board): TeamResource {
		$id = (string)$board->getId();
		$url = $this->urlGenerator->linkToRouteAbsolute('files.view.showFile', ['fileid' => $id]);
		$referenceUrl = $this->urlGenerator->getAbsoluteURL('/f/' . $id);
		$label = substr($board->getName(), 0, -strlen('.whiteboard'));

		return new TeamResource(
			$this,
			$id,
			$label,
			$url,
			referenceUrl: $referenceUrl,
			canRename: true,
			canDelete: true,
		);
	}

	private function whiteboardFolder(string $userId, ?TeamFolder $folderInfo, bool $create = false): Folder {
		$folder = $this->teamFolder($userId, $folderInfo);
		foreach (['.system', 'whiteboards'] as $name) {
			if (!$folder->nodeExists($name)) {
				if (!$create) {
					throw new NotFoundException('Team whiteboards folder not found');
				}
				$folder = $folder->newFolder($name);
				continue;
			}
			$node = $folder->get($name);
			if (!$node instanceof Folder) {
				throw new RuntimeException('Expected folder at ' . $name);
			}
			$folder = $node;
		}
		return $folder;
	}

	private function teamFolder(string $userId, ?TeamFolder $folderInfo): Folder {
		if ($folderInfo === null) {
			throw new NotFoundException('Team has no folder');
		}
		$userFolder = $this->root->getUserFolder($userId);
		// New team mounts may not yet be present in the user's mount cache.
		$this->fileSetup->setupForPath($userFolder->getPath(), true);
		$mountPoint = ltrim($folderInfo->getMountPoint(), '/');
		$userFolderPath = trim($userFolder->getPath(), '/');
		if ($userFolderPath !== '' && str_starts_with($mountPoint, $userFolderPath . '/')) {
			$mountPoint = substr($mountPoint, strlen($userFolderPath) + 1);
		}
		$folder = $userFolder->get($mountPoint);
		if (!$folder instanceof Folder) {
			throw new NotFoundException('Team folder not found');
		}
		return $folder;
	}

	/** @return list<File> */
	private function boards(string $userId, ?TeamFolder $folder, ?array $resourceIds = null): array {
		if ($folder === null) {
			return [];
		}
		try {
			$whiteboardFolder = $this->whiteboardFolder($userId, $folder);
		} catch (NotFoundException) {
			return [];
		}
		$boards = [];
		$requestedIds = $resourceIds === null ? null : array_fill_keys($resourceIds, true);
		foreach ($whiteboardFolder->getDirectoryListing() as $node) {
			if (!$node->isReadable()) {
				continue;
			}
			if ($node instanceof File
				&& str_ends_with(strtolower($node->getName()), '.whiteboard')
				&& ($requestedIds === null || isset($requestedIds[(string)$node->getId()]))) {
				$boards[] = $node;
			}
		}
		usort($boards, static fn (File $left, File $right): int => strnatcasecmp($left->getPath(), $right->getPath()));
		return $boards;
	}

	private function name(mixed $value): string {
		if (!is_string($value) || trim($value) === '' || in_array(trim($value), ['.', '..'], true) || !$this->filenames->isFilenameValid(trim($value))) {
			throw new InvalidArgumentException('Invalid whiteboard name');
		}
		return trim($value);
	}
}

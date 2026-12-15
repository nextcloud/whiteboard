<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Service\File;

use OCP\Files\File;

final class WhiteboardFileType {
	public const MIMETYPE = 'application/vnd.excalidraw+json';

	/** Extensions the server maps to MIMETYPE */
	private const EXTENSIONS = ['whiteboard', 'excalidraw'];

	/**
	 * The extension counts too: boards indexed before the server knew
	 * their type keep a generic mimetype in the file cache.
	 */
	public static function isWhiteboard(File $file): bool {
		return $file->getMimetype() === self::MIMETYPE
			|| in_array(strtolower(pathinfo($file->getName(), PATHINFO_EXTENSION)), self::EXTENSIONS, true);
	}
}

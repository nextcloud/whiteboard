<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\AppInfo;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\Files_Sharing\Event\BeforeTemplateRenderedEvent;
use OCA\Files_Versions\Events\VersionRestoredEvent;
use OCA\Viewer\Event\LoadViewer;
use OCA\Whiteboard\ConfigLexicon;
use OCA\Whiteboard\Listener\AddContentSecurityPolicyListener;
use OCA\Whiteboard\Listener\BeforeTemplateRenderedListener;
use OCA\Whiteboard\Listener\BoardOutsideWriteListener;
use OCA\Whiteboard\Listener\FilesLoadAdditionalScriptsListener;
use OCA\Whiteboard\Listener\LoadTextEditorListener;
use OCA\Whiteboard\Listener\LoadViewerListener;
use OCA\Whiteboard\Listener\RegisterDirectEditorListener;
use OCA\Whiteboard\Listener\RegisterTemplateCreatorListener;
use OCA\Whiteboard\Settings\SetupCheck;
use OCA\Whiteboard\Storage\BoardWriteGuard;
use OCA\Whiteboard\Template\GlobalTemplateProvider;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent as HttpBeforeTemplateRenderedEvent;
use OCP\Config\Lexicon\ILexicon;
use OCP\DirectEditing\RegisterDirectEditorEvent;
use OCP\Files\Events\Node\NodeDeletedEvent;
use OCP\Files\Events\Node\NodeWrittenEvent;
use OCP\Files\Template\ITemplateManager;
use OCP\Files\Template\RegisterTemplateCreatorEvent;
use OCP\IL10N;
use OCP\Security\CSP\AddContentSecurityPolicyEvent;
use OCP\Util;

/**
 * @psalm-suppress UndefinedClass
 * @psalm-suppress InvalidArgument
 */
class Application extends App implements IBootstrap {
	public const APP_ID = 'whiteboard';

	public function __construct(array $params = []) {
		parent::__construct(self::APP_ID, $params);
	}

	#[\Override]
	public function register(IRegistrationContext $context): void {
		if (interface_exists(\OCP\Teams\ITeamOwnedResourceProvider::class)) {
			$context->registerTeamResourceProvider(\OCA\Whiteboard\Teams\TeamOwnedResourceProvider::class);
		}
		include_once __DIR__ . '/../../vendor/autoload.php';

		$context->registerEventListener(AddContentSecurityPolicyEvent::class, AddContentSecurityPolicyListener::class);
		$context->registerEventListener(RegisterTemplateCreatorEvent::class, RegisterTemplateCreatorListener::class);
		$context->registerEventListener(BeforeTemplateRenderedEvent::class, BeforeTemplateRenderedListener::class);
		$context->registerEventListener(RegisterDirectEditorEvent::class, RegisterDirectEditorListener::class);
		$context->registerEventListener(NodeWrittenEvent::class, BoardOutsideWriteListener::class);
		$context->registerEventListener(NodeDeletedEvent::class, BoardOutsideWriteListener::class);
		if (class_exists(VersionRestoredEvent::class)) {
			$context->registerEventListener(VersionRestoredEvent::class, BoardOutsideWriteListener::class);
		}
		if (interface_exists(ILexicon::class)) {
			$context->registerConfigLexicon(ConfigLexicon::class);
		}

		[$major] = Util::getVersion();
		if ($major >= 36) {
			// The viewer is part of the server, which no longer dispatches LoadViewer
			$context->registerEventListener(HttpBeforeTemplateRenderedEvent::class, LoadViewerListener::class);
			$context->registerEventListener(HttpBeforeTemplateRenderedEvent::class, LoadTextEditorListener::class);
			$context->registerEventListener(HttpBeforeTemplateRenderedEvent::class, AddContentSecurityPolicyListener::class);
		} else {
			$context->registerEventListener(LoadViewer::class, LoadViewerListener::class);
			$context->registerEventListener(LoadViewer::class, LoadTextEditorListener::class);
			$context->registerEventListener(LoadViewer::class, AddContentSecurityPolicyListener::class);
		}
		if ($major >= 30) {
			$context->registerTemplateProvider(GlobalTemplateProvider::class);
			// The picker enhancer only targets the template picker markup that
			// ships alongside the template provider API gated above.
			$context->registerEventListener(LoadAdditionalScriptsEvent::class, FilesLoadAdditionalScriptsListener::class);
		}
		$context->registerSetupCheck(SetupCheck::class);
	}

	#[\Override]
	public function boot(IBootContext $context): void {
		[$major] = Util::getVersion();
		// Refuses a save's write over bytes someone else wrote since it read the board
		Util::connectHook('OC_Filesystem', 'preSetup', BoardWriteGuard::class, 'register');
		// Nextcloud 31, and any server whose files_versions is disabled, has no VersionRestoredEvent; connecting this hook throws from 36 on
		if ($major < 36 && !class_exists(VersionRestoredEvent::class)) {
			Util::connectHook('\\OCP\\Versions', 'rollback', BoardOutsideWriteListener::class, 'onRollback');
		}
		if ($major < 30) {
			$context->injectFn(function (ITemplateManager $templateManager, IL10N $l10n) {
				$templateManager->registerTemplateFileCreator(function () use ($l10n) {
					return RegisterTemplateCreatorListener::getTemplateFileCreator($l10n);
				});
			});
		}
	}
}

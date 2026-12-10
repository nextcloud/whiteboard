<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Whiteboard\Controller;

use OCA\Whiteboard\AuditLog\Operation;
use OCA\Whiteboard\Service\CanvasTemplateService;
use OCA\Whiteboard\Service\ConfigService;
use OCA\Whiteboard\Service\ExceptionService;
use OCA\Whiteboard\Service\JWTService;
use OCA\Whiteboard\Service\WhiteboardLibraryService;
use OCA\Whiteboard\Settings\SetupCheck;
use OCP\AppFramework\Services\IAppConfig;
use OCP\EventDispatcher\IEventDispatcher;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IUserSession;
use OCP\Log\Audit\CriticalActionPerformedEvent;
use OCP\SetupCheck\SetupResult;
use Psr\Log\LoggerInterface;
use ReflectionClass;
use Test\TestCase;

class SettingsControllerTest extends TestCase {
	private const SECRET = 'test-secret-at-least-32-bytes-long';

	/** @var list<CriticalActionPerformedEvent> */
	private array $events = [];

	/**
	 * @param array<string, string|null> $params
	 */
	private function makeController(array $params): SettingsController {
		$request = $this->createStub(IRequest::class);
		$request->method('getParam')->willReturnCallback(static fn (string $key): ?string => $params[$key] ?? null);

		$appConfig = $this->createStub(IAppConfig::class);
		$appConfig->method('getAppValueString')->willReturnCallback(static fn (string $key): string => $key === 'collabBackendUrl' ? 'https://wb.example/' : self::SECRET);
		$configService = new ConfigService($appConfig, $this->createStub(IConfig::class));

		$setupCheck = $this->createStub(SetupCheck::class);
		$setupCheck->method('run')->willReturn(SetupResult::success());

		$eventDispatcher = $this->createStub(IEventDispatcher::class);
		$eventDispatcher->method('dispatchTyped')->willReturnCallback(function (object $event): void {
			if ($event instanceof CriticalActionPerformedEvent) {
				$this->events[] = $event;
			}
		});

		return new SettingsController(
			$request,
			new ExceptionService($this->createStub(LoggerInterface::class)),
			new JWTService($configService),
			$configService,
			$setupCheck,
			$this->createStub(IUserSession::class),
			(new ReflectionClass(WhiteboardLibraryService::class))->newInstanceWithoutConstructor(),
			(new ReflectionClass(CanvasTemplateService::class))->newInstanceWithoutConstructor(),
			$eventDispatcher,
		);
	}

	public function testUpdateLogsChangedKeysWithoutSecretValue(): void {
		$this->makeController(['serverUrl' => 'https://wb.example/', 'secret' => 'new-secret-value'])->update();

		$this->assertCount(1, $this->events);
		$this->assertSame('Whiteboard admin settings %s were changed, the collaboration backend URL is %s', $this->events[0]->getLogMessage());
		$this->assertSame(['changedKeys' => 'serverUrl, secret', 'serverUrl' => 'https://wb.example'], $this->events[0]->getParameters());
		$this->assertStringNotContainsString('new-secret-value', serialize($this->events[0]->getParameters()));
		if (method_exists($this->events[0], 'getOperation')) {
			$this->assertSame(Operation::AdminSettingsUpdated->value, $this->events[0]->getOperation());
		}
	}

	public function testUpdateWithoutChangesIsNotLogged(): void {
		$this->makeController([])->update();

		$this->assertSame([], $this->events);
	}
}

# Changelog

## 3.0.0-beta.1

### Added
- Let users pick a light or dark board in the main menu by @hweihwang [#1486](https://github.com/nextcloud/whiteboard/pull/1486)
- Read the JWT secret from a file set in `JWT_SECRET_KEY_FILE`, for example a Docker secret, by @hweihwang [#1484](https://github.com/nextcloud/whiteboard/pull/1484)
- Turn recording off on the websocket server with `RECORDING_ENABLED=false` by @hweihwang [#1502](https://github.com/nextcloud/whiteboard/pull/1502)

### Changed
- Update Excalidraw to the current upstream version, with sticky notes, the reworked toolbar and viewport navigation, by @grnd-alt and @hweihwang [#1161](https://github.com/nextcloud/whiteboard/pull/1161)
- Refuse board changes from browser tabs that still run Whiteboard 2.x by @hweihwang [#1387](https://github.com/nextcloud/whiteboard/pull/1387)
- Update the Redis client of the websocket server from 4 to 6 by @bakiburakogun [#1442](https://github.com/nextcloud/whiteboard/pull/1442)

### Fixed
- Harden board and recording requests by @hweihwang [#1557](https://github.com/nextcloud/whiteboard/pull/1557)
- Record idle boards and keep the end of a recording by @hweihwang [#1444](https://github.com/nextcloud/whiteboard/pull/1444)
- Keep recordings that end in the same minute by @hweihwang [#1445](https://github.com/nextcloud/whiteboard/pull/1445)
- Give the recording bot its own read-only token by @hweihwang [#1447](https://github.com/nextcloud/whiteboard/pull/1447)
- Close recorders whose start did not complete by @hweihwang [#1448](https://github.com/nextcloud/whiteboard/pull/1448)
- End a recording when its page fails by @hweihwang [#1449](https://github.com/nextcloud/whiteboard/pull/1449)
- Show how long the recording is by @hweihwang [#1450](https://github.com/nextcloud/whiteboard/pull/1450)
- Find ffmpeg on the `PATH` instead of only in `/usr/bin` by @hweihwang [#1498](https://github.com/nextcloud/whiteboard/pull/1498)
- Open boards stored as a blank file by @hweihwang [#1476](https://github.com/nextcloud/whiteboard/pull/1476)
- Keep the Excalidraw file type when saving a board by @hweihwang [#1483](https://github.com/nextcloud/whiteboard/pull/1483)
- Keep Ctrl+Delete in a board from deleting the file by @hweihwang [#1473](https://github.com/nextcloud/whiteboard/pull/1473)
- Share every image the board accepts, and refuse larger ones with a message by @hweihwang [#1503](https://github.com/nextcloud/whiteboard/pull/1503)
- Accept tokens when the device clock differs from the server by @hweihwang [#1479](https://github.com/nextcloud/whiteboard/pull/1479)
- Stop token requests for a deleted board and log them at debug level by @hweihwang [#1481](https://github.com/nextcloud/whiteboard/pull/1481)
- Create the Templates folder instead of using the root folder by @hweihwang [#1482](https://github.com/nextcloud/whiteboard/pull/1482)
- Show clearer messages about the websocket server and the Templates folder by @hweihwang [#1494](https://github.com/nextcloud/whiteboard/pull/1494)
- Tell the user when voting is not possible because the websocket server is not connected by @hweihwang [#1480](https://github.com/nextcloud/whiteboard/pull/1480)
- Retry the connection check in the admin settings like the editor does, so a slow websocket server is not reported as failed by @hweihwang [#1474](https://github.com/nextcloud/whiteboard/pull/1474)
- Pan the canvas instead of dragging a comment while panning by @hweihwang [#1487](https://github.com/nextcloud/whiteboard/pull/1487)
- Show the selected option in the properties panel with a border by @hweihwang [#1485](https://github.com/nextcloud/whiteboard/pull/1485)
- Keep the color of a focused color swatch by @hweihwang [#1492](https://github.com/nextcloud/whiteboard/pull/1492)
- Update Excalidraw to 0.18.0-nc.3 and keep emoji colors in dark mode by @hweihwang [#1504](https://github.com/nextcloud/whiteboard/pull/1504)
- Load the main script of the app only once, so the recording page shows one board by @hweihwang [#1443](https://github.com/nextcloud/whiteboard/pull/1443)
- Show whiteboards embedded in Text and Collectives at their full height by @mejo- [#1470](https://github.com/nextcloud/whiteboard/pull/1470)
- Generate AI diagrams from Mermaid answers wrapped in code fences by @SwastidebDas [#1452](https://github.com/nextcloud/whiteboard/pull/1452)
- Keep esbuild and other build tools out of the websocket server image by @hweihwang [#1493](https://github.com/nextcloud/whiteboard/pull/1493)
- Update Alpine packages, npm and Node in the websocket server image by @hweihwang [#1520](https://github.com/nextcloud/whiteboard/pull/1520)
- Clean up finished processes in the websocket server image with tini by @hweihwang [#1475](https://github.com/nextcloud/whiteboard/pull/1475)
- Check the health of the websocket server on its configured port by @hweihwang [#1488](https://github.com/nextcloud/whiteboard/pull/1488)
- Check the health over HTTPS when TLS is on by @hweihwang [#1497](https://github.com/nextcloud/whiteboard/pull/1497)
- Update DOMPurify to 3.4.17 by @hweihwang [#1496](https://github.com/nextcloud/whiteboard/pull/1496)
- Use patched versions of nanoid and lodash-es by @hweihwang [#1499](https://github.com/nextcloud/whiteboard/pull/1499)

### Other
- Document the environment variables of the websocket server in the README by @britzke [#1495](https://github.com/nextcloud/whiteboard/pull/1495)
- Update dependencies and translations

### Upgrade notes
- Update the websocket server together with the app. The recording fixes, the image limit, `JWT_SECRET_KEY_FILE` and `RECORDING_ENABLED` are part of the websocket server.
- Do not downgrade to Whiteboard 2.x once boards contain elements that only 3.0 knows, such as sticky notes. Whiteboard 2.x cannot read them and drops them when it saves.
- Browser tabs that still run Whiteboard 2.x when 3.0 is installed can no longer save or change other users' boards. Reload them to continue.

## 2.1.3

### Fixed
- Harden board and recording requests by @hweihwang [#1557](https://github.com/nextcloud/whiteboard/pull/1557)
- Record idle boards and keep the end of a recording by @hweihwang [#1444](https://github.com/nextcloud/whiteboard/pull/1444)
- Keep recordings that end in the same minute by @hweihwang [#1445](https://github.com/nextcloud/whiteboard/pull/1445)
- Give the recording bot its own read-only token by @hweihwang [#1447](https://github.com/nextcloud/whiteboard/pull/1447)
- Close recorders whose start did not complete by @hweihwang [#1448](https://github.com/nextcloud/whiteboard/pull/1448)
- End a recording when its page fails by @hweihwang [#1449](https://github.com/nextcloud/whiteboard/pull/1449)
- Show how long the recording is by @hweihwang [#1450](https://github.com/nextcloud/whiteboard/pull/1450)
- Find ffmpeg on the `PATH` instead of only in `/usr/bin` by @hweihwang [#1498](https://github.com/nextcloud/whiteboard/pull/1498)
- Load the main script of the app only once, so the recording page shows one board by @hweihwang [#1443](https://github.com/nextcloud/whiteboard/pull/1443)
- Keep esbuild and other build tools out of the websocket server image by @hweihwang [#1493](https://github.com/nextcloud/whiteboard/pull/1493)
- Update Alpine packages, npm and Node in the websocket server image by @hweihwang [#1520](https://github.com/nextcloud/whiteboard/pull/1520)
- Update DOMPurify to 3.4.17 by @hweihwang [#1496](https://github.com/nextcloud/whiteboard/pull/1496)
- Use patched versions of nanoid and lodash-es by @hweihwang [#1499](https://github.com/nextcloud/whiteboard/pull/1499)

### Upgrade notes
- Update the websocket server together with the app. The recording fixes need both; with the 2.1.2 websocket server, boards and recordings work as they did in 2.1.2.

## 2.1.2

### Fixed
- Use Node 26.12.1 from the October security release in the Docker image by @hweihwang [#1428](https://github.com/nextcloud/whiteboard/pull/1428)

### Other
- Update translations

## 2.1.1

### Fixed
- Keep a restored version when other sessions hold newer copies, and apply a restore from the Files sidebar to the open board on Nextcloud 33 and later by @hweihwang [#1423](https://github.com/nextcloud/whiteboard/pull/1423)
- Keep deleted elements when adding a comment or voting results by @hweihwang [#1424](https://github.com/nextcloud/whiteboard/pull/1424)

### Other
- Add the missing `resolved` and `integrity` fields to `package-lock.json` by @alejo7797 [#1421](https://github.com/nextcloud/whiteboard/pull/1421)
- Update dependencies and translations

## 2.1.0

### Added
- Support Nextcloud 36 and open whiteboards in its viewer by @skjnldsv and @hweihwang [#1374](https://github.com/nextcloud/whiteboard/pull/1374)

### Changed
- Keep the viewer out of the websocket server image and the build output by @hweihwang [#1409](https://github.com/nextcloud/whiteboard/pull/1409)

### Fixed
- Stop blocking the UI with the final whiteboard save by @hweihwang [#1402](https://github.com/nextcloud/whiteboard/pull/1402)
- Save comment changes and keep saves in order by @hweihwang [#1408](https://github.com/nextcloud/whiteboard/pull/1408)
- Keep a newer local draft when an upload of the board finishes by @hweihwang [#1413](https://github.com/nextcloud/whiteboard/pull/1413)
- Hand saving over to another user when the saving user leaves (needs the new websocket server) by @hweihwang [#1412](https://github.com/nextcloud/whiteboard/pull/1412)
- Leave the room only after the board's last save by @hweihwang [#1416](https://github.com/nextcloud/whiteboard/pull/1416)
- Keep the table content and lock of the element that wins a merge by @hweihwang [#1414](https://github.com/nextcloud/whiteboard/pull/1414)
- Save where an emoji is dropped by @hweihwang [#1417](https://github.com/nextcloud/whiteboard/pull/1417)
- Show organization libraries in the editor by @hweihwang [#1401](https://github.com/nextcloud/whiteboard/pull/1401)
- Restore the library menu hooks of the Excalidraw fork by @hweihwang [#1386](https://github.com/nextcloud/whiteboard/pull/1386)
- Allow the collaboration backend on the admin settings page by @steevenraw [#1384](https://github.com/nextcloud/whiteboard/pull/1384)
- Do not log the Redis password by @bakiburakogun [#1316](https://github.com/nextcloud/whiteboard/pull/1316)

### Other
- Update dependencies and translations

## 2.0.0

### Added
- Add whiteboard library templates by @hweihwang [#1176](https://github.com/nextcloud/whiteboard/pull/1176)

### Changed
- Support Nextcloud 35 by @hweihwang [#1314](https://github.com/nextcloud/whiteboard/pull/1314)
- Migrate to Vue 3 and require Nextcloud 31 or later by @hweihwang [#1265](https://github.com/nextcloud/whiteboard/pull/1265)
- Mark the JWT secret as sensitive on Nextcloud 32 and later by @CarlSchwan and @hweihwang [#1322](https://github.com/nextcloud/whiteboard/pull/1322) [#1340](https://github.com/nextcloud/whiteboard/pull/1340)
- Use localized relative timestamps by @benjaminfrueh [#1252](https://github.com/nextcloud/whiteboard/pull/1252)
- Add OCI standard labels to the Docker image by @Erwan-loot [#1205](https://github.com/nextcloud/whiteboard/pull/1205)

### Fixed
- Hide image export and screenshot downloads during DirectEditing by @benjaminfrueh [#1224](https://github.com/nextcloud/whiteboard/pull/1224)
- Tighten whiteboard collaboration CSP by @hweihwang [#1263](https://github.com/nextcloud/whiteboard/pull/1263)
- Wait for WebSocket initialization by @hweihwang [#1275](https://github.com/nextcloud/whiteboard/pull/1275)
- Protect creator attribution by @hweihwang [#1289](https://github.com/nextcloud/whiteboard/pull/1289)

### Other
- Update dependencies and translations

## 2.0.0-beta.2

### Changed
- Support Nextcloud 35 by @hweihwang [#1314](https://github.com/nextcloud/whiteboard/pull/1314)

### Other
- Update dependencies and translations

## 2.0.0-beta.1

### Added
- Add whiteboard library templates by @hweihwang [#1176](https://github.com/nextcloud/whiteboard/pull/1176)

### Changed
- Migrate whiteboard to Vue 3 and require Nextcloud 31 or later by @hweihwang [#1265](https://github.com/nextcloud/whiteboard/pull/1265)
- Use localized relative timestamps by @benjaminfrueh [#1252](https://github.com/nextcloud/whiteboard/pull/1252)
- Add OCI standard labels to the Docker image by @Erwan-loot [#1205](https://github.com/nextcloud/whiteboard/pull/1205)

### Fixed
- Hide export image and screenshot download actions during DirectEditing by @benjaminfrueh [#1224](https://github.com/nextcloud/whiteboard/pull/1224)
- Tighten whiteboard collaboration CSP by @hweihwang [#1263](https://github.com/nextcloud/whiteboard/pull/1263)
- Await WebSocket initialization by @hweihwang [#1275](https://github.com/nextcloud/whiteboard/pull/1275)
- Protect creator attribution by @hweihwang [#1289](https://github.com/nextcloud/whiteboard/pull/1289)

### Other
- Update dependencies and translations

## 1.5.9

### Added
- Add DirectEditing for mobile app support by @benjaminfrueh [#1178](https://github.com/nextcloud/whiteboard/pull/1178)

## 1.5.8

### Added
- incremental collaboration sync with targeted bootstrap by @hweihwang [#1081](https://github.com/nextcloud/whiteboard/pull/1081)
- Add AI disclosure to assistant diagrams by @hweihwang [#1148](https://github.com/nextcloud/whiteboard/pull/1148)
- Tag files when AI generated content gets added by @samin-z [#1136](https://github.com/nextcloud/whiteboard/pull/1136)

### Changed
- enh: use password field for shared secret input by @benjaminfrueh [#1188](https://github.com/nextcloud/whiteboard/pull/1188)
- Support Nextcloud 34

### Fixed
- Harden resource source handling by @hweihwang [#1196](https://github.com/nextcloud/whiteboard/pull/1196)
- Whiteboard recording language always in english by @samin-z [#1104](https://github.com/nextcloud/whiteboard/pull/1104)
- fix: add missing translation wrap by @grnd-alt [#1085](https://github.com/nextcloud/whiteboard/pull/1085)

### Other
- chore: fix ci failures by @hweihwang [#1116](https://github.com/nextcloud/whiteboard/pull/1116)
- Update dependencies and translations

## 1.5.7

### Fixed
- fix: improve recording stability by @benjaminfrueh [#1053](https://github.com/nextcloud/whiteboard/pull/1053)
- fix: hide loading message from recording by @benjaminfrueh [#1057](https://github.com/nextcloud/whiteboard/pull/1057)
- fix: hide recording overlay in screencast video by @benjaminfrueh [#1050](https://github.com/nextcloud/whiteboard/pull/1050)

### Other
- mention ffmpeg installation for recordings in readme by @silverkszlo [#1024](https://github.com/nextcloud/whiteboard/pull/1024)
- chore: update @nextcloud/excalidraw to @next by @benjaminfrueh [#1051](https://github.com/nextcloud/whiteboard/pull/1051)

## 1.5.6

### Fixed

- fix: generate file id when validating image uploads by @benjaminfrueh [#1035](https://github.com/nextcloud/whiteboard/pull/1035)

## 1.5.5

### Fixed

- fix: add ffmpeg to dockerfile for recording by @benjaminfrueh [#1025](https://github.com/nextcloud/whiteboard/pull/1025)
- fix: use native puppeteer recording by @grnd-alt [#1023](https://github.com/nextcloud/whiteboard/pull/1023)
- fix: recording stop on disconnect by @hweihwang [#993](https://github.com/nextcloud/whiteboard/pull/993)
- fix: word wrapping in tables cuts svg image for short words by @benjaminfrueh [#1020](https://github.com/nextcloud/whiteboard/pull/1020)
- fix: adjust zindex so comments don't overlap controls by @benjaminfrueh [#1022](https://github.com/nextcloud/whiteboard/pull/1022)
- fix: calculate a scale factor based on natural dimensions by @benjaminfrueh [#1018](https://github.com/nextcloud/whiteboard/pull/1018)
- fix: prevent memory leaks in whiteboard canvas interactions by @silverkszlo [#998](https://github.com/nextcloud/whiteboard/pull/998)
- fix: include existing elements when adding voting to canvas by @benjaminfrueh [#1013](https://github.com/nextcloud/whiteboard/pull/1013)
- fix: enable zen mode shortcut by @hweihwang [#1003](https://github.com/nextcloud/whiteboard/pull/1003)
- fix: recording initial viewport follow by @hweihwang [#996](https://github.com/nextcloud/whiteboard/pull/996)
- fix: recording runtime cache busting by @hweihwang [#994](https://github.com/nextcloud/whiteboard/pull/994)
- fix: enforce admin max image size for all image inserts by @hweihwang [#997](https://github.com/nextcloud/whiteboard/pull/997)
- fix: scroll to linked element by @hweihwang [#991](https://github.com/nextcloud/whiteboard/pull/991)
- fix: proper placeholders for presenter strings in javascript by @juliusknorr [#999](https://github.com/nextcloud/whiteboard/pull/999)

### Added
- Improve recording overlay UI by @hweihwang [#995](https://github.com/nextcloud/whiteboard/pull/995)

### Other
- chore: Bump max-version to 33 by @juliusknorr [#1002](https://github.com/nextcloud/whiteboard/pull/1002)

## 1.5.4

### Fixed
- fix: add context menu filtering for element types by @benjaminfrueh [#972](https://github.com/nextcloud/whiteboard/pull/972)
- fix: force text wrapping in table cells by @silverkszlo [#969](https://github.com/nextcloud/whiteboard/pull/969)
- fix: reset active tool when clicking custom toolbar button by @benjaminfrueh [#973](https://github.com/nextcloud/whiteboard/pull/973)
- fix: Hide button to add embeddable manually as we do not support web embeds by @juliusknorr [#888](https://github.com/nextcloud/whiteboard/pull/888)
- fix: Proper method for translating plurals by @juliusknorr [#962](https://github.com/nextcloud/whiteboard/pull/962)
- fix: preserve table width on editing content by @benjaminfrueh [#966](https://github.com/nextcloud/whiteboard/pull/966)

### Added
- feat: add config to disable external libraries by @benjaminfrueh [#989](https://github.com/nextcloud/whiteboard/pull/989)

### Other
- ci(actions): Pin action versions by @nickvergessen [#986](https://github.com/nextcloud/whiteboard/pull/986)
- Update nextcloud/ocp dependency by @nextcloud-command [#982](https://github.com/nextcloud/whiteboard/pull/982)
- Add master server version to Playwright workflow by @juliusknorr [#968](https://github.com/nextcloud/whiteboard/pull/968)

## 1.5.3

### Fixed
 - add missing translation wrappers by @silverkszlo [#959](https://github.com/nextcloud/whiteboard/pull/959)
 - public share affecting other apps by @hweihwang [#954](https://github.com/nextcloud/whiteboard/pull/954)
 - file size configs clarification by @hweihwang [#955](https://github.com/nextcloud/whiteboard/pull/955)
 - add background color for creator dropdown by @grnd-alt [#958](https://github.com/nextcloud/whiteboard/pull/958)
 - preserve text alignment in tables from Text editor by @silverkszlo [#957](https://github.com/nextcloud/whiteboard/pull/957)
 - hide table settings button by @benjaminfrueh [#956](https://github.com/nextcloud/whiteboard/pull/956)
 - handle br tags for markdown and svg table conversion by @benjaminfrueh [#953](https://github.com/nextcloud/whiteboard/pull/953)

### Added
 - table dialog styling when Text CSS is missing by @hweihwang [#944](https://github.com/nextcloud/whiteboard/pull/944)
 - increase table editing modal width by @silverkszlo[#960](https://github.com/nextcloud/whiteboard/pull/960)

### Other
 - Update nextcloud/ocp dependency [#952](https://github.com/nextcloud/whiteboard/pull/952)

## 1.5.2

### Fixed

- fix: support table editing in public shares and resolve stale closures @silverkszlo [#941](https://github.com/nextcloud/whiteboard/pull/941)
- fix: timer text positioning @juliusknorr [#939](https://github.com/nextcloud/whiteboard/pull/939)
- fix: public share whiteboard @hweihwang [#936](https://github.com/nextcloud/whiteboard/pull/936)
- fix: embed and follow e2e regressions @hweihwang [#937](https://github.com/nextcloud/whiteboard/pull/937)

## 1.5.1

### Added

- Add link to search tab in main menu @silverkszlo [#891](https://github.com/nextcloud/whiteboard/pull/891)
- Add sharing hint for embed file, board @luka-nextcloud [#929](https://github.com/nextcloud/whiteboard/pull/929)

### Fixed

- Libraries UI fixes @juliusknorr [#881](https://github.com/nextcloud/whiteboard/pull/881)
- Toolbar buttons disappear on window resize @benjaminfrueh [#882](https://github.com/nextcloud/whiteboard/pull/882)
- Version viewer regression @hweihwang [#884](https://github.com/nextcloud/whiteboard/pull/884)
- Skip postinstall of redis-memory-server package @juliusknorr [#885](https://github.com/nextcloud/whiteboard/pull/885)
- Hide help dialog header buttons @juliusknorr [#887](https://github.com/nextcloud/whiteboard/pull/887)
- Use Viewer for public whiteboard shares on NC29 @hweihwang [#890](https://github.com/nextcloud/whiteboard/pull/890)
- Offer table insertion only when createTable API is available @silverkszlo [#901](https://github.com/nextcloud/whiteboard/pull/901)
- Fix broken table UI @silverkszlo [#902](https://github.com/nextcloud/whiteboard/pull/902)
- Prevent wheel events in embeds propagating to parent @benjaminfrueh [#903](https://github.com/nextcloud/whiteboard/pull/903)
- Fix timer @hweihwang [#910](https://github.com/nextcloud/whiteboard/pull/910)
- Linked files added via smartpicker open in new tab @silverkszlo [#911](https://github.com/nextcloud/whiteboard/pull/911)
- Follow user @hweihwang [#912](https://github.com/nextcloud/whiteboard/pull/912)
- Incorrect key binding hint for eraser @luka-nextcloud [#914](https://github.com/nextcloud/whiteboard/pull/914)
- Fix recording timestamp and improve recording UI controls @hweihwang [#915](https://github.com/nextcloud/whiteboard/pull/915)
- Fix stale initial data promise causing "Loading scene" hang @hweihwang [#916](https://github.com/nextcloud/whiteboard/pull/916)

### Other

- Update nextcloud/ocp dependency @nextcloud-command [#869](https://github.com/nextcloud/whiteboard/pull/869) [#920](https://github.com/nextcloud/whiteboard/pull/920) [#923](https://github.com/nextcloud/whiteboard/pull/923)
- fix(playwright): improve test stability and skip NC33 during Vue 3 migration @hweihwang [#913](https://github.com/nextcloud/whiteboard/pull/913)
- ci: Fix viewer to use the proper branch @juliusknorr [#928](https://github.com/nextcloud/whiteboard/pull/928)

## 1.5.0

### Added

- Comment threads @benjaminfrueh [#828](https://github.com/nextcloud/whiteboard/pull/828)
- Emoji sticker reactions @luka-nextcloud [#831](https://github.com/nextcloud/whiteboard/pull/831)
- Timers @hweihwang [#799](https://github.com/nextcloud/whiteboard/pull/799)
- Insert markdown tables @silverkszlo [#816](https://github.com/nextcloud/whiteboard/pull/816)
- Voting @juliusknorr [#351](https://github.com/nextcloud/whiteboard/pull/351)

### Fixed

- avoid updating scene with same elements data @luka-nextcloud [#815](https://github.com/nextcloud/whiteboard/pull/815)
- prevent video embed errors from crashing whiteboard @benjaminfrueh [#844](https://github.com/nextcloud/whiteboard/pull/844)
- version-restoring @hweihwang [#830](https://github.com/nextcloud/whiteboard/pull/830)
- Sanitize app state before broadcasting restores @hweihwang [#847](https://github.com/nextcloud/whiteboard/pull/847)
- Reposition buttons and polishing @juliusknorr [#854](https://github.com/nextcloud/whiteboard/pull/854)
- Fix cluster state synchronisation with multiple nodes using redis @hweihwang [#848](https://github.com/nextcloud/whiteboard/pull/848)

### Other

- Improve test coverage @hweihwang [#817](https://github.com/nextcloud/whiteboard/pull/817)

## 1.4.2

### Features
* Add read-only EmbeddedViewer component for whiteboard nesting #800

### Fixed
* Fix recordings' file names for Windows compatibility #809
* Fix versions comparison, regular clean-ups, improve structure #774

### Other
* Add host environment variable to the websocket server #784
* Update node and npm engines versions #771
* Keep Nextcloud OCP development dependency up to date #785 #797 #810

## 1.4.1

### Features
* Add keyboard shortcuts to download the whiteboard screenshot #751

### Fixed
* Restore compatibility with Nextcloud 29 #754

### Other
* Update translations from Transifex and unify ellipses in strings #757
* Keep Nextcloud OCP development dependency up to date #748 #765
* Dependency updates: Node.js base image, axios, vitest, puppeteer-core, browserslist config, @nextcloud/e2e-test-server, @nextcloud/dialogs, @vitejs/plugin-react, phpunit #763 #761 #762 #764 #740 #742 #743 #745 #744 #741 #739 #759
* Run Playwright end-to-end tests across supported server versions #752

## 1.4.0

### Features
* Add whiteboard version history preview and restore workflow #735

### Fixed
* Restore whiteboard export images and keyboard shortcuts #703
* Prevent stale scene updates during collaboration sync #705
* Store recording temp files safely on the backend #706
* Add missing translation strings in the interface #736

### Other
* Update translations from Transifex
* Align browserslist baseline support with the updated configuration #707
* Dependency updates: Node.js, Vite, Playwright, Puppeteer, @nextcloud packages, Dexie, Socket.IO Prometheus, PHPUnit #691 #692 #693 #694 #695 #696 #697 #698 #699 #700 #708 #709 #711 #712 #713 #714 #715 #716 #717 #719

## 1.3.0

### Features
* Add creator information for whiteboard elements #546

### Other
* Add documentation for recording feature #685
* Add load testing tooling #665
* Keep Nextcloud OCP development dependency up to date #675 #683
* Dependency updates: TypeScript, Puppeteer, @vitejs/plugin-react, dotenv, vite-plugin-static-copy, PHPUnit, Node.js 24.9.0 #677 #678 #679 #680 #681 #682

## 1.2.1

### Fixed
* Improve board synchronization reliability and reduce race conditions #656
* Update translations from Transifex

### Other
* Keep Nextcloud OCP development dependency up to date #654 #661
* Dependency updates: axios, @nextcloud/dialogs, @nextcloud/vue, @vitejs/plugin-react, Puppeteer, Node.js 24.8.0, PHPUnit #649 #650 #651 #652 #653 #657 #658 #659 #660

## 1.2.0

### Features
* Recording: Add presentation recording functionality #559

### Fixed
* Fix collaborators synchronization issues #646
* Fix stale JWT token handling #645
* Fix saving library items #630
* Fix npm run watch command #627

### Other
* Improve frontend logging and error handling #629
* Update Node.js and npm engine requirements #628
* Update Nextcloud OCP dependencies

## 1.1.3

### Features
* Assistant Integration: Add AI assistant support for generating Mermaid diagrams by @grnd-alt in https://github.com/nextcloud/whiteboard/pull/581
* Grid Toggle: Add grid toggle button for better drawing precision by @luka-nextcloud in https://github.com/nextcloud/whiteboard/pull/532
* Library Support: Enhanced library functionality for better asset management by @luka-nextcloud in https://github.com/nextcloud/whiteboard/pull/473

### Fixed
* Fix file locking issues and improve file handling reliability by @hweihwang in https://github.com/nextcloud/whiteboard/pull/600
* Fix compatibility issues with Nextcloud 28 by @hweihwang in https://github.com/nextcloud/whiteboard/pull/573
* Update Redis client to support Unix socket connections by @Object9050 in https://github.com/nextcloud/whiteboard/pull/603

### Other
* Update Excalidraw to v0.18.0 with latest features and improvements by @hweihwang in https://github.com/nextcloud/whiteboard/pull/543
* Update @nextcloud/ocp and other core dependencies for better compatibility
* Update README with improved Docker Compose image tag by @st3iny in https://github.com/nextcloud/whiteboard/pull/525
* Update codeowners by @kesselb in https://github.com/nextcloud/whiteboard/pull/610

## 1.1.2

### Fixed
* Fix admin connectivity checks by @hweihwang in https://github.com/nextcloud/whiteboard/pull/527

## 1.1.1

### Fixed
* Fix data leaked between boards by @hweihwang in https://github.com/nextcloud/whiteboard/pull/510

### Other
* Update translations from Transifex

## 1.1.0

### Fixed
* Fix Redis client connection issues by @hweihwang in https://github.com/nextcloud/whiteboard/pull/477
* Add missing slash on Apache2 config by @wglp in https://github.com/nextcloud/whiteboard/pull/484

### Other
* Fix URL being rewritten, Add Apache docs, Improve logging, Fix server hanging when enable socket redis stream adapter, Fix JWT token mismatched by @hweihwang in https://github.com/nextcloud/whiteboard/pull/486
* Add Playwright tests by @juliusknorr in https://github.com/nextcloud/whiteboard/pull/361

## 1.1.0-beta.1

### Features
* local centric by @hweihwang in https://github.com/nextcloud/whiteboard/pull/393
* server data integrate by @hweihwang in https://github.com/nextcloud/whiteboard/pull/449
* feat: Add setup check to verify whiteboard backend server version and connectivity by @juliusknorr in https://github.com/nextcloud/whiteboard/pull/297
* Update docker-compose.yml by @joergmschulz in https://github.com/nextcloud/whiteboard/pull/356
* Add traefik configuration hints by @jensens in https://github.com/nextcloud/whiteboard/pull/352

### Fixed
* fix setup check trailing spaces by @hweihwang in https://github.com/nextcloud/whiteboard/pull/401
* Fix undo handling on initial load by @juliusknorr in https://github.com/nextcloud/whiteboard/pull/431

## 1.0.5

### Features
- Compatibility with Nextcloud 31
- Upload other files then images to whiteboards @grnd-alt [#278](https://github.com/nextcloud/whiteboard/pull/278)
- feat: Add option to take screenshot of the visible area @juliusknorr [#325](https://github.com/nextcloud/whiteboard/pull/325)
- Data management improvements @hweihwang [#259](https://github.com/nextcloud/whiteboard/pull/259)
- feat(Dockerfile): do not pin alpine version @szaimen [#241](https://github.com/nextcloud/whiteboard/pull/241)

### Fixed
- Fix server crashed, regular cleanups, improve configs, etc... @hweihwang [#306](https://github.com/nextcloud/whiteboard/pull/306)
- fix: prevent preview div from collapsing to 0px height @pbirrer [#277](https://github.com/nextcloud/whiteboard/pull/277)
- fix #183 typo in Readme for nginx reverse configuration @EricMeallier [#242](https://github.com/nextcloud/whiteboard/pull/242)
- fix: failed to update nextcloud/ocp package on branch main @hweihwang [#240](https://github.com/nextcloud/whiteboard/pull/240)
- add excalidraw type to whiteboard file @grnd-alt [#255](https://github.com/nextcloud/whiteboard/pull/255)

### Other
- add reverse proxy config example for Apache >= 2.4.47 @DanScharon [#282](https://github.com/nextcloud/whiteboard/pull/282)
- chore(readme): add exemplary configuration for Caddy v2 @st3iny [#213](https://github.com/nextcloud/whiteboard/pull/213)

## 1.0.4

### Fixed

- support translation @hweihwang [#200](https://github.com/nextcloud/whiteboard/pull/200)
- fix: use system theme if no ncTheme available @grnd-alt [#215](https://github.com/nextcloud/whiteboard/pull/215)
- fix: Properly handle metrics aggregation with room data @juliushaertl [#224](https://github.com/nextcloud/whiteboard/pull/224)
- fix: Generate proper URL for token endpoint @juliushaertl [#209](https://github.com/nextcloud/whiteboard/pull/209)
- set viewmode if share is readonly @grnd-alt [#216](https://github.com/nextcloud/whiteboard/pull/216)
- fix: Proper fallback for app config methods on Nextcloud 28 @juliushaertl [#206](https://github.com/nextcloud/whiteboard/pull/206)
- fix: Color picker buttons too wide @konradmb [#211](https://github.com/nextcloud/whiteboard/pull/211)

### Other

- docs: Storage strategies & Scaling @hweihwang [#198](https://github.com/nextcloud/whiteboard/pull/198)
- test: Add vitest and some basic integration tests @juliushaertl [#146](https://github.com/nextcloud/whiteboard/pull/146)
- docs: Enhance setup documentation @juliushaertl [#210](https://github.com/nextcloud/whiteboard/pull/210)

## 1.0.3

- Start translating the app #202
- public shares check for mimetype #201

## 1.0.2

### Fixed

- fix: Make template file creator registration compatible with 28/29 @juliushaertl [#169](https://github.com/nextcloud/whiteboard/pull/169)
- fix: Use proper server url parameter from the frontend @juliushaertl [#167](https://github.com/nextcloud/whiteboard/pull/167)
- fix: Update room data in storage when adding a file @juliushaertl [#170](https://github.com/nextcloud/whiteboard/pull/170)
- fix: Properly set URL for settings check if running in a subdirectory @juliushaertl [#158](https://github.com/nextcloud/whiteboard/pull/158)

## 1.0.1

### Fixed

- fix: Include composer dependencies in the release bundle @juliushaertl [#157](https://github.com/nextcloud/whiteboard/pull/157)

## 1.0.0

Initial release

## 1.0.0-rc.2

### Other

- improve Dockerfile @Zoey2936 [#145](https://github.com/nextcloud/whiteboard/pull/145)
- Fix metrics endpoint crash

## 1.0.0-rc.1

Initial release

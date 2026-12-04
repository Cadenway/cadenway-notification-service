# Changelog

## [0.4.0](https://github.com/Cadenway/cadenway-notification-service/compare/v0.3.0...v0.4.0) (2026-12-04)


### Features

* **email:** deliver oauth reauthentication codes ([#54](https://github.com/Cadenway/cadenway-notification-service/issues/54)) ([327d4fb](https://github.com/Cadenway/cadenway-notification-service/commit/327d4fb560ed6bee57af1f758df4f665007e77db))
* **email:** send the account security e-mails ([#28](https://github.com/Cadenway/cadenway-notification-service/issues/28)) ([e606e0a](https://github.com/Cadenway/cadenway-notification-service/commit/e606e0a02a8ca26577124f5070e9e9aa60649c08))
* **email:** send the invitation e-mail ([#26](https://github.com/Cadenway/cadenway-notification-service/issues/26)) ([f60f8cc](https://github.com/Cadenway/cadenway-notification-service/commit/f60f8cc2e1b5c6cdbec9fa58d0cab5704c99f586))
* **email:** send the security e-mails of linked and unlinked sign-in providers ([#52](https://github.com/Cadenway/cadenway-notification-service/issues/52)) ([89ff061](https://github.com/Cadenway/cadenway-notification-service/commit/89ff06184e51d9b979f14cffea614786a90245ad))
* **email:** send the two-step verification e-mails ([#30](https://github.com/Cadenway/cadenway-notification-service/issues/30)) ([8c56a27](https://github.com/Cadenway/cadenway-notification-service/commit/8c56a2784fab2512dd949028f10e149c17301c0c))
* **notification:** accept and deliver public site submissions ([#37](https://github.com/Cadenway/cadenway-notification-service/issues/37)) ([2dbffb0](https://github.com/Cadenway/cadenway-notification-service/commit/2dbffb0ec24eb6f901a2daf6d558a5785f751308))
* **notification:** deliver activity emails with current recipient authorization ([#35](https://github.com/Cadenway/cadenway-notification-service/issues/35)) ([d38cd30](https://github.com/Cadenway/cadenway-notification-service/commit/d38cd30efa8504b7dfae8866f94dbb0281d4a3aa))
* **notification:** deliver inbox preferences and reminders ([#33](https://github.com/Cadenway/cadenway-notification-service/issues/33)) ([08323d6](https://github.com/Cadenway/cadenway-notification-service/commit/08323d6b79c74e51043930c3647eebb850c4a9e0))
* **notification:** record authorized automation notices ([#38](https://github.com/Cadenway/cadenway-notification-service/issues/38)) ([b921bd1](https://github.com/Cadenway/cadenway-notification-service/commit/b921bd13d75fcea5373e5eda55a39aea7b1c0844))
* **notifications:** deliver quota threshold emails ([#36](https://github.com/Cadenway/cadenway-notification-service/issues/36)) ([db36a1e](https://github.com/Cadenway/cadenway-notification-service/commit/db36a1e07313d0c45f636ede867c6931e2dcb7f0))
* **organization-deletion:** apply the deletion of organizations ([#50](https://github.com/Cadenway/cadenway-notification-service/issues/50)) ([16b704d](https://github.com/Cadenway/cadenway-notification-service/commit/16b704dfa6908530bb001957562dc21391f3493f))
* **organization-deletion:** reconcile the stops with organization-service ([#51](https://github.com/Cadenway/cadenway-notification-service/issues/51)) ([520a915](https://github.com/Cadenway/cadenway-notification-service/commit/520a9154849d364c79e7edfe615a136876e1a775))
* **quota-alerts:** alert on monthly allowances from quota.threshold-reached.v2 ([#48](https://github.com/Cadenway/cadenway-notification-service/issues/48)) ([9222f4e](https://github.com/Cadenway/cadenway-notification-service/commit/9222f4e9ec3df46cd7c430efd57ea1b8f2a2e686))
* **sales-requests:** e-mail enterprise sales requests to the sales team ([#47](https://github.com/Cadenway/cadenway-notification-service/issues/47)) ([a6e75bd](https://github.com/Cadenway/cadenway-notification-service/commit/a6e75bd647007e3cd8229ec34765831f448adf87))


### Bug Fixes

* **email:** omit invitation link identifiers from logs ([#32](https://github.com/Cadenway/cadenway-notification-service/issues/32)) ([360f427](https://github.com/Cadenway/cadenway-notification-service/commit/360f427787f71df9448092c98ab38b36540a3ce2))
* **email:** write every e-mail in english unless the account is french ([#49](https://github.com/Cadenway/cadenway-notification-service/issues/49)) ([dcd1a78](https://github.com/Cadenway/cadenway-notification-service/commit/dcd1a786c4cc9235d9a712c45894f9be2f5ca322))
* **notification:** activate private dead letters with the published kit ([#40](https://github.com/Cadenway/cadenway-notification-service/issues/40)) ([6bda28d](https://github.com/Cadenway/cadenway-notification-service/commit/6bda28d6d17711736ecf8c3292850babf666c109))
* **notification:** decouple durable email staging from inbox delivery ([#42](https://github.com/Cadenway/cadenway-notification-service/issues/42)) ([14394ea](https://github.com/Cadenway/cadenway-notification-service/commit/14394ea9a3ac7b4a934d14a2aacf1b3149c24e8f))
* **notification:** omit private inbox cursors from traces ([#34](https://github.com/Cadenway/cadenway-notification-service/issues/34)) ([1eb9b50](https://github.com/Cadenway/cadenway-notification-service/commit/1eb9b50cefbcbc90c0029db9444088962d3be2c3))
* **notification:** secure SMTP and expire contact data ([#39](https://github.com/Cadenway/cadenway-notification-service/issues/39)) ([cbd2e5e](https://github.com/Cadenway/cadenway-notification-service/commit/cbd2e5e470ffbd9447963b0d1ece67c2cb58377d))

## [0.3.0](https://github.com/Cadenway/cadenway-notification-service/compare/v0.2.0...v0.3.0) (2026-11-16)


### Features

* **email:** send the sign-up and sign-in code e-mails ([#21](https://github.com/Cadenway/cadenway-notification-service/issues/21)) ([533f905](https://github.com/Cadenway/cadenway-notification-service/commit/533f905745909210cce750f100660d31074ec620))
* wire messaging and the outbox onto nest-common 0.3.0 ([#19](https://github.com/Cadenway/cadenway-notification-service/issues/19)) ([ff6c49f](https://github.com/Cadenway/cadenway-notification-service/commit/ff6c49fcb3cd936b582c5d85a7e052092ba4abd7))


### Bug Fixes

* **deploy:** keep the migrator url out of the running service ([#22](https://github.com/Cadenway/cadenway-notification-service/issues/22)) ([e4d3a25](https://github.com/Cadenway/cadenway-notification-service/commit/e4d3a2564555a8e6950fbb11fb1030563b8a59fe))

## [0.2.0](https://github.com/Cadenway/cadenway-notification-service/compare/v0.1.0...v0.2.0) (2026-11-15)


### Features

* wire the service onto the published service kit ([#16](https://github.com/Cadenway/cadenway-notification-service/issues/16)) ([bc75b75](https://github.com/Cadenway/cadenway-notification-service/commit/bc75b7545d7b386122fe1c8efc7340ac07217113))

## 0.1.0 (2026-11-12)


### Bug Fixes

* **deploy:** sign the deploy commits with the bot's noreply address ([#3](https://github.com/Cadenway/cadenway-notification-service/issues/3)) ([b16da7e](https://github.com/Cadenway/cadenway-notification-service/commit/b16da7e14168c59c8b17c5cd15da99784230b200))

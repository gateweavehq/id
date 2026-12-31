-- Custom SQL migration: one of each, however many requests arrive at once.
--
-- The plugins read and then write, so two presses could both find nothing and both write. The
-- database now decides. A server that already holds such twins keeps one of each first.
--
-- A second password, or a second GitHub link, on the same identity: the first written stays, which
-- is the row sign-in reads. The later rows go.
DELETE FROM `account` WHERE `rowid` NOT IN (SELECT min(`rowid`) FROM `account` GROUP BY `provider_id`, `account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `account_provider_account_unique` ON `account` (`provider_id`,`account_id`);--> statement-breakpoint
-- Two authenticators of one person: the first written stays, which is the one a code is checked
-- against.
DELETE FROM `two_factor` WHERE `rowid` NOT IN (SELECT min(`rowid`) FROM `two_factor` GROUP BY `user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `two_factor_user_unique` ON `two_factor` (`user_id`);--> statement-breakpoint
-- Two open invitations to one address: the one that lasts longest stays open, the others are
-- withdrawn and kept.
UPDATE `invitation` SET `status` = 'canceled' WHERE `status` = 'pending' AND `rowid` NOT IN (
	SELECT `keep` FROM (
		SELECT `rowid` AS `keep`, row_number() OVER (
			PARTITION BY `organization_id`, `email` ORDER BY `expires_at` DESC, `rowid` DESC
		) AS `place`
		FROM `invitation` WHERE `status` = 'pending'
	) WHERE `place` = 1
);--> statement-breakpoint
CREATE UNIQUE INDEX `invitation_pending_unique` ON `invitation` (`organization_id`,`email`) WHERE `status` = 'pending';--> statement-breakpoint
-- An invitation past its end still reads `pending`, and the plugin does not withdraw it when the
-- address is invited again. It makes way here, or it would refuse the new one.
CREATE TRIGGER `invitation_expired_makes_way`
BEFORE INSERT ON `invitation`
WHEN new.`status` = 'pending'
BEGIN
	UPDATE `invitation` SET `status` = 'canceled'
	WHERE `organization_id` = new.`organization_id` AND `email` = new.`email` AND `status` = 'pending'
		AND `expires_at` <= cast(unixepoch('subsecond') * 1000 as integer);
END;--> statement-breakpoint
-- The key an add form sends, so that the same form sent again finds what it made. No key on rows
-- made before this, or by a page that sends none.
ALTER TABLE `oauth_client` ADD `added_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_client_added_key_unique` ON `oauth_client` (`reference_id`,`added_key`);--> statement-breakpoint
-- A workspace holds 20 apps and 20 machine clients. Counted by the write itself, so that two at
-- the limit cannot both get in. It holds what the add endpoints write: an app carries who added it.
CREATE TRIGGER `oauth_client_workspace_cap`
BEFORE INSERT ON `oauth_client`
WHEN new.`reference_id` IS NOT NULL
	AND (new.`added_by` IS NOT NULL OR new.`token_endpoint_auth_method` IS 'private_key_jwt')
	AND (
	SELECT count(*) FROM `oauth_client`
	WHERE `reference_id` = new.`reference_id`
		AND (`token_endpoint_auth_method` IS 'private_key_jwt') = (new.`token_endpoint_auth_method` IS 'private_key_jwt')
) >= 20
BEGIN
	SELECT RAISE(ABORT, 'a workspace holds no more apps');
END;

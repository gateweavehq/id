-- Custom SQL migration: a workspace's invitation is a way in only while its sender may still invite there.
-- "Who may make an account" in docs/architecture.md. Replaces the trigger only; no row changes.
--
-- `auth/deployment.ts` asks the same first, to say so in words.
DROP TRIGGER `user_needs_a_way_in`;--> statement-breakpoint
CREATE TRIGGER `user_needs_a_way_in`
BEFORE INSERT ON `user`
WHEN COALESCE((SELECT `sign_up` FROM `deployment` WHERE `id` = 1), 'closed') <> 'open'
	AND EXISTS (SELECT 1 FROM `user`)
	AND NOT EXISTS (
		SELECT 1 FROM `sign_up_allow`
		WHERE `entry` = lower(new.`email`)
			OR `entry` = '@' || substr(lower(new.`email`), instr(lower(new.`email`), '@') + 1)
	)
	AND NOT EXISTS (
		SELECT 1 FROM `deployment_invitation`
		WHERE `email` = lower(new.`email`) AND `expires_at` > cast(unixepoch('subsecond') * 1000 as integer)
	)
	AND NOT EXISTS (
		SELECT 1 FROM `invitation`
		JOIN `member` ON `member`.`organization_id` = `invitation`.`organization_id`
		JOIN `member` AS `sender` ON `sender`.`organization_id` = `invitation`.`organization_id`
			AND `sender`.`user_id` = `invitation`.`inviter_id`
		WHERE `invitation`.`email` = lower(new.`email`)
			AND `invitation`.`status` = 'pending'
			AND `invitation`.`expires_at` > cast(unixepoch('subsecond') * 1000 as integer)
			AND `member`.`user_id` = (SELECT `owner_id` FROM `deployment` WHERE `id` = 1)
			AND `member`.`role` IN ('owner', 'admin')
			AND `sender`.`role` IN ('owner', 'admin')
	)
BEGIN
	SELECT RAISE(ABORT, 'sign-up is closed here');
END;

CREATE TABLE `job_run` (
	`name` text PRIMARY KEY NOT NULL,
	`ok` integer NOT NULL,
	`succeeded_at` integer,
	`failed_at` integer,
	`count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `logout_dead` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`sub` text NOT NULL,
	`sid` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `logout_dead_created_at_idx` ON `logout_dead` (`created_at`);
--> statement-breakpoint
-- The cron jobs count as having just run, so none is late before it has had its turn.
INSERT INTO `job_run` (`name`, `ok`, `succeeded_at`) VALUES
	('logout-cleanup', 1, unixepoch() * 1000),
	('logout-handoff', 1, unixepoch() * 1000),
	('daily-cleanup', 1, unixepoch() * 1000);

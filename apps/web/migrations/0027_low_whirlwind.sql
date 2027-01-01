CREATE TABLE `logout_refusal` (
	`client_id` text NOT NULL,
	`status` integer NOT NULL,
	`count` integer NOT NULL,
	`refused_at` integer NOT NULL,
	PRIMARY KEY(`client_id`, `status`)
);

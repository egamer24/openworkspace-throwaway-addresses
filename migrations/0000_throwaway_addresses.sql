CREATE TABLE `throwaway_addresses` (
	`id` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`mailbox_id` text,
	`target_mailbox_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`label` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`mailbox_id`) REFERENCES `mailboxes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_mailbox_id`) REFERENCES `mailboxes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `throwaway_addresses_address_unique` ON `throwaway_addresses` (`address`);--> statement-breakpoint
CREATE UNIQUE INDEX `throwaway_addresses_mailbox_id_unique` ON `throwaway_addresses` (`mailbox_id`);--> statement-breakpoint
CREATE INDEX `throwaway_addresses_creator_idx` ON `throwaway_addresses` (`created_by_user_id`,`created_at`);
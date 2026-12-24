ALTER TABLE `users` ADD `note` text;
--> statement-breakpoint
ALTER TABLE `users` RENAME COLUMN `note` TO `bio`;
--> statement-breakpoint
UPDATE `users` SET `bio` = 'none' WHERE `bio` IS NULL;

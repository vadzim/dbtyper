ALTER TABLE `users` ADD `note` text;
ALTER TABLE `users` RENAME COLUMN `note` TO `bio`;
UPDATE `users` SET `bio` = 'none' WHERE `bio` IS NULL;

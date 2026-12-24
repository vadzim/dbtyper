CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
, "bio" text);
CREATE TABLE sqlite_sequence(name,seq);
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);
CREATE TABLE `posts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`author_id` integer NOT NULL,
	`title` text NOT NULL,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE UNIQUE INDEX `posts_author_id_title_unique` ON `posts` (`author_id`,`title`);
CREATE VIRTUAL TABLE `spots` USING rtree(id, min_x, max_x, min_y, max_y);
/* spots(id,min_x,max_x,min_y,max_y) */
CREATE TABLE "spots_rowid"(rowid INTEGER PRIMARY KEY,nodeno);
CREATE TABLE "spots_node"(nodeno INTEGER PRIMARY KEY,data);
CREATE TABLE "spots_parent"(nodeno INTEGER PRIMARY KEY,parentnode);
CREATE INDEX `posts_author_idx` ON `posts` (`author_id`);
CREATE VIEW user_emails AS SELECT id, email FROM users;
/* user_emails(id,email) */

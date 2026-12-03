-- Multiusuario (D-033). Migración escrita a mano a partir del DDL que genera drizzle-kit:
-- SQLite no permite agregar una columna NOT NULL con REFERENCES a una tabla con datos, así que
-- cada tabla se reconstruye (crear nueva → copiar → borrar → renombrar). Los datos existentes
-- pasan al usuario 1, el administrador, cuyo usuario y contraseña se toman del .env al arrancar
-- (src/db/seed.ts). La API la aplica con las claves foráneas desactivadas (src/db/migrate.ts) y
-- verifica la integridad al terminar.
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`username` text NOT NULL,
	`display_name` text,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'driver' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`session_version` integer DEFAULT 1 NOT NULL,
	`must_change_password` integer DEFAULT false NOT NULL,
	`last_login_at` text
);
--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`code_hash` text NOT NULL,
	`note` text,
	`created_by` integer NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	`used_by` integer,
	`revoked_at` text,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`used_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `users` (`id`, `username`, `password_hash`, `role`) VALUES (1, 'admin', '', 'admin');
--> statement-breakpoint
CREATE TABLE `__new_accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`initial_balance_cents` integer DEFAULT 0 NOT NULL,
	`credit_limit_cents` integer,
	`color` text,
	`icon` text,
	`include_in_total` integer DEFAULT true NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_accounts` (`user_id`, `id`, `created_at`, `updated_at`, `name`, `type`, `initial_balance_cents`, `credit_limit_cents`, `color`, `icon`, `include_in_total`, `archived`, `sort_order`) SELECT 1, `id`, `created_at`, `updated_at`, `name`, `type`, `initial_balance_cents`, `credit_limit_cents`, `color`, `icon`, `include_in_total`, `archived`, `sort_order` FROM `accounts`;
--> statement-breakpoint
DROP TABLE `accounts`;
--> statement-breakpoint
ALTER TABLE `__new_accounts` RENAME TO `accounts`;
--> statement-breakpoint
CREATE TABLE `__new_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`scope` text DEFAULT 'personal' NOT NULL,
	`parent_id` integer,
	`color` text,
	`icon` text,
	`is_system` integer DEFAULT false NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_categories` (`user_id`, `id`, `created_at`, `updated_at`, `name`, `kind`, `scope`, `parent_id`, `color`, `icon`, `is_system`, `archived`) SELECT 1, `id`, `created_at`, `updated_at`, `name`, `kind`, `scope`, `parent_id`, `color`, `icon`, `is_system`, `archived` FROM `categories`;
--> statement-breakpoint
DROP TABLE `categories`;
--> statement-breakpoint
ALTER TABLE `__new_categories` RENAME TO `categories`;
--> statement-breakpoint
CREATE TABLE `__new_debts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`counterparty` text,
	`direction` text DEFAULT 'i_owe' NOT NULL,
	`type` text DEFAULT 'loan' NOT NULL,
	`original_amount_cents` integer NOT NULL,
	`original_start_date` text NOT NULL,
	`tracking_start_date` text NOT NULL,
	`balance_at_tracking_start_cents` integer NOT NULL,
	`annual_interest_rate_bp` integer,
	`installment_cents` integer,
	`frequency` text DEFAULT 'monthly' NOT NULL,
	`due_day` integer,
	`total_installments` integer,
	`installments_paid_before` integer DEFAULT 0 NOT NULL,
	`default_account_id` integer,
	`status` text DEFAULT 'active' NOT NULL,
	`notes` text,
	`deleted_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`default_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "debts_original_positive" CHECK("original_amount_cents" > 0),
	CONSTRAINT "debts_balance_non_negative" CHECK("balance_at_tracking_start_cents" >= 0),
	CONSTRAINT "debts_due_day_range" CHECK("due_day" IS NULL OR ("due_day" BETWEEN 1 AND 31))
);
--> statement-breakpoint
INSERT INTO `__new_debts` (`user_id`, `id`, `created_at`, `updated_at`, `name`, `counterparty`, `direction`, `type`, `original_amount_cents`, `original_start_date`, `tracking_start_date`, `balance_at_tracking_start_cents`, `annual_interest_rate_bp`, `installment_cents`, `frequency`, `due_day`, `total_installments`, `installments_paid_before`, `default_account_id`, `status`, `notes`, `deleted_at`) SELECT 1, `id`, `created_at`, `updated_at`, `name`, `counterparty`, `direction`, `type`, `original_amount_cents`, `original_start_date`, `tracking_start_date`, `balance_at_tracking_start_cents`, `annual_interest_rate_bp`, `installment_cents`, `frequency`, `due_day`, `total_installments`, `installments_paid_before`, `default_account_id`, `status`, `notes`, `deleted_at` FROM `debts`;
--> statement-breakpoint
DROP TABLE `debts`;
--> statement-breakpoint
ALTER TABLE `__new_debts` RENAME TO `debts`;
--> statement-breakpoint
CREATE TABLE `__new_location_points` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`client_id` text NOT NULL,
	`recorded_at` text NOT NULL,
	`lat_e7` integer NOT NULL,
	`lng_e7` integer NOT NULL,
	`accuracy_m` integer NOT NULL,
	`speed_cms` integer,
	`bearing_deg` integer,
	`altitude_m` integer,
	`shift_client_id` text NOT NULL,
	`trip_client_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_location_points` (`user_id`, `id`, `client_id`, `recorded_at`, `lat_e7`, `lng_e7`, `accuracy_m`, `speed_cms`, `bearing_deg`, `altitude_m`, `shift_client_id`, `trip_client_id`) SELECT 1, `id`, `client_id`, `recorded_at`, `lat_e7`, `lng_e7`, `accuracy_m`, `speed_cms`, `bearing_deg`, `altitude_m`, `shift_client_id`, `trip_client_id` FROM `location_points`;
--> statement-breakpoint
DROP TABLE `location_points`;
--> statement-breakpoint
ALTER TABLE `__new_location_points` RENAME TO `location_points`;
--> statement-breakpoint
CREATE TABLE `__new_refuels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`client_id` text NOT NULL,
	`vehicle_id` integer NOT NULL,
	`transaction_id` integer,
	`filled_at` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`price_per_gallon_cents` integer NOT NULL,
	`volume_ml` integer NOT NULL,
	`full_tank` integer DEFAULT false NOT NULL,
	`odometer_m` integer,
	`station` text,
	`lat_e7` integer,
	`lng_e7` integer,
	`deleted_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "refuels_volume_positive" CHECK("volume_ml" > 0),
	CONSTRAINT "refuels_amount_positive" CHECK("amount_cents" > 0)
);
--> statement-breakpoint
INSERT INTO `__new_refuels` (`user_id`, `id`, `created_at`, `updated_at`, `client_id`, `vehicle_id`, `transaction_id`, `filled_at`, `amount_cents`, `price_per_gallon_cents`, `volume_ml`, `full_tank`, `odometer_m`, `station`, `lat_e7`, `lng_e7`, `deleted_at`) SELECT 1, `id`, `created_at`, `updated_at`, `client_id`, `vehicle_id`, `transaction_id`, `filled_at`, `amount_cents`, `price_per_gallon_cents`, `volume_ml`, `full_tank`, `odometer_m`, `station`, `lat_e7`, `lng_e7`, `deleted_at` FROM `refuels`;
--> statement-breakpoint
DROP TABLE `refuels`;
--> statement-breakpoint
ALTER TABLE `__new_refuels` RENAME TO `refuels`;
--> statement-breakpoint
CREATE TABLE `__new_shifts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`client_id` text NOT NULL,
	`vehicle_id` integer,
	`started_at` text NOT NULL,
	`ended_at` text,
	`distance_m` integer DEFAULT 0 NOT NULL,
	`route_polyline` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_shifts` (`user_id`, `id`, `created_at`, `updated_at`, `client_id`, `vehicle_id`, `started_at`, `ended_at`, `distance_m`, `route_polyline`) SELECT 1, `id`, `created_at`, `updated_at`, `client_id`, `vehicle_id`, `started_at`, `ended_at`, `distance_m`, `route_polyline` FROM `shifts`;
--> statement-breakpoint
DROP TABLE `shifts`;
--> statement-breakpoint
ALTER TABLE `__new_shifts` RENAME TO `shifts`;
--> statement-breakpoint
CREATE TABLE `__new_trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`client_id` text NOT NULL,
	`shift_client_id` text,
	`platform` text DEFAULT 'indriver' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`entry_mode` text DEFAULT 'tracked' NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`date` text NOT NULL,
	`distance_m` integer DEFAULT 0 NOT NULL,
	`fare_cents` integer DEFAULT 0 NOT NULL,
	`payment_method` text DEFAULT 'cash' NOT NULL,
	`commission_cents` integer DEFAULT 0 NOT NULL,
	`fuel_cost_cents` integer DEFAULT 0 NOT NULL,
	`origin_lat_e7` integer,
	`origin_lng_e7` integer,
	`destination_lat_e7` integer,
	`destination_lng_e7` integer,
	`route_polyline` text,
	`income_transaction_id` integer,
	`commission_transaction_id` integer,
	`notes` text,
	`deleted_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`income_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`commission_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_trips` (`user_id`, `id`, `created_at`, `updated_at`, `client_id`, `shift_client_id`, `platform`, `status`, `entry_mode`, `started_at`, `ended_at`, `date`, `distance_m`, `fare_cents`, `payment_method`, `commission_cents`, `fuel_cost_cents`, `origin_lat_e7`, `origin_lng_e7`, `destination_lat_e7`, `destination_lng_e7`, `route_polyline`, `income_transaction_id`, `commission_transaction_id`, `notes`, `deleted_at`) SELECT 1, `id`, `created_at`, `updated_at`, `client_id`, `shift_client_id`, `platform`, `status`, `entry_mode`, `started_at`, `ended_at`, `date`, `distance_m`, `fare_cents`, `payment_method`, `commission_cents`, `fuel_cost_cents`, `origin_lat_e7`, `origin_lng_e7`, `destination_lat_e7`, `destination_lng_e7`, `route_polyline`, `income_transaction_id`, `commission_transaction_id`, `notes`, `deleted_at` FROM `trips`;
--> statement-breakpoint
DROP TABLE `trips`;
--> statement-breakpoint
ALTER TABLE `__new_trips` RENAME TO `trips`;
--> statement-breakpoint
CREATE TABLE `__new_vehicles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`fuel_type` text DEFAULT 'regular' NOT NULL,
	`tank_capacity_ml` integer NOT NULL,
	`estimated_m_per_l` integer NOT NULL,
	`initial_odometer_m` integer,
	`fuel_level_ml` integer,
	`fuel_level_set_at` text,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_vehicles` (`user_id`, `id`, `created_at`, `updated_at`, `name`, `fuel_type`, `tank_capacity_ml`, `estimated_m_per_l`, `initial_odometer_m`, `fuel_level_ml`, `fuel_level_set_at`, `active`) SELECT 1, `id`, `created_at`, `updated_at`, `name`, `fuel_type`, `tank_capacity_ml`, `estimated_m_per_l`, `initial_odometer_m`, `fuel_level_ml`, `fuel_level_set_at`, `active` FROM `vehicles`;
--> statement-breakpoint
DROP TABLE `vehicles`;
--> statement-breakpoint
ALTER TABLE `__new_vehicles` RENAME TO `vehicles`;
--> statement-breakpoint
CREATE TABLE `__new_monthly_goals` (
	`user_id` integer NOT NULL,
	`month` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`user_id`, `month`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_monthly_goals` (`user_id`, `month`, `amount_cents`, `created_at`, `updated_at`) SELECT 1, `month`, `amount_cents`, `created_at`, `updated_at` FROM `monthly_goals`;
--> statement-breakpoint
DROP TABLE `monthly_goals`;
--> statement-breakpoint
ALTER TABLE `__new_monthly_goals` RENAME TO `monthly_goals`;
--> statement-breakpoint
CREATE TABLE `__new_notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`url` text,
	`entity_type` text,
	`entity_id` integer,
	`dedupe_key` text,
	`pushed` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`read_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_notifications` (`user_id`, `id`, `type`, `title`, `body`, `url`, `entity_type`, `entity_id`, `dedupe_key`, `pushed`, `created_at`, `read_at`) SELECT 1, `id`, `type`, `title`, `body`, `url`, `entity_type`, `entity_id`, `dedupe_key`, `pushed`, `created_at`, `read_at` FROM `notifications`;
--> statement-breakpoint
DROP TABLE `notifications`;
--> statement-breakpoint
ALTER TABLE `__new_notifications` RENAME TO `notifications`;
--> statement-breakpoint
CREATE TABLE `__new_push_devices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`fcm_token` text NOT NULL,
	`label` text NOT NULL,
	`platform` text DEFAULT 'web' NOT NULL,
	`last_seen_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_push_devices` (`user_id`, `id`, `created_at`, `updated_at`, `fcm_token`, `label`, `platform`, `last_seen_at`, `active`) SELECT 1, `id`, `created_at`, `updated_at`, `fcm_token`, `label`, `platform`, `last_seen_at`, `active` FROM `push_devices`;
--> statement-breakpoint
DROP TABLE `push_devices`;
--> statement-breakpoint
ALTER TABLE `__new_push_devices` RENAME TO `push_devices`;
--> statement-breakpoint
CREATE TABLE `__new_settings` (
	`user_id` integer NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_settings` (`user_id`, `key`, `value`, `updated_at`) SELECT 1, `key`, `value`, `updated_at` FROM `settings` WHERE `key` <> 'session_version';
--> statement-breakpoint
DROP TABLE `settings`;
--> statement-breakpoint
ALTER TABLE `__new_settings` RENAME TO `settings`;
--> statement-breakpoint
CREATE TABLE `__new_transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`user_id` integer NOT NULL,
	`type` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`account_id` integer NOT NULL,
	`to_account_id` integer,
	`category_id` integer,
	`date` text NOT NULL,
	`description` text,
	`notes` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`to_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "transactions_amount_positive" CHECK("amount_cents" > 0),
	CONSTRAINT "transactions_transfer_target" CHECK(("type" = 'transfer' AND "to_account_id" IS NOT NULL AND "to_account_id" <> "account_id") OR ("type" <> 'transfer' AND "to_account_id" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_transactions` (`user_id`, `id`, `created_at`, `updated_at`, `type`, `amount_cents`, `account_id`, `to_account_id`, `category_id`, `date`, `description`, `notes`, `source`, `deleted_at`) SELECT 1, `id`, `created_at`, `updated_at`, `type`, `amount_cents`, `account_id`, `to_account_id`, `category_id`, `date`, `description`, `notes`, `source`, `deleted_at` FROM `transactions`;
--> statement-breakpoint
DROP TABLE `transactions`;
--> statement-breakpoint
ALTER TABLE `__new_transactions` RENAME TO `transactions`;
--> statement-breakpoint
CREATE INDEX `accounts_user_idx` ON `accounts` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_user_kind_name_unique` ON `categories` (`user_id`,`kind`,`name`);
--> statement-breakpoint
CREATE INDEX `debts_user_idx` ON `debts` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `location_points_user_client_unique` ON `location_points` (`user_id`,`client_id`);
--> statement-breakpoint
CREATE INDEX `location_points_recorded_idx` ON `location_points` (`recorded_at`);
--> statement-breakpoint
CREATE INDEX `location_points_user_recorded_idx` ON `location_points` (`user_id`,`recorded_at`);
--> statement-breakpoint
CREATE INDEX `location_points_user_shift_idx` ON `location_points` (`user_id`,`shift_client_id`,`recorded_at`);
--> statement-breakpoint
CREATE INDEX `location_points_user_trip_idx` ON `location_points` (`user_id`,`trip_client_id`,`recorded_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `refuels_user_client_unique` ON `refuels` (`user_id`,`client_id`);
--> statement-breakpoint
CREATE INDEX `refuels_user_filled_idx` ON `refuels` (`user_id`,`filled_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `shifts_user_client_unique` ON `shifts` (`user_id`,`client_id`);
--> statement-breakpoint
CREATE INDEX `shifts_user_started_idx` ON `shifts` (`user_id`,`started_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `trips_user_client_unique` ON `trips` (`user_id`,`client_id`);
--> statement-breakpoint
CREATE INDEX `trips_user_date_idx` ON `trips` (`user_id`,`date`);
--> statement-breakpoint
CREATE INDEX `trips_user_shift_idx` ON `trips` (`user_id`,`shift_client_id`);
--> statement-breakpoint
CREATE INDEX `vehicles_user_idx` ON `vehicles` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_user_dedupe_unique` ON `notifications` (`user_id`,`dedupe_key`);
--> statement-breakpoint
CREATE INDEX `notifications_user_read_idx` ON `notifications` (`user_id`,`read_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_devices_token_unique` ON `push_devices` (`fcm_token`);
--> statement-breakpoint
CREATE INDEX `push_devices_user_idx` ON `push_devices` (`user_id`);
--> statement-breakpoint
CREATE INDEX `transactions_user_date_idx` ON `transactions` (`user_id`,`date`);
--> statement-breakpoint
CREATE INDEX `transactions_account_date_idx` ON `transactions` (`account_id`,`date`);
--> statement-breakpoint
CREATE INDEX `transactions_category_date_idx` ON `transactions` (`category_id`,`date`);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_code_unique` ON `invitations` (`code_hash`);
--> statement-breakpoint
CREATE INDEX `invitations_created_idx` ON `invitations` (`created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);

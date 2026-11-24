CREATE TABLE `debt_payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`debt_id` integer NOT NULL,
	`transaction_id` integer,
	`date` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`principal_cents` integer NOT NULL,
	`interest_cents` integer DEFAULT 0 NOT NULL,
	`fees_cents` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "debt_payments_amount_positive" CHECK("debt_payments"."amount_cents" > 0),
	CONSTRAINT "debt_payments_breakdown" CHECK("debt_payments"."principal_cents" + "debt_payments"."interest_cents" + "debt_payments"."fees_cents" = "debt_payments"."amount_cents")
);
--> statement-breakpoint
CREATE INDEX `debt_payments_debt_date_idx` ON `debt_payments` (`debt_id`,`date`);--> statement-breakpoint
CREATE TABLE `debts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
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
	FOREIGN KEY (`default_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "debts_original_positive" CHECK("debts"."original_amount_cents" > 0),
	CONSTRAINT "debts_balance_non_negative" CHECK("debts"."balance_at_tracking_start_cents" >= 0),
	CONSTRAINT "debts_due_day_range" CHECK("debts"."due_day" IS NULL OR ("debts"."due_day" BETWEEN 1 AND 31))
);
--> statement-breakpoint
CREATE TABLE `location_points` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` text NOT NULL,
	`recorded_at` text NOT NULL,
	`lat_e7` integer NOT NULL,
	`lng_e7` integer NOT NULL,
	`accuracy_m` integer NOT NULL,
	`speed_cms` integer,
	`bearing_deg` integer,
	`altitude_m` integer,
	`shift_client_id` text NOT NULL,
	`trip_client_id` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `location_points_client_id_unique` ON `location_points` (`client_id`);--> statement-breakpoint
CREATE INDEX `location_points_recorded_idx` ON `location_points` (`recorded_at`);--> statement-breakpoint
CREATE INDEX `location_points_shift_idx` ON `location_points` (`shift_client_id`,`recorded_at`);--> statement-breakpoint
CREATE INDEX `location_points_trip_idx` ON `location_points` (`trip_client_id`,`recorded_at`);--> statement-breakpoint
CREATE TABLE `refuels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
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
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "refuels_volume_positive" CHECK("refuels"."volume_ml" > 0),
	CONSTRAINT "refuels_amount_positive" CHECK("refuels"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `refuels_client_id_unique` ON `refuels` (`client_id`);--> statement-breakpoint
CREATE INDEX `refuels_filled_idx` ON `refuels` (`filled_at`);--> statement-breakpoint
CREATE TABLE `shifts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`client_id` text NOT NULL,
	`vehicle_id` integer,
	`started_at` text NOT NULL,
	`ended_at` text,
	`distance_m` integer DEFAULT 0 NOT NULL,
	`route_polyline` text,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shifts_client_id_unique` ON `shifts` (`client_id`);--> statement-breakpoint
CREATE INDEX `shifts_started_idx` ON `shifts` (`started_at`);--> statement-breakpoint
CREATE TABLE `trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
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
	FOREIGN KEY (`income_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`commission_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trips_client_id_unique` ON `trips` (`client_id`);--> statement-breakpoint
CREATE INDEX `trips_date_idx` ON `trips` (`date`);--> statement-breakpoint
CREATE INDEX `trips_shift_idx` ON `trips` (`shift_client_id`);--> statement-breakpoint
CREATE TABLE `vehicles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`name` text NOT NULL,
	`fuel_type` text DEFAULT 'regular' NOT NULL,
	`tank_capacity_ml` integer NOT NULL,
	`estimated_m_per_l` integer NOT NULL,
	`initial_odometer_m` integer,
	`fuel_level_ml` integer,
	`fuel_level_set_at` text,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`url` text,
	`entity_type` text,
	`entity_id` integer,
	`dedupe_key` text,
	`pushed` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`read_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe_unique` ON `notifications` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `notifications_read_idx` ON `notifications` (`read_at`);--> statement-breakpoint
CREATE TABLE `push_devices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`fcm_token` text NOT NULL,
	`label` text NOT NULL,
	`platform` text DEFAULT 'web' NOT NULL,
	`last_seen_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_devices_token_unique` ON `push_devices` (`fcm_token`);
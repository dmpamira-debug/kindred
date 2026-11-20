-- 005_phone_sync.sql
-- Automatic contact sync from the Kindred mobile app. Existing data is unchanged.

-- Where a person came from: added by hand (web or app) or synced from a phone's address book.
ALTER TABLE contacts ADD COLUMN source ENUM('manual','phone') NOT NULL DEFAULT 'manual' AFTER avatar_seed;

-- Phones that sync their address book to this account.
CREATE TABLE user_devices (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  device_id VARCHAR(64) NOT NULL,
  label VARCHAR(80) NULL,
  platform VARCHAR(20) NULL,
  last_sync_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_device (user_id, device_id),
  CONSTRAINT fk_user_devices_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per address-book entry on a phone, linked to a person in Kindred.
-- synced_* hold what the phone said last time, so edits made in Kindred are never overwritten by the phone.
CREATE TABLE contact_device_links (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  contact_id INT UNSIGNED NOT NULL,
  device_id VARCHAR(64) NOT NULL,
  device_ref VARCHAR(191) NOT NULL,
  synced_name VARCHAR(120) NULL,
  synced_phone VARCHAR(40) NULL,
  synced_email VARCHAR(190) NULL,
  synced_birthday DATE NULL,
  synced_birthday_has_year TINYINT(1) NOT NULL DEFAULT 1,
  last_synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_device_ref (user_id, device_id, device_ref),
  KEY idx_links_contact (contact_id),
  CONSTRAINT fk_links_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_links_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

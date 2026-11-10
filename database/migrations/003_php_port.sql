-- 003_php_port.sql
-- Moves an existing database from the Node.js version to the PHP version. Safe on a fresh database too.

-- Rate limits (replaces the in-memory limiter of the Node version).
CREATE TABLE rate_limits (
  bucket_key CHAR(64) NOT NULL PRIMARY KEY,
  hits INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  KEY idx_rate_limits_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Small key/value store for background job state (last run times).
CREATE TABLE app_state (
  name VARCHAR(64) NOT NULL PRIMARY KEY,
  value VARCHAR(255) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sessions from the Node version use a different format; everyone simply signs in again.
DELETE FROM http_sessions;

-- Links are now relative so the app also works inside a sub-folder (e.g. http://localhost/relationship-platform/).
UPDATE users SET profile_picture = SUBSTRING(profile_picture, 2) WHERE profile_picture LIKE '/media/%';
UPDATE contacts SET profile_picture = SUBSTRING(profile_picture, 2) WHERE profile_picture LIKE '/media/%';
UPDATE memories SET image_path = SUBSTRING(image_path, 2) WHERE image_path LIKE '/media/%';
UPDATE notifications SET link = SUBSTRING(link, 8) WHERE link LIKE '/pages/%';
UPDATE notifications SET link = SUBSTRING(link, 2) WHERE link LIKE '/%';

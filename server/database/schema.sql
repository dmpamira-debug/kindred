-- Reference copy of the full schema (generated from migrations/001_initial_schema.sql). Use `npm run db:migrate` to apply it.
-- 001_initial_schema.sql
-- Core schema for the relationship platform (MySQL 8 / MariaDB 10.6+ compatible).
-- All DATETIME values are stored in UTC. DATE values are calendar dates in the user's own timezone.

CREATE TABLE users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  profile_picture VARCHAR(255) NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  onboarding_completed TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_preferences (
  user_id INT UNSIGNED PRIMARY KEY,
  gentle_reminders TINYINT(1) NOT NULL DEFAULT 1,
  birthday_reminders TINYINT(1) NOT NULL DEFAULT 1,
  conversation_suggestions TINYINT(1) NOT NULL DEFAULT 1,
  games_enabled TINYINT(1) NOT NULL DEFAULT 1,
  notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  notify_reconnect TINYINT(1) NOT NULL DEFAULT 1,
  notify_dates TINYINT(1) NOT NULL DEFAULT 1,
  notify_reminders TINYINT(1) NOT NULL DEFAULT 1,
  notify_followups TINYINT(1) NOT NULL DEFAULT 1,
  notify_games TINYINT(1) NOT NULL DEFAULT 1,
  quiet_start TIME NULL DEFAULT '21:30:00',
  quiet_end TIME NULL DEFAULT '08:00:00',
  paused_until DATETIME NULL,
  max_daily_suggestions TINYINT UNSIGNED NOT NULL DEFAULT 3,
  schedule_varies TINYINT(1) NOT NULL DEFAULT 0,
  large_text TINYINT(1) NOT NULL DEFAULT 0,
  ai_consent TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_prefs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- kind maps a category to a content family (starters, games, default frequency).
CREATE TABLE relationship_categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  name VARCHAR(60) NOT NULL,
  kind ENUM('family','friends','couples','colleagues','faith','other') NOT NULL DEFAULT 'other',
  default_frequency_days SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  sort_order SMALLINT NOT NULL DEFAULT 100,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_category_user_name (user_id, name),
  CONSTRAINT fk_category_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE contacts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  profile_picture VARCHAR(255) NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(190) NULL,
  birthday DATE NULL,
  birthday_has_year TINYINT(1) NOT NULL DEFAULT 1,
  preferred_contact_method ENUM('any','call','message','whatsapp','email','video','in_person') NOT NULL DEFAULT 'any',
  preferred_contact_frequency SMALLINT UNSIGNED NULL COMMENT 'days; NULL = use category default',
  is_priority TINYINT(1) NOT NULL DEFAULT 0,
  notes TEXT NULL,
  interests TEXT NULL,
  conversation_topics TEXT NULL,
  is_archived TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_contacts_user (user_id, is_archived, name),
  CONSTRAINT fk_contacts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE contact_category_assignments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  contact_id INT UNSIGNED NOT NULL,
  category_id INT UNSIGNED NOT NULL,
  UNIQUE KEY uq_contact_category (contact_id, category_id),
  KEY idx_cca_category (category_id),
  CONSTRAINT fk_cca_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE,
  CONSTRAINT fk_cca_category FOREIGN KEY (category_id) REFERENCES relationship_categories(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE interactions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  contact_id INT UNSIGNED NOT NULL,
  interaction_type ENUM('call','message','video','in_person','other') NOT NULL DEFAULT 'message',
  interaction_date DATETIME NOT NULL,
  initiated_by ENUM('me','them','mutual','unknown') NOT NULL DEFAULT 'unknown',
  is_meaningful TINYINT(1) NOT NULL DEFAULT 0,
  description TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_interactions_contact (user_id, contact_id, interaction_date),
  KEY idx_interactions_date (user_id, interaction_date),
  CONSTRAINT fk_interactions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_interactions_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Birthdays are mirrored here (date_type = 'birthday') so every upcoming date comes from one table.
CREATE TABLE important_dates (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  contact_id INT UNSIGNED NULL,
  title VARCHAR(150) NOT NULL,
  date_type ENUM('birthday','anniversary','event','other') NOT NULL DEFAULT 'other',
  event_date DATE NOT NULL,
  recurring TINYINT(1) NOT NULL DEFAULT 1,
  reminder_enabled TINYINT(1) NOT NULL DEFAULT 1,
  reminder_days_before TINYINT UNSIGNED NOT NULL DEFAULT 3,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_dates_user (user_id, event_date),
  KEY idx_dates_contact (contact_id, date_type),
  CONSTRAINT fk_dates_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_dates_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE memories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  contact_id INT UNSIGNED NULL,
  category_id INT UNSIGNED NULL COMMENT 'a memory with a whole group',
  memory_type ENUM('conversation','meeting','event','experience','achievement','gift','milestone','plan','other') NOT NULL DEFAULT 'experience',
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  notes TEXT NULL,
  memory_date DATE NOT NULL,
  follow_up_date DATE NULL COMMENT 'when to gently suggest checking in about this',
  follow_up_done TINYINT(1) NOT NULL DEFAULT 0,
  image_path VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_memories_user (user_id, memory_date),
  KEY idx_memories_contact (contact_id),
  KEY idx_memories_followup (user_id, follow_up_done, follow_up_date),
  CONSTRAINT fk_memories_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_memories_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL,
  CONSTRAINT fk_memories_category FOREIGN KEY (category_id) REFERENCES relationship_categories(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reminders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  contact_id INT UNSIGNED NULL,
  title VARCHAR(200) NOT NULL,
  reminder_date DATETIME NOT NULL,
  reminder_type ENUM('call','message','meet','check_in','follow_up','other') NOT NULL DEFAULT 'check_in',
  status ENUM('pending','done','dismissed') NOT NULL DEFAULT 'pending',
  notified_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_reminders_user (user_id, status, reminder_date),
  KEY idx_reminders_due (status, reminder_date, notified_at),
  CONSTRAINT fk_reminders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_reminders_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- day_of_week: 0 = Sunday ... 6 = Saturday. is_available = 0 marks a usually-busy block.
CREATE TABLE availability (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  day_of_week TINYINT UNSIGNED NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  is_available TINYINT(1) NOT NULL DEFAULT 1,
  KEY idx_availability_user (user_id, day_of_week),
  CONSTRAINT fk_availability_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_availability_day CHECK (day_of_week <= 6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Remembers dismissed / postponed generated suggestions so they don't come straight back.
CREATE TABLE suggestion_feedback (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  suggestion_key VARCHAR(100) NOT NULL,
  action ENUM('dismissed','snoozed','done') NOT NULL,
  hidden_until DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_feedback_key (user_id, suggestion_key),
  CONSTRAINT fk_feedback_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Library of original conversation starters (application content, not user data).
CREATE TABLE conversation_starters (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('family','friends','couples','colleagues','faith','other','any') NOT NULL,
  depth ENUM('light','meaningful') NOT NULL DEFAULT 'light',
  text VARCHAR(300) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_starter_text (kind, text(200))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE saved_starters (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  contact_id INT UNSIGNED NULL,
  text VARCHAR(500) NOT NULL,
  is_useful TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_saved_starters_user (user_id),
  CONSTRAINT fk_saved_starters_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_saved_starters_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE games (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(60) NOT NULL,
  title VARCHAR(100) NOT NULL,
  category VARCHAR(20) NOT NULL COMMENT 'family | friends | couples | colleagues | faith',
  description VARCHAR(400) NOT NULL,
  instructions TEXT NULL,
  game_type ENUM('trivia','conversation','would_you_rather','guess','story','two_truths','challenge','gratitude','prayer') NOT NULL,
  is_scored TINYINT(1) NOT NULL DEFAULT 0,
  difficulty ENUM('easy','medium','hard','mixed') NOT NULL DEFAULT 'mixed',
  timer_seconds SMALLINT UNSIGNED NULL,
  supports_group TINYINT(1) NOT NULL DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order SMALLINT NOT NULL DEFAULT 100,
  UNIQUE KEY uq_games_slug (slug),
  KEY idx_games_category (category, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- owner_user_id NULL = built-in question. Non-null = a user's private custom deck card.
CREATE TABLE questions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  game_id INT UNSIGNED NOT NULL,
  owner_user_id INT UNSIGNED NULL,
  question_text VARCHAR(600) NOT NULL,
  answer_options JSON NULL,
  correct_answer VARCHAR(300) NULL,
  explanation VARCHAR(400) NULL,
  difficulty ENUM('easy','medium','hard') NOT NULL DEFAULT 'easy',
  question_category VARCHAR(30) NOT NULL DEFAULT 'light',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_questions_game (game_id, is_active, owner_user_id),
  UNIQUE KEY uq_question_text (game_id, owner_user_id, question_text(250)),
  CONSTRAINT fk_questions_game FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
  CONSTRAINT fk_questions_owner FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A finished local (same-device) game, kept for the user's game history.
CREATE TABLE game_plays (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  game_id INT UNSIGNED NOT NULL,
  contact_id INT UNSIGNED NULL,
  players JSON NULL,
  questions_played SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  summary VARCHAR(300) NULL,
  played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_game_plays_user (user_id, played_at),
  CONSTRAINT fk_game_plays_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_game_plays_game FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
  CONSTRAINT fk_game_plays_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Shared (link / QR) sessions. join_token is the unguessable secret in the link; session_code is a short typed code.
CREATE TABLE game_sessions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  host_user_id INT UNSIGNED NOT NULL,
  game_id INT UNSIGNED NOT NULL,
  session_code CHAR(6) NOT NULL,
  join_token CHAR(32) NOT NULL,
  status ENUM('lobby','active','finished') NOT NULL DEFAULT 'lobby',
  phase ENUM('question','reveal') NOT NULL DEFAULT 'question',
  question_order JSON NULL,
  question_index SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  settings JSON NULL,
  state_version INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  UNIQUE KEY uq_sessions_code (session_code),
  UNIQUE KEY uq_sessions_token (join_token),
  KEY idx_sessions_host (host_user_id, created_at),
  CONSTRAINT fk_sessions_host FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_sessions_game FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE game_participants (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NOT NULL,
  display_name VARCHAR(40) NOT NULL,
  user_id INT UNSIGNED NULL,
  is_host TINYINT(1) NOT NULL DEFAULT 0,
  guest_token_hash CHAR(64) NOT NULL,
  team VARCHAR(30) NULL,
  score INT NOT NULL DEFAULT 0,
  joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_participant_token (guest_token_hash),
  UNIQUE KEY uq_participant_name (session_id, display_name),
  CONSTRAINT fk_participants_session FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_participants_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE game_answers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id INT UNSIGNED NOT NULL,
  participant_id INT UNSIGNED NOT NULL,
  question_id INT UNSIGNED NOT NULL,
  answer VARCHAR(600) NOT NULL,
  share_with_group TINYINT(1) NOT NULL DEFAULT 1,
  is_correct TINYINT(1) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_answer_once (session_id, participant_id, question_id),
  CONSTRAINT fk_answers_session FOREIGN KEY (session_id) REFERENCES game_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_answers_participant FOREIGN KEY (participant_id) REFERENCES game_participants(id) ON DELETE CASCADE,
  CONSTRAINT fk_answers_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  title VARCHAR(150) NOT NULL,
  message VARCHAR(500) NOT NULL,
  notification_type ENUM('reconnect','date','reminder','followup','game','system') NOT NULL DEFAULT 'system',
  link VARCHAR(255) NULL,
  dedupe_key VARCHAR(120) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notifications_user (user_id, is_read, created_at),
  UNIQUE KEY uq_notification_dedupe (user_id, dedupe_key),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Prepared for future Google / Apple calendar sync. Nothing writes here until a provider is configured.
CREATE TABLE calendar_integrations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  provider ENUM('google','apple') NOT NULL,
  status ENUM('connected','revoked','error') NOT NULL DEFAULT 'connected',
  scopes VARCHAR(500) NULL,
  encrypted_refresh_token TEXT NULL,
  consented_at DATETIME NOT NULL,
  last_synced_at DATETIME NULL,
  UNIQUE KEY uq_calendar_user_provider (user_id, provider),
  CONSTRAINT fk_calendar_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE http_sessions (
  sid VARCHAR(128) NOT NULL PRIMARY KEY,
  user_id INT UNSIGNED NULL,
  data MEDIUMTEXT NOT NULL,
  expires_at DATETIME NOT NULL,
  KEY idx_http_sessions_expires (expires_at),
  KEY idx_http_sessions_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

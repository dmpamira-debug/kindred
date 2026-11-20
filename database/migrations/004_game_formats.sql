-- New game formats for the redesigned Games section (Never Have I Ever, Most Likely To, Hot Seat,
-- This or That, Complete the Sentence). Existing values are kept, so no data changes.
-- Games can now also use the 'general' category (games for everyone); the column is already VARCHAR.
ALTER TABLE games MODIFY game_type ENUM('trivia','conversation','would_you_rather','guess','story','two_truths','challenge','gratitude','prayer',
  'never_have_i_ever','most_likely','hot_seat','this_or_that','complete_sentence') NOT NULL;

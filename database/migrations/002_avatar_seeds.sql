-- 002_avatar_seeds.sql
-- Lets people choose an illustrated picture (instead of a photo) for themselves and the people in their circle.
-- NULL means "use the default illustration for this name".

ALTER TABLE contacts ADD COLUMN avatar_seed VARCHAR(24) NULL AFTER profile_picture;

ALTER TABLE users ADD COLUMN avatar_seed VARCHAR(24) NULL AFTER profile_picture;

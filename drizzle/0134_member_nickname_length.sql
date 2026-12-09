-- AFTER triggers distinguish a new row from the unchanged side of a profile UPSERT.
CREATE TRIGGER member_name_insert AFTER INSERT ON users
WHEN NEW.account_type='human' AND NEW.provider='email' AND length(NEW.name)>12
BEGIN SELECT RAISE(ABORT,'member_nickname_length'); END;
--> statement-breakpoint
CREATE TRIGGER member_name_update AFTER UPDATE OF name,provider,account_type ON users
WHEN NEW.account_type='human' AND NEW.provider='email' AND length(NEW.name)>12
 AND (NEW.name IS NOT OLD.name OR NEW.provider IS NOT OLD.provider OR NEW.account_type IS NOT OLD.account_type)
BEGIN SELECT RAISE(ABORT,'member_nickname_length'); END;
--> statement-breakpoint
-- Preserve first profiles copied from a legacy email name or a private OAuth identity.
CREATE TRIGGER member_profile_name_insert AFTER INSERT ON producers
WHEN length(NEW.name)>12 AND EXISTS (
 SELECT 1 FROM users WHERE id=NEW.user_id AND account_type='human'
 AND NOT (name=NEW.name AND (provider='email' OR NEW.nickname_confirmed=0))
)
BEGIN SELECT RAISE(ABORT,'member_nickname_length'); END;
--> statement-breakpoint
CREATE TRIGGER member_profile_name_update AFTER UPDATE OF name,user_id,nickname_confirmed ON producers
WHEN length(NEW.name)>12 AND EXISTS (
 SELECT 1 FROM users WHERE id=NEW.user_id AND account_type='human' AND (
  NEW.name IS NOT OLD.name OR NEW.user_id IS NOT OLD.user_id OR
  (OLD.nickname_confirmed=0 AND NEW.nickname_confirmed=1 AND provider!='email' AND name=OLD.name
   AND NOT EXISTS (SELECT 1 FROM tracks WHERE producer_id=OLD.id AND kind='original'))
 ))
BEGIN SELECT RAISE(ABORT,'member_nickname_length'); END;
--> statement-breakpoint
CREATE TRIGGER member_handle_insert AFTER INSERT ON account_handles
WHEN length(NEW.normalized)>12 AND EXISTS (SELECT 1 FROM users WHERE id=NEW.user_id AND account_type='human')
BEGIN SELECT RAISE(ABORT,'member_nickname_length'); END;
--> statement-breakpoint
CREATE TRIGGER member_handle_update AFTER UPDATE OF normalized,user_id ON account_handles
WHEN length(NEW.normalized)>12 AND (NEW.normalized IS NOT OLD.normalized OR NEW.user_id IS NOT OLD.user_id)
 AND EXISTS (SELECT 1 FROM users WHERE id=NEW.user_id AND account_type='human')
BEGIN SELECT RAISE(ABORT,'member_nickname_length'); END;

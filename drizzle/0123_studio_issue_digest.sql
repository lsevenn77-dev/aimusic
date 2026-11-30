CREATE INDEX `notification_studio_due` ON `notification_digests` (`cutoff`,`recipient`) WHERE "notification_digests"."day" GLOB 'studio/*' AND "notification_digests"."cutoff"<>0;
--> statement-breakpoint
-- Only new final failures enroll a song. The digest ledger already provides a
-- unique recipient/key, the durable deadline and the first occurrence time.
CREATE VIEW studio_processing_issues AS
SELECT t.id track_id,t.user_id recipient,t.title,'registration' issue,0 waiting
FROM tracks t WHERE t.kind='original' AND t.status='failed'
UNION ALL
SELECT t.id,t.user_id,t.title,'mr',0 FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id
WHERE t.kind='original' AND t.status IN ('published','hidden') AND t.karaoke_at>0 AND k.state='failed' AND k.mr_source='auto' AND (k.mr_ready=0 OR k.active_media='')
UNION ALL
SELECT t.id,t.user_id,t.title,'direct',0 FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id
WHERE t.kind='original' AND t.status IN ('published','hidden') AND t.karaoke_at>0 AND k.upload_failure<>''
UNION ALL
SELECT t.id,t.user_id,t.title,'playback',0 FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id
WHERE t.kind='original' AND t.status IN ('published','hidden') AND t.karaoke_at>0 AND k.playback_error<>''
UNION ALL
SELECT t.id,t.user_id,t.title,'lyrics',CASE WHEN l.attempts=1 AND t.karaoke_at>0 AND t.lyrics_mode='none'
AND t.lyrics='' AND k.state IN ('queued','processing') AND (k.mr_source='auto' OR k.vocals_ready=1) THEN 1 ELSE 0 END
FROM lyric_jobs l JOIN tracks t ON t.id=l.track_id LEFT JOIN karaoke_jobs k ON k.track_id=l.track_id
WHERE t.kind='original' AND t.status IN ('published','hidden') AND t.lyrics_mode<>'no_lyrics' AND l.state='failed' AND l.source_text<>'';
--> statement-breakpoint
DROP TRIGGER activity_track_status;
--> statement-breakpoint
CREATE TRIGGER activity_track_status AFTER UPDATE OF status ON tracks
WHEN NEW.status IN ('failed','rejected','removed') AND OLD.status!=NEW.status AND NOT(NEW.kind='original' AND NEW.status='failed') BEGIN
 INSERT OR IGNORE INTO activity_notifications(id,recipient,kind,target,target_kind,entity_id,source_title,detail,created)
 VALUES('work-status:'||NEW.id||':'||NEW.status,NEW.user_id,'work_status',NEW.id,'work',NEW.status,NEW.title,COALESCE(NEW.error,'공개 처리 결과를 작품 관리에서 확인해주세요.'),unixepoch());
END;
--> statement-breakpoint
CREATE TRIGGER studio_issue_track AFTER UPDATE OF status,karaoke_at,user_id ON tracks WHEN OLD.kind='original' AND (NEW.status='failed' OR OLD.status='failed' OR NEW.status IN ('deleted','rejected','removed') OR OLD.karaoke_at>0 AND NEW.karaoke_at=0 OR OLD.user_id<>NEW.user_id) BEGIN
 UPDATE notification_digests SET cutoff=-1 WHERE recipient IN (OLD.user_id,NEW.user_id)
 AND substr(day,1,length('studio/'||NEW.id||'/'))='studio/'||NEW.id||'/' AND cutoff>=0
 AND NOT EXISTS(SELECT 1 FROM studio_processing_issues v WHERE v.track_id=NEW.id AND v.recipient=notification_digests.recipient
 AND 'studio/'||v.track_id||'/'||v.issue=notification_digests.day);
 INSERT INTO notification_digests(recipient,day,cutoff,created)
 SELECT v.recipient,'studio/'||v.track_id||'/'||v.issue,unixepoch()+300,unixepoch() FROM studio_processing_issues v WHERE v.track_id=NEW.id
 ON CONFLICT(recipient,day) DO UPDATE SET cutoff=excluded.cutoff,created=excluded.created WHERE notification_digests.cutoff<0;
END;
--> statement-breakpoint
CREATE TRIGGER studio_issue_mr_created AFTER INSERT ON karaoke_jobs WHEN NEW.state='failed' OR NEW.playback_error<>'' OR NEW.upload_failure<>'' BEGIN
 UPDATE notification_digests SET cutoff=-1 WHERE recipient=(SELECT user_id FROM tracks WHERE id=NEW.track_id)
 AND substr(day,1,length('studio/'||NEW.track_id||'/'))='studio/'||NEW.track_id||'/' AND cutoff>=0
 AND NOT EXISTS(SELECT 1 FROM studio_processing_issues v WHERE v.track_id=NEW.track_id AND v.recipient=notification_digests.recipient
 AND 'studio/'||v.track_id||'/'||v.issue=notification_digests.day);
 INSERT INTO notification_digests(recipient,day,cutoff,created)
 SELECT v.recipient,'studio/'||v.track_id||'/'||v.issue,unixepoch()+300,unixepoch() FROM studio_processing_issues v WHERE v.track_id=NEW.track_id
 ON CONFLICT(recipient,day) DO UPDATE SET cutoff=excluded.cutoff,created=excluded.created WHERE notification_digests.cutoff<0;
END;
--> statement-breakpoint
CREATE TRIGGER studio_issue_mr_updated AFTER UPDATE OF state,id,mr_source,mr_ready,playback_error,upload_failure ON karaoke_jobs WHEN (NEW.state='failed' OR OLD.state='failed' OR OLD.playback_error<>NEW.playback_error OR OLD.upload_failure<>NEW.upload_failure) AND (NEW.state<>OLD.state OR NEW.id<>OLD.id OR NEW.mr_source<>OLD.mr_source OR OLD.playback_error<>NEW.playback_error OR OLD.upload_failure<>NEW.upload_failure OR OLD.mr_ready<>NEW.mr_ready) BEGIN
 UPDATE notification_digests SET cutoff=-1 WHERE recipient=(SELECT user_id FROM tracks WHERE id=NEW.track_id)
 AND substr(day,1,length('studio/'||NEW.track_id||'/'))='studio/'||NEW.track_id||'/' AND cutoff>=0
 AND NOT EXISTS(SELECT 1 FROM studio_processing_issues v WHERE v.track_id=NEW.track_id AND v.recipient=notification_digests.recipient
 AND 'studio/'||v.track_id||'/'||v.issue=notification_digests.day);
 INSERT INTO notification_digests(recipient,day,cutoff,created)
 SELECT v.recipient,'studio/'||v.track_id||'/'||v.issue,unixepoch()+300,unixepoch() FROM studio_processing_issues v WHERE v.track_id=NEW.track_id
 ON CONFLICT(recipient,day) DO UPDATE SET cutoff=excluded.cutoff,created=excluded.created WHERE notification_digests.cutoff<0;
END;
--> statement-breakpoint
CREATE TRIGGER studio_issue_lyrics_created AFTER INSERT ON lyric_jobs WHEN NEW.state='failed' BEGIN
 UPDATE notification_digests SET cutoff=-1 WHERE recipient=(SELECT user_id FROM tracks WHERE id=NEW.track_id)
 AND substr(day,1,length('studio/'||NEW.track_id||'/'))='studio/'||NEW.track_id||'/' AND cutoff>=0
 AND NOT EXISTS(SELECT 1 FROM studio_processing_issues v WHERE v.track_id=NEW.track_id AND v.recipient=notification_digests.recipient
 AND 'studio/'||v.track_id||'/'||v.issue=notification_digests.day);
 INSERT INTO notification_digests(recipient,day,cutoff,created)
 SELECT v.recipient,'studio/'||v.track_id||'/'||v.issue,unixepoch()+300,unixepoch() FROM studio_processing_issues v WHERE v.track_id=NEW.track_id
 ON CONFLICT(recipient,day) DO UPDATE SET cutoff=excluded.cutoff,created=excluded.created WHERE notification_digests.cutoff<0;
END;
--> statement-breakpoint
CREATE TRIGGER studio_issue_lyrics_updated AFTER UPDATE OF state,id ON lyric_jobs WHEN (NEW.state='failed' OR OLD.state='failed') AND (NEW.state<>OLD.state OR NEW.id<>OLD.id) BEGIN
 UPDATE notification_digests SET cutoff=-1 WHERE recipient=(SELECT user_id FROM tracks WHERE id=NEW.track_id)
 AND substr(day,1,length('studio/'||NEW.track_id||'/'))='studio/'||NEW.track_id||'/' AND cutoff>=0
 AND NOT EXISTS(SELECT 1 FROM studio_processing_issues v WHERE v.track_id=NEW.track_id AND v.recipient=notification_digests.recipient
 AND 'studio/'||v.track_id||'/'||v.issue=notification_digests.day);
 INSERT INTO notification_digests(recipient,day,cutoff,created)
 SELECT v.recipient,'studio/'||v.track_id||'/'||v.issue,unixepoch()+300,unixepoch() FROM studio_processing_issues v WHERE v.track_id=NEW.track_id
 ON CONFLICT(recipient,day) DO UPDATE SET cutoff=excluded.cutoff,created=excluded.created WHERE notification_digests.cutoff<0;
END;

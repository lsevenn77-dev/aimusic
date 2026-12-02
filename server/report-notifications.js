import {noticeText} from '../shared/support-cases.js';
import {query} from './db.js';

// Use the same report ID for the first decision and any legacy moderation path.
export function reportCompletionNotices(env, reports, at, ...args) {
 return query(env,`WITH completed(report_id,reporter_id) AS (${reports})
  INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,created)
  SELECT 'resolved:'||c.report_id,u.id,'report_resolved','report',c.report_id,?,?
  FROM completed c JOIN users u ON u.id=c.reporter_id WHERE u.provider!='deleted'
  ON CONFLICT(id) DO NOTHING`,...args,noticeText.report_resolved[0],at);
}

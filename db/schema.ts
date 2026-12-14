import { sqliteTable, sqliteView, text, integer, real, blob, primaryKey, index, uniqueIndex, check } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import {officialDubbingProducerId} from '../shared/dubbing-official.js';

export const promoPopupAccounts=sqliteTable('promo_popup_accounts',{
 userId:text('user_id').primaryKey().references(()=>users.id,{onDelete:'cascade'}),
 popupShownAt:integer('popup_shown_at'),popupDecision:text('popup_decision'),decidedAt:integer('decided_at')
},t=>[check('promo_popup_choice',sql`${t.popupDecision} IN ('agree','later')`)]);
export const promoPopupTracks=sqliteTable('promo_popup_tracks',{
 trackId:text('track_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),
 userId:text('user_id').notNull().references(()=>promoPopupAccounts.userId,{onDelete:'cascade'})
},t=>[index('promo_popup_owner').on(t.userId)]);
export const trackPromoEvents=sqliteTable('track_promo_events',{
 id:integer('id').primaryKey({autoIncrement:true}),trackId:text('track_id').notNull().references(()=>tracks.id,{onDelete:'cascade'}),
 userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),promoConsent:integer('promo_consent').notNull(),
 promoConsentAt:integer('promo_consent_at'),promoConsentRevokedAt:integer('promo_consent_revoked_at'),
 promoConsentSource:text('promo_consent_source').notNull(),promoConsentVersion:text('promo_consent_version').notNull(),changedAt:integer('changed_at').notNull()
},t=>[index('promo_track_event').on(t.trackId,t.id),check('promo_event_choice',sql`${t.promoConsent} IN (0,1)`),
 check('promo_event_source',sql`${t.promoConsentSource} IN ('existing_popup','upload_form','studio_edit')`)]);
export const supportReports = sqliteTable('support_reports', {
 id:text('id').primaryKey(), targetKind:text('target_kind').notNull(), targetId:text('target_id').notNull(),
 ownerId:text('owner_id').notNull(), reporterId:text('reporter_id').notNull(), reason:text('reason').notNull(),
 title:text('title').notNull(), body:text('body').notNull(), snapshot:text('snapshot').notNull(), image:blob('image'),
 requestHash:text('request_hash').notNull(), status:text('status').notNull().default('pending'), decision:text('decision').notNull().default(''),
 version:integer('version').notNull().default(1), created:integer('created').notNull(), resolved:integer('resolved').notNull().default(0)
}, t=>[uniqueIndex('support_reports_open_reason').on(t.targetKind,t.targetId,t.reporterId,t.reason).where(sql`${t.status}='pending'`),
 index('support_reports_target').on(t.targetKind,t.targetId,t.created),uniqueIndex('support_reports_lounge_reporter').on(t.targetKind,t.targetId,t.reporterId).where(sql`${t.targetKind} IN ('lounge_post','lounge_comment')`)]);
export const supportReportRequests=sqliteTable('support_report_requests',{
 id:text('id').primaryKey(),reportId:text('report_id').notNull(),requestHash:text('request_hash').notNull()
});
export const supportReportEvents=sqliteTable('support_report_events',{
 id:text('id').primaryKey(),reportId:text('report_id').notNull(),actorId:text('actor_id').notNull(),
 action:text('action').notNull(),note:text('note').notNull(),created:integer('created').notNull(),
 moderationId:text('moderation_id')
},t=>[index('support_report_history').on(t.reportId,t.created)]);
export const supportInquiries = sqliteTable('support_inquiries', {
 id:text('id').primaryKey(), userId:text('user_id').notNull(), category:text('category').notNull(),
 title:text('title').notNull(), source:text('source').notNull(), context:text('context_json').notNull(),
 status:text('status').notNull().default('open'), version:integer('version').notNull().default(1),
 created:integer('created').notNull(), updated:integer('updated').notNull(), answeredAt:integer('answered_at').notNull().default(0),
 readSequence:integer('read_sequence').notNull().default(0)
}, t => [index('support_inquiries_updated').on(t.updated,t.id),index('support_inquiries_member').on(t.userId,t.updated,t.id),
 index('support_inquiries_status').on(t.status,t.updated,t.id),index('support_inquiries_category').on(t.category,t.created)]);
export const supportInquiryMessages = sqliteTable('support_inquiry_messages', {
 id:text('id').primaryKey(), inquiryId:text('inquiry_id').notNull(), actorId:text('actor_id').notNull(),
 authorRole:text('author_role').notNull(), body:text('body').notNull(), image:blob('image'),
 requestHash:text('request_hash').notNull(), sequence:integer('sequence').notNull(), created:integer('created').notNull(),
 editedAt:integer('edited_at').notNull().default(0)
}, t => [uniqueIndex('support_messages_sequence').on(t.inquiryId,t.sequence)]);
export const supportInquiryImages=sqliteTable('support_inquiry_images',{
 messageId:text('message_id').notNull().references(()=>supportInquiryMessages.id,{onDelete:'cascade'}),
 position:integer('position').notNull(),data:blob('data').notNull()
},t=>[primaryKey({columns:[t.messageId,t.position]})]);
export const supportInquiryActions=sqliteTable('support_inquiry_actions',{
 id:text('id').primaryKey(),inquiryId:text('inquiry_id').notNull().references(()=>supportInquiries.id,{onDelete:'cascade'}),
 actorId:text('actor_id').notNull(),action:text('action').notNull(),body:text('body').notNull(),
 target:text('target'),requestHash:text('request_hash').notNull(),created:integer('created').notNull()
},t=>[index('support_inquiry_actions_thread').on(t.inquiryId,t.created)]);
export const loungePosts=sqliteTable('lounge_posts',{
 id:text('id').primaryKey(),userId:text('user_id').notNull(),category:text('category').notNull(),
 title:text('title').notNull(),body:text('body').notNull(),trackId:text('track_id'),requestHash:text('request_hash').notNull(),
 created:integer('created').notNull(),updated:integer('updated').notNull(),version:integer('version').notNull().default(1),
 lastEditId:text('last_edit_id'),lastEditHash:text('last_edit_hash'),
 pinned:integer('pinned').notNull().default(0),deleted:integer('deleted').notNull().default(0),hidden:integer('hidden').notNull().default(0),
 adminDeleted:integer('admin_deleted').notNull().default(0),reviewStatus:text('review_status').notNull().default('')
},t=>[index('lounge_posts_public').on(t.deleted,t.hidden,t.pinned,t.created,t.id),index('lounge_posts_category').on(t.category,t.deleted,t.hidden,t.created),
 index('lounge_posts_member').on(t.userId,t.created)]);
export const loungeComments=sqliteTable('lounge_comments',{
 id:text('id').primaryKey(),postId:text('post_id').notNull().references(()=>loungePosts.id),userId:text('user_id').notNull().references(()=>users.id),
 parentId:text('parent_id'),replyToId:text('reply_to_id'),body:text('body').notNull(),requestHash:text('request_hash').notNull(),
 created:integer('created').notNull(),edited:integer('edited').notNull().default(0),deleted:integer('deleted').notNull().default(0),
 hidden:integer('hidden').notNull().default(0),version:integer('version').notNull().default(1),
 adminDeleted:integer('admin_deleted').notNull().default(0),reviewStatus:text('review_status').notNull().default('')
},t=>[index('lounge_comments_thread').on(t.postId,t.parentId,t.created,t.id),index('lounge_comments_member').on(t.userId,t.deleted),
 index('lounge_comments_author_time').on(t.userId,t.created)]);
export const loungeImages=sqliteTable('lounge_images',{
 id:text('id').primaryKey(),postId:text('post_id').notNull().references(()=>loungePosts.id,{onDelete:'cascade'}),
 position:integer('position').notNull(),data:blob('data').notNull()
},t=>[index('lounge_images_post').on(t.postId,t.position)]);
export const loungeLikes=sqliteTable('lounge_likes',{
 postId:text('post_id').notNull().references(()=>loungePosts.id,{onDelete:'cascade'}),
 userId:text('user_id').notNull().references(()=>users.id),
 created:integer('created').notNull()
},t=>[primaryKey({columns:[t.postId,t.userId]}),index('lounge_likes_member').on(t.userId)]);
export const loungeViews=sqliteTable('lounge_views',{
 postId:text('post_id').notNull().references(()=>loungePosts.id,{onDelete:'cascade'}),
 // Only a daily aggregate is retained. Short-lived deduplication keys use rate_limits.
 day:integer('day').notNull(),count:integer('count').notNull().default(1)
},t=>[primaryKey({columns:[t.postId,t.day]})]);
export const loungeModeration=sqliteTable('lounge_moderation',{
 id:text('id').primaryKey(),targetKind:text('target_kind').notNull(),targetId:text('target_id').notNull(),
 actorId:text('actor_id').notNull(),action:text('action').notNull(),note:text('note').notNull(),
 requestHash:text('request_hash').notNull(),created:integer('created').notNull(),
 memberId:text('member_id'),actions:text('actions').notNull().default('[]'),reason:text('reason'),
 publicNote:text('public_note').notNull().default(''),contentKey:text('content_key'),
 beforeState:text('before_state'),afterState:text('after_state'),
 scope:text('scope'),endsAt:integer('ends_at'),releasesId:text('releases_id'),cancelsId:text('cancels_id'),
 notified:integer('notified').notNull().default(0),pushResult:text('push_result').notNull().default('')
},t=>[index('lounge_moderation_target').on(t.targetKind,t.targetId,t.created),
 index('lounge_moderation_member').on(t.memberId,t.created),
 index('lounge_moderation_scope').on(t.memberId,t.scope,t.endsAt),
 uniqueIndex('lounge_moderation_release').on(t.releasesId).where(sql`${t.releasesId} IS NOT NULL`),
 uniqueIndex('lounge_moderation_cancel').on(t.cancelsId).where(sql`${t.cancelsId} IS NOT NULL`)]);
// Local lyric semantics are independent of uploader metadata and audio classification.
export const lyricAnalysisJobs=sqliteTable('lyric_analysis_jobs',{
 trackId:text('track_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),state:text('state').notNull().default('queued'),version:text('version').notNull().default(''),lyricsHash:text('lyrics_hash').notNull().default(''),analyzedAt:integer('analyzed_at').notNull().default(0),updated:integer('updated').notNull().default(0),attempts:integer('attempts').notNull().default(0),leaseToken:text('lease_token').notNull().default(''),leaseUntil:integer('lease_until').notNull().default(0),error:text('error').notNull().default(''),resultJson:text('result_json').notNull().default(''),durationMs:real('duration_ms').notNull().default(0)
},t=>[index('lyric_jobs_pending').on(t.state,t.leaseUntil,t.updated)]);
export const lyricSearchTags=sqliteTable('lyric_search_tags',{
 trackId:text('track_id').notNull().references(()=>tracks.id,{onDelete:'cascade'}),tagId:text('tag_id').notNull(),confidence:real('confidence').notNull(),role:text('role').notNull(),source:text('source').notNull().default('auto'),evidenceJson:text('evidence_json').notNull().default('[]')
},t=>[primaryKey({columns:[t.trackId,t.tagId]}),index('lyric_tags_lookup').on(t.tagId,t.trackId),check('lyric_confidence_range',sql`${t.confidence}>=0 AND ${t.confidence}<=1`)]);
export const lyricSearchTerms=sqliteTable('lyric_search_terms',{
 trackId:text('track_id').notNull().references(()=>tracks.id,{onDelete:'cascade'}),term:text('term').notNull(),weight:integer('weight').notNull().default(1)
},t=>[primaryKey({columns:[t.trackId,t.term]}),index('lyric_terms_lookup').on(t.term,t.trackId)]);
export const lyricTagOverrides=sqliteTable('lyric_tag_overrides',{
 trackId:text('track_id').notNull().references(()=>tracks.id,{onDelete:'cascade'}),tagId:text('tag_id').notNull(),mode:text('mode').notNull(),operatorId:text('operator_id').notNull(),updated:integer('updated').notNull()
},t=>[primaryKey({columns:[t.trackId,t.tagId]}),check('lyric_override_mode',sql`${t.mode} IN ('include','exclude')`)]);
export const lyricAnalysisControl=sqliteTable('lyric_analysis_control',{
 id:text('id').primaryKey(),version:text('version').notNull(),cursor:text('cursor').notNull().default(''),scanDone:integer('scan_done').notNull().default(0),leaseToken:text('lease_token').notNull().default(''),leaseUntil:integer('lease_until').notNull().default(0),updated:integer('updated').notNull().default(0),lastBatchMs:integer('last_batch_ms').notNull().default(0),lastBatchCount:integer('last_batch_count').notNull().default(0)
});
export const visitorDays=sqliteTable('visitor_days',{
 day:integer('day').notNull(),platform:text('platform').notNull(),token:text('token').notNull(),source:text('source')
},t=>[primaryKey({columns:[t.day,t.platform,t.token]})]);
export const adminSessions=sqliteTable('admin_sessions',{tokenHash:text('token_hash').primaryKey(),credentialVersion:text('credential_version').notNull(),created:integer('created').notNull(),expires:integer('expires').notNull()},t=>[index('admin_sessions_expiry').on(t.expires)]);
export const playPurchases=sqliteTable('play_purchases',{tokenHash:text('token_hash').primaryKey(),purchaseToken:text('purchase_token').notNull(),userId:text('user_id').notNull().references(()=>users.id),productId:text('product_id').notNull(),kind:text('kind').notNull(),state:text('state').notNull(),expiry:integer('expiry').notNull().default(0),baselineUntil:integer('baseline_until').notNull().default(0),lastGranted:integer('last_granted').notNull().default(0),created:integer('created').notNull(),updated:integer('updated').notNull()},t=>[index('play_purchases_user').on(t.userId,t.kind)]);
export const pushDevices=sqliteTable('push_devices',{token:text('token').primaryKey(),userId:text('user_id').notNull().references(()=>users.id),sessionToken:text('session_token').notNull(),updated:integer('updated').notNull()},t=>[index('push_devices_user').on(t.userId)]);
export const pushPreferences=sqliteTable('push_preferences',{userId:text('user_id').primaryKey().references(()=>users.id),dm:integer('dm').notNull().default(1),comment:integer('comment').notNull().default(1),gift:integer('gift').notNull().default(1),fanComment:integer('fan_comment').notNull().default(1),participation:integer('participation').notNull().default(1),artistFollower:integer('artist_follower').notNull().default(1),artistRelease:integer('artist_release').notNull().default(1),crewImportant:integer('crew_important').notNull().default(1),workStatus:integer('work_status').notNull().default(1)},t=>[check('push_dm_boolean',sql`${t.dm} IN (0,1)`),check('push_comment_boolean',sql`${t.comment} IN (0,1)`),check('push_gift_boolean',sql`${t.gift} IN (0,1)`)]);
export const pushOutbox=sqliteTable('push_outbox',{deliveredDevices:text('delivered_devices').notNull().default('[]'),id:text('id').primaryKey(),recipient:text('recipient').notNull().references(()=>users.id),kind:text('kind').notNull(),target:text('target').notNull(),created:integer('created').notNull(),delivered:integer('delivered').notNull().default(0),leaseUntil:integer('lease_until').notNull().default(0),attempts:integer('attempts').notNull().default(0)},t=>[index('push_outbox_pending').on(t.delivered,t.leaseUntil,t.created)]);
export const activityNotifications=sqliteTable('activity_notifications',{
 targetKind:text('target_kind').notNull().default('song'),entityId:text('entity_id').notNull().default(''),artistId:text('artist_id').notNull().default(''),detail:text('detail').notNull().default(''),id:text('id').primaryKey(),recipient:text('recipient').notNull().references(()=>users.id),actorId:text('actor_id').references(()=>users.id),kind:text('kind').notNull(),target:text('target').notNull(),sourceTitle:text('source_title').notNull().default(''),giftName:text('gift_name').notNull().default(''),quantity:integer('quantity').notNull().default(1),currency:text('currency').notNull().default(''),amount:integer('amount').notNull().default(0),created:integer('created').notNull(),readAt:integer('read_at').notNull().default(0)
},t=>[index('activity_recipient_order').on(t.recipient,t.created,t.id),index('activity_recipient_unread').on(t.recipient,t.readAt)]);
// Crews have one active membership per person. Chat/DM retries are idempotent.
export const users=sqliteTable('users',{
 signupSource:text('signup_source'),accountType:text('account_type').notNull().default('human'),id:text('id').primaryKey(), email:text('email').notNull(), name:text('name').notNull(), password:text('password'), provider:text('provider').notNull().default('email'), subject:text('subject'), created:integer('created').notNull(), premiumUntil:integer('premium_until').notNull().default(0), applePremiumUntil:integer('apple_premium_until').notNull().default(0), playlistSelection:text('playlist_selection').notNull().default('[]')
},t=>[uniqueIndex('users_identity').on(t.provider,t.subject),uniqueIndex('users_email_provider').on(t.email,t.provider)]);
// Official welcome notices are separate from member-to-member conversations.
export const welcomeCampaigns=sqliteTable('welcome_campaigns',{
 id:text('id').primaryKey(),contentJson:text('content_json').notNull(),created:integer('created').notNull(),recipientMaxRowid:integer('recipient_max_rowid').notNull(),
 kind:text('kind').notNull().default('legacy'),title:text('title').notNull().default(''),authorId:text('author_id'),
 audience:text('audience'),requestHash:text('request_hash'),test:integer('test').notNull().default(0),
 version:integer('version').notNull().default(1),editJson:text('edit_json'),editedAt:integer('edited_at').notNull().default(0),
 withdrawnAt:integer('withdrawn_at').notNull().default(0)
},t=>[index('official_notices_history').on(t.created,t.id)]);
export const welcomeReceipts=sqliteTable('welcome_receipts',{
 campaignId:text('campaign_id').notNull().references(()=>welcomeCampaigns.id),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),created:integer('created').notNull(),readAt:integer('read_at').notNull().default(0),source:text('source').notNull(),
 withdrawnAt:integer('withdrawn_at').notNull().default(0)
},t=>[primaryKey({columns:[t.campaignId,t.userId]}),index('welcome_receipts_unread').on(t.userId,t.readAt),index('official_receipts_timeline').on(t.userId,t.created,t.campaignId),check('welcome_receipt_source',sql`${t.source} IN ('broadcast','automatic')`)]);
export const noticeDrafts=sqliteTable('notice_drafts',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),dataJson:text('data_json').notNull(),
 version:integer('version').notNull(),updated:integer('updated').notNull()
},t=>[index('notice_drafts_owner').on(t.ownerId,t.updated)]);
export const noticeRosters=sqliteTable('notice_rosters',{
 id:text('id').primaryKey(),name:text('name').notNull(),membersJson:text('members_json').notNull(),
 version:integer('version').notNull(),updated:integer('updated').notNull()
},t=>[index('notice_rosters_updated').on(t.updated)]);
export const noticeAssets=sqliteTable('notice_assets',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),objectKey:text('object_key').notNull(),
 contentType:text('content_type').notNull(),created:integer('created').notNull()
});
export const noticeTargetChecks=sqliteTable('notice_target_checks',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),audienceJson:text('audience_json').notNull(),
 expires:integer('expires').notNull()
},t=>[index('notice_target_checks_expiry').on(t.expires)]);
export const noticeTargetMembers=sqliteTable('notice_target_members',{
 checkId:text('check_id').notNull().references(()=>noticeTargetChecks.id,{onDelete:'cascade'}),userId:text('user_id').notNull()
},t=>[primaryKey({columns:[t.checkId,t.userId]})]);
export const noticeWelcomeSettings=sqliteTable('notice_welcome_settings',{
 id:text('id').primaryKey(),campaignId:text('campaign_id').notNull().references(()=>welcomeCampaigns.id),
 version:integer('version').notNull(),enabled:integer('enabled').notNull(),minUserRowid:integer('min_user_rowid').notNull(),updated:integer('updated').notNull()
});
export const noticeTestSettings=sqliteTable('notice_test_settings',{
 id:text('id').primaryKey(),publicId:text('public_id').notNull(),updatedBy:text('updated_by').notNull(),updated:integer('updated').notNull()
});
export const noticeTestRecipients=sqliteTable('notice_test_recipients',{
 publicId:text('public_id').primaryKey().references(()=>publicProfileIds.code,{onDelete:'cascade'}),
 selected:integer('selected').notNull().default(0),updatedBy:text('updated_by').notNull(),updated:integer('updated').notNull()
},t=>[check('notice_test_recipient_selected',sql`${t.selected} IN (0,1)`)]);
export const noticeDeliveryJobs=sqliteTable('notice_delivery_jobs',{
 campaignId:text('campaign_id').primaryKey().notNull().references(()=>welcomeCampaigns.id),
 checkId:text('check_id').notNull(),requested:integer('requested').notNull(),
 push:integer('push').notNull().default(0),created:integer('created').notNull(),
 finishedAt:integer('finished_at').notNull().default(0),revision:integer('revision').notNull().default(0)
},t=>[uniqueIndex('notice_delivery_check').on(t.checkId),index('notice_delivery_pending').on(t.finishedAt,t.created)]);
export const noticeDeliveryItems=sqliteTable('notice_delivery_items',{
 campaignId:text('campaign_id').notNull().references(()=>noticeDeliveryJobs.campaignId),
 userId:text('user_id').notNull(),state:text('state').notNull().default('pending'),
 reason:text('reason'),sentAt:integer('sent_at').notNull().default(0)
},t=>[primaryKey({columns:[t.campaignId,t.userId]}),index('notice_delivery_item_state').on(t.campaignId,t.state,t.userId),
 check('notice_delivery_item_state_valid',sql`${t.state} IN ('pending','sent','failed')`)]);
export const noticeSignupDeliveries=sqliteTable('notice_signup_deliveries',{
 userId:text('user_id').primaryKey().notNull().references(()=>users.id,{onDelete:'cascade'}),
 campaignId:text('campaign_id').notNull(),created:integer('created').notNull(),
 state:text('state').notNull(),reason:text('reason'),attempts:integer('attempts').notNull().default(0),
 updated:integer('updated').notNull()
},t=>[index('notice_signup_delivery_state').on(t.state,t.updated),index('notice_signup_delivery_campaign').on(t.campaignId,t.state),
 check('notice_signup_delivery_state_valid',sql`${t.state} IN ('pending','sent','failed','disabled','already_delivered')`)]);
export const sessions=sqliteTable('sessions',{token:text('token').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),expires:integer('expires').notNull()});
// Public identity is independent of authentication UUIDs. No FK: retired numbers
// remain reserved after account deletion. Allocation/immutability live in SQL triggers.
export const publicMemberIds=sqliteTable('public_member_ids',{
 number:integer('number').primaryKey({autoIncrement:true}),userId:text('user_id').notNull()
},t=>[uniqueIndex('public_member_ids_user').on(t.userId),check('public_member_ids_positive',sql`${t.number}>0`)]);
export const personalRelations=sqliteTable('personal_relations',{
 id:text('id').primaryKey(),firstUser:text('first_user').notNull().references(()=>users.id),secondUser:text('second_user').notNull().references(()=>users.id),requestedBy:text('requested_by').notNull().references(()=>users.id),state:text('state').notNull().default('pending'),firstPublic:integer('first_public').notNull().default(0),secondPublic:integer('second_public').notNull().default(0),created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[uniqueIndex('personal_relations_pair').on(t.firstUser,t.secondUser),check('personal_relations_order',sql`${t.firstUser}<${t.secondUser}`),check('personal_relations_requester',sql`${t.requestedBy} IN (${t.firstUser},${t.secondUser})`),check('personal_relations_state',sql`${t.state} IN ('pending','accepted','declined','ended')`)]);
export const relationXp=sqliteTable('relation_xp',{
 relationId:text('relation_id').notNull().references(()=>personalRelations.id),sourceKey:text('source_key').notNull(),kind:text('kind').notNull(),amount:integer('amount').notNull(),created:integer('created').notNull()
},t=>[primaryKey({columns:[t.relationId,t.sourceKey]}),check('relation_xp_positive',sql`${t.amount}>0`)]);
export const giftInventory=sqliteTable('gift_inventory',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id),giftType:text('gift_type').notNull(),giftName:text('gift_name').notNull(),currency:text('currency').notNull(),value:integer('value').notNull(),source:text('source').notNull(),requestId:text('request_id').notNull(),unit:integer('unit').notNull(),created:integer('created').notNull(),usedAt:integer('used_at').notNull().default(0),sendRequestId:text('send_request_id'),recipientId:text('recipient_id').references(()=>producers.id),
 expiresAt:integer('expires_at'),grantTerms:text('grant_terms'),dispatchItem:text('dispatch_item'),
 recalledAt:integer('recalled_at'),selectedForSend:text('selected_for_send')
},t=>[uniqueIndex('gift_inventory_request_unit').on(t.userId,t.requestId,t.unit),uniqueIndex('gift_inventory_send_request').on(t.userId,t.sendRequestId),index('gift_inventory_owner').on(t.userId,t.usedAt),index('gift_inventory_dispatch').on(t.dispatchItem),index('gift_inventory_product').on(t.giftType,t.usedAt),check('gift_inventory_currency',sql`${t.currency} IN ('gold','silver','reward')`),check('gift_inventory_value',sql`${t.value}>=0`)]);
export const giftDispatches=sqliteTable('gift_dispatches',{
 id:text('id').primaryKey(),adminId:text('admin_id').notNull(),checkId:text('check_id').notNull(),
 audience:text('audience').notNull(),targetCount:integer('target_count').notNull(),plan:text('plan').notNull(),
 origin:text('origin').notNull(),reason:text('reason').notNull(),message:text('message').notNull(),
 test:integer('test').notNull().default(0),expires:integer('expires').notNull(),confirmedAt:integer('confirmed_at')
},t=>[index('gift_dispatch_history').on(t.test,t.confirmedAt,t.id)]);
export const giftDispatchItems=sqliteTable('gift_dispatch_items',{
 id:text('id').primaryKey(),dispatchId:text('dispatch_id').notNull().references(()=>giftDispatches.id,{onDelete:'cascade'}),
 userId:text('user_id').notNull(),line:integer('line').notNull(),state:text('state').notNull(),issue:text('issue'),
 token:text('token'),grantedAt:integer('granted_at'),expiresAt:integer('expires_at'),
 noticeState:text('notice_state').notNull().default('pending')
},t=>[
 uniqueIndex('gift_dispatch_member_line').on(t.dispatchId,t.userId,t.line),
 index('gift_dispatch_pending').on(t.dispatchId,t.state,t.id),
 index('gift_dispatch_product_check').on(t.state,t.dispatchId,t.line),
 index('gift_dispatch_token').on(t.dispatchId,t.token),
 index('gift_dispatch_arrivals').on(t.dispatchId,t.line,t.noticeState,t.id)
]);
export const giftDispatchAdjustments=sqliteTable('gift_dispatch_adjustments',{
 id:text('id').primaryKey(),dispatchId:text('dispatch_id').notNull().references(()=>giftDispatches.id,{onDelete:'cascade'}),
 adminId:text('admin_id').notNull(),kind:text('kind').notNull(),scope:text('scope'),reason:text('reason').notNull(),
 deadline:integer('deadline'),expires:integer('expires').notNull(),confirmedAt:integer('confirmed_at')
},t=>[index('gift_dispatch_adjustments_dispatch').on(t.dispatchId,t.confirmedAt,t.id)]);
export const giftDispatchEffects=sqliteTable('gift_dispatch_effects',{
 adjustmentId:text('adjustment_id').notNull().references(()=>giftDispatchAdjustments.id,{onDelete:'cascade'}),
 inventoryId:text('inventory_id').notNull(),type:text('type').notNull(),beforeExpires:integer('before_expires')
},t=>[primaryKey({columns:[t.adjustmentId,t.type,t.inventoryId]})]);
// Catalog settings share the existing item IDs. Inventory, payment receipts and
// ledgers keep their original ownership and price snapshots.
export const productCatalog=sqliteTable('product_catalog',{
 productId:text('product_id').primaryKey(),definition:text('definition').notNull(),revision:integer('revision').notNull(),
 activeVersion:text('active_version'),lastRequest:text('last_request').notNull(),updated:integer('updated').notNull()
});
export const productAssetVersions=sqliteTable('product_asset_versions',{
 productId:text('product_id').notNull(),id:text('id').notNull(),label:text('label').notNull(),mode:text('mode').notNull(),
 renderer:text('renderer').notNull(),files:text('files').notNull(),originals:text('originals').notNull(),
 hash:text('hash').notNull(),created:integer('created').notNull(),publishedAt:integer('published_at'),
 packageMetadata:text('package_metadata'),uploadSha256:text('upload_sha256'),registeredBy:text('registered_by')
},t=>[primaryKey({columns:[t.productId,t.id]}),uniqueIndex('product_asset_version_label').on(t.productId,t.label),
 uniqueIndex('product_asset_upload_hash').on(t.productId,t.uploadSha256).where(sql`upload_sha256 IS NOT NULL`)]);
export const productAssetReviews=sqliteTable('product_asset_reviews',{
 productId:text('product_id').notNull(),versionId:text('version_id').notNull(),platform:text('platform').notNull(),
 surface:text('surface').notNull(),build:text('build').notNull(),report:text('report').notNull(),passed:integer('passed').notNull(),
 created:integer('created').notNull()
},t=>[primaryKey({columns:[t.productId,t.versionId,t.platform,t.surface]})]);
export const productDeletions=sqliteTable('product_deletions',{
 productId:text('product_id').primaryKey(),name:text('name').notNull(),type:text('type').notNull(),snapshot:text('snapshot').notNull(),
 state:text('state').notNull(),requestedBy:text('requested_by').notNull(),requestedAt:integer('requested_at').notNull(),
 requestId:text('request_id').notNull(),checkedAt:integer('checked_at').notNull().default(0),
 purgeRequest:text('purge_request'),purgeActor:text('purge_actor'),lease:text('lease'),leaseUntil:integer('lease_until').notNull().default(0),
 plan:text('plan'),progress:integer('progress').notNull().default(0),lastError:text('last_error'),completedAt:integer('completed_at')
},t=>[index('product_deletion_check').on(t.state,t.checkedAt,t.productId),index('product_deletion_work').on(t.state,t.leaseUntil,t.requestedAt),
 check('product_deletion_state',sql`${t.state} IN ('pending','ready','purging','failed','deleted')`)]);
export const productHistoryAssets=sqliteTable('product_history_assets',{
 productId:text('product_id').notNull(),versionId:text('version_id').notNull(),file:text('file').notNull(),objectKey:text('object_key').notNull(),publishedAt:integer('published_at').notNull()
},t=>[primaryKey({columns:[t.productId,t.versionId]}),index('product_history_asset_object').on(t.objectKey)]);
export const productAssetUploads=sqliteTable('product_asset_uploads',{
 uploadId:text('upload_id').primaryKey(),productId:text('product_id').notNull(),expiresAt:integer('expires_at').notNull()
},t=>[index('product_asset_upload_by_product').on(t.productId,t.expiresAt)]);
export const giftInventoryLots=sqliteTable('gift_inventory_lots',{
 inventoryId:text('inventory_id').notNull().references(()=>giftInventory.id),purchaseId:text('purchase_id').notNull().references(()=>goldPurchases.id),gold:integer('gold').notNull(),netMw:integer('net_mw').notNull()
},t=>[primaryKey({columns:[t.inventoryId,t.purchaseId]}),check('gift_inventory_lot_positive',sql`${t.gold}>0 AND ${t.netMw}>=0`)]);
// The receipt stays tied to its original source even if the room or work is deleted.
export const giftSources=sqliteTable('gift_sources',{
 currency:text('currency').notNull(),giftId:text('gift_id').notNull(),
 sourceType:text('source_type').notNull(),sourceId:text('source_id').notNull(),
 sourceTitle:text('source_title').notNull(),workKind:text('work_kind')
},t=>[primaryKey({columns:[t.currency,t.giftId]})]);
// Migration 0134 enforces new member nickname lengths with triggers so existing names survive unrelated edits.
export const accountHandles=sqliteTable('account_handles',{userId:text('user_id').primaryKey().references(()=>users.id,{onDelete:'cascade'}),normalized:text('normalized').notNull()},t=>[uniqueIndex('account_handles_normalized').on(t.normalized)]);
export const oauth=sqliteTable('oauth_states',{state:text('state').primaryKey(),provider:text('provider').notNull(),verifier:text('verifier').notNull(),nonce:text('nonce').notNull(),expires:integer('expires').notNull()});
export const producers=sqliteTable('producers',{id:text('id').primaryKey(),nicknameConfirmed:integer('nickname_confirmed').notNull().default(0),userId:text('user_id').notNull().references(()=>users.id),name:text('name').notNull(),bio:text('bio').notNull().default(''),imageVersion:text('image_version').notNull().default(''),imageType:text('image_type').notNull().default(''),bannerVersion:text('banner_version').notNull().default(''),bannerType:text('banner_type').notNull().default(''),created:integer('created').notNull()},t=>[uniqueIndex('producers_owner').on(t.userId)]);
export const artists=sqliteTable('artists',{id:text('id').primaryKey(),producerId:text('producer_id').notNull().references(()=>producers.id),name:text('name').notNull(),bio:text('bio').notNull().default(''),imageVersion:text('image_version').notNull().default(''),imageType:text('image_type').notNull().default(''),genre:text('genre').notNull().default(''),created:integer('created').notNull()},t=>[index('artists_producer').on(t.producerId)]);
export const artistPhotos=sqliteTable('artist_photos',{id:text('id').primaryKey(),artistId:text('artist_id').notNull().references(()=>artists.id,{onDelete:'cascade'}),imageVersion:text('image_version').notNull(),imageType:text('image_type').notNull(),created:integer('created').notNull()},t=>[index('artist_photos_artist_created').on(t.artistId,t.created)]);
export const artistPhotoLikes=sqliteTable('artist_photo_likes',{photoId:text('photo_id').notNull().references(()=>artistPhotos.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),created:integer('created').notNull()},t=>[primaryKey({columns:[t.photoId,t.userId]}),index('artist_photo_likes_user').on(t.userId)]);
// One shared selection per original. A cleared row retains its revision so stale
// clients cannot overwrite a later selection (including a clear/reselect cycle).
export const songCoverPicks=sqliteTable('song_cover_picks',{
 originalId:text('original_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),
 coverId:text('cover_id').references(()=>tracks.id,{onDelete:'set null'}),
 revision:integer('revision').notNull().default(1),
 updatedBy:text('updated_by').references(()=>users.id,{onDelete:'set null'}),
 updated:integer('updated').notNull()
},t=>[index('song_cover_picks_cover').on(t.coverId),check('song_cover_picks_revision',sql`${t.revision}>0`)]);
export const tracks=sqliteTable('tracks',{
 releaseDate:text('release_date').notNull().default(''),
 listeningTemplate:text('listening_template'),
 allowCommercialUse:integer('allow_commercial_use').notNull().default(0),
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id),artistId:text('artist_id').notNull().references(()=>artists.id),producerId:text('producer_id').notNull().references(()=>producers.id),title:text('title').notNull(),genre:text('genre').notNull(),genresJson:text('genres_json').notNull().default('[]'),moodsJson:text('moods_json').notNull().default('[]'),classificationSource:text('classification_source').notNull().default('legacy'),classificationUpdated:integer('classification_updated').notNull().default(0),classificationRevision:integer('classification_revision').notNull().default(0),tags:text('tags').notNull().default(''),description:text('description').notNull().default(''),lyrics:text('lyrics').notNull().default(''),lyricsInput:text('lyrics_input').notNull().default(''),lyricsMode:text('lyrics_mode').notNull().default('none'),aiTool:text('ai_tool').notNull(),isAi:integer('is_ai').notNull().default(1),participation:text('participation').notNull().default(''),rightsAccepted:integer('rights_accepted').notNull(),status:text('status').notNull().default('uploading'),originalKey:text('original_key').notNull().default(''),originalExt:text('original_ext').notNull(),originalBytes:integer('original_bytes').notNull(),duration:real('duration').notNull().default(0),hasCover:integer('has_cover').notNull().default(0),coverVersion:text('cover_version').notNull().default(''),coverType:text('cover_type').notNull().default(''),error:text('error'),created:integer('created').notNull(),leaseUntil:integer('lease_until').notNull().default(0),leaseToken:text('lease_token'),attempts:integer('attempts').notNull().default(0),karaokeTerms:text('karaoke_terms').notNull().default(''),karaokeAt:integer('karaoke_at').notNull().default(0),kind:text('kind').notNull().default('original'),originalId:text('original_id'),performanceMode:text('performance_mode').notNull().default('solo'),coverMode:text('cover_mode').notNull().default('solo'),duetParentId:text('duet_parent_id').references(()=>tracks.id),duetPart:text('duet_part').notNull().default(''),duetOpen:integer('duet_open').notNull().default(0),duetGuide:text('duet_guide').notNull().default(''),recordingEdit:text('recording_edit').notNull().default(''),uploadedAt:integer('uploaded_at').notNull().default(0),firstPublishedAt:integer('first_published_at').notNull().default(0)
},t=>[index('tracks_status_created').on(t.status,t.created),index('tracks_original').on(t.originalId,t.status),index('tracks_user').on(t.userId),index('tracks_duet_parent').on(t.duetParentId,t.status),index('tracks_duet_open').on(t.coverMode,t.duetOpen,t.status,t.created),index('tracks_upload_quota').on(t.userId,t.kind,t.uploadedAt),index('tracks_artist').on(t.artistId),index('tracks_producer').on(t.producerId),index('tracks_commercial_public').on(t.created,t.id).where(sql`${t.status}='published' AND ${t.kind}='original' AND ${t.allowCommercialUse}=1`)]);
export const likes=sqliteTable('likes',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),trackId:text('track_id').references(()=>tracks.id,{onDelete:'cascade'}),dubbingId:text('dubbing_id').references(()=>dubbingProjects.id,{onDelete:'cascade'}),created:integer('created').notNull()},t=>[uniqueIndex('likes_user_track').on(t.userId,t.trackId),uniqueIndex('likes_user_dubbing').on(t.userId,t.dubbingId),index('likes_track').on(t.trackId),index('likes_track_created').on(t.trackId,t.created),check('likes_one_target',sql`(${t.trackId} IS NOT NULL) != (${t.dubbingId} IS NOT NULL)`)]);
export const follows=sqliteTable('follows',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),kind:text('kind').notNull(),targetId:text('target_id').notNull(),created:integer('created').notNull()},t=>[primaryKey({columns:[t.userId,t.kind,t.targetId]}),index('follows_target').on(t.kind,t.targetId)]);
export const comments=sqliteTable('comments',{id:text('id').primaryKey(),trackId:text('track_id').references(()=>tracks.id,{onDelete:'cascade'}),dubbingId:text('dubbing_id').references(()=>dubbingProjects.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),parentId:text('parent_id'),body:text('body').notNull(),timestamp:real('timestamp'),created:integer('created').notNull(),edited:integer('edited'),deletedAt:integer('deleted_at').notNull().default(0),deletedBy:text('deleted_by')},t=>[index('comments_track').on(t.trackId,t.created),index('comments_dubbing').on(t.dubbingId,t.created),check('comments_one_target',sql`(${t.trackId} IS NOT NULL) != (${t.dubbingId} IS NOT NULL)`)]);
export const commentLikes=sqliteTable('comment_likes',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),commentId:text('comment_id').notNull().references(()=>comments.id,{onDelete:'cascade'})},t=>[primaryKey({columns:[t.userId,t.commentId]})]);
export const playlists=sqliteTable('playlists',{nameKey:text('name_key'),updated:integer('updated').notNull().default(0),revision:integer('revision').notNull().default(1),sourceId:text('source_id'),imageVersion:text('image_version').notNull().default(''),imageType:text('image_type').notNull().default(''),id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),name:text('name').notNull(),description:text('description').notNull().default(''),isPublic:integer('is_public').notNull().default(0),created:integer('created').notNull()},t=>[index('playlists_owner').on(t.userId),index('playlists_name_key').on(t.nameKey),index('playlists_owner_updated').on(t.userId,t.updated,t.id),index('playlists_public_updated').on(t.isPublic,t.updated,t.id)]);
// The preceding Worker can still write to this table while Sites rolls out the new Worker.
export const playlistTitleClaims=sqliteTable('playlist_title_claims',{key:text('key').notNull()});
// Legacy duplicates are preserved in playlists; the unique reservation serializes new titles.
export const libraryRequests=sqliteTable('library_requests',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),requestId:text('request_id').notNull(),fingerprint:text('fingerprint').notNull(),resultId:text('result_id').notNull(),created:integer('created').notNull()},t=>[primaryKey({columns:[t.userId,t.requestId]})]);
export const libraryWriteGuards=sqliteTable('library_write_guards',{id:text('id').primaryKey(),allowed:integer('allowed').notNull()},t=>[check('library_guard_allowed',sql`${t.allowed}=1`)]);
export const playlistRecents=sqliteTable('playlist_recents',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),playlistId:text('playlist_id').notNull().references(()=>playlists.id,{onDelete:'cascade'}),played:integer('played').notNull()},t=>[primaryKey({columns:[t.userId,t.playlistId]}),index('playlist_recents_user').on(t.userId,t.played)]);
export const myBoxes=sqliteTable('my_boxes',{id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),name:text('name').notNull(),created:integer('created').notNull(),updated:integer('updated').notNull(),revision:integer('revision').notNull().default(1),sourcePlaylistId:text('source_playlist_id')},t=>[index('my_boxes_owner_updated').on(t.userId,t.updated,t.id),uniqueIndex('my_boxes_migration_source').on(t.sourcePlaylistId)]);
export const myBoxItems=sqliteTable('my_box_items',{boxId:text('box_id').notNull().references(()=>myBoxes.id,{onDelete:'cascade'}),kind:text('kind').notNull(),contentId:text('content_id').notNull(),position:integer('position').notNull(),created:integer('created').notNull()},t=>[primaryKey({columns:[t.boxId,t.kind,t.contentId]}),check('my_box_content_kind',sql`${t.kind} IN ('original','cover','dubbing')`),index('my_box_items_order').on(t.boxId,t.position,t.kind,t.contentId)]);
export const playlistTracks=sqliteTable('playlist_tracks',{playlistId:text('playlist_id').notNull().references(()=>playlists.id,{onDelete:'cascade'}),trackId:text('track_id').notNull().references(()=>tracks.id,{onDelete:'cascade'}),created:integer('created').notNull(),position:integer('position').notNull().default(0)},t=>[primaryKey({columns:[t.playlistId,t.trackId]})]);
export const playlistExtraItems=sqliteTable('playlist_extra_items',{
 playlistId:text('playlist_id').notNull().references(()=>playlists.id,{onDelete:'cascade'}),
 kind:text('kind').notNull(),contentId:text('content_id').notNull(),position:integer('position').notNull(),created:integer('created').notNull()
},t=>[primaryKey({columns:[t.playlistId,t.kind,t.contentId]}),check('playlist_extra_kind',sql`${t.kind} IN ('original','cover','dubbing')`)]);
export const playlistItems=sqliteView('playlist_items',{
 playlistId:text('playlist_id'),kind:text('kind'),contentId:text('content_id'),position:integer('position'),created:integer('created')
}).as(sql`SELECT pt.playlist_id,t.kind,pt.track_id AS content_id,pt.position,pt.created
 FROM playlist_tracks pt JOIN tracks t ON t.id=pt.track_id
 UNION ALL SELECT playlist_id,kind,content_id,position,created FROM playlist_extra_items`);
export const libraryUnificationState=sqliteTable('library_unification_state',{key:text('key').primaryKey(),value:text('value').notNull()});
export const playlistSaves=sqliteTable('playlist_saves',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),playlistId:text('playlist_id').notNull().references(()=>playlists.id,{onDelete:'cascade'}),created:integer('created').notNull()},t=>[primaryKey({columns:[t.userId,t.playlistId]}),index('playlist_saves_playlist').on(t.playlistId)]);
export const playlistPreferences=sqliteTable('playlist_preferences',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),playlistId:text('playlist_id').notNull().references(()=>playlists.id,{onDelete:'cascade'}),pinned:integer('pinned').notNull().default(0),position:integer('position').notNull().default(0)},t=>[primaryKey({columns:[t.userId,t.playlistId]})]);
export const listens=sqliteTable('listens',{id:text('id').primaryKey(),trackId:text('track_id').notNull().references(()=>tracks.id,{onDelete:'cascade'}),listener:text('listener').notNull(),userId:text('user_id').references(()=>users.id,{onDelete:'cascade'}),started:integer('started').notNull(),seconds:real('seconds').notNull().default(0),day:text('day').notNull(),qualified:integer('qualified').notNull().default(0)},t=>[index('listens_track_day').on(t.trackId,t.day),index('listens_track_qualified_started').on(t.trackId,t.qualified,t.started),index('listens_user_time').on(t.userId,t.started)]);
export const limits=sqliteTable('rate_limits',{key:text('key').primaryKey(),count:integer('count').notNull(),expires:integer('expires').notNull()});
export const billingTerms=sqliteTable('billing_terms',{version:text('version').primaryKey(),body:text('body').notNull(),created:integer('created').notNull()});
export const subscriptions=sqliteTable('billing_subscriptions',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id),state:text('state').notNull(),bidCipher:text('bid_cipher'),cardName:text('card_name').notNull().default(''),cancelRequested:integer('cancel_requested').notNull().default(0),periodStart:integer('period_start').notNull().default(0),periodEnd:integer('period_end').notNull().default(0),cycle:integer('cycle').notNull().default(0),anchorDay:integer('anchor_day').notNull(),lastPaymentId:text('last_payment_id'),consentVersion:text('consent_version').notNull(),consentAt:integer('consent_at').notNull(),price:integer('price').notNull(),baselineUntil:integer('baseline_until').notNull().default(0),leaseToken:text('lease_token'),leaseUntil:integer('lease_until').notNull().default(0),created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[uniqueIndex('billing_subscription_user').on(t.userId),index('billing_subscription_due').on(t.state,t.cancelRequested,t.periodEnd)]);
export const billingPayments=sqliteTable('billing_payments',{
 id:text('id').primaryKey(),subscriptionId:text('subscription_id').notNull().references(()=>subscriptions.id),cycle:integer('cycle').notNull(),amount:integer('amount').notNull(),status:text('status').notNull(),tid:text('tid'),periodStart:integer('period_start').notNull(),periodEnd:integer('period_end').notNull(),entitlementEnd:integer('entitlement_end').notNull().default(0),refunded:integer('refunded').notNull().default(0),created:integer('created').notNull(),updated:integer('updated').notNull(),lastChecked:integer('last_checked').notNull().default(0),submittedAt:integer('submitted_at').notNull().default(0)
},t=>[uniqueIndex('billing_payment_cycle').on(t.subscriptionId,t.cycle),uniqueIndex('billing_payment_tid').on(t.tid),index('billing_payment_status').on(t.status,t.lastChecked)]);
export const billingWorker=sqliteTable('billing_worker',{id:text('id').primaryKey(),lastSeen:integer('last_seen').notNull()});
export const lyricJobs=sqliteTable('lyric_jobs',{
 trackId:text('track_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),id:text('id').notNull(),sourceText:text('source_text').notNull(),language:text('language').notNull(),state:text('state').notNull().default('queued'),resultLrc:text('result_lrc').notNull().default(''),needsAttention:integer('needs_attention').notNull().default(0),attempts:integer('attempts').notNull().default(0),leaseUntil:integer('lease_until').notNull().default(0),leaseToken:text('lease_token'),error:text('error'),created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[uniqueIndex('lyric_jobs_id').on(t.id),index('lyric_jobs_queue').on(t.state,t.leaseUntil,t.created)]);
// One karaoke build per track: MR (separated or creator-supplied) plus word timings aligned on the separated vocals.
export const karaokeJobs=sqliteTable('karaoke_jobs',{
 activeMedia:text('active_media').notNull().default(''),pendingMedia:text('pending_media').notNull().default(''),
 buildVersion:text('build_version').notNull().default(''),sourceStamp:text('source_stamp').notNull().default(''),
 playbackError:text('playback_error').notNull().default(''),uploadFailure:text('upload_failure').notNull().default(''),
 trackId:text('track_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),id:text('id').notNull(),state:text('state').notNull().default('queued'),mrSource:text('mr_source').notNull().default('auto'),mrExt:text('mr_ext').notNull().default(''),mrBytes:integer('mr_bytes').notNull().default(0),mrReady:integer('mr_ready').notNull().default(0),vocalsReady:integer('vocals_ready').notNull().default(0),lyricsText:text('lyrics_text').notNull().default(''),language:text('language').notNull().default('ko'),words:text('words').notNull().default(''),wordsState:text('words_state').notNull().default('none'),attempts:integer('attempts').notNull().default(0),leaseUntil:integer('lease_until').notNull().default(0),leaseToken:text('lease_token'),error:text('error'),created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[uniqueIndex('karaoke_jobs_id').on(t.id),index('karaoke_jobs_queue').on(t.state,t.leaseUntil,t.created)]);
export const karaokeFileCleanup=sqliteTable('karaoke_file_cleanup',{
 objectKey:text('object_key').primaryKey().notNull(),trackId:text('track_id').notNull(),expireAt:integer('expire_at').notNull(),retired:integer('retired').notNull().default(0)
},t=>[index('karaoke_file_cleanup_due').on(t.expireAt)]);
// Gold is bought in lots; gifts spend the oldest paid lots first. The check keeps a lot from being overspent
// or spent once refunded, so a concurrent gift or refund rolls its whole batch back instead of corrupting balances.
export const goldPurchases=sqliteTable('gold_purchases',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id),channel:text('channel').notNull(),gold:integer('gold').notNull(),used:integer('used').notNull().default(0),priceKrw:integer('price_krw').notNull(),feeKrw:integer('fee_krw').notNull().default(0),taxKrw:integer('tax_krw').notNull().default(0),status:text('status').notNull().default('pending'),providerRef:text('provider_ref'),created:integer('created').notNull(),paidAt:integer('paid_at').notNull().default(0)
},t=>[index('gold_purchases_user').on(t.userId,t.status,t.paidAt),uniqueIndex('gold_purchases_ref').on(t.channel,t.providerRef),check('gold_purchases_usage',sql`${t.used} >= 0 AND ${t.used} <= ${t.gold} AND (${t.status} = 'paid' OR ${t.used} = 0)`)]);
export const premiumGoldPasses=sqliteTable('premium_gold_passes',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id),
 requestId:text('request_id').notNull(),gold:integer('gold').notNull(),
 startsAt:integer('starts_at').notNull(),endsAt:integer('ends_at').notNull(),
 created:integer('created').notNull()
},t=>[uniqueIndex('premium_gold_pass_request').on(t.userId,t.requestId),index('premium_gold_pass_user_period').on(t.userId,t.endsAt),check('premium_gold_pass_period',sql`${t.gold}>0 AND ${t.endsAt}>${t.startsAt} AND ${t.startsAt}>=${t.created}`)]);
export const premiumGoldPassLots=sqliteTable('premium_gold_pass_lots',{
 passId:text('pass_id').notNull().references(()=>premiumGoldPasses.id),purchaseId:text('purchase_id').notNull().references(()=>goldPurchases.id),
 gold:integer('gold').notNull(),netMw:integer('net_mw').notNull()
},t=>[primaryKey({columns:[t.passId,t.purchaseId]}),check('premium_gold_pass_lot_value',sql`${t.gold}>0 AND ${t.netMw}>=0`)]);
// Shares are frozen per gift in milli-won: the cover singer, the original's creator and the platform.
export const gifts=sqliteTable('gifts',{
 quantity:integer('quantity').notNull().default(1),
 giftType:text('gift_type'),giftName:text('gift_name'),requestId:text('request_id'),
 id:text('id').primaryKey(),senderId:text('sender_id').notNull().references(()=>users.id),trackId:text('track_id').references(()=>tracks.id),gold:integer('gold').notNull(),netMw:integer('net_mw').notNull(),singerProfileId:text('singer_profile_id'),creatorProfileId:text('creator_profile_id').notNull(),singerMw:integer('singer_mw').notNull().default(0),creatorMw:integer('creator_mw').notNull(),platformMw:integer('platform_mw').notNull(),month:text('month').notNull(),created:integer('created').notNull()
},t=>[index('gifts_track').on(t.trackId,t.created),index('gifts_sender').on(t.senderId,t.created),index('gifts_singer').on(t.singerProfileId,t.month),index('gifts_creator').on(t.creatorProfileId,t.month),index('gifts_product').on(t.giftType),uniqueIndex('gifts_request').on(t.senderId,t.requestId)]);
// Free cheers are earned, never sold or converted into gold or payout earnings.
export const freeGiftWallets=sqliteTable('free_gift_wallets',{
 userId:text('user_id').primaryKey().references(()=>users.id),balance:integer('balance').notNull().default(0)
},t=>[check('free_gift_balance',sql`${t.balance} >= 0`)]);
export const freeGiftClaims=sqliteTable('free_gift_claims',{
 userId:text('user_id').notNull().references(()=>users.id),day:text('day').notNull(),kind:text('kind').notNull(),amount:integer('amount').notNull(),created:integer('created').notNull()
},t=>[primaryKey({columns:[t.userId,t.day,t.kind]})]);
export const freeGifts=sqliteTable('free_gifts',{
 silver:integer('silver').notNull().default(1),giftType:text('gift_type').notNull().default('star'),giftName:text('gift_name').notNull().default('은화'),quantity:integer('quantity').notNull().default(1),
 recipientProfileId:text('recipient_profile_id').references(()=>producers.id),id:text('id').primaryKey(),senderId:text('sender_id').notNull().references(()=>users.id),trackId:text('track_id').references(()=>tracks.id),requestId:text('request_id').notNull(),created:integer('created').notNull()
},t=>[uniqueIndex('free_gifts_request').on(t.senderId,t.requestId),index('free_gifts_track').on(t.trackId,t.created),index('free_gifts_product').on(t.giftType)]);
export const giftLots=sqliteTable('gift_lots',{
 giftId:text('gift_id').notNull().references(()=>gifts.id),purchaseId:text('purchase_id').notNull().references(()=>goldPurchases.id),gold:integer('gold').notNull(),netMw:integer('net_mw').notNull()
},t=>[primaryKey({columns:[t.giftId,t.purchaseId]})]);
// Creator payout details. Account and resident numbers are stored only as AES-GCM ciphertext bound to the user.
export const payoutAccounts=sqliteTable('payout_accounts',{
 userId:text('user_id').primaryKey().references(()=>users.id),holder:text('holder').notNull(),bank:text('bank').notNull(),accountLast4:text('account_last4').notNull(),accountCipher:text('account_cipher').notNull(),residentHint:text('resident_hint').notNull(),residentCipher:text('resident_cipher').notNull(),consentAt:integer('consent_at').notNull(),updated:integer('updated').notNull()
});
export const payoutPeriods=sqliteTable('payout_periods',{period:text('period').primaryKey(),closedAt:integer('closed_at').notNull(),closedBy:text('closed_by').notNull()});
// One statement per profile per closed month; it covers every unpaid month since that profile's previous statement.
export const payoutStatements=sqliteTable('payout_statements',{
 id:text('id').primaryKey(),profileId:text('profile_id').notNull().references(()=>producers.id),userId:text('user_id').notNull().references(()=>users.id),period:text('period').notNull(),fromMonth:text('from_month').notNull(),grossKrw:integer('gross_krw').notNull(),incomeTaxKrw:integer('income_tax_krw').notNull().default(0),localTaxKrw:integer('local_tax_krw').notNull().default(0),netKrw:integer('net_krw').notNull(),status:text('status').notNull(),dueOn:text('due_on').notNull(),paidAt:integer('paid_at').notNull().default(0),paidRef:text('paid_ref'),paidBy:text('paid_by'),accountSnapshot:text('account_snapshot'),created:integer('created').notNull()
},t=>[uniqueIndex('payout_statements_period').on(t.profileId,t.period),index('payout_statements_status').on(t.status,t.dueOn),index('payout_statements_user').on(t.userId)]);
export const adminAudit=sqliteTable('admin_audit',{id:text('id').primaryKey(),adminId:text('admin_id').notNull(),action:text('action').notNull(),target:text('target').notNull(),created:integer('created').notNull()},t=>[index('admin_audit_time').on(t.created)]);

// MCP operations are additive; payment, payout and audio data remain in their existing tables.
export const adminTestGoldGrants=sqliteTable('admin_test_gold_grants',{
 requestId:text('request_id').primaryKey(),operatorId:text('operator_id').notNull(),userId:text('user_id').notNull().references(()=>users.id),gold:integer('gold').notNull(),reason:text('reason').notNull(),payloadHash:text('payload_hash').notNull(),purchaseId:text('purchase_id').notNull().references(()=>goldPurchases.id),created:integer('created').notNull()
},t=>[uniqueIndex('admin_test_gold_purchase').on(t.purchaseId),index('admin_test_gold_created').on(t.created),check('admin_test_gold_amount',sql`${t.gold} BETWEEN 1 AND 10000`)]);
export const adminEmailBugs=sqliteTable('admin_email_bugs',{
 id:text('id').primaryKey(),subject:text('subject').notNull(),summary:text('summary').notNull(),receivedAt:integer('received_at').notNull(),payloadHash:text('payload_hash').notNull(),operatorId:text('operator_id').notNull(),created:integer('created').notNull()
},t=>[index('admin_email_bugs_received').on(t.receivedAt)]);

export const commentReports=sqliteTable('comment_reports',{
 id:text('id').primaryKey(),commentId:text('comment_id').notNull().references(()=>comments.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),reason:text('reason').notNull(),details:text('details').notNull().default(''),bodySnapshot:text('body_snapshot').notNull(),created:integer('created').notNull(),status:text('status').notNull().default('pending'),resolvedBy:text('resolved_by'),resolvedAt:integer('resolved_at').notNull().default(0)
},t=>[uniqueIndex('comment_reports_reporter').on(t.commentId,t.userId),index('comment_reports_status').on(t.status,t.created)]);

export const trackReports=sqliteTable('track_reports',{
 id:text('id').primaryKey(),trackId:text('track_id').references(()=>tracks.id,{onDelete:'cascade'}),dubbingId:text('dubbing_id').references(()=>dubbingProjects.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),reason:text('reason').notNull(),details:text('details').notNull().default(''),created:integer('created').notNull(),rightsholder:text('rightsholder').notNull().default(''),contact:text('contact').notNull().default(''),evidenceJson:text('evidence_json').notNull().default('[]'),status:text('status').notNull().default('pending'),decision:text('decision').notNull().default(''),appeal:text('appeal').notNull().default(''),appealEvidenceJson:text('appeal_evidence_json').notNull().default('[]'),version:integer('version').notNull().default(1),resolvedBy:text('resolved_by'),resolvedAt:integer('resolved_at').notNull().default(0)
},t=>[uniqueIndex('track_reports_reporter').on(t.trackId,t.userId),index('track_reports_reason').on(t.trackId,t.reason),uniqueIndex('reports_dubbing_reporter').on(t.dubbingId,t.userId),index('reports_dubbing_status').on(t.dubbingId,t.status),check('reports_one_target',sql`(${t.trackId} IS NOT NULL) != (${t.dubbingId} IS NOT NULL)`)]);

// Verified lossless originals; committed jobs retry WAV cleanup without re-encoding or affecting playback.
export const originalArchives=sqliteTable('original_archives',{
 trackId:text('track_id').primaryKey().references(()=>tracks.id),sourceKey:text('source_key').notNull(),sourceBytes:integer('source_bytes').notNull(),state:text('state').notNull().default('queued'),outputKey:text('output_key').notNull().default(''),outputBytes:integer('output_bytes').notNull().default(0),outputSha:text('output_sha').notNull().default(''),pcmSha:text('pcm_sha').notNull().default(''),attempts:integer('attempts').notNull().default(0),leaseToken:text('lease_token'),leaseUntil:integer('lease_until').notNull().default(0),error:text('error'),updated:integer('updated').notNull()
},t=>[index('original_archives_queue').on(t.state,t.leaseUntil)]);

// Independent one-time gold orders; subscriptions never use these orders or balances.
export const goldOrders=sqliteTable('gold_orders',{
 id:text('id').primaryKey().references(()=>goldPurchases.id),userId:text('user_id').notNull().references(()=>users.id),requestId:text('request_id').notNull(),state:text('state').notNull().default('created'),reviewOnly:integer('review_only').notNull().default(0),tid:text('tid'),created:integer('created').notNull(),expires:integer('expires').notNull(),updated:integer('updated').notNull(),lastChecked:integer('last_checked').notNull().default(0),leaseUntil:integer('lease_until').notNull().default(0),refunded:integer('refunded').notNull().default(0)
},t=>[uniqueIndex('gold_orders_request').on(t.userId,t.requestId),uniqueIndex('gold_orders_tid').on(t.tid),index('gold_orders_reconcile').on(t.state,t.lastChecked)]);

export const crews=sqliteTable('crews',{
 primaryActivity:text('primary_activity'),additionalActivities:text('additional_activities').notNull().default('[]'),musicGenres:text('music_genres').notNull().default('[]'),
 highestLevel:integer('highest_level').notNull().default(1),growthStarted:integer('growth_started').notNull().default(0),
 joinPolicy:text('join_policy').notNull().default('open'),minimumLevel:integer('minimum_level').notNull().default(1),memberLimit:integer('member_limit').notNull().default(0),version:integer('version').notNull().default(1),notice:text('notice').notNull().default(''),
 nameChangedAt:integer('name_changed_at').notNull().default(0),
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull().references(()=>users.id),name:text('name').notNull(),description:text('description').notNull().default(''),interests:text('interests').notNull().default(''),imageVersion:text('image_version').notNull().default(''),recruiting:integer('recruiting').notNull().default(1),created:integer('created').notNull()
},t=>[uniqueIndex('crews_name').on(t.name)]);
export const crewMembers=sqliteTable('crew_members',{
 muted:integer('muted').notNull().default(0),crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id),role:text('role').notNull().default('member'),joined:integer('joined').notNull(),joinedSequence:integer('joined_sequence').notNull().default(0),readSequence:integer('read_sequence').notNull().default(0)
},t=>[primaryKey({columns:[t.crewId,t.userId]}),uniqueIndex('crew_members_user').on(t.userId)]);
export const crewXp=sqliteTable('crew_xp',{
 id:text('id').primaryKey(),crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id),amount:integer('amount').notNull(),created:integer('created').notNull()
},t=>[index('crew_xp_crew').on(t.crewId)]);
export const crewChatImages=sqliteTable('crew_chat_images',{
 id:text('id').primaryKey(),crewId:text('crew_id').notNull(),senderId:text('sender_id').notNull().references(()=>users.id),objectKey:text('object_key').notNull(),created:integer('created').notNull(),expires:integer('expires').notNull(),deleted:integer('deleted').notNull().default(0)
},t=>[index('crew_chat_images_expiry').on(t.deleted,t.expires)]);
export const crewMessages=sqliteTable('crew_messages',{
 id:text('id').primaryKey(),crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id),body:text('body').notNull(),kind:text('kind').notNull().default('message'),authorRole:text('author_role').notNull().default('member'),requestId:text('request_id').notNull(),created:integer('created').notNull(),imageId:text('image_id').references(()=>crewChatImages.id)
},t=>[uniqueIndex('crew_messages_request').on(t.userId,t.requestId),index('crew_messages_time').on(t.crewId,t.created),index('crew_messages_sequence').on(t.crewId)]);
export const chatImages=sqliteTable('chat_images',{
 id:text('id').primaryKey(),senderId:text('sender_id').notNull().references(()=>users.id),recipientId:text('recipient_id').notNull().references(()=>users.id),objectKey:text('object_key').notNull(),created:integer('created').notNull(),expires:integer('expires').notNull(),deleted:integer('deleted').notNull().default(0)
},t=>[index('chat_images_expiry').on(t.deleted,t.expires)]);
export const dmSettings=sqliteTable('dm_settings',{
 userId:text('user_id').notNull().references(()=>users.id),peerId:text('peer_id').notNull().references(()=>users.id),muted:integer('muted').notNull().default(0),clearedSequence:integer('cleared_sequence').notNull().default(0)
},t=>[primaryKey({columns:[t.userId,t.peerId]})]);
export const directMessages=sqliteTable('direct_messages',{
 crewInviteId:text('crew_invite_id').references(()=>crews.id,{onDelete:'set null'}),
 id:text('id').primaryKey(),senderId:text('sender_id').notNull().references(()=>users.id),recipientId:text('recipient_id').notNull().references(()=>users.id),body:text('body').notNull(),requestId:text('request_id').notNull(),created:integer('created').notNull(),readAt:integer('read_at').notNull().default(0),imageId:text('image_id').references(()=>chatImages.id)
},t=>[uniqueIndex('direct_messages_request').on(t.senderId,t.requestId),index('direct_messages_sender').on(t.senderId,t.recipientId,t.created),index('direct_messages_recipient').on(t.recipientId,t.created),index('direct_messages_pair_sequence').on(t.senderId,t.recipientId),index('direct_messages_sent_sequence').on(t.senderId),index('direct_messages_received_sequence').on(t.recipientId),index('direct_messages_unread').on(t.recipientId,t.readAt),index('direct_messages_sent_unread').on(t.senderId,t.recipientId,t.readAt)]);

export const crewBans=sqliteTable('crew_bans',{crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id),created:integer('created').notNull()},t=>[primaryKey({columns:[t.crewId,t.userId]})]);
// Lease-specific output keys prevent an expired encoder from replacing the live AAC 256 file.
export const premiumAudioJobs=sqliteTable('premium_audio_jobs',{
 trackId:text('track_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),state:text('state').notNull().default('queued'),sourceKey:text('source_key').notNull().default(''),outputKey:text('output_key').notNull().default(''),outputSha:text('output_sha').notNull().default(''),outputBytes:integer('output_bytes').notNull().default(0),attempts:integer('attempts').notNull().default(0),leaseUntil:integer('lease_until').notNull().default(0),leaseToken:text('lease_token'),updated:integer('updated').notNull()
},t=>[index('premium_audio_queue').on(t.state,t.leaseUntil,t.updated)]);

// Apple-signed transactions are bound to a stable per-user account token.
export const appleAccounts=sqliteTable('apple_accounts',{
 userId:text('user_id').primaryKey().references(()=>users.id),token:text('token').notNull(),created:integer('created').notNull()
},t=>[uniqueIndex('apple_accounts_token').on(t.token)]);
export const appleTransactions=sqliteTable('apple_transactions',{
 id:text('id').primaryKey(),environment:text('environment').notNull(),transactionId:text('transaction_id').notNull(),originalId:text('original_id').notNull(),userId:text('user_id').notNull().references(()=>users.id),productId:text('product_id').notNull(),purchased:integer('purchased').notNull(),expires:integer('expires').notNull().default(0),revoked:integer('revoked').notNull().default(0),signedDate:integer('signed_date').notNull(),refundReview:integer('refund_review').notNull().default(0),refundedUsed:integer('refunded_used').notNull().default(0),created:integer('created').notNull()
},t=>[uniqueIndex('apple_transaction_unique').on(t.environment,t.transactionId),index('apple_transaction_user').on(t.userId,t.environment,t.expires),index('apple_transaction_original').on(t.environment,t.originalId)]);

// Account removal keeps anonymous ledger keys while uploaded files are durably purged.
export const appleLoginTokens=sqliteTable('apple_login_tokens',{userId:text('user_id').primaryKey().references(()=>users.id,{onDelete:'cascade'}),cipher:text('cipher').notNull()});
export const userBlocks=sqliteTable('user_blocks',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),blockedId:text('blocked_id').notNull().references(()=>users.id,{onDelete:'cascade'}),created:integer('created').notNull()},t=>[primaryKey({columns:[t.userId,t.blockedId]}),index('user_blocks_reverse').on(t.blockedId,t.userId)]);
export const accountFileDeletions=sqliteTable('account_file_deletions',{id:text('id').primaryKey(),targets:text('targets').notNull(),readyAt:integer('ready_at').notNull(),pass:integer('pass').notNull().default(0)},t=>[index('account_file_deletions_ready').on(t.readyAt)]);

export const musicClassificationJobs=sqliteTable('music_classification_jobs',{trackId:text('track_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),state:text('state').notNull().default('queued'),attempts:integer('attempts').notNull().default(0),leaseToken:text('lease_token').notNull().default(''),leaseUntil:integer('lease_until').notNull().default(0),resultJson:text('result_json').notNull().default('{}'),error:text('error').notNull().default(''),updated:integer('updated').notNull()},t=>[index('music_classification_queue').on(t.state,t.leaseUntil,t.updated)]);
export const musicClassificationCache=sqliteTable('music_classification_cache',{cacheKey:text('cache_key').primaryKey(),resultJson:text('result_json').notNull(),created:integer('created').notNull()});

// XP sources survive content removal: publishing the same song twice never awards twice.
export const playerXp=sqliteTable('player_xp',{
 userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),sourceKey:text('source_key').notNull(),kind:text('kind').notNull(),amount:integer('amount').notNull(),created:integer('created').notNull()
},t=>[primaryKey({columns:[t.userId,t.sourceKey]}),index('player_xp_recent').on(t.userId,t.created),check('player_xp_positive',sql`${t.amount}>0`)]);
export const playerInventory=sqliteTable('player_inventory',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),itemKey:text('item_key').notNull(),source:text('source').notNull(),sourceRef:text('source_ref').notNull(),grantedAt:integer('granted_at').notNull(),expiresAt:integer('expires_at').notNull().default(0),revoked:integer('revoked').notNull().default(0),
 periodCode:text('period_code'),redeemBefore:integer('redeem_before'),seasonEndsAt:integer('season_ends_at'),
 grantTerms:text('grant_terms'),dispatchItem:text('dispatch_item')
},t=>[uniqueIndex('player_inventory_grant').on(t.userId,t.source,t.sourceRef),index('player_inventory_user').on(t.userId),index('player_inventory_dispatch').on(t.dispatchItem),index('player_inventory_product').on(t.itemKey,t.source,t.revoked)]);
export const playerEquipment=sqliteTable('player_equipment',{
 userId:text('user_id').primaryKey().references(()=>users.id,{onDelete:'cascade'}),frameInventoryId:text('frame_inventory_id').references(()=>playerInventory.id,{onDelete:'set null'})
},t=>[index('player_equipment_inventory').on(t.frameInventoryId)]);
// Cosmetic sales spend existing gold lots; they never enter creator gift settlement.
export const decorationOrders=sqliteTable('decoration_orders',{
 id:text('id').primaryKey(),payerId:text('payer_id').notNull().references(()=>users.id),recipientId:text('recipient_id').notNull().references(()=>users.id),requestId:text('request_id').notNull(),sku:text('sku').notNull(),periodCode:text('period_code').notNull(),gold:integer('gold').notNull(),inventoryId:text('inventory_id').notNull().references(()=>playerInventory.id),created:integer('created').notNull(),productName:text('product_name')
},t=>[uniqueIndex('decoration_order_request').on(t.payerId,t.requestId),index('decoration_order_inventory').on(t.inventoryId),index('decoration_order_product').on(t.sku),check('decoration_price_positive',sql`${t.gold}>0`),check('decoration_period',sql`${t.periodCode} IN ('P7D','P1M','P3M')`)]);
export const decorationOrderLots=sqliteTable('decoration_order_lots',{
 orderId:text('order_id').notNull().references(()=>decorationOrders.id),purchaseId:text('purchase_id').notNull().references(()=>goldPurchases.id),gold:integer('gold').notNull(),netMw:integer('net_mw').notNull()
},t=>[primaryKey({columns:[t.orderId,t.purchaseId]}),check('decoration_lot_positive',sql`${t.gold}>0 AND ${t.netMw}>=0`)]);
export const decorationRedemptions=sqliteTable('decoration_redemptions',{
 inventoryId:text('inventory_id').primaryKey().references(()=>playerInventory.id),userId:text('user_id').notNull().references(()=>users.id),requestId:text('request_id').notNull(),activeInventoryId:text('active_inventory_id').notNull().references(()=>playerInventory.id),previousExpires:integer('previous_expires').notNull(),previousRevoked:integer('previous_revoked').notNull(),expiresAt:integer('expires_at').notNull(),created:integer('created').notNull()
},t=>[uniqueIndex('decoration_redemption_request').on(t.userId,t.requestId),index('decoration_redemption_active').on(t.activeInventoryId)]);
export const decorationTransfers=sqliteTable('decoration_transfers',{
 id:text('id').primaryKey(),inventoryId:text('inventory_id').notNull().references(()=>playerInventory.id),senderId:text('sender_id').notNull().references(()=>users.id),recipientId:text('recipient_id').notNull().references(()=>users.id),requestId:text('request_id').notNull(),created:integer('created').notNull()
},t=>[uniqueIndex('decoration_transfer_request').on(t.senderId,t.requestId)]);
// Display settings are separate from realtime voice transport and its database.
export const roomDecorations=sqliteTable('room_decorations',{
 roomId:text('room_id').primaryKey(),hostId:text('host_id').notNull().references(()=>users.id),sku:text('sku').notNull(),revision:integer('revision').notNull(),updated:integer('updated').notNull(),inventoryId:text('inventory_id').references(()=>playerInventory.id),
 assetVersion:text('asset_version')
},t=>[index('room_decoration_product').on(t.sku,t.hostId)]);
// Immutable completed applications. No reservation starts a rental clock.
export const roomThemeApplications=sqliteTable('room_theme_applications',{
 userId:text('user_id').notNull().references(()=>users.id),requestId:text('request_id').notNull(),roomId:text('room_id').notNull(),action:text('action').notNull(),fingerprint:text('fingerprint').notNull(),revision:integer('revision').notNull(),created:integer('created').notNull()
},t=>[primaryKey({columns:[t.userId,t.requestId]})]);
export const musicClassificationHistory=sqliteTable('music_classification_history',{id:text('id').primaryKey(),trackId:text('track_id').notNull().references(()=>tracks.id),beforeJson:text('before_json').notNull(),afterJson:text('after_json').notNull(),created:integer('created').notNull()},t=>[index('music_classification_history_track').on(t.trackId,t.created)]);

// Monetary precision stays in milli-won; 1 diamond is 100 KRW, not one ledger unit.
export const diamondLedger=sqliteTable('diamond_ledger',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id),kind:text('kind').notNull(),sourceKey:text('source_key').notNull(),amountMw:integer('amount_mw').notNull(),eligibleMw:integer('eligible_mw').notNull().default(0),gold:integer('gold').notNull().default(0),period:text('period').notNull(),detail:text('detail').notNull().default(''),created:integer('created').notNull()
},t=>[uniqueIndex('diamond_source').on(t.userId,t.sourceKey),index('diamond_user').on(t.userId,t.created)]);
export const creatorPartners=sqliteTable('creator_partners',{
 userId:text('user_id').primaryKey().references(()=>users.id),basis:text('basis').notNull(),active:integer('active').notNull().default(1),activated:integer('activated').notNull(),reviewedBy:text('reviewed_by').notNull(),reason:text('reason').notNull()
});
export const giftExclusions=sqliteTable('gift_exclusions',{
 giftId:text('gift_id').primaryKey().references(()=>gifts.id),reason:text('reason').notNull(),reviewedBy:text('reviewed_by').notNull(),created:integer('created').notNull()
});
export const profilePhotos=sqliteTable('profile_photos',{
 id:text('id').primaryKey(),producerId:text('producer_id').notNull().references(()=>producers.id,{onDelete:'cascade'}),imageVersion:text('image_version').notNull(),imageType:text('image_type').notNull(),created:integer('created').notNull()
},t=>[index('profile_photos_producer_created').on(t.producerId,t.created)]);
// Existing photos stay public; adding privacy does not rewrite the original media rows.
export const profilePhotoPrivacy=sqliteTable('profile_photo_privacy',{
 photoId:text('photo_id').primaryKey().references(()=>profilePhotos.id,{onDelete:'cascade'}),isPublic:integer('is_public').notNull().default(1)
},t=>[check('profile_photo_privacy_boolean',sql`${t.isPublic} IN (0,1)`)]);
export const streamSettlements=sqliteTable('stream_settlements',{
 period:text('period').primaryKey(),paidKrw:integer('paid_krw').notNull(),refundedKrw:integer('refunded_krw').notNull(),feeKrw:integer('fee_krw').notNull(),taxKrw:integer('tax_krw').notNull(),poolMw:integer('pool_mw').notNull(),allocatedMw:integer('allocated_mw').notNull(),evidence:text('evidence').notNull(),reviewedBy:text('reviewed_by').notNull(),created:integer('created').notNull()
});

export const chartDailySnapshots=sqliteTable('chart_daily_snapshots',{day:text('day').notNull(),period:text('period').notNull(),captured:integer('captured').notNull(),ranksJson:text('ranks_json').notNull()},t=>[primaryKey({columns:[t.day,t.period]})]);
export const karaokeVocalParts=sqliteTable('karaoke_vocal_parts',{
 trackId:text('track_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),jobId:text('job_id').notNull(),version:integer('version').notNull(),state:text('state').notNull().default('queued'),attempts:integer('attempts').notNull().default(0),leaseToken:text('lease_token').notNull().default(''),leaseUntil:integer('lease_until').notNull().default(0),resultJson:text('result_json').notNull().default(''),error:text('error').notNull().default(''),updated:integer('updated').notNull()
},t=>[index('karaoke_vocal_parts_pending').on(t.state,t.leaseUntil,t.updated)]);
export const voiceMusicPermissions=sqliteTable('voice_music_permissions',{trackId:text('track_id').primaryKey().references(()=>tracks.id,{onDelete:'cascade'}),ownerId:text('owner_id').notNull().references(()=>users.id),terms:text('terms').notNull(),acceptedAt:integer('accepted_at').notNull()});

// Dubbing is a separate content domain: it never enters the music settlement ledger.
export const dubbingProjects=sqliteTable('dubbing_projects',{posterVersion:text('poster_version').notNull().default(''),lastSubmittedBy:text('last_submitted_by').notNull().default(''),
 listeningTemplate:text('listening_template'),listeningDescription:text('listening_description').notNull().default(''),
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 title:text('title').notNull(),optionsJson:text('options_json').notNull(),scriptJson:text('script_json').notNull(),scriptKey:text('script_key').notNull(),
 creationHash:text('creation_hash').notNull(),source:text('source').notNull().default('manual'),generationId:text('generation_id'),
 state:text('state').notNull().default('script_ready'),visibility:text('visibility').notNull().default('private'),
 rootId:text('root_id'),deletedAt:integer('deleted_at').notNull().default(0),
 roleCount:integer('role_count').notNull(),duration:real('duration').notNull(),revision:integer('revision').notNull().default(1),
 writeToken:text('write_token').notNull(),rightsAt:integer('rights_at').notNull().default(0),firstRecordedAt:integer('first_recorded_at').notNull().default(0),
 created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[index('dubbing_projects_owner').on(t.ownerId,t.updated),index('dubbing_projects_root').on(t.rootId,t.created),index('dubbing_projects_browse').on(t.visibility,t.state,t.created),
 check('dubbing_roles_range',sql`${t.roleCount} BETWEEN 1 AND 6`),check('dubbing_duration_range',sql`${t.duration} > 0 AND ${t.duration} <= 300`)]);
export const dubbingRoleClaims=sqliteTable('dubbing_role_claims',{
 projectId:text('project_id').notNull().references(()=>dubbingProjects.id,{onDelete:'cascade'}),roleId:text('role_id').notNull(),
 userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),created:integer('created').notNull()
},t=>[primaryKey({columns:[t.projectId,t.roleId]}),uniqueIndex('dubbing_one_role_per_member').on(t.projectId,t.userId).where(sql`user_id <> ${sql.raw("'" + officialDubbingProducerId + "'")}`)]);
export const dubbingGenerations=sqliteTable('dubbing_generations',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),inputHash:text('input_hash').notNull(),
 state:text('state').notNull(),resultJson:text('result_json'),usageJson:text('usage_json').notNull().default('{}'),providerId:text('provider_id').notNull().default(''),
 quotaSource:text('quota_source').notNull().default('daily'),
 error:text('error').notNull().default(''),created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[index('dubbing_generations_user').on(t.userId,t.created)]);
export const dubbingSoundJobs=sqliteTable('dubbing_sound_jobs',{
 id:text('id').primaryKey(),projectId:text('project_id').notNull().references(()=>dubbingProjects.id,{onDelete:'cascade'}),
 scriptKey:text('script_key').notNull(),mode:text('mode').notNull(),timelineJson:text('timeline_json').notNull(),
 state:text('state').notNull().default('queued'),leaseToken:text('lease_token'),leaseUntil:integer('lease_until').notNull().default(0),
 attempts:integer('attempts').notNull().default(0),nextPoll:integer('next_poll').notNull().default(0),
 outputKey:text('output_key'),outputMeta:text('output_meta'),error:text('error').notNull().default(''),
 created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[uniqueIndex('dubbing_sound_script').on(t.projectId,t.scriptKey),index('dubbing_sound_queue').on(t.state,t.nextPoll,t.leaseUntil)]);
export const dubbingSoundAssets=sqliteTable('dubbing_sound_assets',{
 jobId:text('job_id').notNull().references(()=>dubbingSoundJobs.id,{onDelete:'cascade'}),cueId:text('cue_id').notNull(),
 state:text('state').notNull().default('pending'),providerId:text('provider_id'),outputUrl:text('output_url'),
 usageJson:text('usage_json').notNull().default('{}'),billingJson:text('billing_json').notNull().default('{}'),
 attempts:integer('attempts').notNull().default(0),updated:integer('updated').notNull()
},t=>[primaryKey({columns:[t.jobId,t.cueId]})]);
export const dubbingScriptRewards=sqliteTable('dubbing_script_rewards',{
 transactionId:text('transaction_id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 day:text('day').notNull(),completedAt:integer('completed_at').notNull()
},t=>[index('dubbing_rewards_user_day').on(t.userId,t.day)]);
export const dubbingScriptCredits=sqliteTable('dubbing_script_credits',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 amount:integer('amount').notNull(),issuedBy:text('issued_by').notNull(),reason:text('reason').notNull(),created:integer('created').notNull()
},t=>[index('dubbing_credits_user').on(t.userId,t.created),check('dubbing_credit_amount',sql`${t.amount} BETWEEN 1 AND 20`)]);
export const dubbingAdSessions=sqliteTable('dubbing_ad_sessions',{
 id:text('id').primaryKey(),requestId:text('request_id').notNull(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 day:text('day').notNull(),adUnit:text('ad_unit').notNull(),source:text('source').notNull().default('web_gpt_client'),
 state:text('state').notNull().default('open'),created:integer('created').notNull(),expiresAt:integer('expires_at').notNull(),completedAt:integer('completed_at').notNull().default(0)
},t=>[uniqueIndex('dubbing_ad_request').on(t.requestId),index('dubbing_ad_user_state').on(t.userId,t.state),
 check('dubbing_ad_state',sql`${t.state} IN ('open','granted','cancelled','expired','capped')`)]);
// Financial history survives project deletion, like the existing gift ledger.
export const dubbingGoldOrders=sqliteTable('dubbing_gold_orders',{
 jobId:text('job_id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id),projectId:text('project_id').notNull(),
 gold:integer('gold').notNull(),state:text('state').notNull().default('charged'),reason:text('reason').notNull().default(''),
 created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[index('dubbing_gold_user').on(t.userId,t.created),index('dubbing_gold_state').on(t.state),
 check('dubbing_gold_amount',sql`${t.gold} > 0`),check('dubbing_gold_state_valid',sql`${t.state} IN ('charged','fulfilled','refunded','refund_review')`)]);
export const dubbingGoldLots=sqliteTable('dubbing_gold_lots',{
 jobId:text('job_id').notNull().references(()=>dubbingGoldOrders.jobId),purchaseId:text('purchase_id').notNull().references(()=>goldPurchases.id),
 gold:integer('gold').notNull(),refundedGold:integer('refunded_gold').notNull().default(0)
},t=>[primaryKey({columns:[t.jobId,t.purchaseId]}),check('dubbing_gold_refund_range',sql`${t.gold} > 0 AND ${t.refundedGold} >= 0 AND ${t.refundedGold} <= ${t.gold}`)]);
export const dubbingRecordings=sqliteTable('dubbing_recordings',{
 id:text('id').primaryKey(),projectId:text('project_id').notNull().references(()=>dubbingProjects.id,{onDelete:'cascade'}),roleId:text('role_id').notNull(),
 userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),scriptKey:text('script_key').notNull(),state:text('state').notNull().default('draft'),
 revision:integer('revision').notNull().default(1),writeToken:text('write_token').notNull(),rightsAt:integer('rights_at').notNull().default(0),created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[uniqueIndex('dubbing_recording_role').on(t.projectId,t.roleId),check('dubbing_recording_state',sql`${t.state} IN ('draft','submitted')`)]);
export const dubbingRecordingLines=sqliteTable('dubbing_recording_lines',{
 recordingId:text('recording_id').notNull().references(()=>dubbingRecordings.id,{onDelete:'cascade'}),lineId:text('line_id').notNull(),
 takeId:text('take_id').notNull(),audioKey:text('audio_key').notNull(),audioHash:text('audio_hash').notNull(),duration:real('duration').notNull(),bytes:integer('bytes').notNull(),updated:integer('updated').notNull()
},t=>[primaryKey({columns:[t.recordingId,t.lineId]}),uniqueIndex('dubbing_recording_take').on(t.takeId)]);
export const dubbingFinalJobs=sqliteTable('dubbing_final_jobs',{
 id:text('id').primaryKey(),projectId:text('project_id').notNull().references(()=>dubbingProjects.id,{onDelete:'cascade'}),scriptKey:text('script_key').notNull(),
 state:text('state').notNull().default('queued'),manifestJson:text('manifest_json').notNull(),leaseToken:text('lease_token'),leaseUntil:integer('lease_until').notNull().default(0),attempts:integer('attempts').notNull().default(0),
 outputKey:text('output_key'),outputMeta:text('output_meta'),error:text('error').notNull().default(''),created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[uniqueIndex('dubbing_final_project').on(t.projectId,t.scriptKey),index('dubbing_final_queue').on(t.state,t.leaseUntil)]);

// Variant A: private takes are staged independently; only an accepted submission occupies a cast slot.
export const dubbingCastingDrafts=sqliteTable('dubbing_casting_drafts',{
 projectId:text('project_id').primaryKey().references(()=>dubbingProjects.id,{onDelete:'cascade'}),rootId:text('root_id').notNull().references(()=>dubbingProjects.id),
 targetId:text('target_id'),destinationId:text('destination_id').notNull(),committedId:text('committed_id'),roleId:text('role_id').notNull(),created:integer('created').notNull(),
 // Snapshot the optional original take. A later original recording must not alter a draft's cast.
 baseRecordingId:text('base_recording_id')
},t=>[index('dubbing_casting_drafts_root').on(t.rootId),index('dubbing_casting_drafts_committed').on(t.committedId)]);
export const dubbingCombinations=sqliteTable('dubbing_combinations',{
 projectId:text('project_id').primaryKey().references(()=>dubbingProjects.id,{onDelete:'cascade'}),rootId:text('root_id').notNull().references(()=>dubbingProjects.id),
 lastParticipation:integer('last_participation').notNull(),expiredAt:integer('expired_at').notNull().default(0),renderRequested:integer('render_requested').notNull().default(0),offsetsJson:text('offsets_json').notNull().default('{}')
},t=>[index('dubbing_combinations_root').on(t.rootId,t.expiredAt),index('dubbing_combinations_expiry').on(t.expiredAt,t.lastParticipation)]);
export const dubbingRecordingPermissions=sqliteTable('dubbing_recording_permissions',{
 recordingId:text('recording_id').primaryKey().references(()=>dubbingRecordings.id,{onDelete:'cascade'}),visibility:text('visibility').notNull(),licenseVersion:text('license_version').notNull().default(''),acceptedAt:integer('accepted_at').notNull().default(0)
},t=>[check('dubbing_recording_privacy',sql`${t.visibility} IN ('public','private')`)]);
export const dubbingAudioCleanup=sqliteTable('dubbing_audio_cleanup',{
 objectKey:text('object_key').primaryKey(),created:integer('created').notNull(),attempts:integer('attempts').notNull().default(0),lastError:text('last_error').notNull().default('')
});

// Operator changes are versioned; each sound order keeps its agreed price.
export const dubbingSettings=sqliteTable('dubbing_settings',{
 key:text('key').primaryKey(),soundGold:integer('sound_gold').notNull().default(50),version:integer('version').notNull().default(1),updated:integer('updated').notNull(),updatedBy:text('updated_by').notNull()
},t=>[check('dubbing_settings_singleton',sql`${t.key} = 'default'`),check('dubbing_settings_price',sql`${t.soundGold} BETWEEN 1 AND 10000`)]);
// Anonymous provider accounting survives content/account removal; no script, audio URL or user data.
export const dubbingProviderUsage=sqliteTable('dubbing_provider_usage',{
 jobId:text('job_id').notNull(),cueId:text('cue_id').notNull(),providerId:text('provider_id'),state:text('state').notNull(),
 usageJson:text('usage_json').notNull().default('{}'),billingJson:text('billing_json').notNull().default('{}'),created:integer('created').notNull(),updated:integer('updated').notNull()
},t=>[primaryKey({columns:[t.jobId,t.cueId]}),index('dubbing_provider_usage_time').on(t.created)]);

export const crewApplications=sqliteTable('crew_applications',{crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id),state:text('state').notNull().default('pending'),created:integer('created').notNull()},t=>[primaryKey({columns:[t.crewId,t.userId]})]);
export const crewAudit=sqliteTable('crew_audit',{id:text('id').primaryKey(),crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),actorId:text('actor_id').notNull().references(()=>users.id),action:text('action').notNull(),detail:text('detail').notNull().default(''),created:integer('created').notNull()},t=>[index('crew_audit_time').on(t.crewId,t.created)]);

export const profileArtistPins=sqliteTable('profile_artist_pins',{producerId:text('producer_id').primaryKey().references(()=>producers.id,{onDelete:'cascade'}),idsJson:text('ids_json').notNull().default('[]')});
export const crewGrowthEvents=sqliteTable('crew_growth_events',{evidenceId:text('evidence_id').notNull().default(''),id:text('id').primaryKey(),crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),userId:text('user_id').notNull(),sourceId:text('source_id').notNull(),credited:integer('credited').notNull().default(1),kind:text('kind').notNull(),collaboration:integer('collaboration').notNull().default(0),created:integer('created').notNull()},t=>[index('crew_growth_period').on(t.crewId,t.created),index('crew_growth_member_day').on(t.userId,t.created)]);
export const crewMissions=sqliteTable('crew_missions',{crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),missionKey:text('mission_key').notNull(),periodStart:integer('period_start').notNull(),progress:integer('progress').notNull(),target:integer('target').notNull(),reward:integer('reward').notNull()},t=>[primaryKey({columns:[t.crewId,t.missionKey,t.periodStart]})]);
export const crewNotices=sqliteTable('crew_notices',{id:text('id').primaryKey(),crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),authorId:text('author_id').notNull(),editorId:text('editor_id').notNull(),title:text('title').notNull(),body:text('body').notNull(),isPinned:integer('is_pinned').notNull().default(0),created:integer('created').notNull(),updated:integer('updated').notNull(),deletedAt:integer('deleted_at').notNull().default(0)});
export const crewNoticeImages=sqliteTable('crew_notice_images',{id:text('id').primaryKey(),crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),authorId:text('author_id').notNull(),noticeId:text('notice_id').references(()=>crewNotices.id),r2Key:text('r2_key').notNull(),mimeType:text('mime_type').notNull(),sortOrder:integer('sort_order').notNull().default(0),created:integer('created').notNull()});

export * from './ai-bots';
export * from './cover-compression';

// Public profile codes never replace users.id or legacy numeric public_member_ids.
export const publicProfileIds=sqliteTable('public_profile_ids',{userId:text('user_id').primaryKey(),code:text('code').notNull()},t=>[uniqueIndex('public_profile_ids_code').on(t.code),check('public_profile_ids_format',sql`length(${t.code})=7 AND ${t.code} GLOB '[A-Z][A-Z][A-Z][0-9][0-9][0-9][0-9]'`)]);
export const nicknameChanges=sqliteTable('nickname_changes',{userId:text('user_id').primaryKey().references(()=>users.id,{onDelete:'cascade'}),changedAt:integer('changed_at').notNull()});

// Fanpage records are separate from song comments and reuse artist image objects.
export const artistFanSettings=sqliteTable('artist_fan_settings',{artistId:text('artist_id').primaryKey().references(()=>artists.id,{onDelete:'cascade'}),bannerVersion:text('banner_version').notNull().default(''),bannerType:text('banner_type').notNull().default(''),focusX:real('focus_x').notNull().default(50),focusY:real('focus_y').notNull().default(50),mobileX:real('mobile_x').notNull().default(50),mobileY:real('mobile_y').notNull().default(50),introduction:text('introduction').notNull().default(''),concept:text('concept').notNull().default(''),world:text('world').notNull().default('')});
export const artistPhotoLayout=sqliteTable('artist_photo_layout',{photoId:text('photo_id').primaryKey().references(()=>artistPhotos.id,{onDelete:'cascade'}),position:integer('position').notNull().default(0),carousel:integer('carousel').notNull().default(0)},t=>[check('artist_photo_carousel',sql`${t.carousel} IN (0,1)`)]);
export const memberSocialLinks=sqliteTable('member_social_links',{
 userId:text('user_id').primaryKey().references(()=>users.id,{onDelete:'cascade'}),
 links:text('links').notNull().default('{}')
});
export const artistShowcases=sqliteTable('artist_showcases',{
 artistId:text('artist_id').primaryKey().references(()=>artists.id,{onDelete:'cascade'}),
 settingsJson:text('settings_json').notNull().default('{}')
});
export const profileEventDays=sqliteTable('profile_event_days',{
 day:integer('day').notNull(),kind:text('kind').notNull(),profileId:text('profile_id').notNull(),
 event:text('event').notNull(),detail:text('detail').notNull().default(''),count:integer('count').notNull().default(0)
},t=>[primaryKey({columns:[t.day,t.kind,t.profileId,t.event,t.detail]})]);
export const artistFanPosts=sqliteTable('artist_fan_posts',{replyToId:text('reply_to_id'),id:text('id').primaryKey(),artistId:text('artist_id').notNull().references(()=>artists.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),kind:text('kind').notNull(),title:text('title').notNull().default(''),body:text('body').notNull(),parentId:text('parent_id'),requestId:text('request_id').notNull(),pinned:integer('pinned').notNull().default(0),created:integer('created').notNull(),edited:integer('edited').notNull().default(0),deleted:integer('deleted').notNull().default(0)},t=>[uniqueIndex('artist_fan_request').on(t.artistId,t.userId,t.requestId),index('artist_fan_feed').on(t.artistId,t.kind,t.parentId,t.pinned,t.created),check('artist_fan_kind',sql`${t.kind} IN ('lounge','news')`)]);
export const artistFanLikes=sqliteTable('artist_fan_likes',{userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),postId:text('post_id').notNull().references(()=>artistFanPosts.id,{onDelete:'cascade'})},t=>[primaryKey({columns:[t.userId,t.postId]})]);
export const artistFanReports=sqliteTable('artist_fan_reports',{id:text('id').primaryKey(),postId:text('post_id').notNull().references(()=>artistFanPosts.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),reason:text('reason').notNull(),created:integer('created').notNull(),status:text('status').notNull().default('pending')},t=>[uniqueIndex('artist_fan_report_once').on(t.postId,t.userId)]);

export const artistFanOperators=sqliteTable('artist_fan_operators',{artistId:text('artist_id').notNull().references(()=>artists.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),approvedBy:text('approved_by').notNull().references(()=>users.id),created:integer('created').notNull()},t=>[primaryKey({columns:[t.artistId,t.userId]})]);

// Durable account/day key survives short-lived outbox cleanup.
export const notificationDigests=sqliteTable('notification_digests',{recipient:text('recipient').notNull().references(()=>users.id,{onDelete:'cascade'}),day:text('day').notNull(),cutoff:integer('cutoff').notNull(),created:integer('created').notNull()},t=>[primaryKey({columns:[t.recipient,t.day]}),index('notification_studio_due').on(t.cutoff,t.recipient).where(sql`${t.day} GLOB 'studio/*' AND ${t.cutoff}<>0`)]);
export const crewParticipationRequests=sqliteTable('crew_participation_requests',{id:text('id').primaryKey(),crewId:text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),sender:text('sender').notNull().references(()=>users.id),recipient:text('recipient').notNull().references(()=>users.id),trackId:text('track_id').notNull().references(()=>tracks.id),created:integer('created').notNull()},t=>[index('crew_requests_recipient').on(t.recipient,t.created)]);
// Artist moderation and a listener hiding an artist are separate, independently reversible edges.
export const artistFollowBlocks=sqliteTable('artist_follow_blocks',{artistId:text('artist_id').notNull().references(()=>artists.id,{onDelete:'cascade'}),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),direction:text('direction').notNull(),created:integer('created').notNull()},t=>[primaryKey({columns:[t.artistId,t.userId,t.direction]}),index('artist_follow_blocks_user').on(t.userId,t.direction),check('artist_block_direction',sql`${t.direction} IN ('fan','artist')`)]);

export const crewJumpRuns=sqliteTable('crew_jump_runs',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),crewId:text('crew_id').references(()=>crews.id,{onDelete:'set null'}),
 week:text('week').notNull(),day:text('day').notNull(),requestId:text('request_id').notNull(),seed:text('seed').notNull(),version:text('version').notNull(),starts:integer('starts').notNull(),score:integer('score'),inputs:text('inputs')
},t=>[uniqueIndex('crew_jump_request').on(t.userId,t.requestId),index('crew_jump_daily').on(t.userId,t.day),index('crew_jump_week').on(t.week,t.crewId,t.userId,t.score)]);

export const crewRacingRuns=sqliteTable('crew_racing_runs',{
 id:text('id').primaryKey(), userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 crewId:text('crew_id').references(()=>crews.id,{onDelete:'set null'}), week:text('week').notNull(),
 course:text('course').notNull(), starts:integer('starts').notNull(), score:integer('score')
},t=>[index('crew_racing_week').on(t.week,t.crewId,t.userId,t.score)]);

export const crewRhythmRuns=sqliteTable('crew_rhythm_runs',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 crewId:text('crew_id').references(()=>crews.id,{onDelete:'set null'}),week:text('week').notNull(),day:text('day').notNull(),
 requestId:text('request_id').notNull(),difficulty:text('difficulty').notNull(),version:text('version').notNull(),
 starts:integer('starts').notNull(),finished:integer('finished'),status:text('status').notNull().default('active'),
 score:integer('score'),maxCombo:integer('max_combo'),inputs:text('inputs')
},t=>[uniqueIndex('crew_rhythm_request').on(t.userId,t.requestId),index('crew_rhythm_daily').on(t.userId,t.day),
 index('crew_rhythm_week').on(t.week,t.crewId,t.userId,t.score),
 check('crew_rhythm_status',sql`${t.status} IN ('active','finished','abandoned')`),
 check('crew_rhythm_difficulty',sql`${t.difficulty} IN ('normal','hard','hell')`)]);

export const crewFishingCasts = sqliteTable('crew_fishing_casts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
  crewId: text('crew_id').notNull().references(()=>crews.id,{onDelete:'cascade'}),
  nickname: text('nickname').notNull(),
  requestId: text('request_id').notNull(),
  day: text('day').notNull(),
  week: text('week').notNull(),
  fish: text('fish').notNull(),
  grade: text('grade').notNull(),
  length: integer('length').notNull(), // units of 0.0001 cm
  amount: integer('amount').notNull(),
  startMs: integer('start_ms').notNull(),
  endMs: integer('end_ms'),
  cycleMs: integer('cycle_ms').notNull(),
  goal: integer('goal').notNull(),
  target: integer('target').notNull(), // start of success zone in percent
  width: integer('width').notNull(),
  progress: integer('progress').notNull().default(0),
  warnings: integer('warnings').notNull().default(0),
  seq: integer('seq').notNull().default(0),
  lastPass: integer('last_pass').notNull().default(-1),
  status: text('status').notNull().default('active'),
  notice: text('notice')
}, t=>[
  uniqueIndex('fishing_request').on(t.userId,t.requestId),
  uniqueIndex('fishing_active').on(t.userId,t.crewId,t.day).where(sql`status='active'`),
  index('fishing_quota').on(t.userId,t.week,t.day),
  index('fishing_weekly').on(t.week,t.status,t.crewId,t.userId),
  index('fishing_collection').on(t.crewId,t.status,t.fish,t.length),
  check('fishing_status',sql`status IN ('active','caught','escaped')`)
]);

// A playback UUID identifies one actual start, including client retries of that start.
export const dubbingPlays=sqliteTable('dubbing_plays',{
 projectId:text('project_id').notNull().references(()=>dubbingProjects.id,{onDelete:'cascade'}),
 requestId:text('request_id').notNull(),
 started:integer('started').notNull()
},t=>[primaryKey({columns:[t.projectId,t.requestId]})]);

// Versioned permission follows the exact submitted take, or one named existing work.
export const collaborationVoiceConsents=sqliteTable('collaboration_voice_consents',{
 kind:text('kind').notNull(),workId:text('work_id').notNull(),recordingId:text('recording_id').notNull(),
 userId:text('user_id').notNull().references(()=>users.id),sourceWorkId:text('source_work_id').notNull(),
 sourceRecordingId:text('source_recording_id').notNull(),scope:text('scope').notNull(),version:text('version').notNull(),
 acceptedAt:integer('accepted_at').notNull(),retainedAt:integer('retained_at').notNull().default(0)
},t=>[primaryKey({columns:[t.kind,t.workId,t.recordingId,t.userId,t.version]}),
 check('collaboration_consent_kind',sql`kind IN ('duet','dubbing')`),
 check('collaboration_consent_scope',sql`scope IN ('submitted','work')`)]);

export const crewGameSettlements=sqliteTable('crew_game_settlements',{
 week:text('week').primaryKey(),game:text('game').notNull(),batchId:text('batch_id').notNull(),created:integer('created').notNull()
});
export const crewGameAwards=sqliteTable('crew_game_awards',{
 week:text('week').notNull().references(()=>crewGameSettlements.week),userId:text('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 place:integer('place').notNull(),points:integer('points').notNull(),amount:integer('amount').notNull()
},t=>[primaryKey({columns:[t.week,t.userId]}),index('crew_game_awards_user').on(t.userId,t.week)]);

// A video version and every performance point to one validated, immutable media job.
// A take is bound once. Descendants only reference it through video_cast.
export const videoJobs=sqliteTable('video_jobs',{
 id:text('id').primaryKey(), owner:text('owner').notNull().references(()=>users.id), fingerprint:text('fingerprint').notNull(),
 options:text('options').notNull(), state:text('state').notNull(), step:text('step').notNull().default('upload'),
 lease:text('lease'), until:integer('until').notNull().default(0), attempts:integer('attempts').notNull().default(0),
 info:text('info').notNull().default('{}'), error:text('error').notNull().default(''), created:integer('created').notNull(), updated:integer('updated').notNull()
},t=>[uniqueIndex('video_input').on(t.owner,t.fingerprint),index('video_queue').on(t.state,t.updated)]);
export const videoPosts=sqliteTable('video_posts',{
 id:text('id').primaryKey(),owner:text('owner').notNull().references(()=>users.id),family:text('family').notNull(),
 version:text('version').notNull(),job:text('job').notNull().references(()=>videoJobs.id),parent:text('parent'),
 kind:text('kind').notNull(),visibility:text('visibility').notNull(),title:text('title').notNull(),description:text('description').notNull(),
 script:text('script').notNull().default('{}'),allows:integer('allows').notNull().default(1),blocked:integer('blocked').notNull().default(0),
 created:integer('created').notNull()
},t=>[index('video_family').on(t.family,t.created),index('video_list').on(t.kind,t.visibility,t.created),index('video_parent').on(t.parent),index('video_version').on(t.version)]);
export const videoTakes=sqliteTable('video_takes',{
 id:text('id').primaryKey(),owner:text('owner').notNull().references(()=>users.id),
 version:text('version').references(()=>videoPosts.id),roomScript:text('room_script'),line:text('line').notNull(),role:text('role').notNull(),
 objectKey:text('object_key').notNull(),ms:integer('ms').notNull(),origin:text('origin').references(()=>videoPosts.id),
 scope:text('scope').notNull().default('draft'),session:text('session'),blocked:integer('blocked').notNull().default(0),created:integer('created').notNull()
},t=>[index('video_drafts').on(t.owner,t.version,t.line),index('video_temporary').on(t.origin,t.created),index('video_session').on(t.session)]);
export const videoCast=sqliteTable('video_cast',{
 post:text('post').notNull().references(()=>videoPosts.id),line:text('line').notNull(),take:text('take').notNull().references(()=>videoTakes.id),
 volume:real('volume').notNull().default(1),offset:integer('offset').notNull().default(0)
},t=>[primaryKey({columns:[t.post,t.line]}),index('video_refs').on(t.take)]);
export const videoEvents=sqliteTable('video_events',{
 id:text('id').primaryKey(),target:text('target').notNull(),actor:text('actor').notNull(),action:text('action').notNull(),detail:text('detail').notNull(),created:integer('created').notNull()
},t=>[index('video_history').on(t.target,t.action,t.created),index('video_member').on(t.actor,t.action)]);

// Only a confirmed restriction changes a public read. Keep the underlying content intact.
export function reportVisibleSQL(kind,id){
 return `NOT EXISTS(SELECT 1 FROM support_reports moderation WHERE moderation.target_kind='${kind}' AND moderation.target_id=${id} AND moderation.status IN ('removed','appealed','upheld'))`;
}
export const visibilityTables={artist_photo:'artist_photos',profile_photo:'profile_photos',fan_post:'artist_fan_posts',playlist:'playlists',crew_notice:'crew_notices'};

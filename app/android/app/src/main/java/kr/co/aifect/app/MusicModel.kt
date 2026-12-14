package kr.co.aifect.app

import coil.imageLoader
import coil.request.ImageRequest
import android.app.Application
import android.content.ComponentName
import android.net.Uri
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.*
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.core.content.ContextCompat
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import android.util.Base64

class MusicModel(app:Application):AndroidViewModel(app) {
 val api=NativeApi(app)
 internal val highlights=HighlightPlayback(api)
 internal var finishedDubbing by mutableStateOf<String?>(null)
 internal var singingEntry by mutableStateOf<Song?>(null)
 internal fun openFinishedDubbing(id:String){
  if(CurrentNavigation.safeID(id)){highlights.stop();finishedDubbing=id}
 }
 internal val highlightRoute get()=tab==0&&listenPage=="발견"||tab==2&&playMode=="browse"&&playSection=="recommended"
 internal var homeSearch by mutableStateOf(false)
 internal var rootReset by mutableIntStateOf(0)
 private var playbackCommand=0L
 internal val coverPickUpdates=mutableStateMapOf<String,CoverPickState>()
 private val savingCoverPicks=mutableStateMapOf<String,ReadScope>()
 internal fun isCoverPicked(song:Song):Boolean{
  if(!song.cover)return false
  val changed=song.originalId?.let{coverPickUpdates[it]}
  return if(changed!=null&&changed.revision>=song.coverPickRevision)changed.coverId==song.id else song.isCoverPicked
 }
 internal suspend fun readCoverPick(song:Song):CoverPickState?{
  val original=song.originalId?:return null
  val scope=readScope()
  if(scope.account==null||!song.canBePicked)return null
  val value=CoverPickState(api.call("/api/tracks/$original/cover-pick",fresh=true))
  ensureRead(scope)
  return value.takeIf{it.canManage}
 }
 internal fun changeCoverPick(song:Song,selection:CoverPickState){
  val original=song.originalId?:return
  val scope=readScope()
  if(scope.account==null||!song.canBePicked||!selection.canManage||savingCoverPicks.containsKey(original))return
  savingCoverPicks[original]=scope
  val coverId=song.id.takeUnless{it==selection.coverId}
  val path="/api/tracks/$original/cover-pick"
  fun applyPick(value:CoverPickState){
   if(!sameAccount(scope))return
   coverPickUpdates[original]=value
   collection?.takeIf{it.path?.substringBefore('?')=="/api/tracks/$original/covers"}?.let{
    browseCollection(it.title,it.path!!,it.caption,it.resultKey,it.asPage)
   }
  }
  viewModelScope.launch{
   try{
    val value=CoverPickState(api.call(path,"PUT",payload("cover_id" to coverId,"expected_revision" to selection.revision)))
    if(!sameAccount(scope))return@launch
    applyPick(value)
    notice=if(coverId==null)"PICK을 해제했습니다." else "PICK을 저장했습니다."
   }catch(e:Exception){
    if(e is CancellationException)throw e
    if(sameAccount(scope)){
     failure(e)
     if(e is ApiException&&e.status==409){
      try{readCoverPick(song)?.let(::applyPick)}catch(reload:Exception){if(reload is CancellationException)throw reload}
     }
    }
   }finally{if(savingCoverPicks[original]===scope)savingCoverPicks.remove(original)}
  }
 }
 internal var workspace by mutableStateOf<CurrentWorkspace?>(null)
 internal var playMode by mutableStateOf("song")
 internal var playSection by mutableStateOf("recommended")
 internal var communityMode by mutableStateOf("crews")
 internal fun openCurrentWorkspace(route:String,title:String){
  if(!CurrentNavigation.workspaceRoute(route)){notice="연결할 화면을 확인하지 못했어요.";return}
  if((route.startsWith("live/")||route.startsWith("voice/")||route.startsWith("support/")||route=="lounge/write"||route.endsWith("/edit")||route=="dubbing/new"||route in setOf("relations","gift-inventory"))&&!authenticated())return
  highlights.stop()
  controller?.pause();fullPlayer=false
  if(MobileExperienceRoute.valid(route)){openMobileExperience(getApplication(),route);return}
  if(route=="live/create"){openNativePerformance(getApplication(),this,"live/create");return}
  if(route=="voice/create"||route.startsWith("voice/")||route=="dubbing/new"||route.startsWith("dubbing/")){
   openNativePerformance(getApplication(),this,if(route=="voice/create")"voice" else route);return
  }
  workspace=CurrentWorkspace(route,title)
 }
 internal fun openCurrentSong(id:String){
  if(!CurrentNavigation.safeID(id))return
  viewModelScope.launch{
   // Initial account resolution precedes the home lists. Optional home prefetch
   // can continue while a shared song is opened.
   while(loading)delay(40)
   val known=(home+latest+recentCovers+singable+duetInvitations+feed).firstOrNull{it.id==id}
   if(known!=null){openSong(known);return@launch}
   val scope=readScope()
   try{val data=api.call("/api/tracks/$id",fresh=true);ensureRead(scope);openSong(Song(data.getJSONObject("track")),refreshTrack=false)}
   catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope))failure(e)}
  }
 }
 var showBilling by mutableStateOf(false)
 var showDiamonds by mutableStateOf(false)
 var billingInitialTab by mutableStateOf("premium")
 var showInventory by mutableStateOf(false)
 var showShop by mutableStateOf(false)
 internal var photoPreview by mutableStateOf<ProfilePhotoPreview?>(null)
 internal var galleryPreview by mutableStateOf<ProfileGalleryPreview?>(null)
 internal val profileImages by lazy{coil.ImageLoader.Builder(api.appContext).okHttpClient(api.client).diskCachePolicy(coil.request.CachePolicy.DISABLED).build()}
 internal var ownGallery by mutableStateOf<List<JSONObject>?>(null)
 private var ownGalleryJob:Job?=null
 private var ownGalleryAt=0L
 private var ownGalleryRevision=-1L
 internal fun refreshMyGallery(fresh:Boolean=false){
  val account=user?.optString("id")?:return
  val id=user?.optString("profile_id").orEmpty().ifBlank{ownProfile.optJSONObject("profile")?.optString("id").orEmpty()}
  if(!CurrentNavigation.safeID(id))return
  if(ownGalleryJob?.isActive==true){if(!fresh)return;ownGalleryJob?.cancel()}
  if(!fresh&&ownGallery!=null&&ownGalleryRevision==api.readRevision&&android.os.SystemClock.elapsedRealtime()-ownGalleryAt<20000)return
  val scope=readScope();val path="/api/producers/$id/gallery"
  if(ownGallery==null)api.peek(path)?.optJSONArray("photos")?.let{ownGallery=it.objects()}
  ownGalleryJob=viewModelScope.launch{try{
   val data=api.call(path,fresh=true);ensureRead(scope)
   ownGallery=data.optJSONArray("photos").objects();ownGalleryRevision=api.readRevision;ownGalleryAt=android.os.SystemClock.elapsedRealtime()
  }catch(e:Exception){if(e is CancellationException)throw e;if(user?.optString("id")==account&&e is ApiException&&e.status in listOf(401,403,404))ownGallery=null}}
 }
 var directoryKind by mutableStateOf("artists")
 var visibleChatCount by mutableIntStateOf(0)
 var playBilling:PlayBilling?=null
 var tab by mutableIntStateOf(0)
 var playlistTarget by mutableStateOf<Song?>(null)
 var feedLoading by mutableStateOf(false)
 var feedError by mutableStateOf<String?>(null)
 fun pickPlaylist(song:Song){playlistTarget=song;if(user!=null)refreshLibrary()}
 var loading by mutableStateOf(true)
 var refreshing by mutableStateOf(false)
 var error by mutableStateOf<String?>(null)
 var notice by mutableStateOf<String?>(null)
 private var restoredHomeScope:NativeReadScope?=null
 private var homeRestoreAttempted=false
 var home by mutableStateOf<List<Song>>(emptyList())
 var latest by mutableStateOf<List<Song>>(emptyList())
 var recentCovers by mutableStateOf<List<Song>>(emptyList())
 var listenPage by mutableStateOf("추천")
 var libraryPage by mutableStateOf("플레이리스트")
 var libraryReturnTab by mutableIntStateOf(0)
  private set
 var collection by mutableStateOf<MusicCollection?>(null)
 var collectionBusy by mutableStateOf(false)
 var collectionError by mutableStateOf<String?>(null)
 var searchLists by mutableStateOf<List<JSONObject>>(emptyList())
 var myTracks by mutableStateOf<List<Song>>(emptyList())
 var studioBusy by mutableStateOf(false)
 var studioEditing by mutableStateOf(false)
 var studioError by mutableStateOf<String?>(null)
 var studioData by mutableStateOf(JSONObject())
 var studioReturnTab by mutableIntStateOf(6)
 fun openStudio(){
  if(!authenticated())return
  studioReturnTab=tab.takeUnless{it==7}?:6
  showAccount=false;detail=null;selectedList=null;profile=null;fullPlayer=false
  selectTab(7);loadStudio()
 }
 fun openCrew(id:String){
  dismissMessages();profile=null;detail=null;fullPlayer=false;showAccount=false
  selectTab(3);communityMode="crews";communityCrewMode=true;communityCrewTarget=id;crewBrowsing=false
  if(CurrentNavigation.safeID(id))openCurrentWorkspace("crew/$id","크루")
 }
 var singable by mutableStateOf<List<Song>>(emptyList())
 var duetInvitations by mutableStateOf<List<Song>>(emptyList())
 var duetError by mutableStateOf<String?>(null)
 var duetLoading by mutableStateOf(false)
 private var duetRequest=0
 fun loadDuets(){
  val request=++duetRequest
  val scope=readScope();api.peek("/api/duets")?.let{if(currentRead(scope))duetInvitations=it.tracks()}
  duetLoading=true
  viewModelScope.launch{try{val tracks=api.call("/api/duets",fresh=true).tracks();ensureRead(scope);duetInvitations=tracks;duetError=null}catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)){if(e is ApiException&&e.status==401)failure(e);duetError="듀엣 목록을 불러오지 못했어요."}}finally{if(request==duetRequest)duetLoading=false}}
 }
 var feed by mutableStateOf<List<Song>>(emptyList())
 internal var communityCrewMode by mutableStateOf(false)
 internal var communityCrewTarget by mutableStateOf<String?>(null)
 internal var crewBrowsing by mutableStateOf(false)
 // A destination hint only. Every crew reopen verifies membership on the server.
 internal var lastKnownCrewId by mutableStateOf<String?>(null)
 private data class CrewPublicSnapshot(val scope:ReadScope,val at:Long,val source:String)
 private val crewPublicSnapshots=linkedMapOf<String,CrewPublicSnapshot>()
 private var crewHomeFlight:Pair<ReadScope,Deferred<JSONObject>>?=null
 private val crewDirectoryFlights=mutableMapOf<String,Pair<ReadScope,Deferred<JSONObject>>>()
 private var feedReadScope:ReadScope?=null
 private var feedRequest=0L
 var publicLists by mutableStateOf<List<JSONObject>>(emptyList())
 var people by mutableStateOf<List<JSONObject>>(emptyList())
 /** 지금 뜨는 AI 아티스트 on the home screen, the same list the web home shows. */
 var aiArtists by mutableStateOf<List<JSONObject>>(emptyList())
 var search by mutableStateOf("")
 var searchResults by mutableStateOf<List<Song>>(emptyList())
 var searchPeople by mutableStateOf<List<JSONObject>>(emptyList())
 var searching by mutableStateOf(false)
 var nextSearchOffset by mutableStateOf<Int?>(null); private set
 var searched by mutableStateOf(false)
 private var activeUser by mutableStateOf<JSONObject?>(null)
 var user:JSONObject?
  get()=activeUser
  set(value){
   if(activeUser?.optString("id")!=value?.optString("id")){
    highlights.stop();workspace=null;singingEntry=null;finishedDubbing=null;playMode="song";playSection="recommended";communityMode="crews"
    val stopPlayback=activeUser!=null
    val keepStartupHome=activeUser==null&&value!=null&&restoredHomeScope==api.catalogScope
    if(restoredHomeScope!=null&&!keepStartupHome)clearRestoredHome()
    accountGeneration++;api.invalidateReads(homeSnapshot=!keepStartupHome);clearPrivateState(stopPlayback)
    PushNotifications.bind(getApplication(),value?.optString("id"))
   }
   value?.optString("id")?.let{NativeChatCache.allow(getApplication(),it)}
   activeUser=value
  }
 var membership by mutableStateOf(JSONObject())
 var providers by mutableStateOf<List<String>>(emptyList())
 var googleClientId by mutableStateOf("")
 var emailEnabled by mutableStateOf(false)
 var likes by mutableStateOf<List<Song>>(emptyList())
 var playlists by mutableStateOf<List<JSONObject>>(emptyList())
 var follows by mutableStateOf<List<JSONObject>>(emptyList())
 // Server-confirmed follower counts for AI artist directory tiles after follow changes.
 internal val artistFollowerCounts=mutableStateMapOf<String,Int>()
 private var followRevision=0
 private var followPending=false
 var karaokeChart by mutableStateOf(false)
 var history by mutableStateOf<List<Song>>(emptyList())
 var showLogin by mutableStateOf(false)
 var loginError by mutableStateOf<String?>(null)
 var browserLoginPending by mutableStateOf(NativeSession.get(app,"ticket").isNotBlank())
 var showAccount by mutableStateOf(false)
 var showAccountSettings by mutableStateOf(false)
 var showRecordingDrafts by mutableStateOf(false)
 var accountError by mutableStateOf<String?>(null)
 var nicknameCheck by mutableStateOf<String?>(null)
 var showProfileEdit by mutableStateOf(false)
 var showRewards by mutableStateOf(false)
 var showMessages by mutableStateOf(false)
 var messagePeer by mutableStateOf<String?>(null)
 var messageCrew by mutableStateOf<String?>(null)
 var showNotifications by mutableStateOf(false)
 var unreadActivities by mutableIntStateOf(0)
 suspend fun refreshActivitySummary(){val account=user?.optString("id")?:return;val data=api.call("/api/notifications/summary",fresh=true);if(user?.optString("id")==account)unreadActivities=data.optInt("unread")}
 var unreadMessages by mutableIntStateOf(0)
 var inboxCrew by mutableStateOf<JSONObject?>(null)
 suspend fun refreshMessageSummary(){val account=user?.optString("id")?:return;val d=api.call("/api/dm/summary");if(user?.optString("id")==account){unreadMessages=d.optInt("unread");inboxCrew=d.optJSONObject("crew")}}
 fun openCrewMessages(cid:String){
  if(!authenticated())return
  dismissProfile();messageSourceProfile=null;showMessages=false
  selectTab(5);messageCrew=cid
 }
 var ownProfile by mutableStateOf(JSONObject())
 var ownDashboard by mutableStateOf<JSONObject?>(null)
 var ownDashboardLoading by mutableStateOf(false)
 var ownDashboardError by mutableStateOf<String?>(null)
 private var ownDashboardJob:Job?=null
 private var ownDashboardRevision=-1L
 private var ownDashboardAt=0L
 fun refreshMyDashboard(fresh:Boolean=false){
  if(user==null)return
  refreshMyGallery(fresh)
  if(ownDashboardJob?.isActive==true){if(!fresh)return;ownDashboardJob?.cancel()}
  if(!fresh&&ownDashboard!=null&&ownDashboardRevision==api.readRevision&&android.os.SystemClock.elapsedRealtime()-ownDashboardAt<20000)return
  val scope=readScope();ownDashboardLoading=ownDashboard==null;ownDashboardError=null
  ownDashboardJob=viewModelScope.launch{
   try{
    if(ownProfile.optJSONObject("profile")==null)loadOwnProfile()
    val id=ownProfile.optJSONObject("profile")?.optString("id").orEmpty()
    if(!CurrentNavigation.safeID(id))return@launch
    val path="/api/producers/$id?dashboard=1"
    if(ownDashboard==null)api.peek(path)?.let{if(currentRead(scope))ownDashboard=it}
    val data=api.call(path,fresh=true);ensureRead(scope)
    check(data.optJSONObject("profile")?.optString("user_id")==scope.account){"내 프로필을 다시 확인해주세요."}
    ownDashboard=data;ownDashboardRevision=api.readRevision;ownDashboardAt=android.os.SystemClock.elapsedRealtime()
    if(ownGallery==null&&data.has("gallery"))ownGallery=data.optJSONArray("gallery").objects()
   }catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)){ownDashboardError=e.message;if(e is ApiException&&e.status in listOf(401,403,404))ownDashboard=null}}
   finally{if(sameAccount(scope))ownDashboardLoading=false}
  }
 }
 var pendingTrackDelete by mutableStateOf<Song?>(null)
 var trackContentRevision by mutableIntStateOf(0)
 fun ownsTrack(song:Song):Boolean=user?.optString("id")?.takeIf{it.isNotBlank()}?.let{it==song.raw.optString("user_id")}==true
 fun requestTrackDelete(song:Song){if(ownsTrack(song))pendingTrackDelete=song}
 fun editProfile(){if(!authenticated())return;showProfileEdit=true;ownProfileJob?.cancel();ownProfileJob=viewModelScope.launch{try{loadOwnProfile()}catch(e:Exception){if(e is CancellationException)throw e;failure(e)}}}
 suspend fun loadOwnProfile(fresh:Boolean=false){
  if(user==null)return
  val scope=readScope()
  if(!fresh)api.peek("/api/me/profile")?.let{if(currentRead(scope))ownProfile=it}
  try{val data=api.call("/api/me/profile",fresh=true);ensureRead(scope);ownProfile=data}catch(e:Exception){if(sameAccount(scope)&&e is ApiException&&e.status in listOf(403,404))ownProfile=JSONObject();throw e}
 }
 fun saveProfile(name:String,bio:String,image:Uri?,done:()->Unit)=action{
  api.call("/api/me/profile","PUT",payload("name" to name,"bio" to bio))
  if(image!=null)api.profileImage(image)
  loadMe();loadOwnProfile(fresh=true);refreshMyDashboard(fresh=true);done();notice="프로필을 저장했어요."
 }
 fun singTarget(song:Song,sing:(Song)->Unit)=action{
  if(song.openDuetFor(user?.optString("id"))){sing(song);return@action}
  val id=if(song.cover)song.raw.optString("original_id") else song.id
  val original=Song(api.call("/api/tracks/$id",fresh=true).getJSONObject("track"))
  if(original.raw.optBoolean("karaoke_ready"))sing(original) else notice="이 곡은 아직 부르기를 준비하고 있어요."
 }
 fun deleteCover(song:Song)=deleteOwnTrack(song)
 fun deleteOwnTrack(song:Song)=action{
  check(ownsTrack(song)){"내가 올린 곡만 삭제할 수 있어요."}
  val account=user?.optString("id")
  api.call("/api/uploads/${song.id}","DELETE")
  if(user?.optString("id")!=account)return@action
  val remove: (List<Song>) -> List<Song> = { list ->list.filterNot{it.id==song.id}}
  myTracks=remove(myTracks);home=remove(home);latest=remove(latest);recentCovers=remove(recentCovers);feed=remove(feed);singable=remove(singable);duetInvitations=remove(duetInvitations)
  likes=remove(likes);history=remove(history);searchResults=remove(searchResults);listSongs=remove(listSongs);profileSongs=remove(profileSongs);profileCovers=remove(profileCovers);rankTracks=remove(rankTracks)
  collection=collection?.let{it.copy(tracks=remove(it.tracks))}
  ownDashboard=ownDashboard?.let{data->JSONObject(data.toString()).apply{listOf("tracks","covers").forEach{key->put(key,JSONArray(data.optJSONArray(key).objects().filterNot{it.optString("id")==song.id}))}}}
  controller?.let{player->for(i in player.mediaItemCount-1 downTo 0)if(player.getMediaItemAt(i).mediaId==song.id)player.removeMediaItem(i)}
  songs.remove(song.id);if(detail?.id==song.id)detail=null
  pendingTrackDelete=null;trackContentRevision++;notice=if(song.cover)"커버곡을 삭제했어요." else "음원을 삭제했어요."
  refreshLibrary(fresh=true);refreshMyDashboard(fresh=true);if(tab==7)loadStudio()
 }
 var busy by mutableStateOf(false)
 private var detailState by mutableStateOf<Song?>(null)
 var detail:Song?
  get()=detailState
  set(value){
   if(value==null){detailJob?.cancel();detailBusy=false}
   detailState=value
  }
 var showGifts by mutableStateOf(false)
 var giftTarget by mutableStateOf<Song?>(null)
 var giftPerson by mutableStateOf<JSONObject?>(null)
 internal var giftDubbingId by mutableStateOf<String?>(null)
 fun openPersonGift(person:JSONObject,dubbingId:String?=null){if(!authenticated())return;giftTarget=null;giftPerson=person;giftDubbingId=dubbingId;showGifts=true}
 fun openGifts(song:Song?=null){if(!authenticated())return;giftPerson=null;giftDubbingId=null;giftTarget=song;showGifts=true}
 var detailBusy by mutableStateOf(false)
 var comments by mutableStateOf<List<JSONObject>>(emptyList())
 private var selectedListState by mutableStateOf<JSONObject?>(null)
 var selectedList:JSONObject?
  get()=selectedListState
  set(value){
   if(value==null){listJob?.cancel();listLoading=false}
   selectedListState=value
  }
 var listSongs by mutableStateOf<List<Song>>(emptyList())
 var listLoading by mutableStateOf(false)
 var profile by mutableStateOf<JSONObject?>(null)
 var profileSongs by mutableStateOf<List<Song>>(emptyList())
 var profileCovers by mutableStateOf<List<Song>>(emptyList())
 var profileFollowers by mutableIntStateOf(0)
 var profileLoading by mutableStateOf(false)
 var profileError by mutableStateOf<String?>(null)
 private data class ProfilePage(val person:JSONObject,val tracks:List<Song>,val covers:List<Song>,val followers:Int)
 private var profileJob:Job?=null
 private var retryProfileLoad:(()->Unit)?=null
 private val profileCache=linkedMapOf<String,Pair<Long,ProfilePage>>()
 private var messageSourceProfile:ProfilePage?=null
 val messagesReturnToProfile get()=messageSourceProfile!=null
 private fun profilePage()=profile?.let{ProfilePage(it,profileSongs,profileCovers,profileFollowers)}
 private fun displayProfile(page:ProfilePage){profile=page.person;profileSongs=page.tracks;profileCovers=page.covers;profileFollowers=page.followers;detail=null}
 fun dismissProfile(){profileRequest++;profileJob?.cancel();profileJob=null;profile=null;profileLoading=false;profileError=null}
 fun retryProfile(){retryProfileLoad?.invoke()}
 fun openMessages(peerId:String?=null){
  if(!authenticated())return
  if(tab!=5&&!showMessages)messageSourceProfile=profilePage()
  if(tab==5)messageSourceProfile=null
  dismissProfile();messageCrew=null;messagePeer=peerId;showMessages=tab!=5
 }
 fun dismissMessages(){
  dismissProfile();showMessages=false;messagePeer=null;messageCrew=null
  messageSourceProfile?.let{displayProfile(it)};messageSourceProfile=null
 }
 var current by mutableStateOf<Song?>(null)
 var playing by mutableStateOf(false)
 var buffering by mutableStateOf(false)
 var position by mutableLongStateOf(0)
 var duration by mutableLongStateOf(0)
 var shuffle by mutableStateOf(false)
 var repeat by mutableIntStateOf(0)
 var playerError by mutableStateOf<String?>(null)
 var playbackBitrateKbps by mutableIntStateOf(0)
 var playbackPreview by mutableStateOf(false)
 var playbackHighQualityPending by mutableStateOf(false)
 val playbackQualityLabel get()=if(playbackBitrateKbps==0)null else "${if(playbackPreview)"60초 미리 듣기 · " else ""}AAC ${playbackBitrateKbps}kbps${if(playbackHighQualityPending)" · 고음질 준비 중" else ""}"
 var fullPlayer by mutableStateOf(false)
 var miniLyricsOpen by mutableStateOf(false)
 var lyric by mutableStateOf("")
 var lyricRows by mutableStateOf<List<Pair<Double,String>>>(emptyList())
 var lyricsAccess by mutableStateOf("line")
 var controller:MediaController?=null
 var rankOpen by mutableStateOf(false)
 var rankPeriod by mutableStateOf("today")
 var rankKind by mutableStateOf("tracks")
 var rankOriginal by mutableStateOf<Song?>(null)
 var rankGenre by mutableStateOf("전체")
 var rankQuery by mutableStateOf("")
 var rankTracks by mutableStateOf<List<Song>>(emptyList())
 var rankSingers by mutableStateOf<List<JSONObject>>(emptyList())
 var rankBusy by mutableStateOf(false)
 var rankError by mutableStateOf<String?>(null)
 var rankHighlights by mutableStateOf<Map<String,Song?>>(emptyMap())
 var highlightsBusy by mutableStateOf(false)
 var highlightsError by mutableStateOf<String?>(null)
 private var rankJob:Job?=null
 private var highlightsJob:Job?=null
 private val songs=mutableMapOf<String,Song>()
 private var searchJob:Job?=null
 private var detailJob:Job?=null
 private var feedJob:Job?=null
 private var collectionJob:Job?=null
 private var studioJob:Job?=null
 private var libraryJob:Job?=null
 private var ownProfileJob:Job?=null
 private var listJob:Job?=null
 private var originalJob:Job?=null
 private var authJob:Job?=null
 private var accountGeneration=0L
 private var mutationRevision=0L
 private var collectionRequest=0L
 private var rankingRequest=0L
 private var listRequest=0L
 private var profileRequest=0L
 private var displayedFeedPath:String?=null
 private var displayedRankPath:String?=null
 private var displayedSearchPath:String?=null
 private data class ReadScope(val account:String?,val generation:Long,val mutation:Long,val apiRevision:Long)
 private fun readScope()=ReadScope(user?.optString("id"),accountGeneration,mutationRevision,api.readRevision)
 private fun sameAccount(scope:ReadScope)=scope.account==user?.optString("id")&&scope.generation==accountGeneration
 private fun currentRead(scope:ReadScope)=sameAccount(scope)&&scope.mutation==mutationRevision&&scope.apiRevision==api.readRevision
 private suspend fun ensureRead(scope:ReadScope){currentCoroutineContext().ensureActive();if(!currentRead(scope))throw CancellationException("A newer account or action replaced this read")}
 private fun clearPrivateState(stopPlayback:Boolean){
  coverPickUpdates.clear();savingCoverPicks.clear()
  duetRequest++;duetLoading=false
  listOf(ownDashboardJob,libraryJob,ownProfileJob,listJob,studioJob,profileJob,detailJob,feedJob,searchJob,collectionJob,rankJob,highlightsJob,originalJob).forEach{it?.cancel()}
  likes=emptyList();playlists=emptyList();history=emptyList();follows=emptyList();ownProfile=JSONObject();myTracks=emptyList();ownDashboard=null;ownDashboardLoading=false;ownDashboardError=null;ownDashboardRevision=-1L;pendingTrackDelete=null
  membership=JSONObject();followRevision++;followPending=false
  selectedList=null;listSongs=emptyList();listLoading=false;playlistTarget=null;collection=null;collectionBusy=false;collectionError=null
  detail=null;comments=emptyList();detailBusy=false;profile=null;profileSongs=emptyList();profileCovers=emptyList();profileFollowers=0
  profileCache.clear();retryProfileLoad=null;profileLoading=false;profileError=null;messageSourceProfile=null
  showNotifications=false;unreadActivities=0;showDiamonds=false;showMessages=false;messagePeer=null;messageCrew=null;unreadMessages=0;inboxCrew=null;showProfileEdit=false;showAccountSettings=false;showRecordingDrafts=false;showRewards=false;showGifts=false;giftTarget=null;giftPerson=null
  showAccount=false;showInventory=false;showShop=false;photoPreview=null;galleryPreview=null;ownGalleryJob?.cancel();ownGallery=null;ownGalleryAt=0;ownGalleryRevision=-1;profileImages.memoryCache?.clear();accountError=null;nicknameCheck=null;studioBusy=false;studioError=null;studioData=JSONObject()
  feed=emptyList();feedFilter="전체";feedLoading=false;feedError=null;displayedFeedPath=null
  feedRequest++;feedReadScope=null;communityCrewMode=false;communityCrewTarget=null;crewBrowsing=false;lastKnownCrewId=null
  invalidateCrewPreviews()
  nextSearchOffset=null;search="";searchResults=emptyList();searchPeople=emptyList();searchLists=emptyList();searching=false;searched=false;displayedSearchPath=null
  rankOpen=false;rankTracks=emptyList();rankSingers=emptyList();rankHighlights=emptyMap();rankBusy=false;highlightsBusy=false;displayedRankPath=null
  collectionRequest++;rankingRequest++;listRequest++;profileRequest++
  resetLyrics();if(stopPlayback)closePlayer()
  SongAdBreaks.configure(getApplication(),null,0)
 }
 private var lyricUntil=-1.0
 private var lyricFrom=-1.0
 private var lyricId=""
 private var lyricExpiry=Long.MAX_VALUE
 var feedFilter by mutableStateOf("전체")
    private set
 @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
 private val future=MediaController.Builder(app,SessionToken(app,ComponentName(app,PlaybackService::class.java))).setListener(object:MediaController.Listener{override fun onExtrasChanged(controller:MediaController,extras:android.os.Bundle){syncPlayer()}}).buildAsync()

 private var visible=false
 private var progressJob:Job?=null
 fun playbackVisible(value:Boolean){visible=value;if(!value)highlights.stop();updateProgress()}
 private fun updateProgress(){syncPlayer();if(visible&&controller?.isPlaying==true){if(progressJob?.isActive!=true)progressJob=viewModelScope.launch{while(isActive){delay(350);syncPlayer()}}}else{progressJob?.cancel();progressJob=null}}
 init {
  future.addListener({
   runCatching { controller=future.get();controller?.addListener(object:Player.Listener {
    override fun onEvents(player:Player,events:Player.Events) {
     if(player.playWhenReady&&highlights.activeKey!=null)highlights.stop()
     updateProgress()
    }
    override fun onPlayerError(e:PlaybackException) { playerError="재생을 시작하지 못했어요. 네트워크를 확인하고 다시 시도해주세요.";notice=playerError }
   });updateProgress() }.onFailure { notice="플레이어를 준비하지 못했어요. 앱을 다시 열어주세요." }
  },ContextCompat.getMainExecutor(app))
  refresh()
 }
 private fun syncPlayer() {
  val c=controller?:return
  playing=c.isPlaying;buffering=c.playbackState==Player.STATE_BUFFERING
  position=c.currentPosition.coerceAtLeast(0);duration=c.duration.coerceAtLeast(0);shuffle=c.shuffleModeEnabled;repeat=c.repeatMode
  val item=c.currentMediaItem
  val quality=c.sessionExtras
  val qualityCurrent=item?.localConfiguration?.uri?.toString()?.let{it==quality.getString("playback_uri")}==true
  playbackBitrateKbps=if(qualityCurrent)quality.getInt("bitrate_kbps").takeIf{it in listOf(128,256)}?:0 else 0
  playbackPreview=qualityCurrent&&quality.getBoolean("preview")
  playbackHighQualityPending=qualityCurrent&&quality.getBoolean("high_quality_pending")
  current=if(item==null)null else songs[item.mediaId]?.takeUnless{item.isDubbingEdition()} ?: item.mediaMetadata.extras?.getString("song")?.let { runCatching { Song(JSONObject(it)) }.getOrNull() } ?: Song(JSONObject().apply{
   put("id",item.mediaId);put("title",item.mediaMetadata.title);put("artist",item.mediaMetadata.artist)
  })
 }
 fun authenticated():Boolean { if(user==null){showLogin=true;return false};return true }
 fun openPush(kind:String,target:String,recipient:String){
  if(user?.optString("id")!=recipient||!Regex("[a-zA-Z0-9-]{1,80}").matches(target))return
  if(kind=="dm")openMessages(target)
  else if(kind=="crew")openCrewMessages(target)
  else if(kind=="person_gift")openProfile(target)
  else if(kind in setOf("comment","gift"))action{
   val song=api.call("/api/tracks/$target",fresh=true).optJSONObject("track")?:return@action
   if(user?.optString("id")==recipient)openSong(Song(song))
  }
 }
 fun action(block:suspend ()->Unit) {
  if(busy)return
  busy=true;if(showLogin)loginError=null;mutationRevision++;profileCache.clear()
  viewModelScope.launch { try{block()}catch(e:Exception){if(e is CancellationException)throw e;failure(e)}finally{busy=false} }
 }
 private fun failure(e:Exception) {
  if(e is ApiException && e.status==401){clearRestoredHome();user=null;showLogin=true}
  notice=e.message?: "연결을 확인하고 다시 시도해주세요."
  if(showLogin)loginError=notice
 }
 fun refresh() {
  if(refreshing)return
  viewModelScope.launch {
   refreshing=true;error=null
   try{
    restoreHome();hydratePublic()
    try{loadMe(loadPrivate=false,loadGallery=false)}catch(e:Exception){if(e is CancellationException)throw e;failure(e);error="계정 상태를 불러오지 못했어요."}
    if(restoredHomeScope!=null&&restoredHomeScope!=api.catalogScope)clearRestoredHome()
    val scope=readScope();hydratePublic()
    suspend fun update(path:String,prefetch:Boolean=false,apply:(JSONObject)->Unit){
     try{val data=api.call(path,fresh=true,prefetch=prefetch);ensureRead(scope);apply(data)}catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)){if(e is ApiException&&e.status in listOf(401,403,404)&&CatalogSnapshot.accepts(path))clearRestoredHome();if(e is ApiException&&e.status==401)failure(e);error=e.message}}
    }
    supervisorScope {
     listOf(
      async{update("/api/catalog?section=tracks&chart=top"){home=it.tracks()}},
      async{update("/api/catalog?section=tracks&limit=40"){latest=it.tracks()}}
     ).awaitAll()
    }
    // Give the first screen the connection slots before library, profile, and
    // discovery prefetch. Slow optional lists must not keep Home loading.
    ensureRead(scope);loading=false
    if(user!=null)refreshLibrary(fresh=true,prefetch=true)
    supervisorScope {
     listOf(
      async{update("/api/community?kind=cover",prefetch=true){recentCovers=it.tracks()}},
      async{update("/api/duets",prefetch=true){duetInvitations=it.tracks();duetError=null}},
      async{update("/api/karaoke",prefetch=true){singable=it.tracks()}},
      async{val path=communityPath(feedFilter);update(path,prefetch=true){if(communityPath(feedFilter)==path){feed=it.tracks();displayedFeedPath=path}}},
      async{update("/api/playlists?sort=popular",prefetch=true){publicLists=it.optJSONArray("playlists").objects()}},
      async{update("/api/catalog?section=producers&limit=20",prefetch=true){people=it.optJSONArray("producers").objects()}},
      async{update("/api/catalog?section=artists",prefetch=true){aiArtists=it.optJSONArray("artists").objects()}}
     ).awaitAll()
    }
   }finally{loading=false;refreshing=false}
  }
 }
 private fun clearRestoredHome(){if(restoredHomeScope!=null){home=emptyList();latest=emptyList();restoredHomeScope=null}}
 private suspend fun restoreHome(){
  if(homeRestoreAttempted)return
  homeRestoreAttempted=true
  val scope=readScope();val diskScope=api.catalogScope
  suspend fun restore(path:String,apply:(JSONObject)->Unit){
   val saved=api.homeSnapshot(path)
   ensureRead(scope)
   if(diskScope!=api.catalogScope)return
   if(saved!=null){restoredHomeScope=diskScope;apply(saved)}
  }
  restore("/api/catalog?section=tracks&chart=top"){home=it.tracks()}
  restore("/api/catalog?section=tracks&limit=40"){latest=it.tracks()}
 }
 private fun hydratePublic(){
  api.peek("/api/catalog?section=tracks&chart=top")?.let{home=it.tracks()}
  api.peek("/api/catalog?section=tracks&limit=40")?.let{latest=it.tracks()}
  api.peek("/api/community?kind=cover")?.let{recentCovers=it.tracks()}
  api.peek("/api/duets")?.let{duetInvitations=it.tracks()}
  api.peek("/api/playlists?sort=popular")?.let{publicLists=it.optJSONArray("playlists").objects()}
  api.peek("/api/catalog?section=producers&limit=20")?.let{people=it.optJSONArray("producers").objects()}
  api.peek("/api/catalog?section=artists")?.let{aiArtists=it.optJSONArray("artists").objects()}
 }
 suspend fun loadMe(loadPrivate:Boolean=true,loadGallery:Boolean=true){
  val generation=accountGeneration
  val me=api.call("/api/me",fresh=true);currentCoroutineContext().ensureActive();if(generation!=accountGeneration)throw CancellationException("Account changed while loading its state")
  val nextMembership=me.optJSONObject("membership")?:JSONObject()
  if(user?.optString("id")==me.optJSONObject("user")?.optString("id")&&membership.optLong("premium_until")!=nextMembership.optLong("premium_until")){api.invalidateReads();profileCache.clear();resetLyrics()}
  if(me.optJSONObject("user")==null&&NativeSession.cookie(getApplication()).isNotBlank())clearRestoredHome()
  user=me.optJSONObject("user");membership=nextMembership
  if(user!=null&&loadGallery)refreshMyGallery()
  SongAdBreaks.configure(getApplication(),user?.optString("id"),membership.optLong("premium_until",0))
  providers=me.optJSONArray("providers")?.let { a->(0 until a.length()).map { a.getString(it) } }?:emptyList()
  emailEnabled=me.optBoolean("emailEnabled")
  googleClientId=me.optString("googleClientId","")
  if(user!=null&&loadPrivate)loadLibrary(fresh=true)
 }
 suspend fun loadLibrary(fresh:Boolean=false,prefetch:Boolean=false){
  if(user==null)return
  val scope=readScope();val revision=followRevision
  fun apply(path:String,data:JSONObject){if(!currentRead(scope))return;when(path){
   "/api/library"->{likes=data.tracks("likes");playlists=data.optJSONArray("collections").objects();if(revision==followRevision&&!followPending)follows=data.optJSONArray("follows").objects()}
   "/api/history"->history=data.tracks()
   "/api/me/profile"->{ownProfile=data;if(tab==6)refreshMyDashboard()}
  }}
  val paths=listOf("/api/library","/api/history","/api/me/profile")
  if(!fresh)paths.forEach{path->api.peek(path)?.let{apply(path,it)}}
  supervisorScope {
   paths.map { path -> async {
    try { val data=api.call(path,fresh=fresh,prefetch=prefetch);ensureRead(scope);apply(path,data) }
    catch(e:Exception) {
     if(e is CancellationException)throw e
     if(sameAccount(scope)) {
      if(e is ApiException&&e.status in listOf(403,404))when(path) {
       "/api/library"->{likes=emptyList();playlists=emptyList();follows=emptyList()}
       "/api/history"->history=emptyList()
       "/api/me/profile"->ownProfile=JSONObject()
      }
      failure(e)
     }
    }
   }}.awaitAll()
  }
 }
 fun refreshLibrary(fresh:Boolean=false,prefetch:Boolean=false){
  if(user==null)return
  if(libraryJob?.isActive==true){if(!fresh)return;libraryJob?.cancel()}
  libraryJob=viewModelScope.launch{try{loadLibrary(fresh,prefetch)}catch(e:Exception){if(e is CancellationException)throw e;failure(e)}}
 }
 fun selectTab(index:Int) {
  highlights.stop()
  if(collection?.asPage==true)dismissCollection()
  tab=if(index==1)0 else index
  if(index==1)listenPage="발견"
  if(index in listOf(4,6) && user!=null)refreshLibrary()
  if(index==6&&user!=null)refreshMyDashboard()
  if(index==5){messagePeer=null;messageCrew=null}
 }
 internal fun selectRootTab(index:Int) {
  if(index==tab||index==0&&highlightRoute){
   if(index==2){playMode="song";playSection="recommended"}
   if(index==3)communityMode="crews"
   rootReset++
  }
  if(index==0){listenPage="추천";homeSearch=false}
  selectTab(index)
 }
 fun library(page:String){if(tab!=4)libraryReturnTab=tab;libraryPage=page;selectTab(4)}
 fun leaveLibrary(){selectTab(libraryReturnTab)}
 fun showCollection(title:String,tracks:List<Song>,caption:String="",twoLineRows:Boolean=false){
  collectionRequest++;collectionJob?.cancel();collectionBusy=false;collectionError=null;collection=MusicCollection(title,caption,tracks,asPage=true,twoLineRows=twoLineRows)
 }
 fun dismissCollection(){collectionRequest++;collectionJob?.cancel();collection=null;collectionBusy=false;collectionError=null}
 fun browseCollection(title:String,path:String,caption:String="",resultKey:String="tracks",asPage:Boolean=false){
  collectionJob?.cancel();val request=++collectionRequest;val scope=readScope()
  val cached=api.peek(path)?.tracks(resultKey)
  val retained=collection?.takeIf{it.path==path&&it.resultKey==resultKey}?.tracks
  collection=MusicCollection(title,caption,cached?:retained?:emptyList(),path,resultKey,asPage);collectionBusy=true;collectionError=null
  collectionJob=viewModelScope.launch {
   try{val tracks=api.call(path,fresh=true).tracks(resultKey);ensureRead(scope);if(request==collectionRequest)collection=MusicCollection(title,caption,tracks,path,resultKey,asPage)}
   catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)&&request==collectionRequest){if(e is ApiException&&e.status==401)failure(e);if(e is ApiException&&e.status in listOf(403,404))collection=collection?.copy(tracks=emptyList());collectionError=e.message?:"음악을 불러오지 못했어요."}}
   finally{if(sameAccount(scope)&&request==collectionRequest)collectionBusy=false}
  }
 }
 fun openRanking(period:String="today",original:Song?=null,chart:Boolean=false){
  karaokeChart=chart
  detail=null;rankOpen=true;rankPeriod=if(chart)period else "all";rankKind="tracks";rankOriginal=if(chart)original else null;rankGenre="전체";rankQuery="";loadRankings()
 }
 fun dismissRanking(){rankingRequest++;rankOpen=false;rankJob?.cancel();rankBusy=false}
 private fun rankingPath()="/api/cover-rankings?"+(if(karaokeChart)"period=$rankPeriod&kind=$rankKind&include_unranked=1" else "view=ranking&kind=$rankKind")+
  (rankOriginal?.let{"&original_id=${it.id}"}?:"")+
  (if(rankGenre=="전체")"" else "&genre="+URLEncoder.encode(rankGenre,"UTF-8"))+
  (if(rankQuery.isBlank())"" else "&q="+URLEncoder.encode(rankQuery.trim(),"UTF-8"))
 fun loadRankings(debounce:Boolean=false,refreshing:Boolean=false){
  rankJob?.cancel();val request=++rankingRequest;val scope=readScope();val path=rankingPath()
  if(!refreshing){
   val cached=api.peek(path)
   if(cached!=null){rankTracks=cached.tracks();rankSingers=cached.optJSONArray("singers").objects()}
   else if(displayedRankPath!=path){rankTracks=emptyList();rankSingers=emptyList()}
   displayedRankPath=path;rankBusy=true;rankError=null
  }
  rankJob=viewModelScope.launch {
   try{if(debounce)delay(350);val r=api.call(path,fresh=true);ensureRead(scope);if(request==rankingRequest&&rankingPath()==path){rankTracks=r.tracks();rankSingers=r.optJSONArray("singers").objects();rankError=null}}
   catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)&&request==rankingRequest){if(e is ApiException&&e.status==401)failure(e);if(e is ApiException&&e.status in listOf(403,404)){rankTracks=emptyList();rankSingers=emptyList()};if(!refreshing)rankError=e.message?:"랭킹을 불러오지 못했어요."}}
   finally{if(sameAccount(scope)&&request==rankingRequest)rankBusy=false}
  }
 }
 fun loadRankHighlights(){
  highlightsJob?.cancel();val scope=readScope();highlightsBusy=true;highlightsError=null
  val periods=listOf("today","week","month","all")
  periods.forEach{period->api.peek("/api/cover-rankings?period=$period&limit=1")?.let{rankHighlights=rankHighlights+(period to it.tracks().firstOrNull())}}
  highlightsJob=viewModelScope.launch {
   try{val result=coroutineScope{periods.map{period->async{period to api.call("/api/cover-rankings?period=$period&limit=1",fresh=true).tracks().firstOrNull()}}.awaitAll().toMap()};ensureRead(scope);rankHighlights=result}
   catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)){if(e is ApiException&&e.status==401)failure(e);highlightsError="인기 커버를 불러오지 못했어요."}}
   finally{if(isActive&&sameAccount(scope))highlightsBusy=false}
  }
 }
 fun followPerson(id:String)=toggleFollow("producer",id)
 fun followArtist(id:String)=toggleFollow("artist",id)
 private fun toggleFollow(kind:String,id:String){
  if(!authenticated()||busy)return
  action {
   val scope=readScope();val old=follows;val following=old.any{it.optString("target_id")==id&&it.optString("kind")==kind};val oldCount=profileFollowers
   followRevision++;followPending=true
   follows=if(following)old.filterNot{it.optString("target_id")==id&&it.optString("kind")==kind}else old+payload("target_id" to id,"kind" to kind,"name" to (profile?.optString("name")?:""))
   if(profile?.optString("id")==id)profileFollowers=(oldCount+if(following)-1 else 1).coerceAtLeast(0)
   try{
    val d=api.call("/api/${kind}s/$id/follow",if(following)"DELETE" else "PUT")
    if(sameAccount(scope)){d.optJSONObject("profile")?.let{p->follows=follows.map{if(it.optString("target_id")==id&&it.optString("kind")==kind)JSONObject(p.toString()).put("kind",kind).put("target_id",id)else it}};if(profile?.optString("id")==id&&d.has("followers"))profileFollowers=d.optInt("followers");if(kind=="artist"&&d.has("followers"))artistFollowerCounts[id]=d.optInt("followers")}
   }catch(e:Exception){if(sameAccount(scope)){follows=old;if(profile?.optString("id")==id)profileFollowers=oldCount};throw e}finally{if(sameAccount(scope)){followPending=false;followRevision++}}
  }
 }
 fun reportComment(comment:JSONObject,reason:String,details:String,onDone:()->Unit){if(!authenticated())return;val song=detail?:return;action {
  api.call("/api/comments/${comment.getString("id")}/report","POST",payload("reason" to reason,"details" to details))
  val updated=api.call("/api/tracks/${song.id}/comments",fresh=true).optJSONArray("comments").objects()
  if(detail?.id==song.id)comments=updated
  onDone();notice="신고가 접수됐어요. 운영자가 확인할게요."
 }}
 fun openCovers(song:Song){detail=null;browseCollection("${song.title} · 다른 목소리","/api/tracks/${song.id}/covers?promote_pick=1","같은 원곡을 각자의 목소리로 부른 커버곡","covers")}
 fun openOriginal(song:Song){
  originalJob?.cancel();val scope=readScope()
  originalJob=viewModelScope.launch{try{val original=Song(api.call("/api/tracks/${song.raw.getString("original_id")}",fresh=true).getJSONObject("track"));ensureRead(scope);openSong(original)}catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope))failure(e)}}
 }
 fun loadStudio(){
  if(!authenticated())return
  studioJob?.cancel();val scope=readScope();studioBusy=true;studioError=null
  studioJob=viewModelScope.launch {
   try{
    val data=api.call("/api/studio",fresh=true);ensureRead(scope);studioData=data;val profile=data.optJSONObject("producer");val artists=data.optJSONArray("artists").objects()
    myTracks=data.tracks().map {t->Song(JSONObject(t.raw.toString()).apply{
     put("user_id",user?.optString("id"));put("producer",profile?.optString("name")?:user?.optString("name"));put("producer_id",profile?.optString("id")?:"")
     put("artist",if(t.cover)profile?.optString("name") else artists.find{it.optString("id")==t.raw.optString("artist_id")}?.optString("name")?:"")
    })}
   }catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)){if(e is ApiException&&e.status==401)failure(e);studioError=e.message}}
   finally{if(isActive&&sameAccount(scope))studioBusy=false}
  }
 }
 private fun displaySearch(path:String,data:JSONObject){
  searchResults=data.tracks();nextSearchOffset=searchResults.size.takeIf{it>0&&data.optBoolean("has_more")};searchPeople=data.optJSONArray("producers").objects().map{JSONObject(it.toString()).put("profile_kind","producer")}+data.optJSONArray("artists").objects().map{JSONObject(it.toString()).put("profile_kind","artist")}
  searchLists=data.optJSONArray("playlists").objects();displayedSearchPath=path;searched=true
 }
 fun searchFor(value:String){
  search=value;searchJob?.cancel();nextSearchOffset=null
  if(value.isBlank()){searching=false;searched=false;searchResults=emptyList();searchPeople=emptyList();searchLists=emptyList();displayedSearchPath=null;return}
  val scope=readScope();val path="/api/search?q="+URLEncoder.encode(value,"UTF-8");val cached=api.peek(path)
  if(cached!=null)displaySearch(path,cached)else if(displayedSearchPath!=path){searchResults=emptyList();searchPeople=emptyList();searchLists=emptyList();searched=false}
  searching=true
  searchJob=viewModelScope.launch {
   try{delay(350);val data=api.call(path);ensureRead(scope);if(search==value)displaySearch(path,data)}
   catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)&&search==value)failure(e)}
   finally {if(isActive&&sameAccount(scope)&&search==value)searching=false}
  }
 }
 fun loadMoreSearchTracks(){
  val offset=nextSearchOffset?:return
  val path=displayedSearchPath?:return
  if(searching)return
  val scope=readScope()
  searching=true
  searchJob=viewModelScope.launch{
   try{
    val page=api.call("$path&offset=$offset")
    ensureRead(scope)
    if(displayedSearchPath==path){
     val songs=page.tracks()
     searchResults=(searchResults+songs).distinctBy{it.id}
     nextSearchOffset=(offset+songs.size).takeIf{songs.isNotEmpty()&&page.optBoolean("has_more")}
    }
   }catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope))failure(e)}
   finally{if(isActive&&sameAccount(scope)&&displayedSearchPath==path)searching=false}
  }
 }
 fun community(filter:String,refresh:Boolean=false){
  if(filter=="팔로잉"&&!authenticated())return
  val scope=readScope();val path=communityPath(filter);val cached=api.peek(path)
  if(!refresh&&feedFilter==filter&&displayedFeedPath==path&&feedJob?.isActive==true&&feedReadScope==scope)return
  feedFilter=filter;feedJob?.cancel();val request=++feedRequest;feedReadScope=scope
  if(cached!=null)feed=cached.tracks()else if(displayedFeedPath!=path)feed=emptyList()
  displayedFeedPath=path;feedLoading=feed.isEmpty();feedError=null
  feedJob=viewModelScope.launch {try{val result=api.call(path,fresh=refresh).tracks();ensureRead(scope);if(request==feedRequest&&feedFilter==filter)feed=result}catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)&&request==feedRequest&&feedFilter==filter){if(e is ApiException&&e.status==401)failure(e);if(e is ApiException&&e.status in listOf(403,404))feed=emptyList();feedError=e.message?:"음악을 불러오지 못했어요."}}finally{if(request==feedRequest&&sameAccount(scope)&&feedFilter==filter)feedLoading=false}}
 }
 internal fun peekCrewDirectory(query:String="")=peekCrewPublic("directory:"+query.take(80))
 internal fun peekCrewDetail(id:String):JSONObject? {
  peekCrewPublic("detail:$id")?.let{return it}
  // A crew card already contains safe name/level/count metadata for its next screen.
  crewPublicSnapshots.keys.filter{it.startsWith("directory:")}.toList().forEach{key->
   peekCrewPublic(key)?.optJSONArray("crews").objects().find{it.optString("id")==id}?.let{return payload("crew" to it)}
  }
  return null
 }
 private fun peekCrewPublic(key:String):JSONObject? {
  val saved=crewPublicSnapshots[key]?:return null
  if(saved.scope!=readScope()||System.currentTimeMillis()-saved.at>90_000){crewPublicSnapshots.remove(key);return null}
  return JSONObject(saved.source)
 }
 private fun rememberCrewPublic(key:String,data:JSONObject,fields:List<String>){
  val visible=JSONObject();fields.forEach{field->if(data.has(field))visible.put(field,data.get(field))}
  val source=visible.toString();if(source.toByteArray(Charsets.UTF_8).size>512*1024)return
  crewPublicSnapshots.remove(key);crewPublicSnapshots[key]=CrewPublicSnapshot(readScope(),System.currentTimeMillis(),source)
  while(crewPublicSnapshots.size>8||crewPublicSnapshots.values.sumOf{it.source.toByteArray(Charsets.UTF_8).size}>2*1024*1024)crewPublicSnapshots.remove(crewPublicSnapshots.keys.first())
 }
 internal fun rememberCrewDetail(data:JSONObject){
  val id=data.optJSONObject("crew")?.optString("id")?.takeIf{it.isNotBlank()}?:return
  rememberCrewPublic("detail:$id",data,listOf("crew","members","tracks","rules","roles"))
 }
 internal fun forgetCrewDetail(id:String){crewPublicSnapshots.remove("detail:$id");if(lastKnownCrewId==id)lastKnownCrewId=null}
 // Only directory-visible header fields are retained. Permissions and works are read on entry.
 internal fun crewHomePreview()=peekCrewPublic("home")
 internal suspend fun readCrewHome():JSONObject {
  val scope=readScope()
  val pending=crewHomeFlight?.takeIf{it.first==scope&&it.second.isActive}?.second
  val work=pending?:viewModelScope.async(start=CoroutineStart.LAZY){
   val result=api.call("/api/crews?summary=1&home=1&web=1",fresh=true)
   ensureRead(scope)
   val crew=result.optJSONObject("detail")?.optJSONObject("crew")
   if(crew!=null){
    rememberCrewPublic("home",crew,listOf("id","name","image_version","level","xp","members","capacity","next_xp","progress","interests","recruiting"))
   }else if(result.has("crews")){
    rememberCrewPublic("home",payload("directory" to true),listOf("directory"))
   }
   result
  }.also{created->
   crewHomeFlight=scope to created
   created.invokeOnCompletion{viewModelScope.launch{if(crewHomeFlight?.second===created)crewHomeFlight=null}}
   created.start()
  }
  try{
   val result=work.await()
   ensureRead(scope)
   return result
  }catch(e:ApiException){
   if(currentRead(scope)&&e.status in listOf(401,403,404))crewPublicSnapshots.remove("home")
   throw e
  }
 }
 internal fun invalidateCrewPreviews(){
  crewHomeFlight?.second?.cancel()
  crewHomeFlight=null
  crewPublicSnapshots.clear();crewDirectoryFlights.values.toList().forEach{it.second.cancel()};crewDirectoryFlights.clear()
 }
 internal suspend fun readCrewDirectory(query:String=""):JSONObject {
  val q=query.take(80);val scope=readScope()
  val pending=crewDirectoryFlights[q]?.takeIf{it.first==scope&&it.second.isActive}?.second
  val work=pending?:viewModelScope.async(start=CoroutineStart.LAZY){
   val data=api.call("/api/crews?q="+URLEncoder.encode(q,"UTF-8"),fresh=true);ensureRead(scope)
   rememberCrewPublic("directory:$q",data,listOf("crews","tracks","rules"))
   lastKnownCrewId=data.optString("mine").takeIf{it.isNotBlank()&&it!="null"}
   data
  }.also{created->
   crewDirectoryFlights[q]=scope to created
   created.invokeOnCompletion{viewModelScope.launch{if(crewDirectoryFlights[q]?.second===created)crewDirectoryFlights.remove(q)}}
   created.start()
  }
  val data=work.await();ensureRead(scope);return JSONObject(data.toString())
 }
 private fun communityPath(filter:String)="/api/community"+when(filter){"커버곡"->"?kind=cover&cover_mode=solo";"듀엣"->"?kind=cover&cover_mode=duet";"제작곡"->"?kind=original";"팔로잉"->"?following=1";else->""}
 fun playAll(tracks:List<Song>,shuffled:Boolean=false){tracks.takeIf{it.isNotEmpty()}?.let{play(if(shuffled)it.random() else it.first(),it,shuffled)}}
 private var playlistPlayJob:Job?=null
 private var playlistPlayRequest=0L
 var playlistPlayLoading by mutableStateOf<String?>(null);private set
 private fun cancelPlaylistPlay(){playlistPlayRequest++;playlistPlayJob?.cancel();playlistPlayJob=null;playlistPlayLoading=null}
 internal fun pauseForHighlights(){
  playbackCommand++
  cancelPlaylistPlay()
  controller?.pause()
 }
 fun play(song:Song,queue:List<Song> = listOf(song),shuffled:Boolean?=null,startPosition:Long=0){
  highlights.stop()
  val command=++playbackCommand
  cancelPlaylistPlay()
  val c=controller?:run {notice="플레이어를 준비하고 있어요.";return}
  songs.putAll(queue.associateBy {it.id});songs[song.id]=song
  val entries=queue.ifEmpty {listOf(song)}.distinctBy {it.id}
  val index=entries.indexOfFirst {it.id==song.id}.coerceAtLeast(0)
  val items=entries.map { t->MediaItem.Builder().setMediaId(t.id).setMediaMetadata(MediaMetadata.Builder().setTitle(t.title)
   .setArtist(t.credit).setArtworkUri(t.art?.let(Uri::parse)).setExtras(android.os.Bundle().apply {putString("song",t.raw.toString())}).build()).build() }
  SongAdBreaks.finishCurrentListen?.invoke()
  SongAdBreaks.atBoundary({c.pause()}){
   if(command!=playbackCommand)return@atBoundary
   playerError=null
   if(shuffled!=null){
    c.shuffleModeEnabled=shuffled
    if(shuffled&&c.repeatMode==Player.REPEAT_MODE_ONE)c.repeatMode=Player.REPEAT_MODE_OFF
   }
   c.setMediaItems(items,index,startPosition.coerceAtLeast(0));c.prepare();c.play()
  }
 }
 fun cyclePlaybackMode(){
  val c=controller?:return
  when{
   c.repeatMode==Player.REPEAT_MODE_ONE||(!c.shuffleModeEnabled&&c.repeatMode==Player.REPEAT_MODE_ALL)->{
    c.repeatMode=Player.REPEAT_MODE_OFF
    c.shuffleModeEnabled=true
   }
   c.shuffleModeEnabled->{
    c.shuffleModeEnabled=false
    c.repeatMode=Player.REPEAT_MODE_OFF
   }
   else->c.repeatMode=Player.REPEAT_MODE_ONE
  }
 }
 fun toggle(){highlights.stop();val command=++playbackCommand;cancelPlaylistPlay();controller?.let {c->
  if(c.isPlaying)c.pause()
  else if(c.playbackState==Player.STATE_ENDED)SongAdBreaks.atBoundary({}){if(command==playbackCommand){c.seekTo(0);c.play()}}
  else {if(c.playbackState==Player.STATE_IDLE)c.prepare();c.play()}
 }}
 fun resetLyrics(){lyricId="";lyric="";lyricRows=emptyList();lyricsAccess="line";lyricUntil=-1.0;lyricFrom=-1.0}
 fun workCaption(id:String):String{
  if(current?.id!=id||lyricId!=id)return ""
  val at=position/1000.0
  if(lyricsAccess=="full")return lyricRows.lastOrNull{it.first<=at}?.second.orEmpty()
  return lyric.takeIf{at>=lyricFrom&&at<lyricUntil&&it!="♪"&&!it.startsWith("등록된 가사")&&!it.startsWith("가사를 연결")} .orEmpty()
 }
 fun closePlayer(){highlights.stop();playbackCommand++;cancelPlaylistPlay();controller?.stop();controller?.clearMediaItems();current=null;fullPlayer=false;miniLyricsOpen=false;lyricId="";lyricRows=emptyList();playbackBitrateKbps=0;playbackPreview=false;playbackHighQualityPending=false}
 fun login(email:String,password:String,name:String,register:Boolean) = action {
  api.call(if(register)"/api/auth/register" else "/api/auth/login","POST",payload("email" to email.trim(),"password" to password,"name" to name.trim()))
  closePlayer();loadMe();showLogin=false;notice="반가워요, ${user?.optString("name")}님!"
 }
 fun openAccountSettings(){if(!authenticated())return;accountError=null;nicknameCheck=null;showAccountSettings=true}
 fun checkNickname(name:String)=action {try{val result=api.call("/api/account/nickname?name="+java.net.URLEncoder.encode(name,"UTF-8"));nicknameCheck=if(result.optBoolean("available"))"사용할 수 있는 아이디입니다." else result.optString("message")}catch(e:Exception){if(e is CancellationException)throw e;accountError=e.message}}
 fun saveNickname(name:String)=action {accountError=null;try{api.call("/api/account/nickname","PUT",payload("name" to name));loadMe();loadOwnProfile(fresh=true);nicknameCheck="아이디를 변경했습니다.";notice="아이디를 변경했어요."}catch(e:Exception){if(e is CancellationException)throw e;accountError=e.message}}
 fun changePassword(current:String,next:String,done:()->Unit)=action {accountError=null;try{api.call("/api/account/password","PUT",payload("current_password" to current,"new_password" to next));done();notice="비밀번호를 변경했어요. 다른 기기는 다시 로그인해주세요."}catch(e:Exception){if(e is CancellationException)throw e;accountError=e.message}}
 suspend fun onBlocked(account:String){accountGeneration++;api.invalidateReads();clearPrivateState(true);home=emptyList();latest=emptyList();singable=emptyList();recentCovers=emptyList();people=emptyList();aiArtists=emptyList();publicLists=emptyList();duetInvitations=emptyList();NativeChatCache.clear(getApplication(),account);refresh()}
 @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
 suspend fun clearLocalAccount(account:String?,oldCookie:String=NativeSession.cookie(getApplication())){
   NativeSession.clear(getApplication());api.clearGoogleBinding();api.invalidateReads();browserLoginPending=false;user=null;membership=JSONObject();closePlayer();showLogin=false;showAccount=false
   getApplication<android.app.Application>().stopService(android.content.Intent(getApplication(),NativeVoiceService::class.java))
   android.webkit.WebStorage.getInstance().deleteAllData();kotlinx.coroutines.suspendCancellableCoroutine<Unit>{done->android.webkit.CookieManager.getInstance().removeAllCookies{android.webkit.CookieManager.getInstance().flush();if(done.isActive)done.resumeWith(Result.success(Unit))}}
   withContext(Dispatchers.IO){runCatching{PlaybackDisk.forget(getApplication(),oldCookie)}}
   if(account!=null)NativeChatCache.purge(getApplication(),account)
   runCatching{androidx.credentials.CredentialManager.create(getApplication()).clearCredentialState(androidx.credentials.ClearCredentialStateRequest())};if(BuildConfig.KAKAO_NATIVE_KEY.isNotBlank())runCatching{com.kakao.sdk.user.UserApiClient.instance.logout{}}
 }
 fun logout()=action {
  val account=user?.optString("id");val oldCookie=NativeSession.cookie(getApplication())
  var remoteFailure:Exception?=null
  try{api.call("/api/auth/logout","POST")}
  catch(e:Exception){if(e is CancellationException)throw e;remoteFailure=e}
  finally{
   // Local logout must finish even when the server cannot revoke this session.
   withContext(NonCancellable){clearLocalAccount(account,oldCookie)}
  }
  notice=if(remoteFailure==null)"로그아웃했어요." else "이 기기에서 로그아웃했어요. 연결 문제로 서버 로그아웃은 확인하지 못했어요."
 }
 fun nativeLogin(provider:String,authenticate:suspend (String,String)->String)=action {
  // A cancelled account picker must not open a browser or leave a pending login.
  try {
   val nonce=if(provider=="google")api.call("/api/auth/google/nonce","POST",payload()).getString("nonce") else ""
   val token=authenticate(googleClientId,nonce)
   val body=if(provider=="google")payload("credential" to token) else payload("accessToken" to token)
   api.call("/api/auth/$provider/token","POST",body)
   NativeSession.put(getApplication(),"ticket","");NativeSession.put(getApplication(),"verifier","")
   browserLoginPending=false
   closePlayer();loadMe();showLogin=false;notice="반가워요, ${user?.optString("name")}님!"
  }catch(_:SignInCancelled) { /* Explicit cancellation is not an error. */ }
  catch(e:ApiException){throw e}
  catch(e:CancellationException){throw e}
  catch(_:Exception){loginError="계정 인증을 완료하지 못했어요. 다시 시도하거나 브라우저 로그인을 이용해주세요.";notice=loginError}
  finally{api.clearGoogleBinding()}
 }
 fun socialLogin(provider:String="apple",open:(String)->Unit)=action {
  require(provider in listOf("google","apple")){"지원하지 않는 로그인 방식이에요."}
  val bytes=ByteArray(48);SecureRandom().nextBytes(bytes)
  val verifier=Base64.encodeToString(bytes,Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
  val challenge=MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()).joinToString(""){"%02x".format(it)}
  val result=api.call("/api/auth/mobile/start","POST",payload("challenge" to challenge))
  val target=Uri.parse(result.getString("url"))
  require(target.toString().startsWith(Endpoint.origin+"/api/auth/mobile/browser?")&&target.getQueryParameter("ticket")==result.getString("ticket")){"로그인 주소를 확인하지 못했어요."}
  NativeSession.put(getApplication(),"verifier",verifier);NativeSession.put(getApplication(),"ticket",result.getString("ticket"))
  browserLoginPending=true
  try{open(target.buildUpon().appendQueryParameter("provider",provider).build().toString())}
  catch(e:Exception){browserLoginPending=false;NativeSession.put(getApplication(),"ticket","");NativeSession.put(getApplication(),"verifier","");throw e}
 }
 fun finishLogin(uri:Uri?=null,reportPending:Boolean=false){
  val ticket=NativeSession.get(getApplication(),"ticket");val verifier=NativeSession.get(getApplication(),"verifier")
  if(ticket.isBlank()||verifier.isBlank()||authJob?.isActive==true)return
  if(uri!=null && (uri.scheme!="kr.co.aifect.app"||uri.host!="auth"||uri.getQueryParameter("ticket")!=ticket))return
  authJob=viewModelScope.launch {
   try {
    api.call("/api/auth/mobile/exchange","POST",payload("ticket" to ticket,"verifier" to verifier))
    NativeSession.put(getApplication(),"ticket","");NativeSession.put(getApplication(),"verifier","")
    browserLoginPending=false;closePlayer();loadMe();showLogin=false;notice="로그인했어요. 이제 전체곡을 즐겨보세요."
   }catch(e:Exception){
    if(e is ApiException && e.status==409){if(reportPending){loginError="브라우저에서 로그인을 마친 뒤 돌아와주세요.";notice=loginError};return@launch}
    if(e is ApiException && e.status in listOf(400,401)){browserLoginPending=false;NativeSession.put(getApplication(),"ticket","");NativeSession.put(getApplication(),"verifier","")}
    if(uri!=null||reportPending)failure(e)
   }
  }
 }
 fun openSong(song:Song,refreshTrack:Boolean=true){
  highlights.stop()
  detailJob?.cancel();val scope=readScope();detail=song;comments=emptyList();detailBusy=true
  detailJob=viewModelScope.launch {
   try{coroutineScope{
    val responses=async{api.call("/api/tracks/${song.id}/comments",fresh=true)}
    if(refreshTrack){
     val data=api.call("/api/tracks/${song.id}",fresh=true)
     ensureRead(scope)
     if(detail?.id==song.id)detail=Song(data.getJSONObject("track"))
    }
    val rows=responses.await().optJSONArray("comments").objects()
    ensureRead(scope)
    if(detail?.id==song.id)comments=rows
   }}
   catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope))failure(e)}finally{if(isActive&&sameAccount(scope)&&detail?.id==song.id)detailBusy=false}
  }
 }
 fun like(song:Song) {if(!authenticated())return;action {
  val scope=readScope()
  val previous=likes
  val liked=previous.any{it.id==song.id}
  likes=if(liked)previous.filterNot{it.id==song.id} else listOf(song)+previous
  try{
   api.call("/api/tracks/${song.id}/like",if(liked)"DELETE" else "PUT")
  }catch(e:Exception){
   if(sameAccount(scope))likes=previous
   throw e
  }
  if(!sameAccount(scope))return@action
  val fresh=Song(api.call("/api/tracks/${song.id}",fresh=true).getJSONObject("track"))
  if(!sameAccount(scope))return@action
  feed=feed.map {if(it.id==song.id)fresh else it};home=home.map {if(it.id==song.id)fresh else it}
  latest=latest.map{if(it.id==song.id)fresh else it};recentCovers=recentCovers.map{if(it.id==song.id)fresh else it}
  collection=collection?.let{it.copy(tracks=it.tracks.map{t->if(t.id==song.id)fresh else t})}
  if(detail?.id==song.id)detail=fresh
  if(song.cover){if(rankOpen)loadRankings();loadRankHighlights()}
 }}
 fun comment(body:String,parentId:String?=null,includePosition:Boolean=false,onSuccess:()->Unit={}) {if(!authenticated()||body.isBlank())return;val song=detail?:return;action {
  val bodyJson=payload("body" to body.trim(),"parent_id" to parentId)
  if(includePosition)bodyJson.put("timestamp",if(current?.id==song.id)position/1000 else 0)
  api.call("/api/tracks/${song.id}/comments","POST",bodyJson)
  if(detail?.id==song.id){comments=api.call("/api/tracks/${song.id}/comments",fresh=true).optJSONArray("comments").objects();detail=Song(api.call("/api/tracks/${song.id}",fresh=true).getJSONObject("track"))}
  onSuccess();notice="댓글을 남겼어요."
 }}
 fun commentLike(comment:JSONObject){if(!authenticated())return;action {
  api.call("/api/comments/${comment.getString("id")}/like",if(comment.optInt("liked")==1)"DELETE" else "PUT")
  detail?.let {comments=api.call("/api/tracks/${it.id}/comments",fresh=true).optJSONArray("comments").objects()}
 }}
 fun deleteComment(comment:JSONObject){val song=detail?:return;action {
  api.call("/api/comments/${comment.getString("id")}","DELETE")
  val updated=api.call("/api/tracks/${song.id}/comments",fresh=true).optJSONArray("comments").objects()
  if(detail?.id==song.id){comments=updated;detail=Song(api.call("/api/tracks/${song.id}",fresh=true).getJSONObject("track"))}
 }}
 fun createList(name:String,public:Boolean,initialSong:Song?=null,onDone:()->Unit) {if(!authenticated())return;action {
  val r=api.call("/api/playlists","POST",payload("name" to name.trim(),"is_public" to public).apply{initialSong?.let{put("track_ids",JSONArray(listOf(it.id)))}});loadLibrary(fresh=true)
  val data=api.call("/api/playlists/${r.getString("id")}",fresh=true);selectedList=data.getJSONObject("playlist");listSongs=data.tracks();onDone()
 }}
 fun playPlaylist(id:String){
  cancelPlaylistPlay();val request=playlistPlayRequest;val scope=readScope();playlistPlayLoading=id
  playlistPlayJob=viewModelScope.launch{
   try{
    val tracks=api.call("/api/playlists/$id",fresh=true).tracks();ensureRead(scope)
    if(request==playlistPlayRequest){
     playlistPlayJob=null;playlistPlayLoading=null
     if(tracks.isEmpty())notice="아직 재생할 곡이 없어요." else playAll(tracks)
    }
   }catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)&&request==playlistPlayRequest)failure(e)}
   finally{if(request==playlistPlayRequest)playlistPlayLoading=null}
  }
 }
 fun openList(id:String){
  listJob?.cancel();val request=++listRequest;val scope=readScope();val path="/api/playlists/$id"
  val cached=api.peek(path)
  if(cached?.optJSONObject("playlist")?.optString("id")==id){selectedList=cached.getJSONObject("playlist");listSongs=cached.tracks()}
  else if(selectedList?.optString("id")!=id){selectedList=(playlists+publicLists+searchLists).find{it.optString("id")==id}?.let{JSONObject(it.toString())};listSongs=emptyList()}
  val shown=selectedList!=null;listLoading=true
  listJob=viewModelScope.launch{
   try{val data=api.call(path,fresh=true);ensureRead(scope);if(request==listRequest&&(selectedList?.optString("id")==id||!shown&&selectedList==null)){selectedList=data.getJSONObject("playlist");listSongs=data.tracks()}}
   catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)&&request==listRequest){if(e is ApiException&&e.status in listOf(403,404)){selectedList=null;listSongs=emptyList()};failure(e)}}
   finally{if(sameAccount(scope)&&request==listRequest)listLoading=false}
  }
 }
 fun addToList(id:String,song:Song)=action {
  api.call("/api/playlists/$id/tracks/${song.id}","PUT");loadLibrary(fresh=true)
  if(selectedList?.optString("id")==id){val d=api.call("/api/playlists/$id",fresh=true);selectedList=d.getJSONObject("playlist");listSongs=d.tracks()}
  notice="플레이리스트에 담았어요."
 }
 fun removeFromList(song:Song){val p=selectedList?:return;action {
  api.call("/api/playlists/${p.getString("id")}/tracks/${song.id}","DELETE");listSongs=listSongs.filterNot {it.id==song.id};loadLibrary()
 }}
 fun moveSong(index:Int,delta:Int){val p=selectedList?:return;val target=index+delta;if(target !in listSongs.indices)return;action {
  val updated=listSongs.toMutableList();updated.add(target,updated.removeAt(index))
  api.call("/api/playlists/${p.getString("id")}/order","PUT",payload("track_ids" to JSONArray(updated.map {it.id})));listSongs=updated
 }}
 fun renameList(name:String,public:Boolean){val p=selectedList?:return;action {
  api.call("/api/playlists/${p.getString("id")}","PATCH",payload("name" to name,"is_public" to public))
  selectedList=JSONObject(p.toString()).put("name",name).put("is_public",if(public)1 else 0);loadLibrary()
 }}
 fun deleteList(){val p=selectedList?:return;action {api.call("/api/playlists/${p.getString("id")}","DELETE");selectedList=null;loadLibrary()}}
 fun saveList(){if(!authenticated())return;val p=selectedList?:return;action {
  api.call("/api/playlists/${p.getString("id")}/save",if(p.optInt("saved")==1)"DELETE" else "PUT")
  selectedList=JSONObject(p.toString()).put("saved",if(p.optInt("saved")==1)0 else 1);loadLibrary()
 }}
 fun openFollower(p:JSONObject){
  if(!p.isNull("id")&&p.optString("id").isNotBlank())openProfile(p.getString("id"),seed=p)
  else {
   val uid=p.getString("user_id")
   requestProfile("follower:$uid",JSONObject(p.toString()).put("id",uid).put("profile_kind","listener")){
    val listener=api.call("/api/followers/$uid",fresh=true).getJSONObject("profile")
    if(!listener.isNull("id")&&listener.optString("id").isNotBlank()){
     val data=api.call("/api/producers/${listener.getString("id")}",fresh=true)
     publicProfilePage(data,"producer")
    }else ProfilePage(listener.put("profile_kind","listener"),emptyList(),emptyList(),0)
   }
  }
 }
 fun openProfile(id:String,kind:String="producer",showCovers:Boolean=false,seed:JSONObject?=null){
  val type=if(kind=="artist")"artist" else "producer"
  val path="/api/${type}s/$id"

  requestProfile("$type:$id:$showCovers",JSONObject(seed?.toString()?:"{}").put("id",id).put("profile_kind",type).put("show_covers",showCovers),api.peek(path)?.let{publicProfilePage(it,type,showCovers)}){publicProfilePage(api.call(path,fresh=true),type,showCovers)}
 }
 private fun publicProfilePage(data:JSONObject,type:String,showCovers:Boolean=false)=ProfilePage(data.getJSONObject("profile").put("profile_kind",type).put("show_covers",showCovers).put("dubbings",data.optJSONArray("dubbings")).put("gallery",data.optJSONArray("gallery")).put("invite_crew",data.optJSONObject("invite_crew")).put("can_manage",data.optBoolean("can_manage")),data.tracks(),data.tracks("covers"),data.optInt("followers"))
 private fun copyProfile(page:ProfilePage)=ProfilePage(JSONObject(page.person.toString()),page.tracks.map{Song(JSONObject(it.raw.toString()))},page.covers.map{Song(JSONObject(it.raw.toString()))},page.followers)
 private fun requestProfile(key:String,placeholder:JSONObject,snapshot:ProfilePage?=null,fetch:suspend ()->ProfilePage){
  profileJob?.cancel();val request=++profileRequest;val scope=readScope();val cacheKey="${scope.account}:${scope.generation}:${scope.apiRevision}:${scope.mutation}:$key"
  profileError=null;retryProfileLoad={requestProfile(key,placeholder,null,fetch)}
  val cached=snapshot?:profileCache[cacheKey]?.takeIf{System.currentTimeMillis()-it.first<90_000}?.second
  displayProfile(copyProfile(cached?:ProfilePage(placeholder,emptyList(),emptyList(),0)));profileLoading=cached==null
  profileJob=viewModelScope.launch{
   try{
    val page=fetch();ensureRead(scope);if(request!=profileRequest)return@launch
    displayProfile(copyProfile(page));profileCache[cacheKey]=System.currentTimeMillis() to copyProfile(page)
    while(profileCache.size>30)profileCache.remove(profileCache.keys.first())
   }catch(e:Exception){if(e is CancellationException)throw e;if(sameAccount(scope)&&request==profileRequest){if(e is ApiException&&e.status==401)failure(e);if(e is ApiException&&e.status in listOf(403,404)){profileCache.remove(cacheKey);profileSongs=emptyList();profileCovers=emptyList()};profileError=e.message?:"프로필을 불러오지 못했어요."}}
   finally{if(sameAccount(scope)&&request==profileRequest)profileLoading=false}
  }
 }
 fun follow(){val p=profile?:return;toggleFollow(p.optString("profile_kind","producer"),p.getString("id"))}
 suspend fun lyricsAt(song:Song,seconds:Double){
  val scope=readScope()
  if(lyricsAccess=="full" && System.currentTimeMillis()/1000>=lyricExpiry){lyricId="";lyricRows=emptyList();lyricsAccess="line"}
  if(lyricId!=song.id){
   lyricId=song.id;lyric="";lyricUntil=-1.0;lyricFrom=-1.0;lyricRows=emptyList()
   try{
    val t=api.call("/api/tracks/${song.id}",fresh=true).getJSONObject("track");ensureRead(scope);lyricsAccess=t.optString("lyrics_access");lyricExpiry=t.optLong("lyrics_access_until",Long.MAX_VALUE)
    if(lyricsAccess=="full"){
     lyricRows=parseDisplayLyrics(t.optString("lyrics"))
     if(lyricRows.isEmpty())lyric="등록된 가사가 없어요.";return
    }
    if(t.optString("lyrics_mode")!="synced"){lyric="등록된 가사가 없어요.";lyricUntil=Double.MAX_VALUE;lyricFrom=0.0;return}
   }catch(e:Exception){if(e is CancellationException){if(sameAccount(scope)&&lyricId==song.id)lyricId="";throw e};if(!sameAccount(scope))return;lyricId="";lyric="가사를 연결하지 못했어요.";return}
  }
  if(lyricsAccess=="full")return
  if(seconds>=lyricFrom&&seconds<lyricUntil)return
  try{
   val response=api.call("/api/tracks/${song.id}/lyrics/line?at=${seconds.coerceIn(0.0,song.duration.coerceAtLeast(0.0))}",fresh=true);ensureRead(scope);val line=response.optJSONObject("line")
   lyricRows=response.optJSONArray("lines").objects().map{it.optDouble("time") to it.optString("text")}
   lyric=line?.optString("text")?.ifBlank {"♪"}?:"등록된 가사가 없어요.";lyricFrom=line?.optDouble("from")?:0.0;lyricUntil=line?.optDouble("until")?.coerceAtLeast(seconds+1)?:Double.MAX_VALUE
  }catch(e:Exception){if(e is CancellationException)throw e;if(!sameAccount(scope))return;lyric="가사를 연결하지 못했어요.";lyricFrom=seconds;lyricUntil=seconds+10}
 }
 override fun onCleared(){highlights.stop();MediaController.releaseFuture(future);super.onCleared()}
}

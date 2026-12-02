package kr.co.aifect.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.text.TextLayoutResult
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.*
import org.junit.Assert.*
import java.io.*
import java.net.*
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executors
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Reproducible UI handoff: real product composables, loopback sample data, no live account. */
class DesignCaptureTest {
 @Test fun compactPlayerSeparatesTransportAndLibraryAndCloseStopsPlayback(){
  act{it.play(Song(song),listOf(Song(song),Song(second)))};ui.waitUntil(15000){model.playing};ready("mini-player-controls")
  val controls=listOf(hasContentDescription("이전 곡"),hasContentDescription("일시정지"),hasContentDescription("다음 곡"),hasContentDescription("좋아요 추가") or hasContentDescription("좋아요 취소"),hasContentDescription("보관함에 담기"))
  val bounds=controls.map{ui.onNode(it,useUnmergedTree=true).fetchSemanticsNode().boundsInRoot}
  (bounds.take(3).zipWithNext()+bounds.drop(3).zipWithNext()).forEach{(left,right)->assertTrue(left.center.x<right.center.x);assertEquals(left.center.y,right.center.y,2f)}
  ui.onNodeWithTag("mini-player-seek").assertExists()
  val controller=model.controller
  val title=ui.onNodeWithTag("mini-player-title",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  val close=ui.onNodeWithContentDescription("재생 종료",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  assertTrue(title.right<=bounds.first().left && bounds[2].right<=close.left)
  assertTrue(bounds[3].top>=bounds[0].bottom-1f)
  ui.onNodeWithTag("mini-player-close").performClick();ui.waitUntil(10000){model.current==null}
  ui.runOnIdle{assertFalse(controller!!.isPlaying);assertEquals(0,controller.mediaItemCount)}
  ui.onNodeWithTag("mini-player").assertDoesNotExist()
 }

 @Test fun uploadedDubbingPosterLoadsWithoutGenre(){
  val path="/api/dubbing/projects/poster-original/poster?v=test-version"
  val project=payload("id" to "poster-original","title" to "썸네일 확인","genres" to arr(),"roleCount" to 2,
   "posterUrl" to path,"isOfficialOriginal" to true,"activeCount" to 1,"weeklyActiveCount" to 1)
  responses["/api/dubbing/projects?tab=open&discovery=1&offset=0"]=payload("projects" to arr(project))
  act{it.selectTab(2);it.playMode="dubbing"}
  ready("dub-feature-poster-original")
  val create=ui.onNodeWithTag("dubbing-create").assertIsDisplayed().fetchSemanticsNode().boundsInRoot
  val originals=ui.onNodeWithText("AIFECT 오리지널").assertIsDisplayed().fetchSemanticsNode().boundsInRoot
  assertTrue(create.bottom<=originals.top)
  ui.waitUntil(10000){path in requestUrls}
  assertEquals(Endpoint.url(path),currentDubbingImage(project))
  assertNull(customDubbingPoster(JSONObject(project.toString()).put("posterUrl","https://other.invalid/cover")))
  assertEquals(Endpoint.url("/assets/dubbing-genres/romance.webp"),currentDubbingImage(payload("genres" to arr("로맨스"))))
  ui.onNodeWithTag("dubbing-create").performClick();ready("native-dubbing-create")
 }
 @Test fun dubbingPostersAndCompletedEditions(){
  val nativeWidth=instrumentation.targetContext.resources.configuration.screenWidthDp
  val cases=listOf(1,2,4,7)
  for(count in cases){
   val projects=(1..count).map{i->payload("id" to "poster-$i","title" to "아주 긴 작품 제목이 여러 줄에 걸쳐 보이는 경우 $i","genres" to arr(),"ownerName" to "창작자","roleCount" to 2,"duration" to 270,"beginnerRecommended" to (i==1),"activeCount" to (10-i),"weeklyActiveCount" to (10-i))}
   responses["/api/dubbing/projects?tab=open&discovery=1&offset=0"]=payload("projects" to arr(*projects.toTypedArray()))
   act{it.selectTab(2);it.playMode="dubbing"}
   ready("dub-cover-poster-1")
   val shown=count.coerceAtMost(6)
   val grid=(1..shown).map{i->ui.onNodeWithTag("dub-cover-poster-$i-art",useUnmergedTree=true).getUnclippedBoundsInRoot()}
   val first=grid.first()
   for((index,box) in grid.withIndex()){
    val width=(box.right-box.left).value
    val height=(box.bottom-box.top).value
    assertEquals((first.right-first.left).value,width,1f);assertEquals((first.bottom-first.top).value,height,1f)
    assertEquals(0.75f,width/height,.02f)
    if(index in 1..2)assertEquals(first.top.value,box.top.value,1f)
    if(index>=3)assertTrue(box.top>first.bottom)
   }
   ui.onNodeWithTag("dub-cover-poster-"+(shown+1)).assertDoesNotExist()
   ui.onNodeWithTag("dub-list").performScrollToNode(hasTestTag("dub-starter-poster-1"))
   if(count==4)capture("dub-starter-$nativeWidth")
   act{it.playMode="song"}
   ready("play-main-song")
  }
  val editions=(1..2).map{i->payload("id" to "edition-$i","type" to "dubbing","state" to "complete","roleCount" to 2,"title" to "같은 대본 $i","ownerName" to "성우 $i","duration" to 195)}
  responses["/api/play/works"]=payload("works" to arr(*editions.toTypedArray()))
  responses["/api/dubbing/projects/edition-1"]=payload("project" to JSONObject(editions.first().toString())
   .put("options",payload("idea" to "두 성우가 함께 읽은 이야기"))
   .put("roles",arr(payload("claimed" to true,"participant" to "성우 1","participantUserId" to "actor-one"))))
  responses["/api/member-preview/actor-one"]=payload("profile" to payload("public_id" to "ABC1234"))
  act{it.playMode="dubbing"}
  ready("dub-nav-rank")
  ui.onNodeWithTag("dub-mode-done").assertDoesNotExist()
  ui.onNodeWithTag("play-main-browse").performClick()
  ready("dubbing-project-edition-1")
  ui.onNodeWithContentDescription("같은 대본 1 완성작 보기").performClick()
  ready("completed-dubbing-detail");text("두 성우가 함께 읽은 이야기");text("성우 1 · ID ABC1234")
 }
 @Test fun pageReentryShowsCachedResultsWhileRefreshIsDelayed(){
  responses["/api/play/songs"]=payload("tracks" to arr(song,second))
  responses.getValue("/api/dubbing/projects").getJSONArray("projects").getJSONObject(0).put("activeCount",1).put("weeklyActiveCount",1)
  responses["/api/crews?summary=1&home=1"]=payload("mine" to "design-crew","detail" to responses.getValue("/api/crews/design-crew"))
  fun measure(label:String,tag:String,open:()->Unit){
   val start=android.os.SystemClock.elapsedRealtime()
   open()
   ui.waitUntil(4000){ui.onAllNodesWithTag(tag,useUnmergedTree=true).fetchSemanticsNodes().isNotEmpty()}
   android.util.Log.i("PageAudit","$label visibleMs=${android.os.SystemClock.elapsedRealtime()-start}")
  }
  measure("song-first","play-grid-card-design-song"){act{it.selectTab(2)}}
  measure("popular-first","play-grid-card-design-song"){ui.onNodeWithTag("play-section-popular").performClick()}
  measure("duet-first","duet-card-art-design-duet"){ui.onNodeWithTag("play-section-duets").performClick()}
  measure("browse-first","play-grid-card-design-cover"){ui.onNodeWithTag("play-main-browse").performClick()}
  measure("dubbing-first","dub-cover-design-dubbing"){ui.onNodeWithTag("play-main-dubbing").performClick()}
  measure("crew-first","crew-home-tabs"){act{it.communityMode="crews";it.selectTab(3)}}
  measure("live-first","voice-lobby"){ui.onNodeWithTag("community-main-voice").performClick()}
  measure("rankings-first","community-rankings-scroll"){ui.onNodeWithTag("community-main-rankings").performClick()}
  measure("messages-first","dm-conversation-design-peer"){act{it.selectTab(5)}}
  measure("my-first","my-section-works"){act{it.selectTab(6)}}
  act{it.selectTab(0)}
  val held=CountDownLatch(1)
  heldResponses["/api/karaoke"]=held
  heldResponses["/api/play/songs"]=held
  heldResponses["/api/play/works"]=held
  heldResponses["/api/dubbing/projects"]=held
  try{
   measure("song-return-held","play-grid-card-design-song"){act{it.playMode="song";it.playSection="recommended";it.selectTab(2)}}
   measure("popular-return-held","play-grid-card-design-song"){ui.onNodeWithTag("play-section-popular").performClick()}
   measure("browse-return-held","play-grid-card-design-cover"){ui.onNodeWithTag("play-main-browse").performClick()}
   measure("dubbing-return-held","dub-cover-design-dubbing"){ui.onNodeWithTag("play-main-dubbing").performClick()}
  }finally{held.countDown()}
 }
 @Test fun songTabsShowFourDestinationsInOneRow(){
  val popularPath="/api/play/songs?tab=recommended&offset=0"
  fun row(id:String,genre:String)=track(id,id).put("genre",genre)
  responses[popularPath]=payload("tracks" to arr(row("popular-first","Pop"),row("popular-second","Rock")))
  act{it.selectTab(2)}
  val tabs=listOf("recommended" to "추천","popular" to "인기","duets" to "듀엣 참여","drafts" to "내 초안")
  val bounds=tabs.map{(key,label)->
   ui.onNodeWithTag("play-section-$key").assertTextEquals(label).assertIsDisplayed().fetchSemanticsNode().boundsInRoot
  }
  bounds.zipWithNext().forEach{(left,right)->assertEquals(left.top,right.top,2f);assertTrue(left.right<=right.left+1f)}
  ready("play-grid-card-design-song")
  ui.onNodeWithTag("play-section-popular").performClick()
  ready("play-grid-card-popular-first")
  val first=ui.onNodeWithTag("play-grid-card-popular-first").fetchSemanticsNode().boundsInRoot
  val second=ui.onNodeWithTag("play-grid-card-popular-second").fetchSemanticsNode().boundsInRoot
  assertTrue(first.left<second.left);assertTrue(popularPath in requestUrls)
  ui.onNodeWithTag("play-section-latest").assertDoesNotExist()
  ui.onNodeWithTag("play-section-genre").assertDoesNotExist()
  ui.onNodeWithTag("play-section-duets").performClick();ready("duet-card-art-design-duet")
  ui.onNodeWithTag("play-section-drafts").performClick();ready("play-drafts-open")
 }
 @Test fun duetGridAndDubbingDiscoveryUseDistinctLayouts(){
  val duets=(1..3).map{JSONObject(duet.toString()).put("id","grid-duet-$it").put("title","함께 부를 곡 $it")}
  responses["/api/duets"]=payload("tracks" to arr(*duets.toTypedArray()))
  val dubbings=(1..3).map{payload("id" to "grid-dubbing-$it","title" to "함께 읽는 이야기 $it","ownerName" to "소리","roleCount" to 2,"participants" to 1,"genres" to arr("일상"),"state" to "recruiting")}
  responses["/api/dubbing/projects"]=payload("projects" to arr(*dubbings.toTypedArray()),"nextOffset" to JSONObject.NULL)
  responses["/api/play/participate"]=responses.getValue("/api/dubbing/projects")
  fun pair(a:String,b:String){val x=ui.onNodeWithTag(a).fetchSemanticsNode().boundsInRoot;val y=ui.onNodeWithTag(b).fetchSemanticsNode().boundsInRoot;assertEquals(x.top,y.top,2f);assertTrue(x.right<y.left);assertEquals(x.width,y.width,2f)}
  act{it.selectTab(2);it.playMode="song";it.playSection="duets"};ready("play-grid-card-grid-duet-1");pair("play-grid-card-grid-duet-1","play-grid-card-grid-duet-2")
  val art=ui.onNodeWithTag("duet-card-art-grid-duet-1").fetchSemanticsNode().boundsInRoot;assertEquals(art.width,art.height,2f);capture("277-duet-grid")
  for(p in dubbings){
   val id=p.getString("id")
   responses["/api/dubbing/projects/$id"]=payload("project" to JSONObject(p.toString()).put("versions",arr(p)))
  }
  responses["/api/dubbing/projects?tab=popular&discovery=1&offset=0"]=payload("projects" to arr(),"nextOffset" to JSONObject.NULL)
  act{it.playMode="dubbing";it.playSection="discover"}
  ready("dub-cover-grid-dubbing-1")
  pair("dub-cover-grid-dubbing-1","dub-cover-grid-dubbing-2");pair("dub-cover-grid-dubbing-2","dub-cover-grid-dubbing-3")
  capture("dub-discovery-open")
  ui.onNodeWithTag("dub-nav-rank").performClick();ready("dubbing-project-grid-dubbing-1")
  ui.onNodeWithTag("dub-week").performClick();text("이번 주 집계된 작품이 없어.")
  ui.onNodeWithTag("dub-all").performClick();ready("dubbing-project-grid-dubbing-1")
  ui.onNodeWithTag("dub-search").performTextInput("이야기 2");ready("dubbing-project-grid-dubbing-2")
  ui.onNodeWithTag("dubbing-project-grid-dubbing-1").assertDoesNotExist()
  Espresso.closeSoftKeyboard();ui.onNodeWithContentDescription("더빙 홈으로").performClick()
  ui.onNodeWithTag("dub-nav-genre").performClick();ui.onNodeWithText("공포").performClick();text("검색 결과가 없어.")
  ui.onNodeWithText("일상").performScrollTo().performClick();ui.onNodeWithTag("dub-list").performScrollToNode(hasTestTag("dubbing-project-grid-dubbing-1"))
  ui.onNodeWithContentDescription("더빙 홈으로").performClick()
  ui.onNodeWithTag("dub-mode-done").assertDoesNotExist()
  assertFalse(requestBodies.keys.any{it.startsWith("/api/dubbing/")})
 }

 @Test fun myArtistsScrollAndMyPlaylistsKeepTwoColumnLayout(){
  val artists=(1..5).map{payload("id" to "shelf-artist-$it","name" to "아티스트 $it","image_version" to "sample")}
  responses.getValue("/api/producers/design-own?dashboard=1").put("artists",arr(*artists.toTypedArray()))
  val lists=(1..3).map{JSONObject(playlist.toString()).put("id","grid-list-$it").put("name","내 음악 목록 $it")}
  responses.getValue("/api/library").put("collections",arr(*lists.toTypedArray()))
  responses["/api/playlists"]=payload("playlists" to arr(*lists.toTypedArray()))
  responses["/api/playlists/grid-list-1"]=payload("playlist" to lists[0],"tracks" to arr(song,second))
  act{it.refreshMyDashboard(true);it.refreshLibrary(fresh=true);it.selectTab(6)}
  ui.waitUntil(15000){!model.ownDashboardLoading&&model.ownDashboard?.optJSONArray("artists")?.length()==5&&model.playlists.size==3}
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-artist-shelf"));ui.onNodeWithTag("my-artist-shelf").performScrollToNode(hasTestTag("my-artist-shelf-artist-5"));ui.onNodeWithTag("my-artist-shelf-artist-5").assertIsDisplayed();capture("277-artist-shelf-last")
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-section-library"));ui.onNodeWithTag("my-section-library").performClick();ui.onNodeWithTag("my-playlists-open").performClick();ready("my-playlist-grid")
  val a=ui.onNodeWithTag("my-playlist-tile-grid-list-1").fetchSemanticsNode().boundsInRoot;val b=ui.onNodeWithTag("my-playlist-tile-grid-list-2").fetchSemanticsNode().boundsInRoot
  assertEquals(a.top,b.top,2f);assertTrue(a.right<b.left);capture("277-playlist-grid")
  ui.onNodeWithTag("my-playlist-search").performTextInput("목록 1");Espresso.closeSoftKeyboard();ui.onNodeWithTag("my-playlist-tile-grid-list-2").assertDoesNotExist()
  ui.onNodeWithTag("my-playlist-manage-grid-list-1").performClick();ready("playlist-cover-edit");Espresso.pressBack();ready("my-playlist-grid")
  assertFalse(requestBodies.keys.any{it.startsWith("/api/playlists")})
 }

 @Test fun musicFriendSearchStartsEmptyAndFindsNicknameOrPublicId(){
  responses["/api/search?q=JUV1024"]=payload("producers" to arr(JSONObject(peer.toString()).put("public_id","JUV1024")))
  val before=requestUrls.size
  act{it.selectTab(5)};ready("inbox-compose");ui.onNodeWithTag("inbox-compose").performClick();ready("new-conversation-search")
  ui.onNodeWithTag("new-conversation-design-peer").assertDoesNotExist();ui.onNodeWithTag("new-conversation-empty").assertIsDisplayed();capture("277-friend-empty")
  assertFalse(requestUrls.drop(before).any{it=="/api/catalog?section=producers"||it=="/api/search?q="})
  ui.onNodeWithTag("new-conversation-search").performTextInput("하루");ready("new-conversation-design-peer");ui.onNodeWithTag("new-conversation-design-own").assertDoesNotExist()
  ui.onNodeWithTag("new-conversation-search").performTextReplacement("JUV1024");text("ID JUV1024");Espresso.closeSoftKeyboard();capture("277-friend-id")
  ui.onNodeWithTag("new-conversation-search").performTextClearance();ui.onNodeWithTag("new-conversation-design-peer").assertDoesNotExist();ui.onNodeWithTag("new-conversation-empty").assertIsDisplayed();Espresso.closeSoftKeyboard()
 }

 @Test fun sentGiftsShowCatalogArtworkQuantityAndRecordedTotals(){
  val wallet=responses.getValue("/api/gold")
  wallet.put("sent",arr(payload("id" to "receipt-gold","created" to now,"gift_type" to "heart","gift_name" to "하트","quantity" to 3,"gold" to 150,"title" to "밤의 산책","track_id" to "design-song")))
  wallet.put("free_sent",arr(payload("id" to "receipt-silver","created" to now-10,"gift_type" to "silver-letter","gift_name" to "손편지","quantity" to 2,"silver" to 4,"title" to "하루","recipient_profile_id" to "design-peer")))
  act{it.selectTab(6)};ready("current-my");ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-section-inventory"));ui.onNodeWithTag("my-section-inventory").performClick();ready("my-inventory");ui.waitUntil(10000){ui.onAllNodesWithTag("my-inventory-loading").fetchSemanticsNodes().isEmpty()}
  val scroll=ui.onNodeWithTag("current-my");scroll.performScrollToNode(hasTestTag("inventory-sent-gifts"))
  repeat(6){if(runCatching{ui.onNodeWithTag("inventory-sent-gifts").assertIsDisplayed();true}.getOrDefault(false).not())scroll.performTouchInput{swipeUp()}}
  ui.onNodeWithTag("inventory-sent-gifts").assertIsDisplayed().assertIsEnabled().performClick();ready("sent-gift-history")
  ui.onNodeWithTag("sent-gift-G-receipt-gold-image",useUnmergedTree=true).assertIsDisplayed();ui.onNodeWithTag("sent-gift-G-receipt-gold-quantity",useUnmergedTree=true).assertTextEquals("×3");ui.onNodeWithTag("sent-gift-G-receipt-gold-amount",useUnmergedTree=true).assertTextEquals("150 G");capture("277-sent-gifts")
  ui.onNodeWithTag("sent-gift-filter-silver").performClick();ui.onNodeWithTag("sent-gift-G-receipt-gold").assertDoesNotExist();ui.onNodeWithTag("sent-gift-S-receipt-silver-amount",useUnmergedTree=true).assertTextEquals("4 S");capture("277-sent-silver")
  assertFalse(requestBodies.keys.any{it.contains("/gifts")})
 }

 @Test fun combinedSupportRankingIncludesAiWithoutSeparateInventoryEntry(){
  val ai=payload("rank" to 1,"profile_id" to "design-ai","name" to "응원 친구","account_type" to "ai_bot","official_stars" to 2400,"gold" to 0,"stars" to 0,"score" to 2400)
  responses.getValue("/api/producers/design-own/gifts").put("support_ranking",arr(ai,JSONObject(rank.getJSONObject(0).toString()).put("rank",2).put("account_type","human")))
  act{it.selectTab(6)};ready("current-my");ui.onNodeWithTag("my-section-inventory").performClick();ready("my-inventory")
  ui.onNodeWithTag("inventory-official-support").assertDoesNotExist()
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("inventory-gift-ranking"));ui.onNodeWithTag("inventory-gift-ranking").performClick();ready("my-gift-ranking-page")
  text("★x2,400");text("★x1,320");text("응원별 2,400개");ui.onNodeWithContentDescription("공식 AI 응원 계정",useUnmergedTree=true).assertIsDisplayed()
  assertTrue(ui.onNodeWithTag("my-gift-rank-1").fetchSemanticsNode().boundsInRoot.top<ui.onNodeWithTag("my-gift-rank-2").fetchSemanticsNode().boundsInRoot.top)
  capture("276-combined-ranking");assertFalse(requestBodies.containsKey("/api/diamonds/exchange"))
 }

 @Test fun diamondWalletPrioritizesBalancePreviewAndExpandablePolicy(){
  responses["/api/diamonds"]=payload("available" to 150.5,"partner" to payload("tier" to "general","eligible_krw" to 20000),"history" to JSONArray())
  responses["/api/studio/payout-account"]=payload("can_register" to true,"account" to JSONObject.NULL,"statements" to JSONArray(),"banks" to arr("테스트은행"))
  act{it.showDiamonds=true};ready("diamond-balance-card");text("◇ 150.5");text("500 G");capture("276-diamonds-top")
  val scroll=ui.onNodeWithTag("diamond-screen")
  scroll.performScrollToNode(hasTestTag("diamond-policy-card"));ui.onNodeWithTag("diamond-policy-details").assertDoesNotExist()
  ui.onNodeWithTag("diamond-policy-toggle").performClick();ui.onNodeWithTag("diamond-policy-details").assertExists();capture("276-diamonds-policy");ui.onNodeWithTag("diamond-policy-toggle").performClick()
  scroll.performScrollToNode(hasTestTag("diamond-amount"));ui.onNodeWithTag("diamond-amount").performTextReplacement("200");Espresso.closeSoftKeyboard();scroll.performScrollToNode(hasTestTag("diamond-submit"));ui.onNodeWithTag("diamond-submit").assertIsNotEnabled()
  scroll.performScrollToNode(hasTestTag("diamond-mode-cash"));ui.onNodeWithTag("diamond-mode-cash").performClick();ui.onNodeWithTag("diamond-amount").performTextReplacement("50");Espresso.closeSoftKeyboard();scroll.performScrollToNode(hasTestTag("diamond-submit"));ui.onNodeWithTag("diamond-submit").assertIsNotEnabled();text("100다이아부터 현금 정산할 수 있어요.")
  scroll.performScrollToNode(hasTestTag("diamond-amount"));ui.onNodeWithTag("diamond-amount").performTextReplacement("100");Espresso.closeSoftKeyboard();scroll.performScrollToNode(hasTestTag("diamond-preview"));text("10,000원");capture("276-diamonds-cash")
  assertFalse(requestBodies.containsKey("/api/diamonds/exchange"));assertFalse(requestBodies.containsKey("/api/diamonds/payout"));assertFalse(requestBodies.containsKey("/api/studio/payout-account"))
 }

 @Test fun summaryPlayerUsesCurrentAlbumBackdropWithoutRestartingPlayback(){
  act{it.play(Song(song),listOf(Song(song),Song(second)))};ui.waitUntil(15000){model.playing};ready("mini-player-open")
  val controller=model.controller
  ui.onNodeWithTag("mini-player-open").performClick();ready("player-art-backdrop");assertSame(controller,model.controller);assertTrue(model.playing);capture("276-summary-blur")
  ui.onNodeWithContentDescription("다음 곡").performScrollTo().performClick();ui.waitUntil(10000){model.current?.id=="design-ocean"};ready("player-art-backdrop");assertSame(controller,model.controller);assertTrue(model.playing);capture("276-summary-next-blur")
  Espresso.pressBack();ui.waitUntil(5000){!model.fullPlayer};ready("mini-player-lyrics-toggle");assertEquals("design-ocean",model.current?.id)
 }

 @Test fun referenceWorksOpensConsistentFilteredPagesAndReturns(){
  act{it.selectTab(6)};ready("current-my");ui.waitUntil(15000){!model.ownDashboardLoading}
  capture("271-my");ui.onNodeWithText("ID QXF7082  ⧉").assertIsDisplayed()
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-creations-preview"))
  ui.onNode(hasText("전체보기") and hasAnyAncestor(hasTestTag("my-creations-preview"))).performClick()
  ready("my-all-grid");capture("271-works-all")
  ui.onNodeWithTag("my-all-kind-duet").performClick();ui.onNodeWithTag("my-all-kind-duet").assertIsSelected()
  ui.onNodeWithTag("work-card-song-design-duet").assertIsDisplayed()
  ui.onNodeWithTag("work-card-song-design-cover").assertDoesNotExist();capture("271-works-duet")
  ui.onNodeWithTag("my-all-kind-dubbing").performClick();ui.onNodeWithTag("work-card-dubbing-design-dubbing").assertIsDisplayed();capture("271-works-dubbing")
  ui.onNodeWithTag("my-all-search").performTextInput("없는 제목");text("표시할 작품이 없어요");Espresso.closeSoftKeyboard()
  Espresso.pressBack();ready("my-creations-preview")
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-section-library"));ui.onNodeWithTag("my-section-library").performClick();capture("271-library")
  ui.onNodeWithTag("my-section-inventory").performClick();ready("my-inventory");capture("275-inventory")
  act{it.selectTab(5)};ready("inbox-filter-전체");capture("271-messages")
  act{it.selectTab(0)};ready("home-carousel");capture("271-home")
 }

 @Test fun myInventoryShowsWalletGiftsRankingAndStoredPublicId(){
  responses.getValue("/api/gold").put("balance",1250000).put("diamonds",payload("balance" to 2.5)).put("official_received",payload("quantity" to 9,"gifts" to JSONArray()))
  val stock=payload("id" to "stock-one","gift_type" to "heart","gift_name" to "하트","currency" to "gold","value" to 50,"available" to true,"image" to "/assets/gifts/heart.webp")
  responses["/api/me/gift-inventory"]=payload("items" to arr(stock,JSONObject(stock.toString()).put("id","stock-two")))
  responses.getValue("/api/producers/design-own/gifts").put("total_gold",2100).put("free_count",60)
  act{it.selectTab(6)};ready("current-my");ui.waitUntil(15000){!model.ownDashboardLoading}
  ui.onNodeWithTag("my-section-activity").assertDoesNotExist();ui.onNodeWithText("ID QXF7082  ⧉").performClick()
  val clipboard=context.getSystemService(android.content.ClipboardManager::class.java)
  ui.runOnIdle{assertEquals("QXF7082",clipboard.primaryClip?.getItemAt(0)?.text?.toString())};capture("275-my")
  ui.onNodeWithTag("my-gift-ranking").performClick();ready("my-gift-ranking-page");text("★x1,320");text("★x840");capture("275-ranking")
  assertTrue(ui.onNodeWithTag("my-gift-rank-1").fetchSemanticsNode().boundsInRoot.top<ui.onNodeWithTag("my-gift-rank-2").fetchSemanticsNode().boundsInRoot.top)
  Espresso.pressBack();ui.onNodeWithTag("my-section-inventory").performClick();ready("my-inventory")
  val scroll=ui.onNodeWithTag("current-my")
  scroll.performScrollToNode(hasTestTag("inventory-gold"));ui.onNodeWithTag("inventory-balance-골드",useUnmergedTree=true).assertTextEquals("1,250,000 G")
  scroll.performScrollToNode(hasTestTag("inventory-silver"));ui.onNodeWithTag("inventory-balance-실버",useUnmergedTree=true).assertTextEquals("80 S")
  scroll.performScrollToNode(hasTestTag("inventory-diamonds"));ui.onNodeWithTag("inventory-balance-다이아",useUnmergedTree=true).assertTextEquals("2.5 ◇");capture("275-inventory-wallet")
  scroll.performScrollToNode(hasTestTag("my-owned-gift-heart-available"));text("2개 보유");capture("275-inventory-gifts")
  scroll.performScrollToNode(hasTestTag("inventory-equipment"));ui.onNodeWithTag("inventory-equipment").performClick();ready("owned-inventory");Espresso.pressBack()
  scroll.performScrollToNode(hasTestTag("my-section-library"));ui.onNodeWithTag("my-section-library").performClick();ready("my-library-cards")
  assertFalse(requestBodies.containsKey("/api/me/gift-inventory/buy"));assertFalse(requestBodies.containsKey("/api/diamonds/exchange"))
 }

 @Test fun myInventoryUsesOneLoaderAcrossWalletAndStock(){
  val wallet=CountDownLatch(1);val stock=CountDownLatch(1)
  heldResponses["/api/gold"]=wallet;heldRequests["/api/gold"]=CountDownLatch(1)
  heldResponses["/api/me/gift-inventory"]=stock;heldRequests["/api/me/gift-inventory"]=CountDownLatch(1)
  try{
   act{it.selectTab(6)};ready("current-my");ui.onNodeWithTag("my-section-inventory").performClick()
   ui.waitUntil(10000){heldRequests.getValue("/api/gold").count==0L&&heldRequests.getValue("/api/me/gift-inventory").count==0L}
   ui.onAllNodesWithTag("my-inventory-loading").assertCountEquals(1)
   wallet.countDown();heldResponses.remove("/api/gold");ui.onAllNodesWithTag("my-inventory-loading").assertCountEquals(1)
   stock.countDown();heldResponses.remove("/api/me/gift-inventory")
   ui.waitUntil(10000){ui.onAllNodesWithTag("my-inventory-loading").fetchSemanticsNodes().isEmpty()}
  }finally{wallet.countDown();stock.countDown();heldResponses.clear();heldRequests.clear()}
 }

 @Test fun referenceSongFitsActionsAndScrollControlsPlayer(){
  val longSong=JSONObject(song.toString()).put("description","늦은 밤의 골목을 지나며 오늘의 마음을 되돌아봅니다. 평소에는 지나쳤던 풍경과 마음속에 남아 있던 말을 차분히 꺼내는 곡입니다. 조금 느리게 걸어도 괜찮다는 이야기를 음악으로 남겼어요. 마지막까지 함께 들어주세요.")
  responses["/api/tracks/design-song"]=payload("track" to longSong,"comments" to JSONArray())
  act{it.openSong(Song(longSong))};ready("song-detail-listen")
  ui.onNodeWithTag("song-action-좋아요").assertIsDisplayed();ui.onNodeWithTag("song-action-선물").assertIsDisplayed();ui.onNodeWithTag("song-details-jump").assertIsDisplayed()
  ui.onNodeWithTag("mini-player").assertDoesNotExist()
  val jumpBounds=ui.onNodeWithTag("song-details-jump-label",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  val viewportBounds=ui.onNodeWithTag("song-detail-scroll").fetchSemanticsNode().boundsInRoot
  assertTrue("The complete details label stays inside the viewport",jumpBounds.bottom<=viewportBounds.bottom&&jumpBounds.top>=viewportBounds.top)
  val jumpLayouts=mutableListOf<TextLayoutResult>();ui.onNodeWithTag("song-details-jump-label",useUnmergedTree=true).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(jumpLayouts)}
  capture("274-jump-before-assert");assertFalse("Details label overflow: size=${jumpLayouts.single().size}, width=${jumpLayouts.single().didOverflowWidth}, height=${jumpLayouts.single().didOverflowHeight}, bounds=$jumpBounds, viewport=$viewportBounds",jumpLayouts.single().hasVisualOverflow);assertTrue("Full text height is visible",jumpBounds.height>=jumpLayouts.single().size.height-1);capture("271-song-hero")
  ui.onNodeWithTag("song-detail-listen").performClick();ui.waitUntil(15000){model.playing}
  ui.onNodeWithTag("mini-player").assertDoesNotExist()
  ui.onNodeWithTag("song-details-jump").performScrollTo().performClick();ready("mini-player");ui.onNodeWithTag("mini-player").assertIsDisplayed()
  ui.onNodeWithTag("song-description-toggle").assertIsDisplayed();capture("271-song-details")
  ui.onNodeWithTag("song-description-toggle").performClick();ui.onNodeWithText("접기").assertIsDisplayed()
  ui.onNodeWithTag("song-description-toggle").performClick();ui.onNodeWithText("더보기").assertIsDisplayed()
  ui.onNodeWithTag("song-detail-scroll").performScrollToIndex(0);ui.onNodeWithTag("song-detail-listen").assertIsDisplayed();ui.onNodeWithTag("mini-player").assertDoesNotExist()
  assertTrue(model.playing)
  Espresso.pressBack();ready("mini-player");assertTrue(model.playing)
 }
 @Test fun referenceRedesignKeepsRealRoutesAndSeparateMySections(){
  capture("reference-home")
  act{it.selectTab(2)};ready("current-play");capture("reference-play")
  act{it.selectTab(3)};ready("community-main");capture("reference-community")
  act{it.selectTab(5)};ready("inbox-filter-전체");capture("reference-messages")
  ui.onNodeWithTag("inbox-filter-공지").performClick();ui.onNodeWithTag("inbox-filter-공지").assertIsSelected()
  act{it.selectTab(6)};ready("current-my")
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-section-library"))
  capture("reference-my-works")
  ui.onNodeWithTag("my-section-library").performClick()
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-library-cards"));capture("reference-my-library")
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-section-inventory"))
  ui.onNodeWithTag("my-section-inventory").performClick()
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-inventory"));capture("reference-my-inventory")
  act{it.openSong(Song(song))};ready("song-detail-listen");capture("reference-song")
  ui.onNodeWithTag("song-detail-listen").performClick();ui.waitUntil(15000){model.current?.id=="design-song"}
  assertEquals("design-song",model.detail?.id)
 }
 @get:Rule val ui=createEmptyComposeRule()
 private val instrumentation=InstrumentationRegistry.getInstrumentation()
 private val context=instrumentation.targetContext
 private lateinit var screen:ActivityScenario<MainActivity>
 private lateinit var server:ServerSocket
 private lateinit var model:MusicModel
 private val workers=Executors.newCachedThreadPool()
 private val responses=ConcurrentHashMap<String,JSONObject>()
 private val responseStatuses=ConcurrentHashMap<String,Int>()
 private val requestBodies=ConcurrentHashMap<String,String>()
 private val uploadBytes=ConcurrentHashMap<String,Int>()
 private val requestUrls=java.util.concurrent.CopyOnWriteArrayList<String>()
 private val dmDeletes=java.util.concurrent.CopyOnWriteArrayList<String>()
 private val heldResponses=ConcurrentHashMap<String,CountDownLatch>()
 private val heldRequests=ConcurrentHashMap<String,CountDownLatch>()
 private val now=System.currentTimeMillis()/1000
 private val me=payload("id" to "design-user","profile_id" to "design-own","name" to "소리","display_name" to "소리(밤산책)","email" to "design@example.test","provider" to "email","image_version" to "sample-ocean")
 private fun arr(vararg values:Any)=JSONArray().apply{values.forEach{put(it)}}
 private fun person(id:String,name:String,user:String)=payload("id" to id,"name" to name,"display_name" to "$name(밤산책)","user_id" to user,"image_version" to "sample","bio" to "좋아하는 음악을 듣고, 나만의 목소리로 남겨요.","crew_name" to "밤산책")
 private val own=person("design-own","소리","design-user").put("public_number",5049).put("public_id","QXF7082")
 private val peer=person("design-peer","하루","design-other")
 private val crew=payload("id" to "design-crew","name" to "밤산책","description" to "하루 끝, 음악으로 만나는 우리. 서로의 노래를 듣고 함께 불러요.","interests" to "City Pop · Ballad · R&B","image_version" to "sample","level" to 3,"xp" to 1280,"next_xp" to 2000,"capacity" to 50,"members" to 12,"recruiting" to 1)
 private val member=payload("crew_id" to "design-crew","user_id" to "design-user","role" to "member","joined_sequence" to 1,"joined" to now-86400,"muted" to 0)
 private fun track(id:String,title:String,cover:Boolean=false)=payload("id" to id,"title" to title,"artist" to "NOVA","artist_id" to "design-artist","producer" to if(cover)"하루" else "소리","producer_id" to if(cover)"design-peer" else "design-own","producer_image_version" to "sample","user_id" to if(cover)"design-other" else "design-user","kind" to if(cover)"cover" else "original","genre" to "City Pop","description" to "오늘의 마음을 음악으로 남겨요.","duration" to 180,"has_cover" to 1,"cover_version" to "sample","has_ai_artist" to if(cover)0 else 1,"plays" to 128,"likes" to 24,"comments" to 3,"covers" to 4,"status" to "published","created" to now-3600,"lyrics_mode" to "synced","lyrics_access" to "line","karaoke_ready" to !cover,"original_id" to "design-song")
 private val song=track("design-song","밤의 산책")
 private val second=track("design-ocean","푸른 순간")
 private val cover=track("design-cover","밤의 산책",true)
 private val duet=track("design-duet","우리의 멜로디",true).put("cover_mode","duet").put("duet_open",1).put("duet_part","first")
 private val playlist=payload("id" to "design-list","name" to "퇴근길에 듣는 음악","user_id" to "design-user","owner_name" to "소리","tracks" to 4,"is_public" to 1)
 private val rank=arr(payload("rank" to 1,"profile_id" to "design-peer","name" to "하루","image_version" to "sample","score" to 1320,"stars" to 20,"gold" to 1300),payload("rank" to 2,"profile_id" to "design-other","name" to "새벽","score" to 840,"stars" to 40,"gold" to 800))

 @Before fun launch(){
  assertTrue(context.packageName.endsWith(".test"))
  assertTrue("Capture is emulator-only",android.os.Build.HARDWARE in listOf("ranchu","goldfish"))
  NativeSession.put(context,"cookie","");NativeSession.put(context,"ticket","")
  responses["/api/me"]=payload("user" to me,"membership" to payload("plan" to "free"),"providers" to JSONArray(),"emailEnabled" to true)
  responses["/api/me/profile"]=payload("profile" to own,"followers" to arr(peer),"follower_count" to 24,"following_count" to 18)
  responses["/api/me/profile?section=activity"]=payload("recent" to arr(payload("kind" to "like","created" to now,"title" to "푸른 순간","target" to "design-ocean","route" to "song")),"received" to JSONArray())
  responses["/api/me/player"]=payload("player" to payload("level" to 3,"xp" to 180,"remaining" to 120,"progress" to 0.2),"inventory" to JSONArray(),"rewards" to JSONArray(),"rules" to JSONArray())
  responses["/api/me/gift-inventory"]=payload("items" to JSONArray())
  responses["/api/library"]=payload("likes" to arr(song,cover),"collections" to arr(playlist),"follows" to arr(payload("target_id" to "design-peer","kind" to "producer","name" to "하루")))
  responses["/api/history"]=payload("tracks" to arr(second,song,cover))
  responses["/api/catalog"]=payload("tracks" to arr(song,second,cover,duet),"producers" to arr(peer,own),"artists" to arr(payload("id" to "design-artist","name" to "NOVA","image_version" to "sample")))
  responses["/api/discovery"]=responses.getValue("/api/catalog")
  responses["/api/search"]=responses.getValue("/api/catalog")
  responses["/api/community"]=payload("tracks" to arr(cover,duet,song),"producers" to arr(peer,own))
  responses["/api/karaoke"]=payload("tracks" to arr(song,second))
  responses["/api/play/latest"]=payload("tracks" to arr(second,song))
  responses["/api/voice/status"]=payload("enabled" to true)
  responses["/api/voice/public-rooms"]=payload("rooms" to arr(payload("id" to "design-room","title" to "퇴근길 음악 이야기","host_name" to "하루","member_count" to 3,"background" to "navy"),payload("id" to "design-room-2","title" to "밤의 라디오","host_name" to "새벽","member_count" to 2,"background" to "night")))
  responses["/api/voice/options"]=payload("crews" to arr(crew))
  responses["/api/community/rankings"]=payload("rows" to arr(payload("name" to "밤의 산책","detail" to "솔로 · 하루","score" to 12,"href" to "#song/design-song")))
  val dubbing=payload("id" to "design-dubbing","title" to "마지막 전철","ownerName" to "소리","owner_name" to "소리","genres" to arr("일상","감동"),"roleCount" to 2,"participants" to 1,"duration" to 60,"state" to "recruiting","visibility" to "public")
  responses["/api/dubbing/projects"]=payload("projects" to arr(dubbing),"nextOffset" to null)
  responses["/api/play/participate"]=payload("projects" to arr(dubbing),"nextOffset" to null)
  responses["/api/play/works"]=payload("works" to arr(cover,duet,JSONObject(dubbing.toString()).put("type","dubbing")),"nextOffset" to null)
  responses["/api/dubbing/config"]=payload("enabled" to true,"aiAvailable" to false,"recordingEnabled" to true,"soundPriceGold" to 50,"goldChargingEnabled" to false,"quota" to payload("limit" to 0,"remaining" to 0))
  responses["/api/duets"]=payload("tracks" to arr(duet))
  responses["/api/karaoke/design-song"]=payload("track" to song,"words" to JSONArray(),"mr" to "/media/sample/audio")
  responses["/api/duets/design-duet"]=payload("track" to song,"words" to JSONArray(),"mr" to "/media/sample/audio","duet" to payload("parent_id" to "design-duet","part" to "second","partner" to duet))
  responses["/api/studio"]=payload("producer" to own,"artists" to arr(payload("id" to "design-artist","name" to "NOVA","genre" to "City Pop")),"upload_quota" to payload("used" to 2,"limit" to 10,"remaining" to 8),"tracks" to arr(song,second,JSONObject(cover.toString()).put("user_id","design-user")))
  responses["/api/playlists"]=payload("playlists" to arr(playlist))
  responses["/api/playlists/design-list"]=payload("playlist" to playlist,"tracks" to arr(song,second,cover,duet))
  responses["/api/cover-rankings"]=payload("tracks" to arr(JSONObject(cover.toString()).put("rank",1).put("rank_likes",24)),"singers" to arr(peer))
  responses["/api/producers/design-peer"]=payload("profile" to peer,"tracks" to JSONArray(),"covers" to arr(cover,duet),"followers" to 128)
  responses["/api/producers/design-own"]=payload("profile" to own,"tracks" to arr(song,second),"covers" to arr(cover),"followers" to 24)
  responses["/api/producers/design-own?dashboard=1"]=payload("profile" to own,"tracks" to arr(song,second),"covers" to arr(cover,duet),"dubbings" to arr(dubbing),"followers" to 24,"following_count" to 18,"crew" to crew,"artists" to arr(payload("id" to "design-artist","name" to "NOVA")),"gallery" to arr(payload("url" to "/media/producer-gallery/design-photo?v=sample")))
  responses["/api/producers/design-own/gallery"]=payload("photos" to arr(payload("id" to "own-photo","url" to "/media/profile-gallery/own-photo?v=sample")))
  responses["/api/artists/design-artist"]=payload("profile" to payload("id" to "design-artist","name" to "NOVA","bio" to "도시의 밤과 푸른 순간을 노래하는 AI 아티스트","image_version" to "sample","user_id" to "design-user"),"tracks" to arr(song,second),"followers" to 86,"can_manage" to true,"gallery" to arr(payload("id" to "photo-1","url" to "/media/artist-gallery/photo-1?v=sample"),payload("id" to "photo-2","url" to "/media/artist-gallery/photo-2?v=sample")))
  for(t in listOf(song,second,cover,duet)){
   val id=t.getString("id")
   responses["/api/studio/tracks/$id"]=payload("profile" to JSONObject(t.toString()).put("ai_tool","Suno").put("lyrics","[00:00.000] 오늘의 마음을 담아요"),"karaoke" to payload("mr_ready" to true))
   responses["/api/tracks/$id"]=payload("track" to t)
   responses["/api/tracks/$id/comments"]=payload("comments" to arr(payload("id" to "sample-comment","name" to "하루","body" to "퇴근길에 계속 듣고 있어요!","user_id" to "design-other","created" to now-300)))
   responses["/api/tracks/$id/covers"]=payload("covers" to arr(cover))
   responses["/api/tracks/$id/lyrics/line"]=payload("line" to payload("text" to "오늘의 마음을 이 노래에 담아요","from" to 0,"until" to 180))
   responses["/api/playback/$id"]=payload("id" to "sample-listen-$id","src" to "/media/sample/audio","duration" to 180,"preview" to false,"bitrate_kbps" to 128)
   responses["/api/tracks/$id/gifts"]=payload("ranking" to rank)
  }
  responses["/api/producers/design-peer/gifts"]=payload("ranking" to rank)
  responses["/api/producers/design-own/gifts"]=payload("ranking" to rank)
  val gifts=JSONArray();listOf(Triple("lollipop","막대사탕",1),Triple("balloon","풍선",5),Triple("clover","행운",30),Triple("heart","하트",50),Triple("cheer-star","응원별",100),Triple("coffee","커피",300),Triple("microphone","마이크",500),Triple("crown","왕관",777),Triple("superstar","스타",1000),Triple("moon","달빛",2000)).forEach{(id,name,cost)->gifts.put(payload("id" to id,"name" to name,"gold" to cost,"image" to "/assets/gifts/$id.${if(id=="lollipop")"png"else"webp"}"))}
  responses["/api/gold"]=payload("balance" to 500,"free" to payload("balance" to 8,"gift" to payload("id" to "star","name" to "응원별","image" to "/assets/gifts/star.webp"),"rewards" to arr(payload("kind" to "checkin","amount" to 3,"eligible" to true,"claimed" to false),payload("kind" to "listen","amount" to 1,"progress" to 2,"target" to 5,"eligible" to false,"claimed" to false))),"gifts" to gifts,"packs" to JSONArray())
  val silver=JSONArray();listOf(Triple("letter","손편지",2),Triple("sticker","반짝 스티커",5),Triple("bell","은종",10),Triple("ribbon","리본 배지",20),Triple("bouquet","작은 부케",50),Triple("photo-frame","포토액자",100),Triple("lantern","응원 등불",200),Triple("trophy","미니 트로피",500),Triple("music-box","달빛 오르골",1000)).forEach{(id,name,cost)->silver.put(payload("id" to "silver-$id","name" to name,"silver" to cost,"free" to true,"image" to "/assets/gifts/silver-$id.webp"))}
  responses.getValue("/api/gold").put("silver_gifts",silver).getJSONObject("free").put("balance",80).put("gift",payload("id" to "star","name" to "실버","image" to "/assets/gifts/silver-coin-v1.webp"))
  responses["/api/gold/balance"]=payload("balance" to 500,"silver_balance" to 80)
  responses["/api/notifications/summary"]=payload("unread" to 1)
  responses["/api/notifications"]=payload("unread" to 1,"next" to null,"items" to arr(payload("id" to "notice-1","actor_name" to "하루","actor_profile_id" to "design-peer","actor_image_version" to "sample","created" to now,"kind" to "gift","gift_name" to "손편지","quantity" to 5,"amount" to 10,"currency" to "silver","source_title" to "밤의 산책","target" to "design-cover","available" to 1,"read_at" to 0)))
  responses["/api/crews"]=payload("mine" to "design-crew","crews" to arr(crew,payload("id" to "other-crew","name" to "새벽 라디오","description" to "감성적인 목소리가 모이는 곳","level" to 2,"members" to 8,"capacity" to 20,"recruiting" to 1)),"tracks" to arr(cover,song))
  responses["/api/crews/design-crew"]=payload("crew" to crew,"membership" to member,"members" to arr(JSONObject(own.toString()).put("role","member"),JSONObject(peer.toString()).put("role","owner")),"tracks" to arr(cover,song),"rules" to payload("publishedTrack" to 1,"receivedGold" to 1,"dailyChat" to 10,"levels" to arr(payload("level" to 1,"xp" to 0),payload("level" to 3,"xp" to 1000),payload("level" to 4,"xp" to 2000))))
  responses["/api/crews/design-crew/settings"]=payload("muted" to false)
  responses["/api/crews/design-crew/messages"]=payload("membership" to member,"messages" to arr(payload("id" to "sample-crew-1","request_id" to "sample-crew-1","user_id" to "design-other","profile_id" to "design-peer","name" to "하루","role" to "owner","sequence" to 2,"body" to "이번 주엔 어떤 노래를 함께 부를까요?","created" to now-900,"kind" to "message"),payload("id" to "sample-crew-2","request_id" to "sample-crew-2","user_id" to "design-user","profile_id" to "design-own","name" to "소리","role" to "member","sequence" to 3,"body" to "밤의 산책 듀엣 어때요? 🎵","created" to now-600,"kind" to "message")),"has_more" to false,"joined_sequence" to 1,"latest_sequence" to 3)
  responses["/api/dm/summary"]=payload("unread" to 3,"crew" to payload("id" to "design-crew","name" to "밤산책","unread" to 2,"muted" to false))
  responses["/api/dm"]=payload("conversations" to arr(JSONObject(peer.toString()).put("last_message","다음에도 같이 불러요 🎵").put("updated",now-60).put("unread",1).put("muted",0),payload("id" to "design-friend","name" to "새벽","image_version" to "sample","last_message" to "새로 올린 커버 잘 들었어요!","updated" to now-1800,"unread" to 0,"muted" to 1)))
  responses["/api/dm/design-peer"]=payload("peer" to peer,"settings" to payload("muted" to 0),"messages" to arr(payload("id" to "sample-dm-1","sender_id" to "design-other","recipient_id" to "design-user","body" to "새 커버 분위기 정말 좋아요!","sequence" to 1,"created" to now-900,"read_at" to now-800),payload("id" to "sample-dm-2","sender_id" to "design-user","recipient_id" to "design-other","body" to "고마워요! 다음엔 듀엣도 함께해요.","sequence" to 2,"created" to now-600,"read_at" to now-500),payload("id" to "sample-dm-3","sender_id" to "design-other","recipient_id" to "design-user","body" to "다음에도 같이 불러요 🎵","sequence" to 3,"created" to now-60)),"has_more" to false)
  val photos=listOf("nova.png","ocean.png").map{instrumentation.context.assets.open("design/$it").use{stream->stream.readBytes()}}
  val giftsBytes=instrumentation.context.assets.list("design/gifts").orEmpty().associateWith{instrumentation.context.assets.open("design/gifts/$it").use{stream->stream.readBytes()}}
  val audio=ByteBuffer.allocate(44+48000*2*180).order(ByteOrder.LITTLE_ENDIAN).apply{put("RIFF".toByteArray());putInt(capacity()-8);put("WAVEfmt ".toByteArray());putInt(16);putShort(1);putShort(1);putInt(48000);putInt(96000);putShort(2);putShort(16);put("data".toByteArray());putInt(capacity()-44)}.array()
  server=ServerSocket(0,20,InetAddress.getByName("127.0.0.1"))
  workers.execute{while(!server.isClosed)try{val socket=server.accept();workers.execute{try{socket.use{c->
   val input=c.getInputStream().buffered()
   fun line():String{val bytes=ByteArrayOutputStream();while(true){val b=input.read();if(b<0||b==10)break;if(b!=13)bytes.write(b)};return bytes.toString("UTF-8")}
   val request=line().split(" ");if(request.size<2)return@use
   val path=request[1].substringBefore('?');var length=0
   while(true){val header=line();if(header.isEmpty())break;if(header.startsWith("Content-Length:",true))length=header.substringAfter(":").trim().toInt()}
   if(length>0){val body=ByteArray(length);var read=0;while(read<length){val n=input.read(body,read,length-read);if(n<0)break;read+=n};uploadBytes[path]=read;requestBodies[path]=String(body,0,read,Charsets.UTF_8)}
   requestUrls.add(request[1])
   if(request[0]=="DELETE"&&(path=="/api/dm"||path.startsWith("/api/dm/"))){
    dmDeletes.add(path)
    if(responseStatuses.getOrDefault(path,200)==200){
     val inbox=responses.getValue("/api/dm")
     val keep=inbox.getJSONArray("conversations").objects().filterNot{it.optString("id")==path.substringAfterLast('/')}
     responses["/api/dm"]=JSONObject(inbox.toString()).put("conversations",JSONArray(keep))
    }
   }
   heldResponses[path]?.let{gate->heldRequests[path]?.countDown();gate.await(20,TimeUnit.SECONDS)}
   val out=c.getOutputStream()
   if(path=="/api/chat/events"){
    out.write("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n".toByteArray());repeat(30){out.write("event: heartbeat\ndata: {}\n\n".toByteArray());out.flush();Thread.sleep(1000)}
   }else{
    val type:String;val bytes:ByteArray
    val webAsset=if(path.startsWith("/api/")||path.startsWith("/media/"))null else runCatching{instrumentation.context.assets.open("current-web/"+(if(path=="/")"index.html" else path.removePrefix("/"))).use{it.readBytes()}}.getOrNull()
    when{webAsset!=null->{type=when{path.endsWith(".js")->"application/javascript; charset=utf-8";path.endsWith(".css")->"text/css; charset=utf-8";path.endsWith(".svg")->"image/svg+xml";else->"text/html; charset=utf-8"};bytes=webAsset}
     path=="/api/dubbing/projects/poster-original/poster"->{type="image/png";bytes=photos[0]}
     path=="/media/sample/audio"->{type="audio/wav";bytes=audio}
     path.startsWith("/media/")->{type="image/png";bytes=photos[if(path.contains("ocean")||path.contains("own")||path.contains("photo-2")||path.contains("crew"))1 else 0]}
     path.startsWith("/assets/gifts/")->{type=if(path.endsWith(".png"))"image/png"else"image/webp";bytes=giftsBytes[path.substringAfterLast('/')]?:ByteArray(0)}
     else->{type="application/json";bytes=(responses[request[1]]?:responses[path]?:payload("ok" to true)).toString().toByteArray()}}
    val status=responseStatuses[path]?:200
    val session=if(path=="/api/auth/mobile/exchange"&&status==200)"Set-Cookie: aifect_session=browser-fixture; Path=/; HttpOnly\r\n" else ""
    out.write("HTTP/1.1 $status Response\r\n${session}Content-Type: $type\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray());out.write(bytes)
   }
  }}catch(_:IOException){}catch(_:InterruptedException){Thread.currentThread().interrupt()}}}catch(_:IOException){} }
  screen=ActivityScenario.launch(Intent(context,MainActivity::class.java).putExtra("testOrigin","http://127.0.0.1:${server.localPort}"))
  screen.onActivity{model=ViewModelProvider(it)[MusicModel::class.java];it.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)}
  ui.waitUntil(30000){!model.loading&&model.user!=null&&model.home.isNotEmpty()}
 }
 @After fun close(){if(::screen.isInitialized)screen.close();context.stopService(Intent(context,PlaybackService::class.java));if(::server.isInitialized)server.close();workers.shutdownNow()}
 private fun ready(tag:String){try{ui.waitUntil(15000){ui.onAllNodesWithTag(tag,useUnmergedTree=true).fetchSemanticsNodes().isNotEmpty()}}catch(e:Throwable){capture("failure-$tag");throw AssertionError("Timed out waiting for $tag",e)}}
 private fun text(value:String){ui.waitUntil(15000){ui.onAllNodesWithText(value).fetchSemanticsNodes().isNotEmpty()}}
 private fun act(block:(MusicModel)->Unit){screen.onActivity{block(model)};ui.waitForIdle()}
 private fun capture(name:String){ui.waitForIdle();instrumentation.waitForIdleSync();Thread.sleep(850);val image=instrumentation.uiAutomation.takeScreenshot();val dir=File(context.getExternalFilesDir(null),"design-2549");dir.mkdirs();FileOutputStream(File(dir,name+".png")).use{image.compress(Bitmap.CompressFormat.PNG,100,it)};image.recycle()}

 @Test fun polish268GalleryScrollsAndPhotosReallyLoad(){
  val photos=JSONArray((0..15).map{payload("id" to "own-$it","url" to "/media/profile-gallery/own-$it?v=sample")})
  responses["/api/producers/design-own/gallery"]=payload("photos" to photos)
  act{it.refreshMyGallery(true)};ui.waitUntil(15000){model.ownGallery?.size==16}
  act{it.selectTab(6)};ready("my-avatar-open");ui.onNodeWithTag("my-avatar-open").performClick();ready("profile-photo-viewer");ready("profile-image-loaded");capture("polish-268-own-avatar");Espresso.pressBack()
  ui.onNodeWithTag("current-my").performScrollToNode(hasText("갤러리"));ui.onAllNodesWithText("전체보기").onFirst().performClick();ready("gallery-photo-grid")
  ui.onNodeWithTag("gallery-photo-grid").performScrollToIndex(15);ui.onNodeWithTag("gallery-photo-15").performClick();ready("profile-photo-viewer");ready("profile-image-loaded")
  assertTrue(model.photoPreview?.url?.contains("own-15")==true);capture("polish-268-gallery-zoom");Espresso.pressBack();ready("gallery-photo-15");capture("polish-268-gallery-scroll");Espresso.pressBack()
  act{it.openProfile("design-peer")};ready("profile-photo-frame");ui.onNodeWithTag("profile-photo-frame").performClick();ready("profile-photo-viewer");ready("profile-image-loaded");assertTrue(model.photoPreview?.url?.contains("/producer/design-peer")==true);Espresso.pressBack();Espresso.pressBack()
  responses.getValue("/api/artists/design-artist").getJSONObject("profile").put("bio",("루넷은 달빛을 노래하는 AI 가수예요. 새로운 음악과 이야기를 여러분과 나눕니다. ").repeat(8))
  act{it.openProfile("design-artist","artist")};ready("profile-bio-toggle");ui.onNodeWithTag("profile-bio-toggle").performClick();ui.onNodeWithTag("profile-scroll").performScrollToNode(hasTestTag("profile-bio-toggle"));ui.onNodeWithText("숨기기").assertIsDisplayed();capture("polish-268-artist-bio");ui.onNodeWithTag("profile-bio-toggle").performClick()
  ui.onNodeWithTag("profile-scroll").performScrollToNode(hasText("갤러리") and hasClickAction());ui.onNode(hasText("갤러리") and hasClickAction()).performClick();ready("artist-photo-gallery")
  ui.onNodeWithTag("profile-scroll").performScrollToNode(hasTestTag("artist-photo-gallery"));ui.onAllNodesWithContentDescription("NOVA 갤러리 사진 크게 보기").onFirst().performClick();ready("profile-photo-viewer");ready("profile-image-loaded");capture("polish-268-artist-photo")
 }
 @Test fun polish268GalleryArrivesBeforeSlowDashboard(){
  ui.waitUntil(15000){model.ownGallery?.isNotEmpty()==true}
  val gate=CountDownLatch(1);heldResponses["/api/producers/design-own"]=gate
  try{act{it.ownDashboard=null;it.refreshMyDashboard(true);it.selectTab(6)};ui.onNodeWithTag("current-my").performScrollToNode(hasText("갤러리"));ui.onAllNodesWithContentDescription("갤러리 사진").onFirst().assertIsDisplayed();capture("polish-268-fast-gallery")}finally{gate.countDown();heldResponses.clear()}
 }
 @Test fun polish268ShopCategoriesKeepCurrencyWithinGifts(){
  val frame=payload("sku" to "frame-test","name" to "오로라 링","kind" to "PROFILE_FRAME","periodPrices" to payload("P7D" to 50,"P1M" to 150,"P3M" to 390),"assetPaths" to payload("thumbnail" to "/media/frame/image"))
  val theme=payload("sku" to "theme-test","name" to "별빛 라운지","kind" to "TALKING_ROOM_THEME","periodPrices" to payload("P7D" to 100,"P1M" to 300,"P3M" to 790),"assetPaths" to payload("roomCard" to "/media/theme/image"))
  responses["/api/decorations"]=payload("products" to arr(frame,theme),"periods" to payload("P7D" to "7일","P1M" to "1개월","P3M" to "3개월"))
  act{it.selectTab(6);it.showShop=true};ready("shop-item-balloon");ui.onNodeWithTag("shop-tab-silver").performClick();ready("shop-item-silver-letter");capture("polish-268-gift-tabs")
  ui.onNodeWithTag("shop-category-frames").performClick();ready("shop-decoration-frame-test");ui.onNodeWithTag("shop-tab-silver").assertDoesNotExist();ui.onNodeWithTag("shop-decoration-frame-test").performClick();ui.onNodeWithTag("decoration-period-P1M").performClick();text("150 G");capture("polish-268-frame-purchase");ui.onNodeWithText("취소").performClick()
  ui.onNodeWithTag("shop-category-themes").performClick();ready("shop-decoration-theme-test");capture("polish-268-theme-shop")
  assertFalse(requestBodies.containsKey("/api/decorations/buy"));ui.onNodeWithTag("shop-category-gifts").performClick();ready("shop-item-silver-letter")
 }
 @Test fun chartSwipeAndArrowNavigateTheSameTenSongPages(){
  act{it.selectTab(3)}
  ready("community-main")
  ui.onNodeWithContentDescription("전체 메뉴").assertDoesNotExist()
  val rows=(1..23).map { track("swipe-$it","차트 테스트 $it").put("chart_rank",it) }
  responses["/api/catalog?section=tracks&chart=top&period=week"]=payload("tracks" to JSONArray(rows))
  act{it.selectTab(0)}
  ui.onNode(hasText("인기 차트") and hasAnyAncestor(hasTestTag("listen-tabs"))).performClick()
  text("이번 주 · 1–10위")
  val pager=ui.onNodeWithTag("home-chart-pager")
  pager.performTouchInput{swipeLeft(durationMillis=350)}
  text("이번 주 · 11–20위")
  ui.onNodeWithContentDescription("다음 10곡").performClick()
  text("이번 주 · 21–23위")
  ui.onNodeWithContentDescription("다음 10곡").assertIsNotEnabled()
  pager.performTouchInput{swipeRight(durationMillis=350)}
  text("이번 주 · 11–20위")
  act{it.selectTab(6)}
  ready("my-settings")
  ui.onAllNodesWithContentDescription("계정 관리").assertCountEquals(1)
  ui.onNodeWithTag("my-settings").performClick()
  text("내 지갑")
  ui.onNodeWithText("계정 관리").performScrollTo().performClick()
  ready("account-actions")
 }
 @Test fun homeKeepsTwoLineRowsAndFollowsItsTabOrder(){
  ready("home-featured-play");capture("home-257-01-top")
  val scroll=ui.onNodeWithTag("listen-scroll",useUnmergedTree=true)
  fun focus(tag:String){
   scroll.performScrollToNode(hasTestTag(tag))
   val offset=ui.onNodeWithTag(tag,useUnmergedTree=true).fetchSemanticsNode().boundsInRoot.top-scroll.fetchSemanticsNode().boundsInRoot.top
   scroll.performSemanticsAction(SemanticsActions.ScrollBy){it(0f,offset)}
  }
  val sections=listOf("recommended","charts","latest","discover","playlists")
  val encountered=linkedSetOf<String>()
  repeat(35){
   if(encountered.size<sections.size){
    val viewport=scroll.fetchSemanticsNode().boundsInRoot
    sections.mapNotNull{section->
     ui.onAllNodesWithTag("home-section-$section",useUnmergedTree=true).fetchSemanticsNodes().firstOrNull()
      ?.boundsInRoot?.takeIf{it.top>=viewport.top&&it.top<viewport.bottom}?.let{section to it.top}
    }.sortedBy{it.second}.forEach{encountered.add(it.first)}
    if(encountered.size<sections.size)scroll.performSemanticsAction(SemanticsActions.ScrollBy){it(0f,viewport.height*.28f)}
   }
  }
  assertEquals("Home must follow the same order as its four navigation tabs",sections,encountered.toList())
  focus("home-section-charts");capture("home-257-02-charts-latest")
  focus("home-section-discover");capture("home-257-03-discover-playlists")
  val longSong=Song(JSONObject(song.toString()).put("title","조금씩 멀어지고 있었나 봐 우리의 이야기를 끝까지 들어주세요").put("artist","아주 긴 이름의 가수와 함께 부르는 밤").put("plays",12840).put("likes",2410).put("comments",128))
  val original=model.home
  act{it.home=listOf(longSong)+original.drop(1)}
  scroll.performScrollToNode(hasTestTag("home-song-copy-design-song"))
  fun bounds(tag:String)=ui.onAllNodesWithTag(tag,useUnmergedTree=true).onFirst().fetchSemanticsNode().boundsInRoot
  for(tag in listOf("music-title-design-song","home-song-artist-design-song")){
   val layouts=mutableListOf<TextLayoutResult>()
   ui.onAllNodesWithTag(tag,useUnmergedTree=true).onFirst().performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(layouts)}
   assertEquals("Title and artist each occupy one line",1,layouts.single().lineCount)
  }
  val artist=bounds("home-song-artist-design-song");val stats=bounds("home-song-stats-design-song")
  val copy=bounds("home-song-copy-design-song")
  val art=ui.onNodeWithTag("home-song-art-design-song",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  capture("home-257-04-long-row")
  assertTrue("Artist remains readable",artist.width>24*context.resources.displayMetrics.density)
  assertTrue("Counts stay below artist without overlap",stats.top>=artist.bottom)
  assertTrue("Three-line block fits the artwork: text=$copy art=$art",copy.height<=art.height+6*context.resources.displayMetrics.density)
  assertTrue("Metadata stays within the row",stats.right<=copy.right+1)
  ui.onNodeWithContentDescription("재생 12840",useUnmergedTree=true).assertExists()
  act{it.home=original};scroll.performScrollToIndex(0)
  ui.onNode(hasText("모두 보기") and hasAnyAncestor(hasTestTag("home-section-recommended"))).performClick()
  ready("collection-page")
  ui.onNode(hasTestTag("home-song-meta-design-song") and hasAnyAncestor(hasTestTag("collection-page")),useUnmergedTree=true).assertIsDisplayed()
  ui.onNodeWithContentDescription("밤의 산책 부르기").assertIsDisplayed()
  capture("home-258-recommended-list")
  ui.onNode(hasTestTag("stream-play-design-ocean") and hasAnyAncestor(hasTestTag("collection-page"))).performClick()
  ui.waitUntil(15000){model.playing&&model.current?.id=="design-ocean"}
  ui.onNodeWithTag("collection-back").performClick();ready("home-featured-play")
  ui.onAllNodesWithContentDescription("밤의 산책 더보기").onFirst().performClick();text("플레이리스트 담기")
  Espresso.pressBack()
  ui.onAllNodesWithTag("stream-play-design-song").onFirst().performClick()
  ui.waitUntil(15000){model.playing&&model.current?.id=="design-song"}
 }

 @Test fun currentCommunityStartsWithPublicRoomsAndFiltersWithoutWrites(){
  responses["/api/tracks/design-ocean"]=payload("track" to track("design-ocean","푸른 순간",true).put("producer_image_version","").put("original_id","rank-ocean").put("original_has_cover",1).put("original_cover_version","rank-fallback"))
  val rankedWork=payload("id" to "design-cover","name" to "밤의 산책","detail" to "솔로","score" to 47.8,"rank_change" to 2,"href" to "#song/design-cover")
  responses["/api/community/rankings"]=payload("rows" to arr(rankedWork,payload("id" to "design-ocean","name" to "푸른 순간","detail" to "솔로","score" to 35,"href" to "#song/design-ocean")))
  responses["/api/community/rankings?category=work&period=month&workKind=solo"]=payload("rows" to arr(JSONObject(rankedWork.toString()).put("rank_change",-1)))
  responses["/api/community/rankings?category=aiArtist&period=month&workKind=solo"]=payload("rows" to arr(payload("id" to "design-artist","name" to "NOVA","image_version" to "sample","detail" to "공개 원곡 2곡","score" to 72,"href" to "#artist/design-artist")))
  val rankedCrews=listOf("design-crew" to "밤산책","crew-zero" to "ZERO","crew-eclipse" to "ECLIPSE","crew-mine" to "NOVA","crew-prism" to "PRISM").mapIndexed{i,(id,name)->payload("id" to id,"name" to name,"rank" to i+1,"detail" to "${12+i*4}명 · 활동 참여 8명","rank_change" to if(i==0)2 else if(i==2)-1 else 0,"score" to 99-i,"href" to "#crew/$id")}
  responses["/api/community/rankings?category=crew&period=month&workKind=solo"]=payload("rows" to JSONArray(rankedCrews))
  responses["/api/crews?summary=1"]=payload("mine" to "crew-mine","crews" to JSONArray(rankedCrews.mapIndexed{i,c->JSONObject(c.toString()).put("level",15-i).put("members",12+i*4).put("image_version",if(i==0)"sample" else "")}))
  responses["/api/community/rankings?category=dubbing&period=month&workKind=solo"]=payload("rows" to JSONArray(),"message" to "공개된 완성 더빙이 모이면 표시해요.")
  ui.onNodeWithTag("main-tab-3").performClick();ready("voice-room-design-room")
  ui.onNodeWithTag("community-main-voice").assertIsSelected()
  ui.onNodeWithTag("voice-search").performTextInput("없는 방");text("검색 결과가 없어요")
  ui.onAllNodesWithTag("voice-room-design-room").assertCountEquals(0)
  Espresso.closeSoftKeyboard();ui.onNodeWithTag("community-main-rankings").performClick();ready("community-rank-work-design-cover")
  ui.waitUntil(15000){requestUrls.contains("/api/tracks/design-cover")};text("하루 · 솔로")
  ui.onNodeWithTag("ranking-category-relationship").assertDoesNotExist();text("47.8점");text("35점")
  ui.onNodeWithTag("community-movement-work-design-cover",useUnmergedTree=true).assertTextEquals("▲2")
  ui.onNodeWithTag("community-movement-work-design-ocean",useUnmergedTree=true).assertTextEquals("—")
  ui.onNodeWithContentDescription("이전 순위 기록 없음",useUnmergedTree=true).assertExists()
  val categoryHeights=listOf("work","aiArtist","crew","dubbing").map{ui.onNodeWithTag("ranking-category-$it").fetchSemanticsNode().boundsInRoot.height}
  assertTrue("Each category is a touch target",categoryHeights.min()>=48*context.resources.displayMetrics.density)
  val artistLabel=mutableListOf<TextLayoutResult>();ui.onNodeWithTag("ranking-label-aiArtist",useUnmergedTree=true).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(artistLabel)}
  capture("community-261-label-check");assertTrue(artistLabel.single().lineCount in 1..2);assertFalse("AI artist label overflow: size=${artistLabel.single().size} width=${artistLabel.single().didOverflowWidth} height=${artistLabel.single().didOverflowHeight}",artistLabel.single().hasVisualOverflow)
  ui.onNodeWithTag("ranking-art-design-cover",useUnmergedTree=true).assertExists()
  ui.waitUntil(15000){requestUrls.any{it=="/media/producer/design-peer?v=sample"}&&ui.onAllNodesWithTag("default-profile-artwork",useUnmergedTree=true).fetchSemanticsNodes().isNotEmpty()}
  assertFalse("A cover without a profile photo must not use the original album",requestUrls.any{it.startsWith("/media/rank-ocean/cover")})
  ui.onNodeWithTag("stream-play-design-cover").performClick();ui.waitUntil(15000){model.playing&&model.current?.id=="design-cover"}
  ui.onNodeWithTag("mini-player").assertDoesNotExist()
  capture("community-261-work")
  ui.onNodeWithTag("community-rank-work-design-cover").performClick();ui.waitUntil(15000){model.detail?.id=="design-cover"};Espresso.pressBack();ready("ranking-period")
  ui.onNodeWithTag("ranking-period").performClick();ui.onNodeWithTag("ranking-period-month").performClick()
  ui.waitUntil(10000){requestUrls.any{it.startsWith("/api/community/rankings?")&&it.contains("period=month")}}
  ui.waitUntil(10000){ui.onAllNodesWithText("▼1").fetchSemanticsNodes().isNotEmpty()}
  ui.onNodeWithTag("ranking-category-aiArtist").performClick();ready("community-rank-aiArtist-design-artist")
  ui.onNodeWithTag("community-photo-artist-design-artist",useUnmergedTree=true).assertExists();text("72점");capture("community-261-artists")
  ui.onNodeWithTag("community-rank-aiArtist-design-artist").performClick();ui.waitUntil(15000){model.profile?.optString("id")=="design-artist"};Espresso.pressBack();ready("ranking-category-crew")
  ui.onNodeWithTag("ranking-category-crew").performClick();ready("community-rank-crew-design-crew")
  ui.waitUntil(15000){requestUrls.any{it.startsWith("/media/crew/design-crew")}};ui.onNodeWithContentDescription("밤산책 사진",useUnmergedTree=true).assertExists();text("99점")
  val first=ui.onNodeWithTag("community-rank-crew-design-crew").fetchSemanticsNode().boundsInRoot
  val second=ui.onNodeWithTag("community-rank-crew-crew-zero").fetchSemanticsNode().boundsInRoot
  val third=ui.onNodeWithTag("community-rank-crew-crew-eclipse").fetchSemanticsNode().boundsInRoot
  assertTrue("Podium order is 2, 1, 3",second.right<first.left&&first.right<third.left)
  assertTrue("Winner has the tallest card",first.top<second.top&&first.top<third.top)
  ui.onNodeWithTag("community-movement-crew-design-crew",useUnmergedTree=true).assertTextEquals("▲2")
  ui.onNodeWithTag("my-crew-ranking").assertExists();capture("community-263-crew-rank")
  ui.onNodeWithTag("community-rankings-scroll").performScrollToNode(hasTestTag("community-rank-crew-crew-mine"));ui.onNodeWithTag("community-rank-crew-crew-mine").assertExists()
  ui.onNodeWithTag("community-rankings-scroll").performScrollToNode(hasTestTag("crew-rank-podium"))
  ui.onNodeWithTag("community-rank-crew-design-crew").performClick();ui.waitUntil(15000){model.workspace?.route=="crew/design-crew"};act{it.workspace=null};ready("ranking-category-dubbing")
  ui.onNodeWithTag("ranking-category-dubbing").performClick();text("아직 집계된 순위가 없어요.")
  responses["/api/community/rankings?category=dubbing&period=week&workKind=solo"]=payload("rows" to arr(payload("id" to "design-dub","name" to "목소리 여행","score" to 118,"detail" to "완성 더빙")))
  ui.onNodeWithTag("ranking-period").performClick();ui.onNodeWithTag("ranking-period-week").performClick();ready("community-rank-dubbing-design-dub");text("118점")
  val monitor=instrumentation.addMonitor(NativePerformanceActivity::class.java.name,null,false)
  try{
   ui.onNodeWithTag("community-rank-dubbing-design-dub").performClick()
   val activity=instrumentation.waitForMonitorWithTimeout(monitor,10000)
   assertNotNull(activity);assertEquals("dubbing/design-dub",activity.intent.getStringExtra("route"))
   instrumentation.runOnMainSync{activity.finish()}
  }finally{instrumentation.removeMonitor(monitor)}
  assertFalse(requestUrls.any{it.contains("category=relationship")});assertFalse(requestBodies.keys.any{it.startsWith("/api/voice/")})
 }
 @Test fun crewOwnerSeesTransferRequirementAndEmptyNotices(){
  responses["/api/crews?summary=1&home=1"]=payload("mine" to "design-crew","detail" to responses.getValue("/api/crews/design-crew"))
  member.put("role","owner")
  responses["/api/crews/design-crew/notices"]=payload("items" to arr())
  ui.onNodeWithTag("main-tab-3").performClick();ui.onNodeWithTag("community-main-crews").performClick()
  text("크루 관리");ui.onNodeWithText("크루 관리").performClick();text("크루장")
  ui.onNodeWithTag("crew-membership-leave").assertIsNotEnabled()
  text("크루장을 위임한 후 탈퇴할 수 있어요.")
  ui.onNodeWithTag("page-back").performClick();ui.onNodeWithText("공지").performClick()
  text("등록된 공지가 없어요")
 }
 @Test fun crewHomeOpensNoticesAndManagesOwnMembership(){
  val summary="/api/crews?summary=1&home=1"
  val leave="/api/crews/design-crew/leave"
  responses[summary]=payload("mine" to "design-crew","detail" to responses.getValue("/api/crews/design-crew"))
  member.put("joined",1704067200)
  responses["/api/crews/design-crew/notices"]=payload("items" to arr(payload("id" to "n1","title" to "이번 주 모임","body" to "금요일 저녁에 만나요.")))
  ui.onNodeWithTag("main-tab-3").performClick();ui.onNodeWithTag("community-main-crews").performClick()
  ready("native-crew-home");text("크루 관리")
  assertTrue(requestUrls.count{it==summary} in 1..2);assertFalse(requestUrls.contains("/api/crews/design-crew"));assertFalse(requestUrls.contains("/api/crews?summary=1"))
  ui.onNodeWithText("공지 · 채팅 · 크루 관리").assertDoesNotExist()
  ui.onNodeWithText("공지").performClick();text("이번 주 모임");text("금요일 저녁에 만나요.")
  assertNull(model.workspace)
  Espresso.pressBack();text("크루 관리");ui.onNodeWithText("크루 관리").performClick()
  text("2024.01.01");text("크루원");ui.onNodeWithTag("crew-membership-leave").performClick()
  ui.onNodeWithText("취소").performClick();assertFalse(requestUrls.contains(leave))
  responses[summary]=payload("mine" to JSONObject.NULL,"crews" to arr(crew))
  ui.onNodeWithTag("crew-membership-leave").performClick();ui.onNodeWithText("탈퇴").performClick()
  ready("crew-directory-scroll");assertEquals(1,requestUrls.count{it==leave})
 }
 @Test fun crewDiscoveryUsesPhotosAndFiltersAndOpensDetails(){
  responses["/api/crews?summary=1&home=1"]=payload("mine" to "design-crew","detail" to responses.getValue("/api/crews/design-crew"))
  val other=payload("id" to "other-crew","name" to "새벽 라디오","description" to "감성적인 목소리가 모이는 곳","image_version" to "sample-ocean","level" to 2,"xp" to 700,"members" to 8,"capacity" to 20,"recruiting" to 0,"interests" to "Jazz","created" to now)
  responses["/api/crews?summary=1"]=payload("mine" to "design-crew","crews" to arr(crew,other),"rankings" to arr(crew,other))
  ui.onNodeWithTag("main-tab-3").performClick();ui.onNodeWithTag("community-main-crews").performClick();text("크루 찾기");ui.onNodeWithText("크루 찾기").performClick();ready("crew-discovery-design-crew")
  ui.waitUntil(15000){requestUrls.any{it.startsWith("/media/crew/design-crew")}};capture("community-261-crews-top")
  val scroll=ui.onNodeWithTag("crew-directory-scroll",useUnmergedTree=true)
  scroll.performScrollToNode(hasTestTag("crew-discovery-design-crew"))
  val one=ui.onNodeWithTag("crew-discovery-design-crew",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  val two=ui.onNodeWithTag("crew-discovery-other-crew",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  assertTrue(one.bottom<=two.top+1f);assertEquals(one.left,two.left,1f);capture("crew-directory-rows")
  ui.onNodeWithTag("crew-discovery-design-crew").performClick();ui.waitUntil(15000){model.workspace?.route=="crew/design-crew"};act{it.workspace=null};ready("crew-directory-scroll")
  scroll.performScrollToNode(hasTestTag("crew-filters"));ui.onNodeWithTag("crew-filters").performClick();ready("crew-recruitment")
  ui.onNodeWithTag("crew-recruitment").performClick();ui.onNodeWithTag("crew-recruitment-open").performClick();ui.onNodeWithTag("crew-filter-apply").performClick()
  scroll.performScrollToNode(hasTestTag("crew-discovery-design-crew"));ui.onNodeWithTag("crew-discovery-other-crew").assertDoesNotExist()
  scroll.performScrollToNode(hasTestTag("crew-directory-search"));ui.onNodeWithTag("crew-directory-search").performTextInput("없는 크루");Espresso.closeSoftKeyboard()
  scroll.performScrollToNode(hasText("조건에 맞는 크루가 없어요"));ui.onNodeWithText("조건에 맞는 크루가 없어요").assertIsDisplayed()
  scroll.performScrollToNode(hasTestTag("crew-directory-search"));ui.onNodeWithTag("crew-directory-search").performTextClearance();Espresso.closeSoftKeyboard()
  scroll.performScrollToNode(hasTestTag("crew-directory-ranking"));ui.onNodeWithTag("crew-directory-ranking").performClick();ui.onNodeWithTag("ranking-category-crew").assertIsSelected()
  assertFalse(requestBodies.containsKey("/api/crews"))
 }
 @Test fun currentPlaySeparatesRecordingDubbingAndFinishedWorks(){
  val invalid=JSONObject(cover.toString()).put("duet_open",1).put("cover_mode","solo")
  val completed=JSONObject(duet.toString()).put("id","completed-duet").put("duet_parent_id","parent")
  val closed=JSONObject(duet.toString()).put("id","closed-duet").put("duet_open",0)
  val ownDuet=JSONObject(duet.toString()).put("id","own-duet").put("user_id","design-user")
  responses["/api/duets"]=payload("tracks" to arr(duet,invalid,completed,closed,ownDuet))
  responses["/api/tracks/design-song/covers?mode=duet&sort=recent"]=payload("covers" to arr(
   payload("id" to "join1","duet_parent_id" to "design-duet","duet_open" to 0,"user_id" to "user-a"),
   payload("id" to "join2","duet_parent_id" to "design-duet","duet_open" to 0,"user_id" to "user-a"),
   payload("id" to "join3","duet_parent_id" to "design-duet","duet_open" to 0,"user_id" to "user-b"),
   payload("id" to "join4","duet_parent_id" to "another-invitation","duet_open" to 0,"user_id" to "user-c")),"counts" to payload("duet" to 4))
  ready("main-tab-2");capture("revision-00-home")
  ui.onNodeWithTag("main-tab-2").performClick();ready("current-sing-design-song")
  ui.onNodeWithTag("current-sing-design-song").assertIsDisplayed()
  ui.onNodeWithTag("current-sing-design-ocean").assertIsDisplayed()
  capture("play-263-songs")
  ui.onNodeWithTag("play-section-duets").performClick();ready("current-sing-design-duet");text("2명 참여")
  for(id in listOf("design-cover","completed-duet","closed-duet","own-duet"))ui.onNodeWithTag("current-track-$id").assertDoesNotExist()
  val row=ui.onNodeWithTag("current-track-design-duet").fetchSemanticsNode().boundsInRoot
  assertTrue("Duet participation uses a half-width card",row.width<ui.onNodeWithTag("play-results").fetchSemanticsNode().boundsInRoot.width*.52f)
  capture("play-263-duets")
  val monitor=instrumentation.addMonitor("kr.co.aifect.app.karaoke.KaraokeActivity",null,false)
  try{ui.onNodeWithTag("current-sing-design-duet").performClick();val room=instrumentation.waitForMonitorWithTimeout(monitor,15000);assertNotNull(room)
   assertEquals("design-duet",room.intent.getStringExtra("duetParentId"));assertEquals("design-song",room.intent.getStringExtra("trackId"));room.runOnUiThread{room.finish()}
  }finally{instrumentation.removeMonitor(monitor)}
  ready("play-main-dubbing")
  ui.onNodeWithTag("play-main-dubbing").performClick();ready("dub-nav-home")
  ui.onNodeWithTag("dub-list").performScrollToNode(hasTestTag("dub-mine"));ui.onNodeWithTag("dub-mine").performClick()
  ui.waitUntil(10000){requestUrls.any{it.startsWith("/api/dubbing/projects?tab=mine")}}
  ui.onNodeWithContentDescription("더빙 홈으로").performClick()
  ui.onNodeWithTag("play-main-browse").performClick();ready("play-kind-picker")
  ui.onNodeWithTag("play-section-popular").performClick();ui.onNodeWithTag("play-kind-picker").performClick();ui.onNodeWithTag("play-kind-duet").performClick()
  ui.waitUntil(10000){requestUrls.any{it.startsWith("/api/play/works?")&&it.contains("tab=popular")&&it.contains("type=duet")}}
  assertFalse(requestBodies.keys.any{it.startsWith("/api/dubbing/")})
 }
 @Test fun polish266RecipientShowsOwnedBeforePurchasableGifts(){
  val first=payload("id" to "owned-first","gift_type" to "heart","gift_name" to "하트","image" to "/assets/gifts/heart.webp","available" to true)
  val second=JSONObject(first.toString()).put("id","owned-second")
  responses["/api/me/gift-inventory"]=payload("items" to arr(first,second))
  act{it.openProfile("design-peer")};ready("profile-gift");ui.onNodeWithTag("profile-gift").performScrollTo().performClick();ready("recipient-owned-heart")
  ui.onNodeWithTag("recipient-owned-count-heart",useUnmergedTree=true).assertTextEquals("2개 보유")
  val owned=ui.onNodeWithTag("recipient-owned-gifts").fetchSemanticsNode().boundsInRoot
  val purchasable=ui.onNodeWithTag("recipient-purchase-gifts").fetchSemanticsNode().boundsInRoot
  assertTrue(owned.bottom<=purchasable.top);capture("polish-266-recipient-gifts")
  ui.onNodeWithTag("recipient-owned-heart").performClick();ui.onNodeWithText("취소").performClick();assertFalse(requestBodies.containsKey("/api/me/gift-inventory/owned-first/send"))
  ui.onNodeWithTag("recipient-owned-heart").performClick()
  responseStatuses["/api/me/gift-inventory/owned-first/send"]=503;responses["/api/me/gift-inventory/owned-first/send"]=payload("error" to "선물 결과 확인 필요")
  ui.onNodeWithTag("recipient-owned-send-confirm").performClick();ui.waitUntil(10000){requestBodies.containsKey("/api/me/gift-inventory/owned-first/send")};text("선물 결과 확인 필요")
  val attempted=JSONObject(requestBodies.getValue("/api/me/gift-inventory/owned-first/send"))
  responseStatuses["/api/me/gift-inventory/owned-first/send"]=200;responses["/api/me/gift-inventory/owned-first/send"]=payload("items" to arr(second))
  ui.onNodeWithTag("recipient-owned-send-confirm").performClick();ready("recipient-owned-success");ui.onNodeWithTag("recipient-owned-count-heart",useUnmergedTree=true).assertTextEquals("1개 보유")
  val sent=JSONObject(requestBodies.getValue("/api/me/gift-inventory/owned-first/send"))
  assertEquals(attempted.getString("request_id"),sent.getString("request_id"));assertEquals("design-peer",sent.getString("profile_id"))
  assertFalse(requestBodies.containsKey("/api/producers/design-peer/gifts"));assertFalse(requestBodies.containsKey("/api/me/gift-inventory/buy"))
 }

 @Test fun polish266ProfilePhotoAndPublicGallery(){
  act{it.selectTab(6)};ready("my-avatar-open");ui.onNodeWithTag("my-avatar-open").performClick();ready("profile-photo-viewer")
  assertTrue(model.photoPreview?.url?.contains("/media/producer/design-own")==true);capture("polish-266-profile-photo")
  Espresso.pressBack();ready("current-my")
  responses.getValue("/api/producers/design-peer").put("gallery",arr(payload("id" to "peer-photo","url" to "/media/profile-gallery/peer-photo?v=sample"),payload("id" to "peer-photo-2","url" to "/media/profile-gallery/peer-photo-2?v=sample-ocean")))
  act{it.openProfile("design-peer")};ready("profile-public-gallery")
  ui.onNodeWithTag("profile-scroll").performScrollToNode(hasTestTag("profile-public-gallery"));ui.onNodeWithTag("profile-gallery-peer-photo").assertIsDisplayed();capture("polish-266-profile-gallery")
  ui.onNodeWithTag("profile-gallery-peer-photo").performClick();ready("profile-photo-viewer");assertTrue(model.photoPreview?.url?.contains("/media/profile-gallery/peer-photo")==true)
  Espresso.pressBack();ready("profile-public-gallery")
 }

 @Test fun polish266HomeCarouselAdvancesAndPauses(){
  fun state(tag:String)=ui.onNodeWithTag(tag).fetchSemanticsNode().config[SemanticsProperties.StateDescription]
  ready("home-carousel");val first=state("home-carousel");val started=android.os.SystemClock.uptimeMillis()
  ui.waitUntil(6200){state("home-carousel")!=first};assertTrue(android.os.SystemClock.uptimeMillis()-started>=3600)
  ui.onNodeWithTag("home-carousel").performTouchInput{swipeLeft(durationMillis=350)};ui.waitForIdle();val manual=state("home-carousel")
  Thread.sleep(1000);assertEquals(manual,state("home-carousel"))
  act{it.showInventory=true};ready("owned-inventory");Thread.sleep(3400);Espresso.pressBack();ready("home-carousel");assertEquals(manual,state("home-carousel"));capture("polish-266-home-carousel")

 }

 @Test fun signupDisplaysCollaborativeRecordingPolicy(){
  act{it.user=null;it.emailEnabled=true;it.showLogin=true}
  ui.onNodeWithText("이메일로 회원가입").performScrollTo().performClick()
  ui.onNodeWithText(CollaborationVoice.SIGNUP_NOTICE).performScrollTo().assertIsDisplayed()
  ui.onNodeWithText("공동작품 녹음 이용 기준").performScrollTo().assertHasClickAction()
  assertEquals("/terms#collaboration-voice",CollaborationVoice.TERMS_PATH)
 }

 @Test fun artistStudioBulkSelectionAndSharedProfile(){
  val endpoint="/api/studio/tracks/artists"
  act{it.openStudio()}
  ready("creator-studio")
  ui.waitUntil(15000){!model.studioBusy && model.myTracks.isNotEmpty()}
  val studio=ui.onNodeWithTag("creator-studio")
  studio.performScrollToNode(hasText("아티스트 일괄 변경"));ui.onNodeWithText("아티스트 일괄 변경").performClick()
  studio.performScrollToNode(hasTestTag("studio-track-design-song"))
  ui.onNode(isToggleable() and hasAnyAncestor(hasTestTag("studio-track-design-song"))).performClick()
  studio.performScrollToNode(hasText("1곡 변경"));ui.onNodeWithText("1곡 변경").performClick()
  ui.onNodeWithText("제작자 명의").performClick()
  ui.waitUntil(15000){requestBodies.containsKey(endpoint) && !model.busy}
  val body=JSONObject(requestBodies.getValue(endpoint))
  assertEquals("none",body.getString("artist_id"))
  assertEquals(listOf("design-song"),body.getJSONArray("track_ids").let{ids->(0 until ids.length()).map{ids.getString(it)}})
  studio.performScrollToNode(hasText("수정"));ui.onNodeWithText("수정").performClick()
  ready("current-workspace");assertEquals("artist/design-artist?edit=profile",model.workspace?.route)
 }

 @Test fun withdrawnPeerShowsHistoryWithoutComposerOrProfile(){
  val gone=payload("id" to "design-peer","name" to "탈퇴한 회원","withdrawn" to true)
  responses.getValue("/api/dm").getJSONArray("conversations").objects().first{it.optString("id")=="design-peer"}
   .put("name","탈퇴한 회원").put("withdrawn",true)
  responses.getValue("/api/dm/design-peer").put("peer",gone)
  act{it.selectTab(5)}
  ready("dm-conversation-design-peer");ui.onNodeWithTag("dm-list-profile-design-peer").assertDoesNotExist()
  ui.onNodeWithTag("dm-conversation-design-peer").performClick()
  text("탈퇴한 회원과의 대화는 읽기만 가능합니다.")
  ready("dm-message-sample-dm-3");ui.onNodeWithTag("dm-composer").assertDoesNotExist()
  ui.onNodeWithTag("dm-peer-follow").assertDoesNotExist()
 }

 @Test fun polish265LevelInventoryNavigationAndStudio(){
  responses["/api/me/profile?section=activity"]=payload("recent" to arr(payload("kind" to "like","created" to now,"title" to "푸른 순간","target" to "design-ocean","route" to "song")),"received" to JSONArray())
  responses["/api/me/player"]=payload("player" to payload("level" to 3,"xp" to 420,"level_xp" to 120,"next_xp" to 600,"remaining" to 180,"progress" to .4),"inventory" to JSONArray(),"rules" to arr(payload("kind" to "listen","label" to "음악 감상","xp" to 10,"limit" to "하루 한 번")),"recent" to arr(payload("kind" to "listen","amount" to 10,"created" to now)))
  act{it.selectTab(6)};ready("current-my");ui.onNodeWithTag("my-shop").assertIsDisplayed()
  val scroll=ui.onNodeWithTag("current-my")
  scroll.performScrollToNode(hasTestTag("my-section-activity"));ui.onNodeWithTag("my-section-activity").performClick()
  scroll.performScrollToNode(hasTestTag("my-level"));ui.onNodeWithTag("my-level").performClick()
  ready("player-experience");ui.onNodeWithTag("owned-inventory").assertDoesNotExist()
  ui.onNodeWithTag("xp-level").assertTextEquals("Lv. 3");ui.onNodeWithTag("xp-remaining").assertTextEquals("레벨 4까지 180 XP")
  ui.onNodeWithTag("xp-progress").assertTextEquals("현재 레벨 경험치  120 / 300 XP")
  ui.onNodeWithTag("xp-total").assertTextEquals("420 XP");capture("polish-265-experience")
  ui.onNodeWithTag("player-experience").performScrollToNode(hasText("최근 획득 내역"));text("+10 XP")
  Espresso.pressBack()
  responses.getValue("/api/me/player").put("player",payload("level" to 100,"xp" to 495000,"level_xp" to 0,"next_xp" to JSONObject.NULL,"remaining" to 0,"progress" to 1))
  scroll.performScrollToNode(hasTestTag("my-level"));ui.onNodeWithTag("my-level").performClick();text("최고 레벨에 도달했어요")
  ui.onNodeWithTag("xp-required").assertDoesNotExist();Espresso.pressBack()
  scroll.performScrollToNode(hasTestTag("music-shortcut-인벤토리"));capture("polish-265-my-shortcuts")
  ui.onNodeWithTag("music-shortcut-보관함").assertDoesNotExist();ui.onNodeWithTag("music-shortcut-인벤토리").performClick();ready("owned-inventory");text("보유한 아이템이 없어요.");Espresso.pressBack()
  scroll.performScrollToNode(hasText("계정 관리"));ui.onAllNodesWithText("나의 관계").assertCountEquals(0);ui.onAllNodesWithText("받은 선물").assertCountEquals(0)
  act{it.openStudio()};ready("creator-studio");ui.waitUntil(15000){!model.studioBusy};capture("polish-265-studio")
  ui.onNodeWithTag("creator-studio").performScrollToNode(hasTestTag("studio-edit-design-song"));ui.onNodeWithTag("studio-edit-design-song").performClick();ready("studio-title");capture("polish-265-studio-editor")
 }

 @Test fun polish265ShopPurchaseRetryAndOwnedGift(){
  act{it.selectTab(6)};ready("my-shop");ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-section-activity"));ui.onNodeWithTag("my-section-activity").performClick()
  ui.onNodeWithTag("my-shop").performClick();ready("shop-item-balloon");capture("polish-265-shop")
  ui.onNodeWithTag("shop-item-balloon").performClick();ui.onNodeWithTag("shop-quantity-more").performClick();ui.onNodeWithTag("shop-quantity").assertTextEquals("2개")
  assertFalse(requestBodies.containsKey("/api/me/gift-inventory/buy"));capture("polish-265-buy-confirm")
  responseStatuses["/api/me/gift-inventory/buy"]=503;responses["/api/me/gift-inventory/buy"]=payload("error" to "일시적인 연결 오류")
  ui.onNodeWithTag("shop-buy-confirm").performClick();text("일시적인 연결 오류")
  val attempted=JSONObject(requestBodies.getValue("/api/me/gift-inventory/buy"))
  assertEquals("balloon",attempted.getString("gift_type"));assertEquals(2,attempted.getInt("quantity"));assertTrue(attempted.getString("request_id").length>=16)
  val purchased=arr(payload("id" to "gift-one","gift_type" to "balloon","gift_name" to "풍선","image" to "/assets/gifts/balloon.webp","available" to true),payload("id" to "gift-two","gift_type" to "balloon","gift_name" to "풍선","image" to "/assets/gifts/balloon.webp","available" to true))
  responseStatuses["/api/me/gift-inventory/buy"]=201;responses["/api/me/gift-inventory/buy"]=payload("items" to purchased);responses["/api/me/gift-inventory"]=payload("items" to purchased)
  responses.getValue("/api/gold").put("balance",490)
  responses.getValue("/api/gold/balance").put("balance",490)
  ui.onNodeWithTag("shop-buy-confirm").performClick();ready("shop-success")
  assertEquals(attempted.getString("request_id"),JSONObject(requestBodies.getValue("/api/me/gift-inventory/buy")).getString("request_id"))
  text("490 G");ui.onNodeWithTag("shop-inventory").performClick();ready("inventory-gift-balloon");text("2개 보유");capture("polish-265-inventory")
  ui.onNodeWithTag("inventory-gift-balloon").performClick();ready("owned-gift-send");ready("owned-gift-recipient-design-peer")
  ui.onNodeWithTag("owned-gift-recipient-design-own").assertDoesNotExist();capture("polish-265-gift-recipient")
  ui.onNodeWithTag("owned-gift-recipient-design-peer").performClick();ui.onNodeWithText("취소").performClick()
  assertFalse(requestBodies.containsKey("/api/me/gift-inventory/gift-one/send"))
  responses["/api/me/gift-inventory/gift-one/send"]=payload("items" to arr(purchased.getJSONObject(1)))
  ui.onNodeWithTag("owned-gift-recipient-design-peer").performClick();ui.onNodeWithTag("owned-gift-send-confirm").performClick();text("1개 보유")
  val sent=JSONObject(requestBodies.getValue("/api/me/gift-inventory/gift-one/send"));assertEquals("design-peer",sent.getString("profile_id"));assertFalse(sent.has("gold"));assertFalse(sent.has("silver"))
  Espresso.pressBack();Espresso.pressBack();ready("current-my");ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("wallet-gold"));text("골드 490 G")
 }

 @Test fun polish265ShopInsufficientBalanceAndCharge(){
  responses.getValue("/api/gold").put("balance",0)
  act{it.selectTab(6);it.showShop=true};ready("shop-item-balloon");ui.onNodeWithTag("shop-item-balloon").performClick();text("골드가 부족해요.")
  ui.onNodeWithTag("shop-buy-confirm").assertDoesNotExist();ui.onNodeWithTag("shop-order-charge").performClick();ui.waitUntil(10000){model.showBilling};assertEquals("gold",model.billingInitialTab)
  assertFalse(requestBodies.containsKey("/api/me/gift-inventory/buy"));Espresso.pressBack();ready("item-shop")
  ui.onNodeWithTag("shop-tab-silver").performClick();ready("shop-item-silver-letter");capture("polish-265-silver-shop")
  ui.onNodeWithTag("shop-item-silver-letter").performClick();ui.onNodeWithTag("shop-buy-confirm").assertIsEnabled();ui.onNodeWithText("취소").performClick()
  assertFalse(requestBodies.containsKey("/api/me/gift-inventory/buy"))
  responses["/api/me/gift-inventory/buy"]=payload("items" to arr(payload("id" to "silver-owned","gift_type" to "silver-letter","gift_name" to "손편지","available" to true)))
  responses.getValue("/api/gold").getJSONObject("free").put("balance",78)
  ui.onNodeWithTag("shop-item-silver-letter").performClick();ui.onNodeWithTag("shop-buy-confirm").performClick();ready("shop-success");text("실버 78 S")
  val purchase=JSONObject(requestBodies.getValue("/api/me/gift-inventory/buy"));assertEquals("silver-letter",purchase.getString("gift_type"));assertEquals(1,purchase.getInt("quantity"))
 }

 @Test fun polish264MyGridInventoryWalletAndCachedGallery(){
  val dashboard=responses.getValue("/api/producers/design-own?dashboard=1")
  dashboard.getJSONObject("profile").put("public_number",1)
  dashboard.put("artists",arr(payload("id" to "design-artist","name" to "NOVA","image_version" to "sample"),payload("id" to "design-artist-2","name" to "ARIA","image_version" to "sample-ocean")))
  val inventory=JSONArray();repeat(5){inventory.put(payload("id" to "frame-$it","item_key" to "crew-outline","name" to "프레임 ${it+1}","owned" to true,"available" to true,"equipped" to (it==0),"description" to "숨길 설명"))}
  responses["/api/me/profile?section=activity"]=payload("recent" to arr(payload("kind" to "like","created" to now,"title" to "푸른 순간","target" to "design-ocean","route" to "song")),"received" to JSONArray())
  responses["/api/me/player"]=payload("inventory" to inventory,"rewards" to arr(payload("id" to "locked","name" to "미보유 보상","owned" to false)),"player" to payload("level" to 3))
  for(currency in listOf("silver","gold"))responses["/api/gold/history?currency=$currency"]=payload("currency" to currency,"earned" to arr(payload("kind" to if(currency=="silver")"checkin" else "purchase","amount" to 100,"created" to now)),"spent" to arr(payload("kind" to "gift","title" to "하트 선물","amount" to 20,"created" to now-10)))
  act{it.refreshMyDashboard(true)};ui.waitUntil(15000){!model.ownDashboardLoading&&model.ownDashboard?.optJSONArray("artists")?.length()==2}
  act{it.selectTab(6)};ready("current-my");ui.onAllNodesWithText("ID 1",substring=true).assertCountEquals(0)
  val scroll=ui.onNodeWithTag("current-my")
  scroll.performScrollToNode(hasTestTag("my-artist-design-artist"));ui.onNodeWithContentDescription("NOVA 아티스트 사진").assertIsDisplayed()
  val first=ui.onNodeWithTag("my-artist-design-artist").fetchSemanticsNode().boundsInRoot
  val second=ui.onNodeWithTag("my-artist-design-artist-2").fetchSemanticsNode().boundsInRoot
  assertEquals(first.top,second.top,.5f);assertEquals(first.width,second.width,.5f);assertTrue(first.right<second.left)
  capture("polish-264-artists")
  scroll.performScrollToNode(hasTestTag("my-section-activity"));ui.onNodeWithTag("my-section-activity").performClick()
  scroll.performScrollToNode(hasTestTag("wallet-silver"));capture("polish-264-wallet")
  for(currency in listOf("silver","gold")){
   ui.onNodeWithTag("wallet-$currency").performClick();ready("wallet-history-$currency");text(if(currency=="silver")"출석 보상" else "골드 충전")
   ui.onNodeWithText("최근 사용").performClick();text("하트 선물");capture("polish-264-$currency-history");Espresso.pressBack()
  }
  scroll.performScrollToNode(hasTestTag("music-shortcut-인벤토리"))
  val boxes=listOf("인벤토리","좋아요","최근 감상","플레이리스트").map{ui.onNodeWithTag("music-shortcut-$it").fetchSemanticsNode().boundsInRoot}
  boxes.forEach{assertEquals(boxes[0].height,it.height,.5f);assertEquals(boxes[0].width,it.width,.5f)}
  capture("polish-264-library")
  act{it.showInventory=true};ready("owned-inventory");text("프레임 1")
  ui.onAllNodesWithText("달성할 수 있는 보상").assertCountEquals(0);ui.onAllNodesWithText("숨길 설명").assertCountEquals(0);ui.onAllNodesWithText("미보유 보상").assertCountEquals(0)
  val items=(0..2).map{ui.onNodeWithTag("inventory-item-frame-$it").fetchSemanticsNode().boundsInRoot};items.forEach{assertEquals(items[0].top,it.top,.5f);assertEquals(items[0].width,it.width,1.1f)}
  capture("polish-264-inventory");Espresso.pressBack()
  act{it.selectTab(0)};val gate=CountDownLatch(1);heldResponses["/api/producers/design-own"]=gate
  try{act{it.selectTab(6)};ui.onNodeWithTag("current-my").performScrollToIndex(0);ui.onNodeWithContentDescription("갤러리 사진").assertExists()}finally{gate.countDown();heldResponses.clear()}
 }
 @Test fun polish264CoverActionsLatestAndOwnDeletion(){
  act{it.openSong(Song(duet))};ready("song-detail-duet")
  ui.onNodeWithTag("song-detail-duet").performScrollTo()
  val listen=ui.onNodeWithTag("song-detail-listen").fetchSemanticsNode().boundsInRoot
  val join=ui.onNodeWithTag("song-detail-duet").fetchSemanticsNode().boundsInRoot
  assertTrue("Listen and join cannot overlap",listen.bottom<=join.top);capture("polish-264-cover-detail")
  ui.onNodeWithTag("song-detail-delete").assertDoesNotExist();Espresso.pressBack()
  act{it.selectTab(2);it.playMode="song";it.playSection="latest"};ui.waitUntil(15000){requestUrls.any{url->url.startsWith("/api/play/songs?tab=latest")}}
  ui.onNodeWithTag("current-play").assertExists();assertFalse(model.playSection!="latest")
  act{it.openSong(Song(song))};ready("song-detail-delete");ui.onNodeWithTag("song-detail-delete").performScrollTo().performClick()
  ui.onNodeWithText("취소").performClick();assertFalse(requestUrls.contains("/api/uploads/design-song"))
  responseStatuses["/api/uploads/design-song"]=403;responses["/api/uploads/design-song"]=payload("error" to "삭제 권한 확인")
  ui.onNodeWithTag("song-detail-delete").performClick();ui.onNodeWithTag("delete-track-confirm").performClick();ui.waitUntil(15000){!model.busy&&requestUrls.contains("/api/uploads/design-song")};assertNotNull(model.detail)
  responseStatuses["/api/uploads/design-song"]=200;responses["/api/uploads/design-song"]=payload("ok" to true)
  responses["/api/producers/design-own?dashboard=1"]?.put("tracks",arr(second));responses["/api/me/profile"]?.put("tracks",arr(second))
  ui.onNodeWithTag("delete-track-confirm").performClick();ui.waitUntil(15000){model.detail==null&&model.pendingTrackDelete==null};assertFalse(model.home.any{it.id=="design-song"})
  val ownedCover=JSONObject(cover.toString()).put("user_id","design-user");responses["/api/tracks/design-cover"]=payload("track" to ownedCover)
  act{it.openSong(Song(ownedCover))};ready("song-detail-delete");ui.onNodeWithTag("song-detail-delete").performScrollTo().performClick();ui.onNodeWithTag("delete-track-confirm").performClick()
  ui.waitUntil(15000){model.detail==null&&model.pendingTrackDelete==null};assertTrue(requestUrls.contains("/api/uploads/design-cover"))
 }
 @Test fun currentMyRetainsProfileAndGalleryWhenChangingSections(){
  ui.onNodeWithTag("main-tab-6").performClick();ready("my-section-works")
  ui.waitUntil(15000){requestUrls.contains("/api/producers/design-own?dashboard=1")}
  capture("revision-04-my-top")
  ui.onNodeWithText("프로필 수정").assertIsDisplayed()
  ui.onNodeWithText("스튜디오",useUnmergedTree=true).assertIsDisplayed()
  ui.onNodeWithTag("current-my").performScrollToNode(hasTestTag("my-section-activity"))
  capture("current-04-my-works")
  ui.onNodeWithTag("my-section-activity").performClick()
  ui.onNodeWithTag("current-my").performScrollToNode(hasText("내 활동") and !hasTestTag("my-section-activity"))
  capture("current-05-my-activity")
  ui.onNodeWithTag("current-my").performScrollToIndex(0)
  ui.onNodeWithText("프로필 수정").assertIsDisplayed()
  ui.onNodeWithContentDescription("갤러리 사진").assertExists()
  ui.onAllNodesWithText("사진 올리기").assertCountEquals(0)
 }
 @Test fun currentDubbingFormUsesNativeWorkflowWithoutMicrophone(){
  ui.onNodeWithTag("main-tab-2").performClick();ui.onNodeWithTag("play-main-dubbing").performClick();ui.onNodeWithTag("dub-list").performScrollToNode(hasTestTag("dubbing-create"))
  val before=ContextCompat.checkSelfPermission(context,Manifest.permission.RECORD_AUDIO)
  ui.onNodeWithTag("dubbing-create").performClick();ready("native-dubbing-create")
  ui.waitUntil(15000){requestUrls.contains("/api/dubbing/config")}
  capture("current-06-dubbing-create")
  assertEquals(before,ContextCompat.checkSelfPermission(context,Manifest.permission.RECORD_AUDIO))
  assertFalse(requestBodies.keys.any{it.startsWith("/api/dubbing/")})
 }

 @Test fun browserGoogleLoginKeepsVerifierUntilApproved(){
  val ticket="browser-test-ticket"
  responses["/api/auth/mobile/start"]=payload("ticket" to ticket,"url" to Endpoint.url("/api/auth/mobile/browser?ticket=$ticket"))
  responses["/api/auth/mobile/exchange"]=payload("error" to "브라우저에서 로그인을 마쳐주세요.")
  responseStatuses["/api/auth/mobile/exchange"]=409
  var opened=""
  act{it.user=null;it.showLogin=true;it.providers=listOf("google");it.socialLogin("google"){url->opened=url}}
  ui.waitUntil(15000){!model.busy&&opened.isNotBlank()}
  val uri=android.net.Uri.parse(opened)
  assertEquals("google",uri.getQueryParameter("provider"));assertEquals(ticket,uri.getQueryParameter("ticket"))
  val verifier=NativeSession.get(context,"verifier")
  assertTrue(verifier.length>=43);assertFalse(opened.contains(verifier))
  val challenge=java.security.MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()).joinToString(""){"%02x".format(it)}
  assertEquals(challenge,JSONObject(requestBodies.getValue("/api/auth/mobile/start")).getString("challenge"))
  ready("browser-login-check");phaseCapture("31-browser-login")
  act{it.finishLogin(android.net.Uri.parse("kr.co.aifect.app://auth?ticket=wrong"))}
  assertFalse(requestUrls.contains("/api/auth/mobile/exchange"))
  ui.onNodeWithTag("browser-login-check").performScrollTo().performClick()
  ui.waitUntil(15000){model.notice!=null||ui.onAllNodesWithText("브라우저에서 로그인을 마친 뒤 돌아와주세요.").fetchSemanticsNodes().isNotEmpty()}
  assertNull(model.user);assertTrue(model.browserLoginPending);assertEquals(verifier,NativeSession.get(context,"verifier"))
  responses["/api/auth/mobile/exchange"]=payload("user" to me);responseStatuses["/api/auth/mobile/exchange"]=200
  act{it.finishLogin(android.net.Uri.parse("kr.co.aifect.app://auth?ticket=$ticket"))}
  ui.waitUntil(15000){model.user!=null&&!model.showLogin}
  assertEquals("aifect_session=browser-fixture",NativeSession.cookie(context))
  assertEquals("",NativeSession.get(context,"ticket"));assertEquals("",NativeSession.get(context,"verifier"));assertFalse(model.browserLoginPending)
 }
 @Test fun browserLoginRejectsForeignDestination(){
  NativeSession.put(context,"verifier","")
  responses["/api/auth/mobile/start"]=payload("ticket" to "safe-ticket","url" to "https://untrusted.invalid/api/auth/mobile/browser?ticket=safe-ticket")
  var opened=false
  act{it.socialLogin("google"){opened=true}}
  ui.waitUntil(15000){!model.busy}
  assertFalse(opened);assertFalse(model.browserLoginPending);assertEquals("",NativeSession.get(context,"ticket"));assertEquals("",NativeSession.get(context,"verifier"))
 }
 @Test fun communityBoardKeepsTrackActionsAndDuetContext(){
  responses["/api/community?kind=cover&cover_mode=duet"]=payload("tracks" to arr(duet))
  act{it.selectTab(3)};ready("feed-artwork-design-cover")
  ui.onNodeWithTag("community-tab-추천").assertIsDisplayed();ui.onNodeWithTag("community-tab-팔로잉").assertIsDisplayed();ui.onNodeWithTag("community-tab-크루").assertIsDisplayed()
  ui.onNodeWithTag("feed-play-design-cover").performClick();ui.waitUntil(15000){model.current?.id=="design-cover"&&model.playing}
  phaseCapture("32-community-feed")
  ui.onNodeWithTag("music-community-feed").performScrollToNode(hasContentDescription("밤의 산책 더보기"))
  ui.onAllNodesWithContentDescription("밤의 산책 더보기").onFirst().performClick();ui.onNodeWithText("플레이리스트 담기").performClick()
  assertEquals("design-cover",model.playlistTarget?.id);Espresso.pressBack()
  ui.onNodeWithTag("community-tab-팔로잉").performClick();ui.waitUntil(15000){requestUrls.contains("/api/community?following=1")&&!model.feedLoading}
  ui.onNodeWithTag("community-filter").performClick();ui.onNodeWithText("듀엣",useUnmergedTree=true).performClick()
  ready("feed-sing-design-duet");phaseCapture("33-community-duet")
  val monitor=instrumentation.addMonitor(kr.co.aifect.app.karaoke.KaraokeActivity::class.java.name,null,false)
  try{
   ui.onNodeWithTag("music-community-feed").performScrollToNode(hasTestTag("feed-sing-design-duet"));ui.onNodeWithTag("feed-sing-design-duet").performClick()
   val room=instrumentation.waitForMonitorWithTimeout(monitor,15000);assertNotNull(room)
   assertEquals("design-duet",room.intent.getStringExtra("duetParentId"));assertEquals("design-song",room.intent.getStringExtra("trackId"));assertEquals("duet",room.intent.getStringExtra("coverMode"))
   instrumentation.runOnMainSync{room.finish()}
  }finally{instrumentation.removeMonitor(monitor)}
 }
 @Test fun miniModeCyclesRealPlayerAndPinsNotices(){
  val incoming=responses.getValue("/api/dm")
  incoming.put("crew",JSONObject(crew.toString()).put("unread",1))
  val people=incoming.getJSONArray("conversations")
  listOf("older" to now-200,"newer" to now-100).forEach{(id,date)->people.put(payload("id" to id,"name" to id,"updated" to date,"last_message" to id,"is_notice" to true))}
  repeat(20){people.put(payload("id" to "peer-$it","name" to "친구 $it","updated" to now,"last_message" to "대화"))}
  act{it.play(Song(song),listOf(Song(song),Song(cover)));it.selectTab(5)}
  ready("mini-player-mode");ready("dm-conversation-newer")
  val mode=ui.onNodeWithTag("mini-player-mode")
  mode.performClick()
  ui.waitUntil(10000){model.repeat==androidx.media3.common.Player.REPEAT_MODE_ONE&&!model.shuffle}
  act{val c=it.controller!!;assertEquals(c.currentMediaItemIndex,c.currentTimeline.getNextWindowIndex(c.currentMediaItemIndex,c.repeatMode,c.shuffleModeEnabled))}
  mode.performClick();ui.waitUntil(10000){model.shuffle&&model.repeat==androidx.media3.common.Player.REPEAT_MODE_OFF}
  act{it.play(Song(cover),listOf(Song(song),Song(cover)))}
  ui.waitUntil(10000){model.current?.id==cover.getString("id")&&model.shuffle}
  mode.performClick();ui.waitUntil(10000){!model.shuffle&&model.repeat==androidx.media3.common.Player.REPEAT_MODE_OFF}
  act{val c=it.controller!!;assertEquals(0,c.previousMediaItemIndex);assertEquals(1,c.currentMediaItemIndex)}
  fun top(tag:String)=ui.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot.top
  assertTrue(top("dm-conversation-newer")<top("dm-conversation-older"))
  assertTrue(top("dm-conversation-older")<top("inbox-crew"))
  ui.onNodeWithTag("inbox-list").performScrollToNode(hasTestTag("dm-conversation-peer-17"))
  ui.onNodeWithTag("dm-conversation-newer").assertIsDisplayed()
 }
 @Test fun noticesStackByPostAndOpenTheSelectedBody(){
  val official=payload("id" to "design-official","is_notice" to true,"name" to "운영팀","updated" to now,"unread" to 0)
  responses.getValue("/api/dm").getJSONArray("conversations").put(official)
  fun post(id:String,body:String,created:Long,sequence:Int)=payload("id" to id,"body" to body,"created" to created,"sequence" to sequence,"recipient_id" to "design-user")
  val newest=post("b","서비스 업데이트\n새로운 기능을 확인해보세요.\n공지 전문 마지막 줄",now,20)
  val older=post("a","이벤트 공지\n참여 방법이에요.",now-100,18)
  val sent=post("r","개인 답장",now-50,19).put("recipient_id","admin")
  responses["/api/dm/design-official"]=payload("messages" to arr(sent,newest),"has_more" to true)
  responses["/api/dm/design-official?before=19"]=payload("messages" to arr(older),"has_more" to false)
  act{it.selectTab(5)};ready("inbox-filter-공지");ui.onNodeWithTag("inbox-filter-공지").performClick()
  val recent=ui.onNodeWithTag("notice-item-design-official/b")
  ready("notice-item-design-official/b");ui.onNodeWithText("이전 공지 더 보기").performClick()
  ready("notice-item-design-official/a")
  assertTrue(recent.fetchSemanticsNode().boundsInRoot.top<ui.onNodeWithTag("notice-item-design-official/a").fetchSemanticsNode().boundsInRoot.top)
  ui.onNodeWithTag("notice-item-design-official/r").assertDoesNotExist()
  recent.performClick();ui.onNodeWithTag("notice-full-body").assertTextEquals(newest.getString("body"))
  ui.onNodeWithTag("page-back").performClick();ui.onNodeWithTag("notice-item-design-official/a").performClick()
  ui.onNodeWithTag("notice-full-body").assertTextEquals(older.getString("body"));assertNull(model.messagePeer)
 }
 @Test fun welcomeIsANoticeFromBothInboxTabs(){
  val endpoint="/api/notices/welcome"
  val inbox=responses.getValue("/api/dm").getJSONArray("conversations")
  inbox.put(payload("id" to "design-guide","name" to "아이팩트 안내","is_notice" to true,"read_only" to true,"notice_type" to "welcome","last_message" to "가입을 환영해요","unread" to 1))
  responses[endpoint]=payload("campaign_id" to "welcome-1","created" to now,"read_at" to 0,"guide" to payload("greeting" to "가입을 환영해요","intro" to JSONArray(listOf("아이팩트를 소개할게요.")),"sections" to arr(payload("title" to "노래방","body" to "함께 노래를 불러보세요.")),"closing" to JSONArray(listOf("반가워요!"))))
  act{it.selectTab(5)}
  ready("dm-conversation-design-guide");ui.onNodeWithTag("dm-conversation-design-guide").performClick()
  ready("welcome-notice-banner");text("함께 노래를 불러보세요.");ui.onNodeWithTag("dm-composer").assertDoesNotExist()
  ui.waitUntil(15000){requestBodies.containsKey(endpoint)}
  assertEquals("welcome-1",JSONObject(requestBodies.getValue(endpoint)).getString("campaign_id"))
  ui.onNodeWithTag("page-back").performClick();ui.onNodeWithTag("inbox-filter-공지").performClick()
  ui.onNodeWithTag("dm-conversation-design-peer").assertDoesNotExist()
  ui.onNodeWithTag("dm-list-profile-design-guide").assertDoesNotExist()
  ui.onNodeWithTag("dm-conversation-design-guide").performClick();ready("welcome-notice-banner")
  assertFalse(requestUrls.contains("/api/dm/design-guide"))
  ui.onNodeWithTag("page-back").performClick();ui.onNodeWithTag("inbox-filter-알림").performClick();ready("activity-list")
  ui.onNodeWithTag("dm-conversation-design-guide").assertDoesNotExist()
 }
 @Test fun inboxBadgeCombinesMessagesAndActivities(){
  val summary="/api/dm/summary"
  val activity="/api/notifications/summary"
  responses[summary]=payload("unread" to 3,"crew" to JSONObject(crew.toString()).put("unread",2))
  responses.getValue("/api/dm").put("unread",3).put("crew",JSONObject(crew.toString()).put("unread",2))
  responses[activity]=payload("unread" to 1)
  act{it.selectTab(5)}
  ready("dm-conversation-design-peer")
  val badge=hasTestTag("inbox-nav-badge")
  fun count(value:String){ui.waitUntil(15000){ui.onAllNodes(hasText(value) and (badge or hasAnyAncestor(badge)),useUnmergedTree=true).fetchSemanticsNodes().isNotEmpty()}}
  count("4")
  ui.onNodeWithTag("inbox-filter-알림").performClick();text("손편지 5개를 보냈어요.")
  responses[activity]=payload("unread" to 0)
  ui.onNodeWithText("읽음").performClick();count("3")
  responses[summary]=payload("unread" to 0)
  responses.getValue("/api/dm").put("unread",0)
  ui.onNodeWithTag("inbox-filter-전체").performClick()
  ui.onNodeWithTag("inbox-list").performScrollToNode(hasTestTag("inbox-read-all"))
  ui.onNodeWithTag("inbox-read-all").performClick()
  ui.waitUntil(15000){ui.onAllNodes(badge,useUnmergedTree=true).fetchSemanticsNodes().isEmpty()}
 }
 @Test fun messageBoardSwitchesTabsAndStartsRealConversations(){
  responses.getValue("/api/dm").put("crew",JSONObject(crew.toString()).put("unread",2)).put("unread",3)
  act{it.play(Song(song),listOf(Song(song)));it.selectTab(5)}
  ready("dm-conversation-design-peer");ready("inbox-crew");phaseCapture("34-message-inbox")
  ui.onNodeWithTag("dm-conversation-design-friend").assertExists()
  ui.onNodeWithTag("inbox-search-toggle").assertDoesNotExist()
  ui.onNodeWithTag("inbox-management").assertDoesNotExist()
  val topRow=listOf("inbox-filter-전체","inbox-filter-공지","inbox-filter-알림","inbox-compose").map{ui.onNodeWithTag(it).fetchSemanticsNode().boundsInRoot}
  assertTrue(topRow.zipWithNext().all{(left,right)->left.right<=right.left&&kotlin.math.abs(left.center.y-right.center.y)<2f})
  ui.onNodeWithTag("dm-conversation-design-peer").performClick();ready("dm-composer")
  ui.onNodeWithTag("dm-input").performTextInput("보관할 초안");Espresso.closeSoftKeyboard();ui.onNodeWithTag("dm-back").performClick()
  ready("inbox-crew");ui.onNodeWithTag("inbox-filter-전체").assertIsSelected();ui.onNodeWithTag("inbox-filter-크루").assertDoesNotExist()
  ui.onNodeWithTag("inbox-crew").performClick();ready("crew-chat-input");Espresso.pressBack();ready("inbox-filter-전체");ui.onNodeWithTag("inbox-filter-전체").assertIsSelected()
  ui.onNodeWithTag("inbox-filter-알림").performClick();ready("activity-list");text("손편지 5개를 보냈어요.");ui.onNodeWithTag("inbox-crew").assertDoesNotExist()
  ui.onNodeWithTag("inbox-compose").performClick();ready("new-conversation-search");phaseCapture("36-message-new")
  ui.onNodeWithTag("new-conversation-search").performTextInput("하루");ui.waitUntil(15000){requestUrls.any{it.startsWith("/api/search?q=")}};Espresso.closeSoftKeyboard()
  ui.onNodeWithTag("new-conversation-design-own").assertDoesNotExist();ui.onNodeWithTag("new-conversation-design-peer").performClick();ready("dm-input")
  ui.onNodeWithTag("dm-input").assertTextContains("보관할 초안");assertEquals("design-peer",model.messagePeer);assertEquals("design-song",model.current?.id)
 }

 @Test fun inboxLongPressConfirmsDeletionForOnlyTheSelectedConversation(){
  act{it.selectTab(5)}
  val tag="dm-conversation-design-friend"
  ready(tag)
  ui.onNodeWithTag(tag).performTouchInput{longClick()}
  ready("dm-delete-confirm");assertNull(model.messagePeer)
  ui.onNodeWithText("취소").performClick()
  ui.onNodeWithTag(tag).assertIsDisplayed();assertTrue(dmDeletes.isEmpty())
  ui.onNodeWithTag(tag).performTouchInput{longClick()}
  ui.onNodeWithTag("dm-delete-confirm").performClick()
  ui.waitUntil(15000){dmDeletes.isNotEmpty()&&ui.onAllNodesWithTag(tag).fetchSemanticsNodes().isEmpty()}
  assertEquals(listOf("/api/dm/design-friend"),dmDeletes.toList())
  ui.onNodeWithTag("dm-conversation-design-peer").assertIsDisplayed()
 }

 @Test fun creatorStudioOpensFromMyAccountAndSavesOriginal(){
  ui.onNodeWithTag("main-tab-6").performClick();ready("my-music-page")
  ui.onNodeWithTag("my-music-page").performScrollToNode(hasText("창작자 스튜디오"))
  ui.onNodeWithText("창작자 스튜디오").performClick();ready("creator-studio")
  ui.waitUntil(15000){!model.studioBusy};capture("60-native-studio")
  ui.onNodeWithTag("creator-studio").performScrollToNode(hasTestTag("studio-edit-design-song"))
  ui.onNodeWithTag("studio-edit-design-song").performClick();ready("studio-title")
  ui.onNodeWithTag("studio-title").performTextReplacement("수정한 밤의 산책")
  Espresso.closeSoftKeyboard();ui.onNodeWithTag("studio-cover-picker").assertExists();capture("61-studio-edit")
  ui.onNodeWithTag("studio-description").performScrollTo().performTextReplacement("앱에서 수정한 소개")
  Espresso.closeSoftKeyboard();ui.onNodeWithTag("studio-save").performScrollTo().performClick();ready("creator-studio")
  val body=JSONObject(requestBodies.getValue("/api/studio/tracks/design-song"))
  assertEquals("수정한 밤의 산책",body.getString("title"));assertEquals("앱에서 수정한 소개",body.getString("description"))
  assertEquals("design-artist",body.getString("artist_id"));assertFalse(body.has("lyrics"));assertFalse(body.has("lyrics_mode"))
  Espresso.pressBack();assertEquals(6,model.tab)
  ui.onNodeWithTag("my-settings").performClick()
  ui.onNodeWithText("계정 관리").performScrollTo().performClick();ready("account-actions")
  ui.onNodeWithTag("account-창작자 스튜디오").performScrollTo().performClick();ready("creator-studio")
 }

 @Test fun studioCoverOnlyEditsDescriptionAndOwnedImageCanUpload(){
  act{it.openStudio()};ready("creator-studio");ui.waitUntil(15000){!model.studioBusy}
  ui.onNodeWithTag("creator-studio").performScrollToNode(hasTestTag("studio-edit-design-cover"))
  ui.onNodeWithTag("studio-edit-design-cover").performClick();ready("studio-description")
  ui.onNodeWithTag("studio-title").assertDoesNotExist();ui.onNodeWithTag("studio-cover-picker").assertDoesNotExist()
  ui.onNodeWithTag("studio-description").performTextReplacement("나의 커버 소개");Espresso.closeSoftKeyboard()
  ui.onNodeWithTag("studio-save").performScrollTo().performClick();ready("creator-studio")
  val body=JSONObject(requestBodies.getValue("/api/studio/tracks/design-cover"));assertEquals(1,body.length());assertEquals("나의 커버 소개",body.getString("description"))
  val file=File(context.cacheDir,"studio-test.png")
  try{
   instrumentation.context.assets.open("design/nova.png").use{input->file.outputStream().use{input.copyTo(it)}}
   kotlinx.coroutines.runBlocking{model.api.uploadWebp("/api/studio/tracks/design-song/image",android.net.Uri.fromFile(file))}
   assertTrue(uploadBytes.getValue("/api/studio/tracks/design-song/image")>100)
  }finally{file.delete()}
 }

 @Test fun crewInvitationOpensDmAndItsCrew(){
  responses.getValue("/api/producers/design-peer").put("invite_crew",crew)
  responses["/api/dm/design-peer/crew-invite"]=payload("peer_id" to "design-peer","message_id" to "invite-1")
  responses.getValue("/api/dm/design-peer").getJSONArray("messages").put(payload("id" to "invite-1","sender_id" to "design-user","recipient_id" to "design-other","body" to "밤산책 크루에 초대해요.","crew_invite_id" to "design-crew","sequence" to 4,"created" to now))
  act{it.openProfile("design-peer","producer")};ready("profile-crew-invite")
  ui.onNodeWithTag("profile-crew-invite").performScrollTo().performClick();ready("dm-crew-invite-invite-1")
  val body=JSONObject(requestBodies.getValue("/api/dm/design-peer/crew-invite"));assertEquals("design-crew",body.getString("crew_id"));assertTrue(body.getString("request_id").isNotBlank())
  capture("62-crew-invitation");ui.onNodeWithTag("dm-crew-invite-invite-1").performClick()
  ui.waitUntil(15000){model.tab==3&&model.communityCrewTarget=="design-crew"};assertFalse(model.showMessages)
 }

 @Test fun allMenuDestinationsRemainInsideApp(){
  fun go(label:String){ui.onNodeWithTag("navigation-menu").performClick();ready("all-navigation");ui.onNodeWithTag("menu-$label").performScrollTo().performClick()}
  go("공개 플레이리스트");ready("music-directory");text("퇴근길에 듣는 음악")
  go("AI 아티스트");ready("music-directory");text("NOVA")
  go("인기 차트");ready("chart-popular")
  go("기분 · 장르별 발견");ready("search-scroll");capture("63-native-discover")
  go("내 보관함");ready("library-scroll")
  go("창작자 스튜디오");ready("creator-studio")
  ui.onNodeWithTag("navigation-menu").performClick();ready("all-navigation");capture("64-all-menu")
 }

 @Test fun studioUploadUsesPickerBytesAndSingleDraft(){
  val file=File(context.cacheDir,"original-test.wav").apply{writeBytes(ByteArray(1024){it.toByte()})}
  val image=File(context.cacheDir,"original-test.png").apply{instrumentation.context.assets.open("design/nova.png").use{input->outputStream().use{input.copyTo(it)}}}
  fun result(selected:File):android.app.Instrumentation.ActivityResult{
   val uri=androidx.core.content.FileProvider.getUriForFile(context,context.packageName+".fileprovider",selected)
   return android.app.Instrumentation.ActivityResult(android.app.Activity.RESULT_OK,Intent().setData(uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
  }
  val monitor=object:android.app.Instrumentation.ActivityMonitor(){
   override fun onStartActivity(intent:Intent):android.app.Instrumentation.ActivityResult?=
    if(intent.action==Intent.ACTION_OPEN_DOCUMENT)result(if(intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES).orEmpty().any{it.startsWith("image/")})image else file) else null
  }
  instrumentation.addMonitor(monitor)
  responses["/api/uploads"]=payload("id" to "new-original")
  responses["/api/studio/tracks/new-original"]=payload("profile" to payload("status" to "uploading"))
  responses["/api/studio/upload-options"]=payload("terms" to payload("version" to "2026-11-23.1","text" to "음원 이용허락","notice" to "권리를 확인해 주세요."),"ai_tools" to JSONArray().put(payload("name" to "Suno")),"recommended_genres" to JSONArray().put("K-POP"))
  try{
   act{it.openStudio()};ready("creator-studio");ui.waitUntil(15000){!model.studioBusy}
   ui.onNodeWithTag("creator-studio").performScrollToNode(hasTestTag("studio-upload"));ui.onNodeWithTag("studio-upload").performClick();ready("studio-title")
   ui.onNodeWithText("음원 선택").performScrollTo().performClick();text("original-test.wav")
   ui.onNodeWithTag("studio-save").performScrollTo().performClick()
   ui.onNodeWithTag("studio-save-error").assertTextContains("커버 이미지를 선택해 주세요.")
   ui.onNodeWithTag("studio-cover-picker").performScrollTo().performClick();text("커버 이미지 교체")
   ui.onNodeWithText("+ K-POP").performScrollTo().performClick()
   ui.onNodeWithText("Suno").performScrollTo().performClick()
   ui.onNodeWithTag("studio-lyrics").performScrollTo().performTextReplacement("별빛 아래 걷는다")
   Espresso.closeSoftKeyboard()
   ui.onNodeWithTag("studio-upload-consent").performScrollTo().performClick()
   ui.onNodeWithTag("studio-save").performScrollTo().performClick();ready("creator-studio")
   val body=JSONObject(requestBodies.getValue("/api/uploads"));assertEquals("wav",body.getString("extension"));assertEquals(1024,body.getInt("bytes"))
   assertEquals("auto",body.getString("lyrics_mode"));assertEquals("2026-11-23.1",body.getString("upload_consent_version"))
   assertEquals("manual",body.getString("classification_mode"));assertEquals("K-POP",body.getJSONArray("genres").getString(0))
   for(flag in listOf("rights","is_ai","karaoke"))assertEquals(true,body.getBoolean(flag))
   assertEquals(1024,uploadBytes.getValue("/api/uploads/new-original/audio"));assertEquals(1,requestUrls.count{it=="/api/uploads"})
   assertTrue(uploadBytes.getValue("/api/uploads/new-original/cover")>100)
   assertEquals(1,requestUrls.count{it=="/api/uploads/new-original/complete"})
  }finally{instrumentation.removeMonitor(monitor);file.delete();image.delete()}
 }

 @Test fun crewRenameCooldownKeepsDescriptionEditable(){
  member.put("role","owner");crew.put("can_rename",false).put("name_change_available_at",now+30*86400)
  act{it.communityCrewMode=true;it.communityCrewTarget="design-crew";it.selectTab(3)}
  ready("crew-tab-about");ui.onNodeWithTag("crew-tab-about").performClick()
  ui.onNodeWithTag("crew-scroll").performScrollToNode(hasText("소개 · 모집 수정"));ui.onNodeWithText("소개 · 모집 수정").performClick()
  ready("crew-rename");ui.onNodeWithTag("crew-rename").assertIsNotEnabled()
  ui.onNodeWithTag("crew-rename-help").assertTextContains("30일 뒤에 수정 가능합니다.",substring=true)
  ui.onNodeWithText("크루 소개").assertIsEnabled();capture("65-crew-rename-cooldown")
 }

 @Test fun captureMainScreens(){
  capture("01-home")
  ui.onNodeWithTag("listen-scroll").performScrollToNode(hasText("같은 노래, 다른 목소리"));capture("02-home-covers")
  ui.onNodeWithTag("main-tab-3").performClick();ready("music-community-feed");capture("03-community")
  ui.onNodeWithTag("main-tab-2").performClick();ready("sing-scroll");capture("04-sing")
  ui.onNodeWithTag("sing-scroll").performScrollToNode(hasText("추천 곡"));capture("05-sing-songs")
  act{it.selectTab(1)};ready("search-scroll");capture("06-search")
  act{it.library("플레이리스트")};ready("library-scroll");capture("07-library")
  act{it.openList("design-list")};ui.waitUntil(15000){!model.listLoading&&model.listSongs.isNotEmpty()};capture("08-playlist")
  act{it.selectedList=null;it.collection=null;it.selectTab(0);it.play(Song(song),listOf(Song(song),Song(second)))}
  ready("mini-player-lyrics-toggle");act{it.fullPlayer=true};capture("09-player")
  act{it.fullPlayer=false;it.controller?.pause();it.openSong(Song(song))};text("밤의 산책");capture("10-song-detail")
  assertEquals(PackageManager.PERMISSION_DENIED,ContextCompat.checkSelfPermission(context,Manifest.permission.RECORD_AUDIO))
 }
 @Test fun newVoicesUsesPageNavigationAndRestoresScroll(){
  act{it.selectTab(2)};ready("sing-scroll")
  ui.onNodeWithTag("sing-scroll").performScrollToNode(hasTestTag("new-voices-more"))
  val more=hasText("더보기") and hasAnyAncestor(hasTestTag("new-voices-more"))
  ui.onNode(more).performClick();ready("collection-page")
  ui.waitUntil(15000){!model.collectionBusy&&model.collection?.tracks?.isNotEmpty()==true}
  assertTrue(model.collection?.asPage==true)
  ui.onNodeWithTag("sing-scroll").assertDoesNotExist()
  ui.onNodeWithTag("main-tab-2").assertIsDisplayed()
  capture("40-new-voices-page")
  Espresso.pressBack();ready("sing-scroll")
  ui.onNode(more).assertIsDisplayed().performClick();ready("collection-page")
  ui.onNodeWithTag("collection-back").performClick();ready("sing-scroll")
  ui.onNode(more).assertIsDisplayed()
 }
 @Test fun chartsHavePanelsAndSearchStaysOneLine(){
  val longCover=JSONObject(second.toString()).put("kind","cover").put("has_ai_artist",0).put("producer","이름이 아주 긴 가수와 함께하는 밤").put("producer_id","design-peer").put("title","한 걸음씩 너에게 다가가고 있어요 우리의 이야기를 들어줘").put("rank",3).put("rank_likes",9).put("likes",12840).put("comments",128)
  responses["/api/cover-rankings"]=payload("tracks" to arr(JSONObject(cover.toString()).put("rank",1).put("rank_likes",24),JSONObject(duet.toString()).put("rank",2).put("rank_likes",12),longCover),"singers" to arr(peer))
  act{it.listenPage="차트";it.selectTab(0)};ready("chart-popular");capture("41-chart-panels")
  ui.onNodeWithTag("chart-category-karaoke").performClick();ui.waitUntil(15000){model.rankOpen&&!model.rankBusy};ready("karaoke-row-design-cover");capture("karaoke-259-top")
  val ranking=ui.onNodeWithTag("ranking-scroll",useUnmergedTree=true)
  ranking.performScrollToNode(hasTestTag("karaoke-row-design-cover"))
  val offset=ui.onNodeWithTag("karaoke-row-design-cover",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot.top-ranking.fetchSemanticsNode().boundsInRoot.top
  ranking.performSemanticsAction(SemanticsActions.ScrollBy){it(0f,offset)}
  val titleLayout=mutableListOf<TextLayoutResult>()
  ui.onNodeWithTag("karaoke-title-design-ocean",useUnmergedTree=true).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(titleLayout)}
  assertEquals(1,titleLayout.single().lineCount)
  capture("karaoke-259-rows")
  ui.onNodeWithTag("karaoke-like-design-cover").assertIsEnabled()
  ui.onNodeWithTag("karaoke-play-design-cover").performClick();ui.waitUntil(15000){model.current?.id=="design-cover"&&model.playing}
  ui.onNodeWithTag("karaoke-artist-design-cover").performClick();ui.waitUntil(15000){model.profile?.optString("id")=="design-peer"&&!model.profileLoading}
  act{it.dismissProfile()}
  ui.onNodeWithTag("karaoke-comments-design-cover").performClick();ui.waitUntil(15000){model.detail?.id=="design-cover"&&!model.detailBusy}
  act{it.detail=null;it.dismissRanking();it.closePlayer()}
  act{it.listenPage="최신곡"};ready("stream-song-design-song");capture("43-latest-panels")
  act{it.selectTab(1)};ready("global-search")
  val layouts=mutableListOf<TextLayoutResult>()
  ui.onNodeWithText("곡 · 아티스트 검색",useUnmergedTree=true).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(layouts)}
  assertEquals(1,layouts.single().lineCount)
  capture("44-single-line-search")
  ui.onNodeWithTag("global-search").performTextInput("밤의 산책")
  ui.waitUntil(15000){model.searched&&!model.searching&&model.searchResults.isNotEmpty()}
  Espresso.closeSoftKeyboard()
 }
 @Test fun chartPeriodsUseServerRanksAndOpenTrackActions(){
  val rising="/api/catalog?section=tracks&chart=rising"
  val newcomers="/api/catalog?section=tracks&chart=newcomers"
  responses[rising]=payload("tracks" to arr(second,song))
  responses[newcomers]=payload("tracks" to arr(song,second,JSONObject(song.toString()).put("id","design-new").put("title","새로운 목소리의 긴 노래 제목을 확인해요")))
  val month="/api/catalog?section=tracks&chart=top&period=month"
  responses[month]=payload("tracks" to arr(JSONObject(second.toString()).put("chart_rank",7).put("rank_change",2).put("chart_movement","up")),"chart" to payload("comparison" to payload("available" to true)))
  act{it.listenPage="차트";it.selectTab(0)};ready("chart-period-month")
  ui.onNodeWithTag("chart-period-month").performClick()
  ui.waitUntil(15000){requestUrls.contains(month)&&ui.onAllNodesWithTag("chart-loading").fetchSemanticsNodes().isEmpty()}
  ui.onNodeWithTag("listen-scroll").performScrollToNode(hasTestTag("chart-song-design-ocean"))
  ui.onNodeWithTag("chart-movement-design-ocean",useUnmergedTree=true).assertTextEquals("▲2")
  ui.onNodeWithText("7").assertExists()
  ui.onNodeWithTag("chart-song-design-song").assertDoesNotExist()
  capture("66-chart-month")
  ui.onNodeWithTag("chart-category-rising").performScrollTo().performClick()
  ui.waitUntil(15000){requestUrls.contains(rising)&&ui.onAllNodesWithTag("chart-loading").fetchSemanticsNodes().isEmpty()}
  ui.onNodeWithTag("chart-rank-design-ocean",useUnmergedTree=true).assertTextEquals("1")
  ui.onNodeWithTag("chart-rank-design-song",useUnmergedTree=true).assertTextEquals("2")
  ui.onNodeWithTag("chart-movement-design-ocean",useUnmergedTree=true).assertDoesNotExist()
  val risingTitle=mutableListOf<TextLayoutResult>()
  ui.onNodeWithTag("music-title-design-ocean",useUnmergedTree=true).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(risingTitle)}
  assertEquals(1,risingTitle.single().lineCount)
  ui.onNodeWithContentDescription("푸른 순간 재생").performClick();ui.waitUntil(15000){model.playing&&model.current?.id=="design-ocean"}
  capture("chart-260-rising")
  ui.onNodeWithTag("chart-category-newcomers").performScrollTo().performClick()
  ui.waitUntil(15000){requestUrls.contains(newcomers)&&ui.onAllNodesWithTag("chart-loading").fetchSemanticsNodes().isEmpty()}
  val first=ui.onNodeWithTag("newcomer-card-design-song",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  val secondCard=ui.onNodeWithTag("newcomer-card-design-ocean",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  assertTrue("Newcomers have large artwork cards",first.width>120*context.resources.displayMetrics.density)
  assertTrue(first.right<secondCard.left);assertEquals(first.top,secondCard.top,1f)
  ui.onNodeWithTag("newcomer-like-design-song").assertIsEnabled()
  capture("chart-260-newcomers")
  ui.onNodeWithContentDescription("밤의 산책 먼저 듣기").performClick();ui.waitUntil(15000){model.playing&&model.current?.id=="design-song"}
  ui.onNodeWithTag("chart-category-top").performScrollTo().performClick()
  ui.waitUntil(15000){ui.onAllNodesWithTag("chart-loading").fetchSemanticsNodes().isEmpty()&&ui.onAllNodesWithTag("chart-movement-design-ocean",useUnmergedTree=true).fetchSemanticsNodes().isNotEmpty()}
  ui.onNodeWithTag("chart-movement-design-ocean",useUnmergedTree=true).assertTextEquals("▲2")
  ui.onNodeWithContentDescription("${second.getString("title")} 더보기").performClick()
  ui.onNodeWithText("플레이리스트 담기").assertIsDisplayed()
  ui.onNodeWithText("선물하기").assertIsDisplayed()
  ui.onNodeWithText("댓글 보기").performClick();ui.waitUntil(15000){model.detail?.id=="design-ocean"}
 }
 @Test fun crewIntroductionHasRealGraphsAndFollowingIsAligned(){
  act{it.communityCrewMode=true;it.communityCrewTarget="design-crew";it.selectTab(3)}
  ready("crew-tab-about");ui.onNodeWithTag("crew-tab-about").performClick();ready("crew-about-visual")
  ui.onNodeWithTag("crew-scroll").performScrollToNode(hasTestTag("crew-xp-progress"))
  ui.onNodeWithText("LV 4까지 720 XP").assertExists();capture("45-crew-growth")
  ui.onNodeWithTag("crew-scroll").performScrollToNode(hasTestTag("crew-members-progress"))
  ui.onNodeWithText("12명 / 50명").assertExists();capture("46-crew-members-graph")
  act{it.communityCrewMode=false;it.community("팔로잉")};ready("music-community-feed")
  ui.waitUntil(15000){!model.feedLoading&&model.feed.isNotEmpty()}
  act{it.feed=listOf(Song(JSONObject(cover.toString()).put("producer","아주 긴 이름의 크루원(밤산책)").put("title","우리의 목소리로 함께 부르는 긴 제목의 노래")))}
  ui.onNodeWithTag("music-community-feed",useUnmergedTree=true).performScrollToNode(hasTestTag("feed-title-design-cover"))
  ui.onNodeWithTag("feed-author-design-cover",useUnmergedTree=true).assertIsDisplayed()
  capture("47-following-alignment")
 }
 @Test fun crewChatOpensMessagesTabWithoutModalAndBackReturnsToInbox(){
  act{it.communityCrewMode=true;it.communityCrewTarget="design-crew";it.selectTab(3)}
  ready("crew-tab-chat");ui.onNodeWithTag("crew-tab-chat").performClick();ready("crew-chat-input")
  assertEquals(5,model.tab);assertFalse(model.showMessages);assertEquals("design-crew",model.messageCrew)
  ready("dm-message-sample-crew-1");capture("49-crew-chat-messages-page")
  Espresso.pressBack();ready("dm-conversation-design-peer")
  assertNull(model.messageCrew);assertEquals(5,model.tab);assertFalse(model.showMessages)
  ui.onNodeWithTag("main-tab-3").performClick();ready("crew-home-summary")
 }
 @Test fun popularSongCardsKeepFullTitlesAndSeparateRows(){
  val title="조금씩 멀어지고 있었나 봐 우리의 이야기를 끝까지 들어주세요 다시 함께 노래하는 밤"
  val longSong=Song(JSONObject(song.toString()).put("title",title))
  responses["/api/catalog?section=tracks&chart=top&period=week"]=payload("tracks" to arr(longSong.raw,second))
  act{it.latest=listOf(longSong,Song(second));it.listenPage="차트";it.selectTab(0)}
  ready("chart-popular")
  fun assertFullTitle(){
   val layouts=mutableListOf<TextLayoutResult>()
   ui.onAllNodesWithTag("music-title-design-song",useUnmergedTree=true).onFirst().performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(layouts)}
   val result=layouts.single();assertEquals(title,result.layoutInput.text.text)
   assertTrue(result.lineCount>1);assertFalse(result.hasVisualOverflow)
   for(line in 0 until result.lineCount)assertFalse(result.isLineEllipsized(line))
  }
  ui.waitUntil(15000){ui.onAllNodesWithTag("chart-loading").fetchSemanticsNodes().isEmpty()}
  assertFullTitle();capture("50-popular-full-title-cards")
  ui.onNodeWithTag("listen-scroll").performScrollToNode(hasTestTag("chart-song-design-ocean") and hasAnyAncestor(hasTestTag("chart-popular")))
  val first=ui.onNode(hasTestTag("chart-song-design-song") and hasAnyAncestor(hasTestTag("chart-popular"))).fetchSemanticsNode().boundsInRoot
  val next=ui.onNode(hasTestTag("chart-song-design-ocean") and hasAnyAncestor(hasTestTag("chart-popular"))).fetchSemanticsNode().boundsInRoot
  assertTrue(next.top>first.bottom)
  act{it.listenPage="최신곡"};ready("stream-song-design-song")
  val latestLayouts=mutableListOf<TextLayoutResult>()
  ui.onNodeWithTag("music-title-design-song",useUnmergedTree=true).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(latestLayouts)}
  assertEquals(title,latestLayouts.single().layoutInput.text.text);assertTrue(latestLayouts.single().lineCount<=2)
  capture("51-latest-compact-title")
 }
 @Test fun singingGenresWrapAndCreatorCardsKeepEqualSize(){
  val description="도시의 하루가 끝나는 순간을 노래한 곡이에요. 원곡을 먼저 들어보고 반주에 맞춰 나만의 목소리로 새로운 이야기를 남겨보세요."
  val genres=listOf("K-POP","Indie Pop","R&B","Korean Folklore Fusion")
  act{
   it.singable=listOf(Song(JSONObject(song.toString()).put("genres",JSONArray(genres)).put("description",description)))
   it.people=listOf(JSONObject(peer.toString()).put("bio","짧은 소개"),JSONObject(own.toString()).put("name","아주 긴 이름을 가진 음악가").put("bio","음악을 좋아하고 노래를 만들며 하루의 여러 순간을 목소리로 남기는 창작자입니다."),person("no-bio","새벽","third").put("bio",""))
   it.selectTab(0)
  }
  // Genre filtering now lives in the singing catalogue, outside each compact song row.
  act{it.selectTab(2)};ui.onNodeWithTag("sing-entry-솔로").performClick()
  ui.onNodeWithTag("chips-전체").performScrollToNode(hasText("Korean Folklore Fusion"))
  ui.onNodeWithText("Korean Folklore Fusion").performClick()
  ui.onNodeWithTag("stream-song-design-song").assertExists();capture("52-singing-genre-filter")
  act{it.selectTab(0)}
  ui.onNodeWithTag("listen-scroll").performScrollToNode(hasTestTag("home-people-shelf"))
  val first=ui.onNodeWithTag("person-card-design-peer").fetchSemanticsNode().boundsInRoot
  val second=ui.onNodeWithTag("person-card-design-own").fetchSemanticsNode().boundsInRoot
  assertEquals(first.height,second.height,1f)
  for((tag,lines) in listOf("person-name-design-own" to 2,"person-bio-design-own" to 3)){
   val textLayouts=mutableListOf<TextLayoutResult>()
   ui.onNodeWithTag(tag,useUnmergedTree=true).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(textLayouts)}
   val result=textLayouts.single()
   assertEquals("$tag: ${result.layoutInput.style}; ${result.layoutInput.constraints}; ${result.size}",lines,result.lineCount)
  }
  ui.onNodeWithTag("home-people-shelf").performScrollToNode(hasTestTag("person-card-no-bio"))
  val empty=ui.onNodeWithTag("person-card-no-bio").fetchSemanticsNode().boundsInRoot
  assertEquals(first.height,empty.height,1f);capture("53-equal-creator-cards")
 }
 @Test fun crewHomeNeverFlashesVisitorGrowthWhileMembershipIsPending(){
  val detailPath="/api/crews/design-crew";val historyPath="$detailPath/messages"
  // Check both response orders, including a cached re-entry with no cached rights.
  for(publicFirst in listOf(true,false)){
   val detailGate=CountDownLatch(1);val historyGate=CountDownLatch(1)
   heldResponses[detailPath]=detailGate;heldResponses[historyPath]=historyGate
   heldRequests[detailPath]=CountDownLatch(1);heldRequests[historyPath]=CountDownLatch(1)
   try{
    act{it.communityCrewMode=true;it.communityCrewTarget="design-crew";it.selectTab(3)}
    ui.waitUntil(5000){heldRequests.getValue(detailPath).count==0L&&heldRequests.getValue(historyPath).count==0L}
    ui.onNodeWithTag("crew-about-visual").assertDoesNotExist();ui.onNodeWithTag("crew-join").assertDoesNotExist()
    if(!publicFirst)ui.onNodeWithTag("crew-home-summary").assertIsDisplayed()
    if(publicFirst){detailGate.countDown();heldResponses.remove(detailPath);ready("crew-home-summary")}
    else {historyGate.countDown();heldResponses.remove(historyPath);ready("crew-tab-music")}
    ui.onNodeWithTag("crew-scroll").performScrollToNode(hasText("크루의 최신 음악"))
    ui.onNodeWithTag("crew-about-visual").assertDoesNotExist();ui.onNodeWithTag("crew-join").assertDoesNotExist()
    if(publicFirst){
     // Public membership alone must not expose private conversations/actions.
     ui.onNodeWithTag("crew-chat-composer").assertDoesNotExist();ui.onNodeWithTag("crew-leave").assertDoesNotExist()
     capture("48-crew-home-pending-membership")
    }
    detailGate.countDown();historyGate.countDown();heldResponses.clear()
    ui.onNodeWithTag("crew-scroll").performScrollToIndex(0);ready("crew-tab-music")
    ui.onNodeWithTag("crew-tab-music").assertIsSelected()
    ui.onNodeWithTag("crew-about-visual").assertDoesNotExist()
    act{it.selectTab(0)};ready("listen-scroll")
   }finally{detailGate.countDown();historyGate.countDown();heldResponses.clear();heldRequests.clear()}
  }
 }
 @Test fun crewVisitorIntroductionWaitsForConfirmationAndChatStillRequiresFreshHistory(){
  val historyPath="/api/crews/design-crew/messages";val historyGate=CountDownLatch(1)
  heldResponses[historyPath]=historyGate;heldRequests[historyPath]=CountDownLatch(1)
  try{
   act{it.openCrewMessages("design-crew")};ready("crew-chat-input")
   ui.waitUntil(5000){heldRequests.getValue(historyPath).count==0L}
   ready("crew-home-summary")
   ui.onNodeWithTag("crew-chat-input").assertIsNotEnabled()
   ui.onNodeWithTag("dm-message-sample-crew-1").assertDoesNotExist()
   historyGate.countDown();heldResponses.clear();ready("dm-message-sample-crew-1")
   ui.onNodeWithTag("crew-chat-input").assertIsEnabled()
  }finally{historyGate.countDown();heldResponses.clear();heldRequests.clear()}
  act{it.messageCrew=null;it.selectTab(0)}
  val detailPath="/api/crews/design-crew";val detailGate=CountDownLatch(1)
  responses[detailPath]=JSONObject(responses.getValue(detailPath).toString()).put("membership",JSONObject.NULL)
  responses[historyPath]=payload("membership" to null,"messages" to JSONArray())
  heldResponses[detailPath]=detailGate;heldRequests[detailPath]=CountDownLatch(1)
  try{
   act{it.communityCrewMode=true;it.communityCrewTarget="design-crew";it.selectTab(3)}
   ui.waitUntil(5000){heldRequests.getValue(detailPath).count==0L};ready("crew-home-summary")
   ui.onNodeWithTag("crew-about-visual").assertDoesNotExist();ui.onNodeWithTag("crew-join").assertDoesNotExist()
   detailGate.countDown();heldResponses.clear();ready("crew-about-visual")
   ui.onNodeWithTag("crew-scroll").performScrollToNode(hasTestTag("crew-join"))
   ui.onNodeWithTag("crew-join").assertIsEnabled()
   ui.onNodeWithTag("crew-chat-composer").assertDoesNotExist()
  }finally{detailGate.countDown();heldResponses.clear();heldRequests.clear()}
 }
 @Test fun captureSocialScreens(){
  ui.onNodeWithTag("main-tab-5").performClick();ready("dm-conversation-design-peer");text("내 크루 · 고정");capture("11-message-list")
  ui.onNodeWithTag("dm-conversation-design-peer").performClick();ready("dm-message-sample-dm-3");capture("12-direct-message")
  ui.onNodeWithTag("dm-input").performClick().performTextInput("같이 불러요");capture("13-dm-keyboard");Espresso.closeSoftKeyboard()
  act{it.messagePeer=null;it.communityCrewMode=true;it.communityCrewTarget="design-crew";it.selectTab(3)}
  ready("crew-home-summary");capture("14-crew-home")
  ui.onNodeWithTag("crew-scroll").performScrollToNode(hasText("크루의 최신 음악"));ui.onNodeWithText("크루의 최신 음악").assertIsDisplayed()
  ui.onNodeWithTag("crew-scroll").performScrollToIndex(0)
  ui.onNodeWithTag("crew-tab-members").performClick();ready("crew-member-design-peer");capture("15-crew-members")
  ui.onNodeWithTag("crew-browse").performClick();ready("crew-search");capture("16-crew-discovery")
  act{it.openCrewMessages("design-crew")};ready("crew-chat-input");ready("dm-message-sample-crew-1")
  ui.onNodeWithText("하루(크루장)").assertExists();ui.onNodeWithText("이번 주엔 어떤 노래를 함께 부를까요?").assertExists();capture("17-crew-chat")
  ui.onNodeWithTag("crew-chat-input").performClick().performTextInput("듀엣 참여할게요");capture("18-crew-keyboard");Espresso.closeSoftKeyboard()
 }
 @Test fun singingRowsKeepPlaybackAndRecordingActionsTogether(){
  act{it.selectTab(2)};ui.onNodeWithTag("sing-entry-솔로").performClick()
  ui.onNodeWithTag("stream-play-design-song").assertIsDisplayed()
  ui.onNodeWithTag("stream-sing-design-song").assertIsDisplayed()
  ui.onNodeWithTag("stream-play-design-song").performClick();ui.waitUntil(15000){model.current?.id=="design-song"}
  ui.onNodeWithContentDescription("밤의 산책 곡 정보").performClick();ui.waitUntil(15000){model.detail?.id=="design-song"}
  assertEquals(PackageManager.PERMISSION_DENIED,ContextCompat.checkSelfPermission(context,Manifest.permission.RECORD_AUDIO))
 }
 @Test fun webParityGiftQuantityAndActivityHistory(){
  responses["/api/producers/design-peer/gifts"]=payload("free_balance" to 70,"ranking" to rank)
  act{it.giftPerson=peer;it.giftTarget=null;it.showGifts=true};text("하루(밤산책)님에게 선물")
  ui.onNodeWithTag("gift-list").performScrollToNode(hasText("손편지"));capture("40-silver-gifts")
  ui.onNodeWithTag("gift-list").performScrollToNode(hasTestTag("gift-quantity"))
  ui.onNodeWithText("5",substring=false).performClick()
  ui.onNodeWithText("손편지 5개 · 10 S 보내기").performScrollTo().performClick()
  text("손편지 선물하기");capture("41-gift-quantity")
  ui.onNodeWithText("10 S 보내기",substring=false).performClick()
  ui.waitUntil(10000){requestBodies["/api/producers/design-peer/gifts"]!=null&&ui.onAllNodesWithText("손편지 선물하기").fetchSemanticsNodes().isEmpty()}
  ui.onNodeWithTag("gift-list").performScrollToNode(hasText("손편지 5개를 보냈어요"))
  val body=JSONObject(requestBodies.getValue("/api/producers/design-peer/gifts"))
  assertEquals("silver-letter",body.getString("gift_type"));assertEquals(5,body.getInt("quantity"));assertEquals(10,body.getInt("silver"));assertTrue(body.getString("request_id").isNotBlank())
  act{it.showGifts=false;it.showNotifications=true};ready("activity-list")
  text("손편지 5개를 보냈어요.")
  ui.onNodeWithTag("activity-list").performScrollToNode(hasText("손편지 5개를 보냈어요."))
  ui.onNodeWithText("10 S").assertExists();capture("42-activity-history")
  ui.onNodeWithText("읽음",substring=false).performClick()
  ui.waitUntil(10000){requestBodies["/api/notifications/read"]!=null}
  assertEquals("notice-1",JSONObject(requestBodies.getValue("/api/notifications/read")).getJSONArray("ids").getString(0))
  act{it.showNotifications=false;it.openSong(Song(song))};text("노래 듣기")
  ui.onNodeWithTag("album-cover-edit").assertExists()
  ui.onNodeWithText("커버곡",substring=false).performScrollTo()
  ui.onNodeWithText("랭킹",substring=false).performClick()
  ui.waitUntil(10000){requestUrls.any{it.contains("/covers?mode=all&sort=plays")}}
  capture("43-cover-ranking")
  act{it.detail=null;it.openList("design-list")};ready("playlist-cover-edit");capture("44-playlist-photo")
 }
 @Test fun compactLyricsTogglePreservesTheScreenAndPlayback(){
  val currentLine="오늘의 마음을 이 노래에 담아요"
  val nextLine="함께 걷는 다음 가사"
  responses["/api/tracks/design-song/lyrics/line"]=payload(
   "line" to payload("text" to currentLine,"from" to 0,"until" to 60),
   "lines" to arr(payload("time" to 0,"text" to currentLine),payload("time" to 60,"text" to nextLine)))
  act{it.play(Song(song),listOf(Song(song),Song(second)))}
  ui.waitUntil(15000){model.playing&&model.lyricRows.size==2}
  val controller=model.controller
  val tab=model.tab
  val player=ui.onNodeWithTag("mini-player")
  val bounds=player.fetchSemanticsNode().boundsInRoot
  val toggle=ui.onNodeWithTag("mini-player-lyrics-toggle")
  val preview=ui.onNodeWithTag("mini-player-lyrics")
  toggle.assertIsOff();preview.assertDoesNotExist()
  repeat(2){
   val position=model.position
   toggle.performClick().assertIsOn()
   preview.assertIsDisplayed()
   ui.onNodeWithText(currentLine).assertIsDisplayed()
   ui.onNodeWithText(nextLine).assertIsDisplayed()
   assertEquals(bounds,player.fetchSemanticsNode().boundsInRoot)
   toggle.performClick().assertIsOff();preview.assertDoesNotExist()
   assertSame(controller,model.controller);assertTrue(model.playing);assertTrue(model.position>=position)
   assertEquals("design-song",model.current?.id);assertEquals(tab,model.tab);assertNull(model.detail);assertFalse(model.fullPlayer)
  }
 }
 @Test fun compactLyricsPreserveOpenAndClosedReaderDuringPlayback(){
  val lyrics="[00:00.000]첫 번째 가사\n[01:10.000]두 번째 가사\n[02:20.000]전체 가사 마지막 줄"
  val track=JSONObject(song.toString()).put("lyrics_access","full").put("lyrics",lyrics)
  responses["/api/tracks/design-song"]=payload("track" to track)
  act{it.play(Song(track));it.openSong(Song(track))}
  ui.waitUntil(20000){model.playing && model.position>500 && model.lyricRows.size==3}
  ui.onNodeWithTag("song-detail-scroll").performScrollToNode(hasText("전체 가사"))
  val openReader=ui.onNodeWithText("전체 가사")
  openReader.performScrollTo()
  val reader=ui.onNodeWithTag("full-song-lyrics")
  val toggle=ui.onNodeWithTag("mini-player-lyrics-toggle")
  val compact=ui.onNodeWithTag("mini-player-lyrics")
  val controller=ui.runOnIdle{requireNotNull(model.controller)}
  var pauses=0
  var discontinuities=0
  val listener=object:androidx.media3.common.Player.Listener{
   override fun onPlayWhenReadyChanged(playWhenReady:Boolean,reason:Int){if(!playWhenReady)pauses++}
   override fun onPositionDiscontinuity(oldPosition:androidx.media3.common.Player.PositionInfo,newPosition:androidx.media3.common.Player.PositionInfo,reason:Int){discontinuities++}
  }
  ui.runOnIdle{controller.addListener(listener)}
  try {
   for(showReader in listOf(false,true,false)){
    if(showReader)openReader.performClick() else if(ui.onAllNodesWithTag("full-song-lyrics").fetchSemanticsNodes().isNotEmpty())ui.onNodeWithTag("page-back").performClick()
    fun assertReader(){if(showReader)reader.assertIsDisplayed() else{reader.assertDoesNotExist();openReader.assertExists()}}
    assertReader()
    val position=ui.runOnIdle{controller.currentPosition}
    repeat(2){
     toggle.performClick().assertIsOn();compact.assertIsDisplayed();assertReader()
     toggle.performClick().assertIsOff();compact.assertDoesNotExist();assertReader()
    }
    ui.waitUntil(8000){model.position>position+350}
    ui.runOnIdle{
     assertSame(controller,model.controller);assertTrue(controller.isPlaying)
     assertEquals("design-song",controller.currentMediaItem?.mediaId);assertEquals("design-song",model.detail?.id)
     assertEquals(0,pauses);assertEquals(0,discontinuities)
     android.util.Log.i("LyricsDeviceTest","reader=$showReader playbackMs=$position->${controller.currentPosition} pauses=$pauses discontinuities=$discontinuities")
    }
   }
  }finally{ui.runOnIdle{controller.removeListener(listener)}}
 }
 @Test fun captureProfileAndGiftScreens(){
  ui.onNodeWithTag("main-tab-6").performClick();ready("my-settings");ui.onNodeWithTag("my-settings").assertIsDisplayed();capture("19-my-profile")
  ui.onNodeWithText("내 활동").performClick();ui.onNodeWithTag("my-music-page").performScrollToNode(hasTestTag("my-music-layout-grid"));capture("20-my-music")
  act{it.openProfile("design-peer")};ui.waitUntil(15000){!model.profileLoading&&model.profile!=null};ready("profile-close");capture("21-public-profile")
  ui.onNodeWithTag("profile-scroll").performScrollToNode(hasTestTag("profile-gift"));ui.onNodeWithTag("profile-gift").performClick();text("하루(밤산책)님에게 선물");capture("22-person-gift")
  act{it.showGifts=false;it.dismissProfile();it.openProfile("design-artist","artist")};ui.waitUntil(15000){!model.profileLoading&&model.profile?.optString("id")=="design-artist"};capture("23-artist-profile")
  ui.onNodeWithTag("profile-scroll").performScrollToNode(hasText("갤러리"));ui.onNodeWithText("갤러리",useUnmergedTree=true).performClick();ready("artist-photo-gallery");ui.onNodeWithTag("profile-scroll").performScrollToNode(hasTestTag("artist-photo-gallery"));capture("24-artist-gallery")
  ui.onAllNodesWithContentDescription("NOVA 갤러리 사진 크게 보기").onFirst().performClick();text("NOVA");capture("25-gallery-photo");Espresso.pressBack()
  act{it.dismissProfile();it.openGifts()};text("내 선물함");capture("26-wallet")
  act{it.showGifts=false;it.showRewards=true};text("오늘의 실버");capture("27-rewards")
  act{it.showRewards=false;it.showAccount=true};ready("account-actions");capture("28-account-menu")
  act{it.showAccount=false;it.openAccountSettings()};ready("account-settings");capture("29-account-settings")
 }

 private fun phaseCapture(name:String){
  ui.waitForIdle();instrumentation.waitForIdleSync();Thread.sleep(500)
  val image=instrumentation.uiAutomation.takeScreenshot()
  val dir=File(context.getExternalFilesDir(null),"streaming-visual-refinement").apply{mkdirs()}
  FileOutputStream(File(dir,"$name.png")).use{image.compress(Bitmap.CompressFormat.PNG,100,it)};image.recycle()
 }
 @Test fun streamingHomeTabsPlayAndRestoreDiscovery(){
  ready("home-featured-play");phaseCapture("01-home")
  listOf("추천","차트","최신곡","발견").forEach{ui.onNodeWithTag("listen-tab-$it").assertIsDisplayed()}
  ui.onNodeWithTag("home-featured-play").performClick();ui.waitUntil(15000){model.playing};ready("mini-player-lyrics-toggle");phaseCapture("02-home-playing")
  ui.onNodeWithTag("listen-tab-차트").performClick();ready("chart-period-month")
  ui.onNodeWithTag("chart-period-month").performClick();ui.waitUntil(15000){requestUrls.any{it.contains("period=month")}}
  ui.onNodeWithTag("listen-scroll").performScrollToNode(hasTestTag("chart-song-design-ocean"))
  ui.onNodeWithContentDescription("푸른 순간 재생").performClick();ui.waitUntil(15000){model.current?.id=="design-ocean"};phaseCapture("03-chart")
  ui.onNodeWithTag("listen-tab-최신곡").performClick();ready("stream-play-design-song")
  ui.onNodeWithTag("stream-play-design-song").performClick();ui.waitUntil(15000){model.current?.id=="design-song"};phaseCapture("04-latest")
  ui.onNodeWithTag("listen-tab-발견").performClick();ready("global-search");phaseCapture("05-discover");capture("chart-260-discovery-top")
  ui.onNodeWithTag("discover-mood-comfort").performScrollTo().performClick();ready("collection-page")
  ui.waitUntil(15000){requestUrls.contains("/api/discovery?mood=comfort")&&!model.collectionBusy}
  ui.onNodeWithTag("collection-back").performClick();ready("global-search")
  ui.onNodeWithTag("discover-genre-K-POP").performScrollTo()
  val searchScroll=ui.onNodeWithTag("search-scroll",useUnmergedTree=true)
  val genreOffset=ui.onNodeWithTag("discover-genre-K-POP",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot.top-searchScroll.fetchSemanticsNode().boundsInRoot.top
  searchScroll.performSemanticsAction(SemanticsActions.ScrollBy){it(0f,genreOffset)};capture("chart-260-discovery-genres")
  ui.onNodeWithTag("discover-genre-K-POP").performClick();ready("collection-page")
  ui.waitUntil(15000){requestUrls.contains("/api/catalog?section=tracks&genre=K-POP")&&!model.collectionBusy}
  ui.onNodeWithTag("collection-back").performClick();ready("search-scroll")
  searchScroll.performScrollToIndex(0);ready("global-search")
  ui.onNodeWithTag("global-search").performTextInput("푸른")
  ui.waitUntil(15000){model.searched&&!model.searching};Espresso.closeSoftKeyboard()
  ui.onNodeWithTag("discover-filter-곡").performClick();ui.onNodeWithTag("discover-filter-곡").assertIsSelected();capture("chart-260-discovery-results")
  ui.onNodeWithTag("listen-tab-추천").performClick();ui.onNodeWithTag("listen-tab-발견").performClick()
  ui.onNodeWithTag("global-search").assertTextContains("푸른")
  ui.onNodeWithTag("discover-filter-곡").assertIsSelected()
  ui.onNodeWithTag("search-scroll").performScrollToNode(hasContentDescription("푸른 순간 재생"))
  ui.onNodeWithContentDescription("푸른 순간 재생").performClick();ui.waitUntil(15000){model.current?.id=="design-ocean"}
  assertTrue(requestUrls.any{it.startsWith("/api/search")})
 }
 @Test fun streamingLibrarySharesServerStateAndReturnsToSource(){
  ready("music-shortcut-좋아요");ui.onNodeWithTag("music-shortcut-좋아요").performClick()
  ready("library-search");assertEquals("좋아요",model.libraryPage)
  ui.onNodeWithTag("stream-play-design-cover").performClick();ui.waitUntil(15000){model.current?.id=="design-cover"}
  ui.onNodeWithTag("library-back").performClick();assertEquals(0,model.tab)
  ui.onNodeWithTag("main-tab-6").performClick();ready("my-music-page");phaseCapture("06-my-music")
  ui.onNodeWithTag("music-shortcut-좋아요").performClick();ready("stream-song-design-cover")
  responses["/api/library"]=payload("likes" to arr(song),"collections" to arr(playlist),"follows" to JSONArray())
  // Change the same server-backed like from the full player's visible action.
  ui.onNodeWithTag("mini-player-open").performClick();ui.onNodeWithContentDescription("좋아요").performClick()
  ui.waitUntil(15000){!model.busy&&model.likes.none{it.id=="design-cover"}}
  Espresso.pressBack();ready("library-search");ui.onNodeWithTag("stream-song-design-cover").assertDoesNotExist()
  Espresso.pressBack();assertEquals(6,model.tab)
  ui.onNodeWithTag("music-shortcut-플레이리스트").performClick();text("퇴근길에 듣는 음악")
  ui.onNodeWithText("퇴근길에 듣는 음악").performClick();ui.waitUntil(15000){model.selectedList!=null&&model.listSongs.size==4};phaseCapture("07-playlist")
  Espresso.pressBack();Espresso.pressBack();assertEquals(6,model.tab)
  ui.onNodeWithTag("music-shortcut-보관함").performClick();ready("library-scroll");phaseCapture("08-library")
  Espresso.pressBack();ui.onNodeWithText("내 활동").performClick();phaseCapture("09-my-activity")
  ui.onNodeWithTag("my-settings").performClick();ui.onNodeWithText("계정 관리").performScrollTo().performClick();ready("account-actions");Espresso.pressBack();Espresso.pressBack()
  ui.onNodeWithText("내 음악").performClick();ui.onNodeWithTag("my-music-page").performScrollToNode(hasText("창작자 스튜디오"));ui.onNodeWithText("창작자 스튜디오").performClick();ready("creator-studio");Espresso.pressBack();assertEquals(6,model.tab)
 }
 @Test fun miniPlayerWrapsLongLyricsBelowTransportAndBesideLibraryActions(){
  val verse="오늘의 마음을 이 노래에 담아 너에게 전할게 긴 밤이 지나도 우리 함께 걸어온 이 길을 언제까지나 기억할게"
  responses["/api/tracks/design-song/lyrics/line"]=payload("line" to payload("text" to verse,"from" to 0,"until" to 180))
  act{it.play(Song(song),listOf(Song(song),Song(second)))};ui.waitUntil(15000){model.playing && model.lyric==verse}
  ui.onNodeWithTag("mini-player-lyrics-toggle").performClick()
  val node=ui.onNodeWithTag("mini-player-current-lyric",useUnmergedTree=true)
  val layouts=mutableListOf<TextLayoutResult>()
  node.assertTextEquals(verse).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(layouts)}
  val layout=layouts.single()
  assertTrue(layout.lineCount in 1..2)
  val lyrics=node.fetchSemanticsNode().boundsInRoot
  val transport=ui.onNodeWithTag("mini-player-controls",useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  val heart=ui.onNode(hasContentDescription("좋아요",substring=true) and hasAnyAncestor(hasTestTag("mini-player")),useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  val mode=ui.onNodeWithTag("mini-player-mode").fetchSemanticsNode().boundsInRoot
  val save=ui.onNode(hasContentDescription("보관함에 담기") and hasAnyAncestor(hasTestTag("mini-player")),useUnmergedTree=true).fetchSemanticsNode().boundsInRoot
  assertTrue(lyrics.top>=transport.bottom && heart.right<=lyrics.left && lyrics.right<=mode.left && mode.right<=save.left)
  capture("275-mini-lyrics-centered")
  val controller=model.controller
  act{it.selectTab(6)};assertSame(controller,model.controller);assertEquals("design-song",model.current?.id);assertTrue(model.playing)
 }
 @Test fun streamingMiniPlayerKeepsSessionAndExpandedControls(){
  act{it.play(Song(song),listOf(Song(song),Song(second)))};ui.waitUntil(15000){model.playing};ready("mini-player-open")
  ui.onNodeWithTag("mini-player-lyrics-toggle").performClick();text("오늘의 마음을 이 노래에 담아요")
  val layout=mutableListOf<TextLayoutResult>()
  ui.onNodeWithTag("mini-player-current-lyric",useUnmergedTree=true).performSemanticsAction(SemanticsActions.GetTextLayoutResult){it(layout)}
  assertEquals(1,layout.single().lineCount)
  val controller=model.controller
  for(tab in listOf(3,2,5,6,0)){ui.onNodeWithTag("main-tab-$tab").performClick();assertSame(controller,model.controller);assertEquals("design-song",model.current?.id);assertTrue(model.playing)}
  ui.onNodeWithTag("mini-player-open").performClick();ready("player-queue");phaseCapture("10-full-player")
  ui.onNodeWithContentDescription("셔플").performScrollTo().performClick();ui.waitUntil(10000){model.shuffle}
  ui.onNodeWithContentDescription("반복").performClick();ui.waitUntil(10000){model.repeat==androidx.media3.common.Player.REPEAT_MODE_ALL}
  ui.onNodeWithTag("player-queue").performScrollTo().performClick();text("재생목록");phaseCapture("11-queue")
  instrumentation.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
  ui.waitUntil(5000){ui.onAllNodesWithText("재생목록").fetchSemanticsNodes().isEmpty()}
  instrumentation.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
  ui.waitUntil(5000){!model.fullPlayer};assertTrue(model.playing)
  screen.moveToState(androidx.lifecycle.Lifecycle.State.CREATED);Thread.sleep(800)
  instrumentation.runOnMainSync{assertTrue(controller!!.isPlaying);controller.pause()}
  screen.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED);ui.waitUntil(10000){!model.playing}
  ui.onNodeWithContentDescription("재생").performClick();ui.waitUntil(10000){model.playing}
  ui.onNodeWithContentDescription("다음 곡").performClick();ui.waitUntil(10000){model.current?.id=="design-ocean"}
  ui.onNodeWithTag("mini-player-open").performClick();ui.onNodeWithContentDescription("재생 종료").performClick();ui.waitUntil(10000){model.current==null}
  ui.onNodeWithTag("mini-player").assertDoesNotExist()
 }
 @Test fun streamingSingSearchDraftAndDuetRoutes(){
  ui.onNodeWithTag("main-tab-2").performClick();ready("sing-search");phaseCapture("12-sing")
  ui.onNodeWithTag("sing-entry-솔로").performClick();ready("stream-sing-design-ocean")
  ui.onNodeWithTag("sing-search").performTextInput("푸른")
  ui.onNodeWithTag("stream-song-design-song").assertDoesNotExist();ui.onNodeWithTag("stream-song-design-ocean").assertExists()
  Espresso.closeSoftKeyboard();ui.onNodeWithContentDescription("부르기 처음으로").performClick()
  ui.onNodeWithTag("sing-search").performTextClearance();Espresso.closeSoftKeyboard()
  ui.onNodeWithText("녹음 이어 하기").performClick();ready("recording-drafts");Espresso.pressBack()
  ui.onNodeWithTag("sing-entry-듀엣").performClick();ready("duet-invitation-design-duet");phaseCapture("13-duets")
  ui.onNodeWithContentDescription("우리의 멜로디 먼저 듣기").performClick();ui.waitUntil(15000){model.current?.id=="design-duet"&&model.playing}
  // Monitor the actual Android Activity launch, preserving original + parent + mode.
  val monitor=instrumentation.addMonitor(kr.co.aifect.app.karaoke.KaraokeActivity::class.java.name,null,false)
  try{
   ui.onNodeWithTag("duet-join-design-duet").performClick()
   val activity=instrumentation.waitForMonitorWithTimeout(monitor,15000)
   assertNotNull("Existing recorder must be launched",activity)
   assertEquals("design-song",activity.intent.getStringExtra("trackId"));assertEquals("design-duet",activity.intent.getStringExtra("duetParentId"));assertEquals("duet",activity.intent.getStringExtra("coverMode"))
   ui.waitUntil(10000){!model.playing}
   instrumentation.runOnMainSync{activity.finish()}
  }finally{instrumentation.removeMonitor(monitor)}
 }
 @Test fun streamingEmptyAndSignedOutStates(){
  responses["/api/library"]=payload("likes" to JSONArray(),"collections" to JSONArray(),"follows" to JSONArray())
  responses["/api/history"]=payload("tracks" to JSONArray())
  act{it.refreshLibrary(fresh=true)};ui.waitUntil(15000){model.likes.isEmpty()&&model.history.isEmpty()&&model.playlists.isEmpty()}
  act{it.library("보관함")};ready("library-scroll");phaseCapture("14-empty-library")
  ui.onNodeWithTag("library-scroll").performScrollToNode(hasText("음악 찾아보기"));ui.onNodeWithText("음악 찾아보기").performClick();ready("global-search")
  act{it.duetInvitations=emptyList();it.duetError="듀엣을 불러오지 못했어요";it.selectTab(2)}
  ui.onNodeWithTag("sing-entry-듀엣").performClick();act{it.duetInvitations=emptyList();it.duetError="듀엣을 불러오지 못했어요"};text("다시 불러오기");phaseCapture("15-duet-error")
  act{it.user=null;it.selectTab(6)};text("로그인");phaseCapture("16-signed-out")
  ui.onNodeWithText("로그인").performClick();text("이메일로 로그인")
 }
 @Test fun streamingLargeTextKeepsControlsReachable(){
  val long=Song(JSONObject(song.toString()).put("title","아주 긴 한국어 노래 제목도 두 줄로 읽으며 음악을 고르고 재생할 수 있어요"))
  act{it.latest=listOf(long);it.home=listOf(long,Song(second));it.singable=listOf(long,Song(second));it.history=emptyList();it.listenPage="추천";it.selectTab(0)}
  ready("home-featured-play");phaseCapture("17-large-text-home")
  ui.onNodeWithTag("listen-scroll").performScrollToNode(hasTestTag("music-shortcut-좋아요"));ui.onNodeWithTag("music-shortcut-좋아요").assertIsDisplayed()
  ui.onNodeWithTag("main-tab-2").performClick();ready("sing-search");phaseCapture("18-large-text-sing")
  ui.onNodeWithTag("sing-scroll").performScrollToNode(hasTestTag("stream-play-design-song"));ui.onNodeWithTag("stream-play-design-song").assertIsDisplayed()
  ui.onNodeWithTag("stream-sing-design-song").assertIsDisplayed();phaseCapture("19-large-text-row")
  ui.onNodeWithTag("main-tab-6").performClick();ready("my-music-page");phaseCapture("20-large-text-my")
 }


 @Test fun streamingPlaylistChangesAppearFromBothEntrances(){
  val changed=JSONObject(playlist.toString()).put("tracks",2)
  responses["/api/library"]=payload("likes" to arr(song),"collections" to arr(changed),"follows" to JSONArray())
  responses["/api/playlists/design-list"]=payload("playlist" to changed,"tracks" to arr(song,cover))
  act{it.play(Song(cover),listOf(Song(cover)))};ui.waitUntil(15000){model.current?.id=="design-cover"}
  ui.onNodeWithTag("mini-player-open").performClick()
  ui.onNodeWithText("담기").performScrollTo().performClick();text("플레이리스트에 담기")
  ui.onNodeWithText("퇴근길에 듣는 음악").performClick()
  ui.waitUntil(15000){!model.busy&&requestUrls.contains("/api/playlists/design-list/tracks/design-cover")}
  act{it.fullPlayer=false;it.selectTab(0)}
  ui.onNodeWithTag("music-shortcut-플레이리스트").performClick();text("퇴근길에 듣는 음악");ui.onNodeWithText("퇴근길에 듣는 음악").performClick()
  ui.waitUntil(15000){model.listSongs.map{it.id}==listOf("design-song","design-cover")}
  Espresso.pressBack();Espresso.pressBack();assertEquals(0,model.tab)
  ui.onNodeWithTag("main-tab-6").performClick();ui.onNodeWithTag("music-shortcut-플레이리스트").performClick()
  ui.onNodeWithText("퇴근길에 듣는 음악").performClick();ui.waitUntil(15000){model.listSongs.size==2}
  assertTrue(model.listSongs.any{it.id=="design-cover"});assertEquals(2,model.playlists.single().getInt("tracks"))
 }
 @Test fun streamingDraftResumesExistingRecordingWithoutMicrophone(){
  val microphoneBefore=ContextCompat.checkSelfPermission(context,Manifest.permission.RECORD_AUDIO)
  val ownerMethod=kr.co.aifect.app.karaoke.KaraokeActivity::class.java.getDeclaredMethod("draftOwner",String::class.java,String::class.java).apply{isAccessible=true}
  val owner=ownerMethod.invoke(null,Endpoint.origin,"user:design-user") as String
  val dir=File(context.filesDir,"karaoke-design-song-$owner").apply{mkdirs()}
  val dry=File(dir,"voice.pcm").apply{writeBytes(ByteArray(48000*3*2))}
  File(dir,"session.json").writeText(payload("trackId" to "design-song","coverMode" to "solo","duetPart" to "","duetParent" to "","title" to "이어 부를 초안","cursor" to 1,"words" to JSONArray()).toString())
  val monitor=instrumentation.addMonitor(kr.co.aifect.app.karaoke.KaraokeActivity::class.java.name,null,false)
  var room:android.app.Activity?=null
  try{
   room=instrumentation.startActivitySync(Intent(context,kr.co.aifect.app.karaoke.KaraokeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("origin",Endpoint.origin).putExtra("trackId","design-song").putExtra("ownerId","design-user").putExtra("resumeDraft",true).putExtra("draftFolder",dir.name))
   assertNotNull(room);assertTrue(room!!.intent.getBooleanExtra("resumeDraft",false));assertEquals(dir.name,room!!.intent.getStringExtra("draftFolder"))
   val deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(30)
   while(true){try{androidx.test.espresso.Espresso.onView(androidx.test.espresso.matcher.ViewMatchers.withTagValue(org.hamcrest.Matchers.`is`("recording-post"))).check(androidx.test.espresso.assertion.ViewAssertions.matches(androidx.test.espresso.matcher.ViewMatchers.isDisplayed()));break}catch(e:Throwable){if(System.nanoTime()>deadline)throw e;Thread.sleep(100)}}
   androidx.test.espresso.Espresso.onView(androidx.test.espresso.matcher.ViewMatchers.withTagValue(org.hamcrest.Matchers.`is`("recording-complete"))).check(androidx.test.espresso.assertion.ViewAssertions.matches(org.hamcrest.Matchers.not(androidx.test.espresso.matcher.ViewMatchers.isDisplayed())))
   for(tag in listOf("recording-again","recording-draft","recording-publish","recording-publication","post-settings")){
    androidx.test.espresso.Espresso.onView(androidx.test.espresso.matcher.ViewMatchers.withTagValue(org.hamcrest.Matchers.`is`(tag))).perform(androidx.test.espresso.action.ViewActions.scrollTo()).check(androidx.test.espresso.assertion.ViewAssertions.matches(androidx.test.espresso.matcher.ViewMatchers.isDisplayed()))
   }
   phaseCapture("polish-264-review-actions")
   assertEquals(48000*3*2L,dry.length())
   assertEquals(microphoneBefore,ContextCompat.checkSelfPermission(context,Manifest.permission.RECORD_AUDIO))
   androidx.test.espresso.Espresso.onView(androidx.test.espresso.matcher.ViewMatchers.withTagValue(org.hamcrest.Matchers.`is`("recording-again"))).perform(androidx.test.espresso.action.ViewActions.scrollTo(),androidx.test.espresso.action.ViewActions.click())
   androidx.test.espresso.Espresso.onView(androidx.test.espresso.matcher.ViewMatchers.withTagValue(org.hamcrest.Matchers.`is`("recording-key-settings"))).perform(androidx.test.espresso.action.ViewActions.scrollTo()).check{view,error->if(error!=null)throw error;assertTrue("Key control stays compact",view.height<=64*context.resources.displayMetrics.density)}
   phaseCapture("polish-264-recording-key")
  }finally{
   instrumentation.removeMonitor(monitor);room?.let{a->instrumentation.runOnMainSync{a.finish()}}
   // Only files created by this isolated fixture are removed.
   dir.listFiles()?.forEach{it.delete()};dir.delete()
  }
 }

 @Test fun fullPagePlayerContinuesLyricsWithoutMini(){
  responses["/api/tracks/design-ocean/lyrics/line"]=payload("line" to payload("text" to "다음 곡의 가사도 이어져요","from" to 0,"until" to 180))
  act{it.play(Song(song),listOf(Song(song),Song(second)))};ui.waitUntil(15000){model.playing}
  ui.onNodeWithTag("mini-player-open").performClick();ready("player-queue")
  ui.onNodeWithTag("mini-player").assertDoesNotExist()
  ui.onNodeWithContentDescription("다음 곡").performScrollTo().performClick()
  ui.waitUntil(15000){model.current?.id=="design-ocean"&&model.lyric=="다음 곡의 가사도 이어져요"}
  ui.onNodeWithText("다음 곡의 가사도 이어져요").performScrollTo().assertIsDisplayed()
  Espresso.pressBack();ui.onNodeWithTag("mini-player-lyrics-toggle").performClick();ready("mini-player-current-lyric")
  ui.onNodeWithTag("mini-player-current-lyric",useUnmergedTree=true).assertTextEquals("다음 곡의 가사도 이어져요")
 }

 @Test fun menusUsePagesAndRestoreParent(){
  ui.onNodeWithTag("home-featured-play").performClick();ui.waitUntil(15000){model.playing}
  val playing=model.current?.id
  ui.onNodeWithTag("account-menu").performClick();ready("account-actions")
  ui.onNodeWithTag("app-page").assertIsDisplayed();ui.onAllNodes(isDialog()).assertCountEquals(0)
  ui.onNodeWithTag("listen-tabs").assertDoesNotExist();phaseCapture("24-account-page")
  ui.onNodeWithText("계정 설정").performClick();ready("account-settings")
  ui.onNodeWithTag("account-actions").assertDoesNotExist();ui.onAllNodes(isDialog()).assertCountEquals(0)
  ui.onNodeWithTag("page-back").performClick();ui.onNodeWithTag("account-actions").assertIsDisplayed()
  Espresso.pressBack();ui.onNodeWithTag("listen-tabs").assertIsDisplayed()
  ui.onNodeWithTag("navigation-menu").performClick();ready("all-navigation")
  ui.onNodeWithTag("menu-인벤토리").performScrollTo().performClick();text("인벤토리")
  ui.onAllNodes(isDialog()).assertCountEquals(0);phaseCapture("25-inventory-page")
  Espresso.pressBack();ui.onNodeWithTag("menu-인벤토리").assertIsDisplayed()
  ui.onNodeWithTag("main-tab-6").performClick();ready("my-music-page")
  ui.onNodeWithTag("app-page").assertDoesNotExist();assertFalse(model.showInventory)
  assertEquals(playing,model.current?.id);assertTrue(model.playing)
 }

 @Test fun pageSelectorsPreserveUnsavedStudioFields(){
  act{it.openStudio()};ready("creator-studio");ui.waitUntil(15000){!model.studioBusy}
  ui.onNodeWithTag("creator-studio").performScrollToNode(hasTestTag("studio-edit-design-song"))
  ui.onNodeWithTag("studio-edit-design-song").performClick();ready("studio-title")
  ui.onNodeWithTag("studio-title").performTextReplacement("저장 전 수정한 제목");Espresso.closeSoftKeyboard()
  ui.onNodeWithText("AI 아티스트 · NOVA").performScrollTo().performClick();ready("app-page")
  ui.onAllNodes(isDialog()).assertCountEquals(0);ui.onNodeWithTag("studio-title").assertDoesNotExist()
  phaseCapture("26-artist-selection-page")
  Espresso.pressBack();ui.onNodeWithTag("studio-title").performScrollTo().assertTextContains("저장 전 수정한 제목")
  ui.onNodeWithContentDescription("스튜디오로 돌아가기").performClick();text("저장하지 않은 변경사항은 사라져요.")
  ui.onAllNodes(isDialog()).assertCountEquals(1)
  ui.onNodeWithText("계속 수정").performClick();ui.onNodeWithTag("studio-title").assertTextContains("저장 전 수정한 제목")
  assertFalse(requestBodies.containsKey("/api/studio/tracks/design-song"))
 }

 @Test fun playlistEditorIsAPageAndBackDoesNotSave(){
  act{it.openList("design-list")};ui.waitUntil(15000){model.selectedList!=null&&model.listSongs.size==4}
  ui.onNodeWithText("편집").performClick();text("플레이리스트 편집")
  ui.onAllNodes(isDialog()).assertCountEquals(0)
  ui.onNodeWithText("플레이리스트 이름").performTextReplacement("취소할 이름");Espresso.closeSoftKeyboard()
  phaseCapture("27-playlist-edit-page")
  ui.onNodeWithTag("page-back").performClick();ui.onNodeWithText("퇴근길에 듣는 음악").assertIsDisplayed()
  assertEquals("퇴근길에 듣는 음악",model.selectedList?.optString("name"));assertFalse(requestBodies.containsKey("/api/playlists/design-list"))
  Espresso.pressBack();ui.onNodeWithTag("home-featured-play").assertIsDisplayed()
 }

 @Test fun streamingMyPlaylistPlaysActualQueueAndHandlesEmpty(){
  ui.onNodeWithTag("main-tab-6").performClick();ready("my-music-page")
  ui.onNodeWithTag("my-music-page").performScrollToNode(hasTestTag("playlist-play-design-list"))
  ui.onNodeWithTag("playlist-play-design-list").performClick()
  ui.waitUntil(15000){model.playing&&model.current?.id=="design-song"&&!model.busy}
  ui.runOnIdle{assertEquals(4,model.controller!!.mediaItemCount)};assertNull(model.selectedList)
  ui.onNodeWithContentDescription("다음 곡").performClick();ui.waitUntil(10000){model.current?.id=="design-ocean"}
  responses["/api/playlists/design-list"]=payload("playlist" to playlist,"tracks" to JSONArray())
  ui.onNodeWithTag("playlist-play-design-list").performClick();text("아직 재생할 곡이 없어요.")
  assertEquals("design-ocean",model.current?.id)
 }

 @Test fun streamingDelayedPlaylistCannotReplaceANewerSong(){
  val path="/api/playlists/design-list";val gate=CountDownLatch(1)
  heldResponses[path]=gate;heldRequests[path]=CountDownLatch(1)
  try{
   act{it.playPlaylist("design-list")}
   ui.waitUntil(5000){heldRequests.getValue(path).count==0L&&model.playlistPlayLoading=="design-list"}
   act{it.play(Song(second),listOf(Song(second)))}
   gate.countDown();heldResponses.remove(path)
   ui.waitUntil(15000){model.playing&&model.current?.id=="design-ocean"}
   assertNull(model.playlistPlayLoading);ui.runOnIdle{assertEquals(1,model.controller!!.mediaItemCount)}
  }finally{gate.countDown();heldResponses.clear();heldRequests.clear()}
 }

}

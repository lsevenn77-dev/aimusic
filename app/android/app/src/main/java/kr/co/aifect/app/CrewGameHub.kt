package kr.co.aifect.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import org.json.JSONObject
import java.time.Duration
import java.time.LocalDate
import java.time.ZonedDateTime
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

@Composable internal fun CrewGameButtons(m:MusicModel,crew:String,day:LocalDate){
 val context=LocalContext.current
 val read=currentRead(m,"/api/crews/$crew/games",poll=30000)
 val catalog=read.data
 val games=if(read.error==null)catalog?.optJSONArray("games").objects().filter{
  MobileExperienceRoute.valid(it.optString("route"))&&it.optString("route").endsWith("/$crew")
 }else emptyList()
 val selectedId=CrewWeeklyGameSchedule.activeId(
  day,catalog?.optString("active_game_id"),catalog?.optString("week_start")
 )
 val selected=games.firstOrNull{it.optString("id")==selectedId}
 val banner=when(selectedId){
  "jump"->R.drawable.crew_weekly_jump_rush
  "fishing"->R.drawable.crew_weekly_fishing_hunter
  "rhythm"->R.drawable.crew_weekly_beat_combo
  "racing"->R.drawable.crew_weekly_turbo_race
  else->null
 }
 Column(verticalArrangement=Arrangement.spacedBy(5.dp)){
  if(selected!=null&&banner!=null){
   Image(
    painter=painterResource(banner),
    contentDescription="이번 주 크루 경쟁 게임: ${CrewWeeklyGameSchedule.label(selectedId.orEmpty())}. 플레이",
    modifier=Modifier.fillMaxWidth().aspectRatio(3f)
     .clip(RoundedCornerShape(16.dp))
     .clickable{m.controller?.pause();openMobileExperience(context,selected.optString("route"))}
     .testTag("crew-weekly-game-banner"),
    contentScale=ContentScale.FillBounds
   )
  }else if(read.loading||read.error!=null){
   ReadStatus(read)
  }else{
   Text("이번 주 크루 경쟁 게임을 준비 중이에요.",color=Muted,fontSize=13.sp)
  }
 }
}

@Composable private fun rememberCrewKstDate():LocalDate {
 val today by produceState(initialValue=CrewWeeklyGameSchedule.date()){
  while(true){
   value=CrewWeeklyGameSchedule.date()
   val now=ZonedDateTime.now(CrewWeeklyGameSchedule.zone)
   val nextMidnight=now.toLocalDate().plusDays(1).atStartOfDay(CrewWeeklyGameSchedule.zone)
   delay(Duration.between(now,nextMidnight).toMillis().coerceAtLeast(50L)+50L)
  }
 }
 return today
}

@Composable private fun crewHomeRead(m:MusicModel):CurrentRead {
 val account=m.user?.optString("id")
 val state=remember(account){CurrentRead()}
 val lifecycle=androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
 LaunchedEffect(lifecycle,account,state.revision,m.trackContentRevision){
  lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED){
   state.error=null
   state.loading=true
   try{state.data=m.readCrewHome()}
   catch(e:CancellationException){throw e}
   catch(e:Exception){state.data=null;state.error=e.message?:"크루를 불러오지 못했어요."}
   finally{state.loading=false}
  }
 }
 return state
}

@Composable internal fun NativeCrewHome(m:MusicModel,onRankings:()->Unit){
 val account=m.user?.optString("id")
 var browsing by rememberSaveable(account){mutableStateOf(false)}
 if(browsing){
  androidx.activity.compose.BackHandler{browsing=false}
  CurrentCrewDirectory(m,onRankings=onRankings,onBack={browsing=false})
  return
 }
 val home=crewHomeRead(m)
 val fresh=home.data.takeUnless{home.loading}
 val preview=if(fresh==null&&home.error==null)m.crewHomePreview() else null
 val data=fresh?.optJSONObject("detail")
 val crew=data?.optJSONObject("crew")?:preview?.takeIf{it.has("id")}
 val mine=crew?.optString("id").orEmpty()
 var tab by rememberSaveable(account,mine){mutableStateOf("works")}
 var kind by rememberSaveable(account,mine){mutableStateOf("전체")}
 var popular by rememberSaveable(account,mine){mutableStateOf(false)}
 var page by rememberSaveable(account,mine){mutableStateOf<String?>(null)}
 if(fresh?.has("crews")==true||preview?.optBoolean("directory")==true){
  CurrentCrewDirectory(m,home,onRankings)
  return
 }
 val today=rememberCrewKstDate()
 val notices=currentRead(m,"/api/crews/$mine/notices",enabled=mine.isNotBlank()&&tab=="notice")
 LaunchedEffect(m.workspace,tab){if(m.workspace==null&&tab=="notice")notices.retry()}
 LazyColumn(Modifier.fillMaxSize().testTag("native-crew-home"),contentPadding=PaddingValues(18.dp,14.dp,18.dp,24.dp),verticalArrangement=Arrangement.spacedBy(18.dp)){
  if(crew==null&&(home.loading||home.error!=null))item{ReadStatus(home)}
  if(crew!=null){
   item{Row(Modifier.fillMaxWidth().testTag("crew-profile-header"),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(16.dp)){
    AsyncImage(Endpoint.url("/media/crew/$mine?v=${crew.optString("image_version")}"),"크루 이미지",
     Modifier.weight(1f).aspectRatio(1f).clip(RoundedCornerShape(14.dp)).background(Panel),contentScale=ContentScale.Crop)
    Column(Modifier.weight(1f).padding(end=6.dp),verticalArrangement=Arrangement.spacedBy(3.dp)){
     Row(verticalAlignment=Alignment.CenterVertically){
      Text(crew.optString("name"),Modifier.weight(1f),fontSize=20.sp,fontWeight=FontWeight.Bold,maxLines=2,overflow=TextOverflow.Ellipsis)
      if(data?.optJSONObject("membership")?.optString("role") in setOf("owner","manager","admin")){
       TextButton({page="membership"},contentPadding=PaddingValues(4.dp)){Text("관리",fontSize=12.sp)}
      }
     }
     Text("Lv.${crew.optInt("level")} · ${crew.optInt("members")}/${crew.optInt("capacity")}명",fontSize=12.sp,color=Muted)
     crew.optString("interests").takeIf{it.isNotBlank()&&it!="null"}?.let{
      Text(it,fontSize=12.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
     }
     crew.optString("description").takeIf{it.isNotBlank()&&it!="null"}?.let{
      Text(it,fontSize=12.sp,maxLines=2,overflow=TextOverflow.Ellipsis,color=Muted)
     }
     Text(if(crew.optBoolean("recruiting")||crew.optInt("recruiting")==1)"모집 중" else "모집 마감",fontSize=12.sp,color=Aqua)
     Text(if(crew.isNull("next_xp"))"${crew.optLong("xp")} XP" else "${crew.optLong("xp")} / ${crew.optLong("next_xp")} XP",fontSize=11.sp,color=Violet)
     LinearProgressIndicator(progress={crew.optDouble("progress",0.0).toFloat().coerceIn(0f,1f)},
      modifier=Modifier.fillMaxWidth().height(4.dp),color=Violet,trackColor=Raised)
     Text(if(crew.isNull("next_xp"))"최고 레벨" else "다음 레벨까지 ${(crew.optLong("next_xp")-crew.optLong("xp")).coerceAtLeast(0)} XP",fontSize=10.sp,color=Muted)
    }
   }}
   if(data!=null&&CrewWeeklyGameSchedule.isBannerDay(today))item(key="crew-weekly-game"){CrewGameButtons(m,mine,today)}
   item{
    Row(Modifier.fillMaxWidth().testTag("crew-home-tabs")){
     listOf("works" to "작품","members" to "멤버","notice" to "공지","about" to "소개").forEach{(id,label)->
      Column(Modifier.weight(1f)){
       TextButton({tab=id},modifier=Modifier.fillMaxWidth(),contentPadding=PaddingValues(0.dp)){
        Text(label,color=if(id==tab)Violet else Muted)
       }
       HorizontalDivider(color=if(id==tab)Violet else Stroke,thickness=if(id==tab)2.dp else 1.dp)
      }
     }
    }
   }
   if(data==null)item{LoadingRows()}else when(tab){
    "members"->items(data.optJSONArray("members").objects(),key={it.optString("id")}){p->Row(Modifier.fillMaxWidth().heightIn(min=68.dp).clickable{m.openProfile(p.optString("id"))},verticalAlignment=Alignment.CenterVertically){Avatar(p.optString("name"),p,46);Column(Modifier.padding(start=12.dp)){Text(p.optString("name"),fontWeight=FontWeight.SemiBold);Text(CrewRoles[p.optString("role")]?:"크루원",color=Muted,fontSize=12.sp)}}}
    "notice"->{
     if(notices.loading||notices.error!=null)item{ReadStatus(notices)}
     notices.data?.let{result->
      if(result.optBoolean("can_manage"))item{
       TextButton({m.openCurrentWorkspace("crew/$mine?tab=notice","공지 관리")}){Text("공지 관리")}
      }
      val records=result.optJSONArray("items").objects()
      if(records.isEmpty())item{CurrentEmpty("등록된 공지가 없어요","새 공지가 올라오면 여기에 표시돼요.")}
      items(records,key={it.optString("id")}){CrewNoticeCard(it)}
     }
    }
    "about"->item{
     Text(crew.optString("description").ifBlank{"아직 등록된 소개가 없어요."},fontSize=15.sp,lineHeight=23.sp)
     TextButton({m.openCrewMessages(mine)}){Text("크루 채팅")}
     TextButton({m.openCurrentWorkspace("crew/$mine?tab=about",crew.optString("name"))}){Text("크루 토킹룸 · 성장 미션")}
     TextButton({page="membership"}){Text("크루 관리")}
     TextButton({browsing=true}){Text("크루 찾기")}
    }
    else->{
     val works=(data.optJSONArray("tracks").objects()+data.optJSONArray("dubbings").objects())
      .distinctBy{it.optString("kind") to it.optString("id")}
      .filter{work->
       val dub=work.optString("kind")=="dubbing"
       val open=work.optBoolean("recruiting")||work.optInt("recruiting")==1||work.optInt("duet_open")==1
       when(kind){
        "제작곡"->work.optString("kind")=="original"
        "커버"->work.optString("cover_mode")=="solo"
        "듀엣"->work.optString("cover_mode")=="duet"
        "더빙"->dub
        "모집 중"->open
        else->true
       }
      }.let{ list->
       if(popular)list.sortedBy{it.optInt("popular_rank",Int.MAX_VALUE)}
       else list.sortedByDescending{it.optLong("published_at",it.optLong("created"))}
      }
     val tracks=works.filter{it.optString("kind")!="dubbing"}.map(::Song)
     item{
      Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(4.dp)){
       listOf("전체","제작곡","커버","듀엣","더빙","모집 중").forEach{label->
        Box(Modifier.weight(1f).heightIn(min=48.dp).clickable{kind=label},contentAlignment=Alignment.Center){
         Box(Modifier.fillMaxWidth().heightIn(min=34.dp).clip(RoundedCornerShape(6.dp))
          .background(if(kind==label)Violet else Panel),contentAlignment=Alignment.Center){
          Text(label,color=if(kind==label)Ink else SoftText,fontSize=11.sp,maxLines=2)
         }
        }
       }
      }
      Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
       Text("크루 작품 ${works.size}",Modifier.weight(1f),fontWeight=FontWeight.Bold)
       TextButton({popular=!popular}){Text(if(popular)"인기순" else "최신순")}
      }
     }
     items(works.chunked(3),key={it.first().let{r->r.optString("kind")+":"+r.optString("id")}}){row->Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){
      row.forEach{work->Column(Modifier.weight(1f)){
       if(work.optString("kind")=="dubbing"){
        CurrentDubbingCard(work){id->
         if(work.optBoolean("recruiting")||work.optInt("recruiting")==1)
          m.openCurrentWorkspace("dubbing/"+work.optString("root_id",id),"더빙")
         else m.openFinishedDubbing(id)
        }
       }else{
       val song=Song(work)
       Box(Modifier.fillMaxWidth().aspectRatio(1f)){Artwork(song,Modifier.fillMaxSize().clickable{m.openSong(song)},14.dp);BrandPlayButton("${song.title} 재생",{m.play(song,tracks)},Modifier.align(Alignment.BottomEnd),diameter=32.dp)}
       Text(song.title,fontSize=13.sp,lineHeight=18.sp,fontWeight=FontWeight.SemiBold,maxLines=1,overflow=TextOverflow.Ellipsis,modifier=Modifier.padding(top=7.dp));Text(song.credit,fontSize=11.sp,color=Muted,maxLines=1,overflow=TextOverflow.Ellipsis)
       }
      }};repeat(3-row.size){Spacer(Modifier.weight(1f))}
     }}
     if(works.isEmpty())item{CurrentEmpty("표시할 크루 작품이 없어요","다른 작품 유형을 선택해 보세요.")}
    }
   }
  }
 }

 if(data!=null)when(page){
  "membership"->CrewMembershipPage(m,mine,home,{page=null}){
   page=null
   tab="works"
   home.data=null
   home.retry()
  }
 }
}

@Composable private fun CrewNoticeCard(notice:JSONObject){
     Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Panel).padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
      if(notice.optBoolean("is_pinned")||notice.optInt("is_pinned")==1)Text("고정 공지",color=Pink,fontSize=12.sp)
      Text(notice.optString("title"),fontSize=18.sp,fontWeight=FontWeight.Bold)
      val created=notice.optLong("created")
      Text(listOfNotNull(notice.optString("author_name").takeIf{it.isNotBlank()},if(created>0)activityDate(created) else null).joinToString(" · "),fontSize=12.sp,color=Muted,maxLines=1,overflow=TextOverflow.Ellipsis)
      val body=notice.optString("body")
      if(body.isNotBlank())Text(body,fontSize=15.sp,lineHeight=22.sp)
      notice.optJSONArray("images").objects().forEach{photo->
       profileMediaUrl(photo.optString("url"))?.let{url->
        AsyncImage(url,"공지 첨부 이미지",Modifier.fillMaxWidth(),contentScale=ContentScale.FillWidth)
       }
      }
     }
}

@Composable private fun CrewMembershipPage(m:MusicModel,crewId:String,read:CurrentRead,onBack:()->Unit,onLeft:()->Unit){
 var confirming by rememberSaveable(crewId){mutableStateOf(false)}
 val detail=read.data?.optJSONObject("detail")
 val crew=detail?.optJSONObject("crew")
 val member=detail?.optJSONObject("membership")
 val role=member?.optString("role")
 val account=m.user?.optString("id")
 AppPage("크루 관리",onBack){
  Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(18.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
   if(read.loading||read.error!=null)ReadStatus(read)
   if(member!=null){
    Text(crew?.optString("name").orEmpty(),fontSize=22.sp,fontWeight=FontWeight.Bold)
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Panel).padding(16.dp),verticalArrangement=Arrangement.spacedBy(14.dp)){
     val joined=member.optLong("joined")
     for((label,value) in listOf("내 역할" to (CrewRoles[role]?:"확인할 수 없음"),"가입일" to if(joined>0)activityDate(joined).substringBefore(' ') else "확인할 수 없음")){
      Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){Text(label,color=Muted);Text(value)}
     }
    }
    if(role=="owner")Text("크루장을 위임한 후 탈퇴할 수 있어요.",color=Muted)
    OutlinedButton({confirming=true},enabled=role!=null&&role!="owner"&&!m.busy,modifier=Modifier.testTag("crew-membership-leave")){Text("크루 탈퇴")}
   }else if(!read.loading&&read.error==null){Text("가입 정보를 확인할 수 없어요.");TextButton({read.retry()}){Text("다시 시도")}}
  }
  if(confirming)AlertDialog(
   onDismissRequest={confirming=false},title={Text("크루를 탈퇴할까요?")},text={Text("${crew?.optString("name").orEmpty()}에서 탈퇴합니다.")},
   dismissButton={TextButton({confirming=false}){Text("취소")}},
   confirmButton={TextButton({
    confirming=false
    m.action{
     m.api.call("/api/crews/$crewId/leave","POST")
     if(m.user?.optString("id")==account){
      m.invalidateCrewPreviews()
      if(m.lastKnownCrewId==crewId)m.lastKnownCrewId=null
      if(m.inboxCrew?.optString("id")==crewId)m.inboxCrew=null
      onLeft()
      m.notice="크루에서 탈퇴했어요."
     }
    }
   },enabled=!m.busy){Text("탈퇴")}}
  )
 }
}

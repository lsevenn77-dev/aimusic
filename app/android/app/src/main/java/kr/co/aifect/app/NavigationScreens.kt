@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package kr.co.aifect.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import org.json.JSONObject

@Composable internal fun NavigationSheet(m:MusicModel,close:()->Unit){
 AppPage(title="전체 메뉴",onDismissRequest=close,containerColor=Ink){
  Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp).testTag("all-navigation")){
   Text("AIFECT",fontSize=24.sp,color=Pink);Spacer(Modifier.height(16.dp))
   @Composable fun entry(label:String,icon:ImageVector,page:Boolean=false,action:()->Unit){
    TextButton(onClick={if(!page)close();action()},modifier=Modifier.fillMaxWidth().testTag("menu-$label"),colors=ButtonDefaults.textButtonColors(contentColor=SoftText),contentPadding=PaddingValues(12.dp)){
     Icon(icon,null,Modifier.size(22.dp),tint=Violet);Text(label,Modifier.weight(1f).padding(start=16.dp));Icon(Icons.Outlined.ChevronRight,null,tint=Muted)
    }
   }
   entry("홈",Icons.Outlined.Home){m.selectTab(0);m.listenPage="추천"}
   entry("플레이",Icons.Outlined.PlayArrow){m.selectTab(2)}
   entry("커뮤니티",Icons.Outlined.PeopleOutline){m.selectTab(3)}
   entry("라운지",Icons.Outlined.Forum){m.openCurrentWorkspace("lounge","라운지")}
   entry("선물함",Icons.Outlined.CardGiftcard,page=true){m.openGifts()}
   entry("메시지",Icons.Outlined.ChatBubbleOutline){m.openMessages()}
   entry("알림 기록",Icons.Outlined.NotificationsNone,page=true){if(m.authenticated())m.showNotifications=true}
   entry("마이",Icons.Outlined.PersonOutline){m.selectTab(6)}
   entry("내 보관함",Icons.Outlined.LibraryMusic){m.library("보관함")}
   entry("스튜디오",Icons.Outlined.Tune){m.openStudio()}
   HorizontalDivider(Modifier.padding(vertical=12.dp),color=Stroke)
   entry("인기 차트",Icons.Outlined.BarChart){m.selectTab(0);m.listenPage="차트"}
   entry("기분 · 장르별 발견",Icons.Outlined.Explore){m.selectTab(1)}
   entry("공개 플레이리스트",Icons.Outlined.QueueMusic){m.directoryKind="playlists";m.selectTab(8)}
   entry("AI 아티스트",Icons.Outlined.PeopleOutline){m.directoryKind="artists";m.selectTab(8)}
   entry("팔로우",Icons.Outlined.PersonAddAlt){m.library("팔로잉")}
   entry("인벤토리",Icons.Outlined.Inventory2,page=true){if(m.authenticated())m.showInventory=true}
   entry("오늘의 실버",Icons.Outlined.Stars,page=true){if(m.authenticated())m.showRewards=true}
   entry("다이아 · 내 정산",Icons.Outlined.AccountBalanceWallet,page=true){if(m.authenticated())m.showDiamonds=true}
   entry("1:1 문의",Icons.Outlined.HelpOutline){if(m.authenticated())m.openCurrentWorkspace("support/new","1:1 문의")}
   entry("내 문의 내역",Icons.Outlined.MailOutline){if(m.authenticated())m.openCurrentWorkspace("support/inquiries","내 문의 내역")}
  }
 }
}

@Composable internal fun MusicDirectoryScreen(m:MusicModel){
 androidx.activity.compose.BackHandler { m.selectTab(0) }
 if(m.directoryKind=="producers"){
  var query by rememberSaveable { mutableStateOf("") }
  var sort by rememberSaveable { mutableStateOf("popular") }
  val read=currentRead(m,"/api/discovery/profiles?kind=producer&sort=$sort")
  val people=read.data?.optJSONArray("profiles").objects().filter {
   it.optString("name").contains(query.trim(),ignoreCase=true)
  }
  LazyColumn(Modifier.fillMaxSize().testTag("creator-directory"),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
   item{
    Heading("창작자")
    CurrentSearch(query,{query=it},"창작자 닉네임 검색","creator-directory-search")
    Chips(listOf("인기순","최신순"),if(sort=="popular")"인기순" else "최신순"){
     sort=if(it=="최신순")"latest" else "popular"
    }
    ReadStatus(read)
   }
   items(people,key={it.optString("id")}){p->
    Surface(onClick={m.openProfile(p.optString("id"))},color=Panel,shape=RoundedCornerShape(12.dp)){
     Row(Modifier.fillMaxWidth().heightIn(min=58.dp).padding(horizontal=10.dp),verticalAlignment=Alignment.CenterVertically){
      Avatar(p.optString("name"),p,38)
      Text(p.optString("name"),Modifier.weight(1f).padding(horizontal=10.dp))
      Icon(Icons.Outlined.ChevronRight,null,tint=Muted)
     }
    }
   }
   if(!read.loading&&read.error==null&&people.isEmpty())item{CurrentEmpty("창작자가 없어요")}
  }
  return
 }
 val artists=m.directoryKind=="artists"
 var entries by remember(artists){mutableStateOf<List<JSONObject>>(emptyList())}
 var error by remember(artists){mutableStateOf<String?>(null)}
 var busy by remember(artists){mutableStateOf(true)}
 var retry by remember{mutableIntStateOf(0)}
 LaunchedEffect(artists,retry){busy=true;try{
  val data=m.api.call(if(artists)"/api/catalog?section=artists" else "/api/playlists",fresh=true)
  entries=data.optJSONArray(if(artists)"artists" else "playlists").objects();error=null
  if(artists){m.aiArtists=entries;m.artistFollowerCounts.clear()}
 }catch(e:Exception){if(e is CancellationException)throw e;error=e.message}finally{busy=false}}
 if(artists){
  AIArtistDirectoryGrid(entries,m,busy,error){retry++}
 }else{
  LazyColumn(Modifier.fillMaxSize().testTag("music-directory"),contentPadding=PaddingValues(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
   item{Heading("공개 플레이리스트");if(busy)LinearProgressIndicator(Modifier.fillMaxWidth());error?.let{Text(it);TextButton(onClick={retry++}){Text("다시 불러오기")}}}
   items(entries,key={it.getString("id")}){p->PlaylistRow(p,m)}
   if(!busy&&error==null&&entries.isEmpty())item{Text("아직 공개된 항목이 없어요.",color=Muted)}
  }
 }
}

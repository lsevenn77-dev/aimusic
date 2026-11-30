@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package kr.co.aifect.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

@Composable internal fun GiftEntry(m:MusicModel,song:Song){
 if(song.raw.optString("user_id")==m.user?.optString("id"))return
 OutlinedButton(onClick={m.openGifts(song)},modifier=Modifier.fillMaxWidth().padding(vertical=8.dp)){
  Icon(Icons.Rounded.CardGiftcard,null,tint=Pink);Text("실버 · 골드 선물로 응원하기",Modifier.padding(start=8.dp))
 }
}

@Composable internal fun GiftSheet(m:MusicModel){
 val target=m.giftTarget
 val person=m.giftPerson
 val dubbingId=m.giftDubbingId
 val targetKey=dubbingId?:person?.optString("id")?:target?.id
 val giftPath=if(person!=null)"/api/producers/${person.optString("id")}/gifts" else target?.let{"/api/tracks/${it.id}/gifts"}
 val rankingPath=dubbingId?.let{"/api/dubbing/projects/$it/gifts"}?:giftPath
 val recipient=person?.optString("display_name",person.optString("name"))?:target?.producer.orEmpty()
 val scope=rememberCoroutineScope()
 var wallet by remember(targetKey){mutableStateOf<JSONObject?>(null)}
 var ranking by remember(targetKey){mutableStateOf<JSONObject?>(null)}
 var selected by remember(targetKey){mutableStateOf("silver-letter")}
 var quantity by remember(targetKey){mutableIntStateOf(1)}
 var history by remember(targetKey){mutableStateOf(false)}
 var requestId by remember(targetKey){mutableStateOf(UUID.randomUUID().toString())}
 var working by remember{mutableStateOf(false)}
 var loading by remember{mutableStateOf(true)}
 var error by remember{mutableStateOf<String?>(null)}
 var success by remember{mutableStateOf<String?>(null)}
 var confirm by remember{mutableStateOf(false)}
 var giftInfo by remember{mutableStateOf(false)}
 suspend fun refresh(){
  wallet=m.api.call("/api/gold",fresh=true)
  if(rankingPath!=null)ranking=m.api.call(rankingPath,fresh=true)
 }
 LaunchedEffect(targetKey,m.user?.optString("id")){
  if(m.user==null){m.showGifts=false;return@LaunchedEffect}
  try{refresh()}catch(e:Exception){error=e.message}finally{loading=false}
 }
 val free=wallet?.optJSONObject("free")
 val silverCatalog=wallet?.optJSONArray("silver_gifts").objects()
 val goldCatalog=wallet?.optJSONArray("gifts").objects()
 val catalog=silverCatalog+goldCatalog
 val choice=catalog.find{it.optString("id")==selected}
 val isFree=choice?.optBoolean("free")==true
 val balance=if(isFree)free?.optInt("balance")?:0 else wallet?.optInt("balance")?:0
 val selection=GiftSelection(selected,isFree,choice?.optInt(if(isFree)"silver" else "gold")?:0,quantity)
 val cost=selection.total
 val suffix=if(isFree)"S" else "G"
 val giftColumns=if(LocalConfiguration.current.screenWidthDp<400||LocalDensity.current.fontScale>1.2f)3 else 4
 AppPage(title="선물",onDismissRequest={if(!working)m.showGifts=false},containerColor=Panel){
  LazyColumn(Modifier.fillMaxWidth().fillMaxHeight(.96f).testTag("gift-list"),contentPadding=PaddingValues(22.dp,0.dp,22.dp,28.dp),verticalArrangement=Arrangement.spacedBy(14.dp)){
   item{Text(if(person!=null)"${recipient}님에게 선물" else if(target==null)"내 선물함" else "음악에 응원 보내기",fontSize=20.sp,lineHeight=28.sp,fontWeight=FontWeight.SemiBold,maxLines=2,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis,style=LocalTextStyle.current.copy(lineBreak=androidx.compose.ui.text.style.LineBreak.Heading));target?.let{Text("${it.producer} · ${it.title}",color=Muted,modifier=Modifier.padding(top=8.dp))}}
   if(loading)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
   error?.let{message->item{Text(message,color=Pink);if(wallet==null)TextButton(onClick={scope.launch{loading=true;error=null;try{refresh()}catch(e:Exception){error=e.message}finally{loading=false}}}){Text("다시 불러오기")}}}
   success?.let{item{Text(it,color=Aqua,fontSize=17.sp)}}
   item{RecipientOwnedGifts(m,person?.optString("id")?:target?.producerId,recipient,target!=null,working,{working=it},dubbingId){
    scope.launch{try{if(rankingPath!=null)ranking=m.api.call(rankingPath,fresh=true)}catch(e:Exception){if(e is kotlinx.coroutines.CancellationException)throw e}}
   }}
   if(wallet!=null){
    item{Text("구매해서 보내기",fontSize=19.sp,fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp).testTag("recipient-purchase-gifts"))}
    item{Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp)){
     Surface(onClick={m.showGifts=false;m.showRewards=true},enabled=!working,color=Raised,shape=RoundedCornerShape(12.dp),modifier=Modifier.weight(1f)){Column(Modifier.height(86.dp).padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){Text("실버 ${free?.optInt("balance")?:0} S",color=Violet,fontSize=14.sp,lineHeight=20.sp,fontWeight=FontWeight.Bold);Text("실버 받기 ›",color=Muted,fontSize=12.sp,lineHeight=18.sp)}}
     Surface(onClick={m.showGifts=false;m.billingInitialTab="gold";m.showBilling=true},enabled=!working,color=Raised,shape=RoundedCornerShape(12.dp),modifier=Modifier.weight(1f)){Column(Modifier.height(86.dp).padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){Text("골드 ${wallet?.optInt("balance")} G",color=Pink,fontSize=14.sp,lineHeight=20.sp,fontWeight=FontWeight.Bold);Text("골드 충전 ›",color=Muted,fontSize=12.sp,lineHeight=18.sp)}}
    }}
    for((section,sectionCatalog) in listOf("실버 선물" to silverCatalog,"골드 선물" to goldCatalog)){
    item{Row(verticalAlignment=Alignment.CenterVertically){Text(section,fontSize=21.sp,fontWeight=FontWeight.Bold,color=if(section=="실버 선물")Violet else Pink,modifier=Modifier.weight(1f));TextButton(onClick={giftInfo=true}){Text("선물 안내",fontSize=12.sp)}}}
    items(sectionCatalog.chunked(giftColumns)){row->Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(7.dp)){
     row.forEach{gift->val gid=gift.optString("id");Surface(onClick={if(!working){selected=gid;requestId=UUID.randomUUID().toString();success=null;error=null}},modifier=Modifier.weight(1f),shape=RoundedCornerShape(12.dp),color=if(selected==gid)Stroke else Ink,border=BorderStroke(1.dp,if(selected==gid)Pink else Stroke)){
      Column(Modifier.background(Brush.verticalGradient(listOf(Raised.copy(alpha=.45f),Panel))).padding(vertical=10.dp),horizontalAlignment=Alignment.CenterHorizontally){GiftItemImage(gift.optString("image"),Modifier.size(76.dp));Text(gift.optString("name"),fontSize=14.sp);Text(if(gift.optBoolean("free"))"${gift.optInt("silver")} S" else "${gift.optInt("gold")} G",color=if(gift.optBoolean("free"))Violet else Pink,fontSize=13.sp)}
     }};repeat(giftColumns-row.size){Spacer(Modifier.weight(1f))}
    }}
    }
    item{
     Text("선물 수량",fontSize=16.sp)
     Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
      OutlinedButton(onClick={quantity--;requestId=UUID.randomUUID().toString()},enabled=!working&&quantity>1){Text("−")}
      Text("${quantity}개",Modifier.testTag("gift-quantity"))
      OutlinedButton(onClick={quantity++;requestId=UUID.randomUUID().toString()},enabled=!working&&quantity<100){Text("+")}
     }
     FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp)){listOf(1,5,10,50,100).forEach{n->FilterChip(selected=quantity==n,onClick={quantity=n;requestId=UUID.randomUUID().toString()},enabled=!working,label={Text("$n")})}}
     if(!selection.valid)Text("한 번에 1~100개, 골드는 최대 100,000 G까지 보낼 수 있어요.",color=Pink)
     if(giftPath!=null){
      Text(if(balance>=cost)"보낸 뒤 ${balance-cost} $suffix" else if(isFree)"오늘의 보상을 받아 실버를 모아주세요." else "보유 골드가 부족해요.",color=Muted,fontSize=14.sp)
      BrandButton(onClick={confirm=true},enabled=!working&&choice!=null&&selection.affordable(balance),modifier=Modifier.fillMaxWidth().padding(top=10.dp)){Text(if(working)"보내는 중…" else "${choice?.optString("name")?:"선물"} ${quantity}개 · $cost $suffix 보내기")}
     }else Text("곡의 재생 화면이나 상세 화면에서 선물할 수 있어요.",color=Aqua)
     BrandButton(onClick={m.showGifts=false;m.showBilling=true},modifier=Modifier.fillMaxWidth()){Text("Google Play로 골드 충전")}
     Text("받은 실버는 누적되며 매일 0시(한국 시간)에 보상 조건이 갱신돼요.",fontSize=13.sp,color=Muted,modifier=Modifier.padding(top=10.dp))
    }
   }
   item{TextButton(onClick={history=true}){Text("보낸 선물 내역")};TextButton(onClick={m.showGifts=false;m.showDiamonds=true}){Text("◇ 다이아 · 골드 전환 · 현금 정산")}}
   ranking?.let{data->
    item{HorizontalDivider(color=Stroke);Text(if(person!=null)"받은 선물 랭킹" else "이 곡의 응원 순위",fontSize=19.sp,modifier=Modifier.padding(top=14.dp))}
    val rows=data.optJSONArray(if(dubbingId!=null)"support_ranking" else "ranking").objects()
    items(rows){r->Row(Modifier.fillMaxWidth()){Text(r.optString("name"),Modifier.weight(1f));Text("${r.optInt("score")}점 · ${r.optInt("stars")} S / ${r.optInt("gold")} G",color=Aqua,fontSize=13.sp)}}
    if(rows.isEmpty())item{Text("첫 응원을 보내보세요.",color=Muted)}
   }
  }
 }
 if(giftInfo)AppFormPage(onDismissRequest={giftInfo=false},title={Text("실버 · 골드 선물")},text={Column(verticalArrangement=Arrangement.spacedBy(12.dp)){
  Text("실버는 무료 응원 선물이에요. 현금 가치·골드 전환·수익 정산이 없어요.")
  Text("골드는 세금과 결제 수수료를 제외한 금액에서 일반 창작자 60% · 파트너 70%를 다이아로 적립해요.")
  Text("커버곡 선물은 가창자 70% · AIFECT 30%예요. 원곡자는 커버의 재생 수익만 받아요.")
  Text("1 S와 1 G는 각각 응원 순위 1점이에요.")
 }},confirmButton={TextButton(onClick={giftInfo=false}){Text("확인")}})
 if(history)GiftHistorySheet(wallet,m,{history=false})
 if(confirm&&choice!=null&&giftPath!=null)AlertDialog(onDismissRequest={if(!working)confirm=false},title={GiftConfirmationTitle(choice,"${choice.optString("name")} 선물하기")},text={Text("${recipient}님에게 ${choice.optString("name")} ${quantity}개 · 총 $cost $suffix 선물을 보낼까요?")},dismissButton={TextButton(onClick={confirm=false},enabled=!working){Text("취소")}},confirmButton={TextButton(enabled=!working,onClick={scope.launch{
  working=true;error=null
  try{
   val body=payload("gift_type" to selected,"quantity" to quantity,"request_id" to requestId,(if(isFree)"silver" else "gold") to cost)
   dubbingId?.let{body.put("dubbing_id",it)}
   val result=m.api.call(giftPath,"POST",body);success="${choice.optString("name")} ${quantity}개를 보냈어요";confirm=false
   wallet=JSONObject(wallet.toString()).apply{if(isFree)put("free",JSONObject(free.toString()).put("balance",result.optInt("free_balance")))else put("balance",result.optInt("balance"))}
   requestId=UUID.randomUUID().toString();try{if(rankingPath!=null)ranking=m.api.call(rankingPath,fresh=true)}catch(e:Exception){if(e is kotlinx.coroutines.CancellationException)throw e}
  }catch(e:Exception){error=e.message;confirm=false}finally{working=false}
 }}){Text(if(working)"보내는 중…" else "$cost $suffix 보내기")}})
}

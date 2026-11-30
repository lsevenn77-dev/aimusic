@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package kr.co.aifect.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.android.billingclient.api.BillingClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import org.json.JSONObject

@Composable fun PlayBillingSheet(m:MusicModel){
 val billing=m.playBilling
 val links=LocalUriHandler.current
 val goldOnly=remember{m.billingInitialTab=="gold"}
 val owner=m.user?.optString("id")
 var account by remember(owner){mutableStateOf<JSONObject?>(null)}
 var readError by remember(owner){mutableStateOf(false)}
 var refresh by remember{mutableIntStateOf(0)}
 DisposableEffect(Unit){onDispose{m.billingInitialTab="premium"}}
 LaunchedEffect(m.user?.optString("id")){billing?.load()}
 LaunchedEffect(owner,goldOnly,refresh){
  if(owner==null||goldOnly)return@LaunchedEffect
  account=null;readError=false
  while(true){
   val data=try{m.api.call("/api/account/summary",fresh=true)}catch(e:CancellationException){throw e}catch(_:Exception){readError=true;break}
   if(data.optJSONObject("account")?.optString("id")!=owner){readError=true;break}
   account=data
   val now=System.currentTimeMillis()
   val next=data.optJSONArray("passes").objects().map{it.optLong("until")*1000L}.filter{it>now}.minOrNull()?:break
   delay(next-now);account=null
  }
 }
 AppPage(title=if(goldOnly)"골드 충전" else "이용권·골드",onDismissRequest={m.showBilling=false},containerColor=Panel){
  Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(22.dp)){
   Text(if(goldOnly)"골드 충전" else "Premium · 골드",fontSize=25.sp,fontWeight=FontWeight.Bold)
   Text("구매 가능 여부와 최종 가격은 Google Play 구매 화면에서 확인해 주세요.",color=Muted,modifier=Modifier.padding(top=8.dp))
   if(!goldOnly){
   Text("Premium",fontSize=20.sp,fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=24.dp))
   account?.let{data->
    Text("내 이용권 · "+if(data.optString("plan")=="premium")"Premium" else "무료",color=Aqua)
    if(data.optJSONArray("passes").objects().any{it.optString("source")=="event"})Text("연말 무료 이벤트로 12월 31일까지 Premium을 이용합니다. 이 이벤트는 유료 구독으로 자동 전환되지 않습니다.",fontSize=13.sp)
   }
   if(readError)TextButton(onClick={refresh++}){Text("내 이용권 다시 확인")}
   if(owner==null)TextButton(onClick={m.authenticated()}){Text("로그인하고 내 이용권 확인")}
   Text("무료 회원은 제작곡을 월 3곡, Premium 회원은 월 10곡 등록할 수 있습니다. 등록된 전체 가사, 무제한 플레이리스트와 커버 업로드는 공통 혜택입니다.",color=Muted,modifier=Modifier.padding(vertical=8.dp))
   Text("Premium은 광고 없이 지원 곡을 최대 AAC 256kbps로 감상할 수 있습니다. 웹 녹음 편집에서 음색 보정·구간 재녹음·구간 크롭을 제공합니다. 프로필에서는 골드 닉네임·Premium 배지·문라이트 골드 테두리를 이용할 수 있습니다.",color=Muted,modifier=Modifier.padding(bottom=12.dp))
   billing?.products?.filter{it.productType==BillingClient.ProductType.SUBS}?.forEach{product->
    if(account?.optBoolean("can_start_subscription")==true)BrandButton(onClick={billing.buy(product)},enabled=!billing.busy,modifier=Modifier.fillMaxWidth()){Text("${billing.price(product)} / 월 · Premium 구독")}
    Text("유료 구독을 시작하면 매월 자동 갱신됩니다. Google Play에서 해지할 수 있으며, 최종 가격과 갱신 조건은 구매 화면에서 확인할 수 있습니다.",color=Muted,fontSize=12.sp,modifier=Modifier.padding(top=8.dp))
   }
   }
   Text("골드 충전",fontSize=20.sp,fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=24.dp))
   Text("좋아하는 음악에 선물을 보낼 때 사용해요. 실버는 무료 보상으로 따로 모을 수 있어요.",color=Muted,modifier=Modifier.padding(vertical=12.dp))
   billing?.products?.filter{it.productType==BillingClient.ProductType.INAPP}?.sortedBy{it.productId.substringAfterLast('_').toIntOrNull()?:0}?.forEach{product->
    OutlinedButton(onClick={billing.buy(product)},enabled=!billing.busy,modifier=Modifier.fillMaxWidth()){Text("${product.productId.substringAfterLast('_')} G");Spacer(Modifier.weight(1f));Text(billing.price(product))}
   }
   billing?.message?.let{Text(it,color=Aqua,modifier=Modifier.padding(vertical=16.dp))}
   if(billing?.busy==true)LinearProgressIndicator(Modifier.fillMaxWidth())
   TextButton(onClick={billing?.load()},enabled=billing?.busy!=true){Text("상품 다시 불러오기")}
   TextButton(onClick={links.openUri("https://play.google.com/store/account/orderhistory")}){Text("Google Play 주문 내역")}
   TextButton(onClick={links.openUri("https://support.google.com/googleplay/answer/2479637?hl=ko")}){Text("Google Play 환불 안내")}
   if(owner==null)TextButton(onClick={links.openUri(Endpoint.url("/contact"))}){Text("AIFECT 결제·환불 문의")}
   Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
    OutlinedButton(onClick={billing?.restore()},enabled=billing?.busy!=true,modifier=Modifier.weight(1f)){Text("구매 복원")}
    TextButton(onClick={billing?.manage()},modifier=Modifier.weight(1f)){Text("구독 관리")}
   }
   Spacer(Modifier.height(20.dp))
  }
 }
}

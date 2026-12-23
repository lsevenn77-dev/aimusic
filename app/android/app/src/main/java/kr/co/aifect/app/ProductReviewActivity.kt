package kr.co.aifect.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

// Isolated from NativeSession and the commerce, microphone and message clients.
internal object FrameReview {
 private val client=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
  .callTimeout(15,TimeUnit.SECONDS).build()
 private val views=setOf("shop","inventory","my","profile","messages","talk","talk-muted")
 fun supports(data:JSONObject,now:Long):Boolean{
  if(data.optString("platform")!="android"||data.optLong("expires_at")<=now)return false
  val surface=data.optString("surface")
  if(surface.startsWith("karaoke"))return data.optString("room").isNotBlank()
  return surface in views&&data.optString("type")=="frame"&&
   data.optJSONObject("item")?.optJSONObject("product")?.optString("kind")=="PROFILE_FRAME"
 }
 suspend fun fetch(route:String):JSONObject=withContext(Dispatchers.IO){
  require(MobileExperienceRoute.isProductReview(route))
  val path=MobileExperienceRoute.path(route).removeSuffix("/room")+"/data"
  client.newCall(Request.Builder().url(Endpoint.url(path)).get().build()).execute().use{res->
   require(res.code==200)
   val src=requireNotNull(res.body).source()
   require(!src.request(512L*1024+1))
   JSONObject(src.readUtf8()).also{require(supports(it,System.currentTimeMillis()/1000))}
  }
 }
}

class ProductReviewActivity:ComponentActivity(){
 override fun onCreate(savedInstanceState:Bundle?){
  super.onCreate(savedInstanceState)
  val route=intent.getStringExtra("route").orEmpty()
  if(!MobileExperienceRoute.isProductReview(route)){finish();return}
  setContent{
   var snapshot by remember{mutableStateOf<JSONObject?>(null)}
   var failed by remember{mutableStateOf(false)}
   LaunchedEffect(route){
    try{
     val data=FrameReview.fetch(route)
     if(data.optString("surface").startsWith("karaoke")){
      openMobileExperience(this@ProductReviewActivity,route);finish()
     }else{
      snapshot=data
      delay((data.optLong("expires_at")*1000-System.currentTimeMillis()).coerceIn(0L,600000L))
      snapshot=null;failed=true
     }
    }catch(e:CancellationException){throw e}catch(_:Exception){failed=true}
   }
   MaterialTheme(colorScheme=Scheme){
    Surface(Modifier.fillMaxSize(),color=Ink){
     Column(Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp),
      verticalArrangement=Arrangement.spacedBy(16.dp)){
      Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
       Text("상품 적용 검수",Modifier.weight(1f),fontSize=20.sp,fontWeight=FontWeight.Bold)
       TextButton(onClick={finish()}){Text("닫기")}
      }
      if(failed)Text("검수 링크가 만료되었거나 열 수 없습니다. 어드민에서 Android 링크를 다시 만들어 주세요.")
      else snapshot?.let{FrameReviewPanel(it)}?:LinearProgressIndicator()
     }
    }
   }
  }
 }
}

@Composable internal fun FrameReviewPanel(data:JSONObject){
 val screen=data.optString("surface")
 val profile=data.optJSONObject("profile")?:return
 val item=data.optJSONObject("item")?:return
 val product=item.optJSONObject("product")?:return
 val name=profile.optString("name")
 Column(Modifier.fillMaxWidth().testTag("review-"+screen),verticalArrangement=Arrangement.spacedBy(14.dp)){
  when(screen){
   "shop","inventory"->{
    val shop=screen=="shop"
    Text(if(shop)"테두리" else "인벤토리",fontWeight=FontWeight.Bold)
    val period=item.optString("period_code")
    val label=data.optJSONObject("catalog")?.optJSONObject("periods")?.optString(period).orEmpty()
    Surface(color=Panel,shape=RoundedCornerShape(14.dp),modifier=Modifier.fillMaxWidth(if(shop).48f else 1f)){
     Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
      AsyncImage(decorationImage(product),product.optString("name"),if(shop)Modifier.fillMaxWidth().aspectRatio(1f)else Modifier.size(64.dp),contentScale=ContentScale.Fit)
      Text(product.optString("name"),fontSize=14.sp,fontWeight=FontWeight.SemiBold)
      Text(if(shop)itemNumber(product.optJSONObject("periodPrices")?.optLong(period)?:0)+" G · "+label else label,fontSize=12.sp,color=Muted)
     }
    }
   }
   "talk","talk-muted"->{
    val room=data.optJSONObject("native_room")?:return
    Text(room.optJSONObject("room")?.optString("title").orEmpty(),fontWeight=FontWeight.Bold)
    room.optJSONArray("members").objects().filter{!it.isNull("seat")}.chunked(4).forEach{group->
     Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceAround){
      group.forEach{member->Column(horizontalAlignment=Alignment.CenterHorizontally){
       NativeMemberAvatar(member,56)
       Text(member.optString("name"),fontSize=13.sp)
       if(member.optBoolean("muted"))Text("음소거",fontSize=11.sp,color=Muted)
      }}
     }
    }
    HorizontalDivider()
    room.optJSONArray("chat").objects().forEach{line->
     Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
      NativeMemberAvatar(profile,36);Text(line.optString("body"))
     }
    }
   }
   "messages"->{
    Text("메시지",fontWeight=FontWeight.Bold)
    data.optJSONArray("chat").objects().forEach{line->
     Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
      if(line.optString("sender_id")==profile.optString("user_id"))Avatar(name,profile,38)else Spacer(Modifier.weight(1f))
      Surface(color=Panel,shape=RoundedCornerShape(14.dp)){Text(line.optString("body"),Modifier.padding(12.dp))}
     }
    }
   }
   "my","profile"->{
    Text(if(screen=="my")"마이" else "회원 프로필",fontWeight=FontWeight.Bold)
    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(14.dp)){
     Avatar(name,profile,if(screen=="my")96 else 84)
     Column{Text(name,fontSize=18.sp,fontWeight=FontWeight.SemiBold);Text(profile.optString("public_id"),color=Muted)}
    }
    Text(profile.optString("bio"))
   }
  }
 }
}

package kr.co.aifect.app

import android.util.Base64
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class AnimatedAvatarTest {
 @get:Rule val ui=createComposeRule()
 @Test fun fullMotionReplacesStillAndTrueEffectComposites(){
  check(BuildConfig.DEBUG && BuildConfig.APPLICATION_ID.endsWith(".test"))
  // Transparent WebP probes. The still has a blue patch at left and the
  // animation has only a moving red patch at right, never any blue pixels.
  val still=Base64.decode("UklGRi4AAABXRUJQVlA4TCEAAAAvP8APEA8QMf/zHwy1ABAwGeRvl0kC643o/wTgTpnh/gQA",Base64.DEFAULT)
  val animated=Base64.decode("UklGRoQAAABXRUJQVlA4WAoAAAACAAAAPwAAPwAAQU5JTQYAAAD/////AABBTk1GKAAAABYAAA0AAA4AAAsAAHgAAANWUDhMDwAAAC8OwAIABxD9j/4HIqL/AQBBTk1GKAAAABMAAA0AAA4AAAsAAHgAAABWUDhMDwAAAC8OwAIABxD9j/4HIqL/AQA=",Base64.DEFAULT)
  val server=ServerSocket(0,10,InetAddress.getByName("127.0.0.1"))
  val workers=Executors.newCachedThreadPool()
  val ready=CountDownLatch(1)
  val original=Endpoint.origin
  try{
   Endpoint.configureTest("http://127.0.0.1:"+server.localPort)
   workers.execute{
    while(!server.isClosed){
     val socket=runCatching{server.accept()}.getOrNull()?:break
     workers.execute{
      socket.use{
       val reader=it.getInputStream().bufferedReader()
       val path=reader.readLine()?.split(" ")?.getOrNull(1)?:return@use
       while(!reader.readLine().isNullOrEmpty()){}
       if(path.endsWith("/base.webp"))ready.await(15,TimeUnit.SECONDS)
       val bytes=if(path.endsWith("fallback.webp"))still else animated
       val status=if(path.contains("failed/base"))"404 Not Found" else "200 OK"
       it.getOutputStream().apply{
        write("HTTP/1.1 $status\r\nContent-Type: image/webp\r\nCache-Control: no-store\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray())
        write(bytes);flush()
       }
      }
     }
    }
   }
   val scenario=mutableStateOf("full")
   ui.setContent{
    val dir="/api/product-assets/probe/"+scenario.value+"/"
    val asset=if(scenario.value=="layered")"effect.webp" else "base.webp"
    val display=JSONObject().put("overlay",dir+"fallback.webp").put("effect",dir+asset).put("scale",1)
    Box(Modifier.size(128.dp).background(Color.Black).testTag("frame")){
     PlayerAvatarDecoration(JSONObject().put("profile_frame_display",display),128)
    }
   }
   fun colors():Pair<Boolean,Boolean>{
    val p=ui.onNodeWithTag("frame").captureToImage().toPixelMap()
    var red=0;var blue=0
    for(y in 0 until p.height step 2)for(x in 0 until p.width step 2){
     val c=p[x,y]
     if(c.red>.8f && c.blue<.2f)red++
     if(c.blue>.8f && c.red<.2f)blue++
    }
    return (red>16) to (blue>16)
   }
   ui.waitUntil(8000){colors()==(false to true)}
   ready.countDown()
   ui.waitUntil(8000){colors().first}
   repeat(5){assertEquals(true to false,colors())}
   ui.runOnIdle{scenario.value="layered"}
   ui.waitUntil(8000){colors()==(true to true)}
   ui.runOnIdle{scenario.value="failed"}
   ui.waitUntil(8000){colors()==(false to true)}
   assertTrue(colors().second)
  }finally{
   ready.countDown();server.close();workers.shutdownNow()
   Endpoint.configureTest(original)
  }
 }
}

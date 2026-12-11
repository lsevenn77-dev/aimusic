@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package kr.co.aifect.app

import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.MediaItem
import androidx.media3.common.Player

@Composable internal fun PlayerQueueSheet(m:MusicModel,dismiss:()->Unit){
 val player=m.controller
 var queue by remember(player){mutableStateOf(emptyList<MediaItem>())}
 val list=rememberLazyListState()
 DisposableEffect(player){
  fun refresh(){queue=player?.let{(0 until it.mediaItemCount).map(it::getMediaItemAt)}.orEmpty()}
  val listener=object:Player.Listener{
   override fun onTimelineChanged(timeline:androidx.media3.common.Timeline,reason:Int){refresh()}
  }
  player?.addListener(listener)
  refresh()
  onDispose{player?.removeListener(listener)}
 }
 AppPage(title="현재 재생목록",onDismissRequest=dismiss,containerColor=Panel){
  LazyColumn(Modifier.fillMaxWidth(),state=list,contentPadding=PaddingValues(16.dp,0.dp,16.dp,28.dp)){
   item{Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){Text("재생목록",fontSize=24.sp,modifier=Modifier.weight(1f));TextButton(onClick={m.closePlayer();dismiss()}){Text("재생 종료")}}}
   itemsIndexed(queue){index,item->Row(Modifier.fillMaxWidth().heightIn(min=54.dp),verticalAlignment=Alignment.CenterVertically){
    val current=m.current?.id==item.mediaId&&m.controller?.currentMediaItemIndex==index
    Row(Modifier.weight(1f).clickable{player?.seekTo(index,0);player?.play()}.padding(vertical=9.dp),verticalAlignment=Alignment.CenterVertically){
     Text("${index+1}",color=if(current)Aqua else Muted,modifier=Modifier.width(28.dp))
     Column(Modifier.weight(1f)){
      Text(item.mediaMetadata.title?.toString().orEmpty(),color=if(current)Aqua else SoftText)
      Text(item.mediaMetadata.artist?.toString().orEmpty(),fontSize=12.sp,color=Muted)
     }
    }
    var actions by remember(item,index){mutableStateOf(false)}
    Box{
     IconButton(onClick={actions=true},modifier=Modifier.pointerInput(item,index){
      var cursor=0f
      var started=false
      detectDragGesturesAfterLongPress(
       onDragStart={
        val row=list.layoutInfo.visibleItemsInfo.firstOrNull{it.index==index+1}
        started=row!=null
        if(row!=null)cursor=row.offset+row.size/2f
       },
       onDragEnd={
        if(started){
         val target=list.layoutInfo.visibleItemsInfo.firstOrNull{it.index>0&&cursor>=it.offset&&cursor<it.offset+it.size}
         if(target!=null&&target.index-1!=index)player?.moveMediaItem(index,target.index-1)
        }
        started=false
       },
       onDragCancel={started=false},
      ){change,amount->if(started){change.consume();cursor+=amount.y}}
     }){Icon(Icons.Rounded.DragHandle,"순서 변경 및 곡 옵션")}
     DropdownMenu(expanded=actions,onDismissRequest={actions=false}){
      DropdownMenuItem(text={Text("위로 이동")},enabled=index>0,onClick={actions=false;player?.moveMediaItem(index,index-1)})
      DropdownMenuItem(text={Text("아래로 이동")},enabled=index<queue.lastIndex,onClick={actions=false;player?.moveMediaItem(index,index+1)})
      DropdownMenuItem(text={Text("재생목록에서 삭제")},onClick={
       actions=false
       if(queue.size==1){m.closePlayer();dismiss()}else player?.removeMediaItem(index)
      })
     }
    }
   }}
  }
 }
}

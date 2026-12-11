package kr.co.aifect.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateMapOf
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject

internal data class EngagementCounts(val likes: Int, val comments: Int)

internal class TrackEngagement(private val api: NativeApi, private val scope: CoroutineScope) {
 private val watchers = linkedMapOf<String, Int>()
 private val counts = mutableStateMapOf<String, EngagementCounts>()
 private var subscribed = emptyList<String>()
 private var connection: Job? = null

 fun value(song: Song) = counts[song.id] ?: EngagementCounts(song.likes, song.comments)

 fun observe(id: String): () -> Unit {
  watchers[id] = (watchers[id] ?: 0) + 1
  sync()
  return {
   val remaining = (watchers[id] ?: 1) - 1
   if (remaining == 0) watchers.remove(id) else watchers[id] = remaining
   sync()
  }
 }

 fun refresh(id: String) {
  if (id in subscribed) connect(subscribed, pollFirst = true)
 }

 private fun sync() {
  val ids = watchers.keys.take(48).sorted()
  if (ids == subscribed) return
  subscribed = ids
  connect(ids)
 }

 private fun apply(data: JSONObject) {
  val removed = data.optJSONArray("removed")
  if (removed != null) for (index in 0 until removed.length()) counts.remove(removed.getString(index))
  for (row in data.optJSONArray("tracks").objects()) {
   val id = row.getString("id")
   if (id in subscribed) counts[id] = EngagementCounts(row.getInt("likes"), row.getInt("comments"))
  }
  while (counts.size > 160) counts.remove(counts.keys.first { it !in subscribed })
 }

 private fun connect(ids: List<String>, pollFirst: Boolean = false) {
  connection?.cancel()
  if (ids.isEmpty()) return
  connection = scope.launch {
   val query = "?ids=" + ids.joinToString(",")
   suspend fun poll() {
    try {
     val result = api.call("/api/track-engagement$query", fresh = true)
     if (isActive) apply(result)
    } catch (error: Exception) {
     if (error is CancellationException) throw error
    }
   }
   if (!pollFirst) delay(100)
   if (pollFirst) poll()
   while (isActive) {
    try {
     api.serverEvents("/api/track-engagement/events$query").collect { data ->
      if (isActive) apply(JSONObject(data))
     }
     delay(250)
    } catch (error: Exception) {
     if (error is CancellationException) throw error
     poll()
     delay(8000)
    }
   }
  }
 }
}

@Composable
internal fun liveTrackEngagement(song: Song, model: MusicModel): EngagementCounts {
 val lifecycle = LocalLifecycleOwner.current.lifecycle
 DisposableEffect(model, lifecycle, song.id) {
  var unregister: (() -> Unit)? = null
  fun update() {
   if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
    if (unregister == null && !song.dubbing) unregister = model.engagement.observe(song.id)
   } else { unregister?.invoke(); unregister = null }
  }
  val observer = LifecycleEventObserver { _, _ -> update() }
  lifecycle.addObserver(observer)
  update()
  onDispose { lifecycle.removeObserver(observer); unregister?.invoke() }
 }
 return model.engagement.value(song)
}

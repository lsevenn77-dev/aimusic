package kr.co.aifect.app

import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import org.json.JSONObject

internal data class HighlightWindow(val startMs: Long, val endMs: Long) {
    val lengthMs get() = endMs - startMs

    companion object {
        fun calculate(durationMs: Long): HighlightWindow? {
            if (durationMs <= 0) return null
            val start = minOf((durationMs * 0.4).toLong(), (durationMs - 30_000).coerceAtLeast(0))
            return HighlightWindow(start, minOf(start + 30_000, durationMs))
        }
    }
}

internal data class HighlightEntry(val data: JSONObject) {
    val id = data.optString("id")
    val dubbing = data.optString("type") == "dubbing" || data.optString("kind") == "dubbing"
    val song = Song(data)
    val credit = if (dubbing) data.optString("ownerName") else song.credit
    val key = "${if (dubbing) "dubbing" else "track"}:$id"

    fun source(signedIn: Boolean): String {
        if (dubbing) return "/api/dubbing/projects/$id/final"
        return "/media/$id/${if (signedIn) "stream" else "preview"}"
    }

    fun window(signedIn: Boolean): HighlightWindow? {
        val duration = song.duration.takeIf(Double::isFinite)?.times(1000)?.toLong() ?: return null
        return HighlightWindow.calculate(if (!signedIn && !dubbing) minOf(duration, 60_000) else duration)
    }

    companion object {
        fun from(data: JSONObject, originals: Boolean): HighlightEntry? {
            val entry = HighlightEntry(data)
            if (!CurrentNavigation.safeID(entry.id) || entry.window(true) == null) return null
            if (originals) return entry.takeIf { data.optString("kind") == "original" }
            if (entry.dubbing) return entry.takeIf {
                data.optString("state") == "complete" && data.optString("visibility") == "public"
            }
            return entry.takeIf {
                entry.song.cover && when (data.optString("cover_mode")) {
                    "solo" -> true
                    "duet" -> entry.song.canBePicked
                    else -> false
                }
            }
        }
    }
}

@OptIn(UnstableApi::class)
internal class HighlightPlayback(private val api: NativeApi) {
    enum class Status { Idle, Loading, Playing, Paused, Ended, Failed }

    private var player: ExoPlayer? = null
    var status by mutableStateOf(Status.Idle)
        private set
    var activeKey by mutableStateOf<String?>(null)
        private set
    var lengthMs by mutableStateOf(0L)
        private set
    val positionMs get() = player?.currentPosition?.coerceIn(0, lengthMs) ?: 0L

    fun start(entry: HighlightEntry, signedIn: Boolean, muted: Boolean) {
        stop()
        val window = entry.window(signedIn) ?: return
        val next = ExoPlayer.Builder(api.appContext)
            .setMediaSourceFactory(DefaultMediaSourceFactory(OkHttpDataSource.Factory(api.client)))
            .build()
        player = next
        activeKey = entry.key
        status = Status.Loading
        lengthMs = window.lengthMs
        next.addListener(object : Player.Listener {
            override fun onEvents(source: Player, events: Player.Events) {
                if (player !== next || status == Status.Failed) return
                status = when {
                    source.playbackState == Player.STATE_ENDED -> Status.Ended
                    source.isPlaying -> Status.Playing
                    !source.playWhenReady || source.playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE -> Status.Paused
                    else -> Status.Loading
                }
                if (status == Status.Ended) next.playWhenReady = false
                // A transient focus loss must not resume a feed on its own.
                if (source.playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE) next.pause()
            }

            override fun onPlayerError(error: PlaybackException) {
                if (player === next) status = Status.Failed
            }
        })
        next.setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
        next.setHandleAudioBecomingNoisy(true)
        next.volume = if (muted) 0f else 1f
        val clipping = MediaItem.ClippingConfiguration.Builder()
            .setStartPositionMs(window.startMs).setEndPositionMs(window.endMs).build()
        next.setMediaItem(MediaItem.Builder().setUri(Endpoint.url(entry.source(signedIn)))
            .setClippingConfiguration(clipping).build())
        next.playWhenReady = true
        next.prepare()
    }

    fun setMuted(muted: Boolean) {
        player?.volume = if (muted) 0f else 1f
    }

    fun stop() {
        val previous = player
        player = null
        activeKey = null
        lengthMs = 0L
        status = Status.Idle
        previous?.release()
    }
}

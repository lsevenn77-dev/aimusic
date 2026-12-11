package kr.co.aifect.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

internal const val DiscoverTitle = "제작곡 발견"

@Composable
internal fun HighlightFeed(
    m: MusicModel,
    path: String,
    originals: Boolean,
    active: Boolean,
    openDubbing: (String, Boolean) -> Unit,
) {
    val account = m.user?.optString("id")
    val prefs = remember(m) { m.api.appContext.getSharedPreferences("highlight_feed", 0) }
    var autoplay by remember(prefs) { mutableStateOf(prefs.getBoolean("autoplay", true)) }
    var muted by remember(prefs) { mutableStateOf(prefs.getBoolean("muted", false)) }
    var entries by remember(path, account) { mutableStateOf(emptyList<HighlightEntry>()) }
    var nextOffset by remember(path, account) { mutableStateOf<Int?>(null) }
    var requestOffset by remember(path, account) { mutableIntStateOf(0) }
    var refresh by remember(path, account) { mutableIntStateOf(0) }
    var loading by remember(path, account) { mutableStateOf(true) }
    var error by remember(path, account) { mutableStateOf<String?>(null) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val pager = key(path, account) { rememberPagerState { entries.size } }
    val scope = rememberCoroutineScope()
    val player = m.highlights
    var manual by remember(path, account) { mutableStateOf<String?>(null) }
    var paused by remember(path, account) { mutableStateOf<String?>(null) }
    var retryPlayback by remember { mutableIntStateOf(0) }
    var exhausted by remember(path, account) { mutableStateOf(false) }
    val recent = remember(path, account) { mutableSetOf<String>() }

    LaunchedEffect(path, account, requestOffset, refresh) {
        if (requestOffset == 0) delay(280) // Debounce works searches before replacing the feed.
        loading = true
        error = null
        try {
            val response = m.api.call(if (originals) path else "$path&offset=$requestOffset", fresh = true)
            val records = response.optJSONArray(if (originals) "tracks" else "works").objects()
                .mapNotNull { HighlightEntry.from(it, originals) }
            entries = if (requestOffset == 0) {
                val unique = records.distinctBy(HighlightEntry::key)
                if (refresh > 0) unique.shuffled().sortedBy { it.key in recent } else unique
            } else (entries + records).distinctBy(HighlightEntry::key)
            nextOffset = response.optInt("nextOffset", -1).takeIf { it > requestOffset && !originals }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            error = e.message ?: "작품을 불러오지 못했어요."
        } finally {
            loading = false
        }
    }

    val entry = entries.getOrNull(pager.settledPage)
    val scrolling = pager.isScrollInProgress
    val audibleEntry = entry?.takeIf { active && !scrolling && (manual == it.key || autoplay && paused != it.key) }
    LaunchedEffect(player, lifecycle, audibleEntry?.key, retryPlayback, account) {
        if (audibleEntry == null) {
            player.stop()
            return@LaunchedEffect
        }
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            try {
                delay(500)
                m.pauseForHighlights()
                player.start(audibleEntry, account != null, muted)
                while (true) {
                    delay(200)
                    if (player.positionMs >= 15_000) recent.add(audibleEntry.key)
                }
            } finally {
                player.stop()
            }
        }
    }
    LaunchedEffect(muted) { player.setMuted(muted) }
    LaunchedEffect(pager.settledPage) {
        manual = null
        paused = null
        exhausted = false
    }
    LaunchedEffect(active, pager.settledPage, entries.size, nextOffset, loading, error) {
        val more = nextOffset
        if (active && pager.settledPage >= entries.size - 2 && more != null && !loading && error == null) {
            requestOffset = more
        }
    }
    LaunchedEffect(active, player.status, entries.size, loading, error, nextOffset, scrolling) {
        if (!active || scrolling || player.status != HighlightPlayback.Status.Ended) return@LaunchedEffect
        val next = pager.settledPage + 1
        if (next < entries.size) pager.animateScrollToPage(next)
        else if (!loading && (nextOffset == null || error != null)) exhausted = true
    }

    fun open(item: HighlightEntry, play: Boolean = false) {
        player.stop()
        if (item.dubbing) {
            if (play) m.controller?.playDubbingEdition(item.data)
            openDubbing(item.id, play)
        } else {
            m.openSong(item.song)
            if (play) m.play(item.song)
        }
    }

    Column(Modifier.fillMaxSize().padding(horizontal = 14.dp).testTag(if (originals) "original-highlight-feed" else "work-highlight-feed")) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(if (originals) "제작곡 미리듣기" else "완성 작품 피드", Modifier.weight(1f),
                fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            TextButton(onClick = {
                autoplay = !autoplay
                manual = null
                paused = null
                prefs.edit().putBoolean("autoplay", autoplay).apply()
            }) { Text(if (autoplay) "자동 재생 켜짐" else "자동 재생 꺼짐", fontSize = 12.sp) }
            IconButton(onClick = {
                muted = !muted
                prefs.edit().putBoolean("muted", muted).apply()
            }) { Icon(if (muted) Icons.Rounded.VolumeOff else Icons.Rounded.VolumeUp, if (muted) "음소거 해제" else "음소거") }
            IconButton(onClick = {
                player.stop()
                paused = null
                manual = null
                exhausted = false
                requestOffset = 0
                nextOffset = null
                scope.launch { if (entries.isNotEmpty()) pager.scrollToPage(0) }
                entries = emptyList()
                refresh++
            }) { Icon(Icons.Rounded.Refresh, "피드 새로고침") }
        }
        if (entries.isEmpty()) {
            when {
                loading -> LoadingRows()
                error != null -> CurrentEmpty("작품을 불러오지 못했어요", error.orEmpty())
                else -> CurrentEmpty("표시할 작품이 없어요", "검색 조건을 바꾸거나 새로고침해 보세요.")
            }
        } else {
            VerticalPager(
                state = pager,
                key = { entries[it].key },
                modifier = Modifier.weight(1f).fillMaxWidth().testTag("highlight-pager"),
            ) { index ->
                val item = entries[index]
                val ownsAudio = player.activeKey == item.key
                val status = if (ownsAudio) player.status else HighlightPlayback.Status.Idle
                var progress by remember(item.key) { mutableLongStateOf(0) }
                LaunchedEffect(ownsAudio, status) {
                    progress = if (ownsAudio) player.positionMs else 0
                    while (status == HighlightPlayback.Status.Playing) {
                        delay(120)
                        progress = player.positionMs
                    }
                }
                BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    val coverSize = minOf(maxWidth, (maxHeight - 143.dp).coerceAtLeast(72.dp))
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Box(Modifier.size(coverSize).clip(RoundedCornerShape(14.dp)).background(Panel)) {
                            val art = Modifier.fillMaxSize().clickable(onClickLabel = "작품 상세 보기") { open(item) }
                            if (item.dubbing) DubbingImage(currentDubbingImage(item.data), art)
                            else Artwork(item.song, art, 14.dp)
                            IconButton(onClick = {
                                if (status == HighlightPlayback.Status.Playing || status == HighlightPlayback.Status.Loading) {
                                    paused = item.key
                                    manual = null
                                    player.stop()
                                } else {
                                    paused = null
                                    manual = item.key
                                    retryPlayback++
                                }
                            }, modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp)
                                .background(Ink.copy(alpha = .85f), RoundedCornerShape(50))
                                .testTag("highlight-toggle")) {
                                val playing = status == HighlightPlayback.Status.Playing || status == HighlightPlayback.Status.Loading
                                Icon(if (playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (playing) "미리듣기 중지" else "미리듣기")
                            }
                        }
                        val length = if (ownsAudio) player.lengthMs else item.window(account != null)?.lengthMs ?: 0L
                        LinearProgressIndicator(progress = { if (length > 0) (progress.toFloat() / length).coerceIn(0f, 1f) else 0f },
                            modifier = Modifier.width(coverSize).padding(top = 5.dp).testTag("highlight-progress"))
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f).clickable { open(item) }.padding(end = 6.dp)) {
                                Text(item.song.title, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(item.credit, fontSize = 12.sp, color = Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            TextButton(onClick = { open(item, true) }) { Text(if (item.dubbing) "전체 작품 듣기" else "전체곡 듣기") }
                        }
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            if (!item.dubbing) {
                                IconButton(onClick = { m.like(item.song) }) {
                                    val liked = m.likes.any { it.id == item.id }
                                    Icon(if (liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                        if (liked) "좋아요 취소" else "좋아요", tint = Pink)
                                }
                                IconButton(onClick = { m.playlistTarget = item.song }) { Icon(Icons.Rounded.PlaylistAdd, "플레이리스트에 담기") }
                            }
                            IconButton(onClick = { open(item) }) { Icon(Icons.Rounded.ChatBubbleOutline, "작품 댓글 및 더보기") }
                            if (index + 1 < entries.size) IconButton(onClick = { scope.launch { pager.animateScrollToPage(index + 1) } }) {
                                Icon(Icons.Rounded.KeyboardArrowDown, "다음 작품")
                            }
                        }
                        if (status == HighlightPlayback.Status.Failed) Text("미리듣기에 실패했어요. 재생 버튼으로 다시 시도해 주세요.", color = Muted, fontSize = 11.sp)
                        else if (exhausted && index == entries.lastIndex) Text("마지막 작품이에요. 새로고침해 보세요.", color = Muted, fontSize = 11.sp)
                    }
                }
            }
            if (error != null) TextButton(onClick = { refresh++ }) { Text("작품 다시 불러오기") }
        }
    }
}

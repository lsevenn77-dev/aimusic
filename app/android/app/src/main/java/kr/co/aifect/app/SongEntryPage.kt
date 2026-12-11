package kr.co.aifect.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun SongEntryPage(m: MusicModel, song: Song, record: (Song, Boolean) -> Unit) {
    val read = currentRead(m, "/api/tracks/${song.id}")
    val track = read.data?.optJSONObject("track")?.let(::Song)
    val ready = track?.let { it.raw.optBoolean("karaoke_ready") || it.raw.optInt("karaoke_ready") == 1 } == true
    var duet by rememberSaveable(song.id) { mutableStateOf(false) }
    var offset by rememberSaveable(song.id,duet) { mutableIntStateOf(0) }
    var records by remember(song.id,duet) { mutableStateOf(emptyList<Song>()) }
    val covers = currentRead(m, "/api/tracks/${song.id}/covers?view=${if(duet)"duet" else "all"}&offset=$offset")
    val own = m.user?.optString("id")
    LaunchedEffect(covers.data,offset) {
        val data=covers.data ?: return@LaunchedEffect
        records=(if(offset==0) emptyList() else records).plus(data.tracks("covers")).distinctBy(Song::id)
    }
    val visible = if (duet) records.filter { it.openDuetFor(own) } else records
    val next = covers.data?.optInt("next_offset",-1)?.takeIf { it > offset }
    AppPage("노래하기", { m.singingEntry = null }) {
        LazyColumn(Modifier.fillMaxSize().testTag("song-entry"), contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Artwork(track ?: song, Modifier.size(68.dp), 10.dp)
                    Column(Modifier.weight(1f).padding(start = 12.dp)) {
                        Text((track ?: song).title, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                        Text((track ?: song).credit, color = Muted, fontSize = 13.sp)
                    }
                }
                ReadStatus(read)
                TextButton(onClick = { track?.let { m.play(it) } }, enabled = track != null) { Text("원곡 듣기") }
                if (track != null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { record(track, false) }, enabled = ready, modifier = Modifier.weight(1f)) {
                            Text("솔로로 부르기")
                        }
                        OutlinedButton(onClick = { record(track, true) }, enabled = ready, modifier = Modifier.weight(1f)) {
                            Text("새 듀엣 시작하기")
                        }
                    }
                    if (!ready) Text("노래방 반주와 가사가 준비되면 부를 수 있어요.", color = Muted, fontSize = 13.sp)
                }
                Chips(listOf("인기커버","참여 대기 듀엣"),if (duet) "참여 대기 듀엣" else "인기커버") { duet = it == "참여 대기 듀엣" }
                ReadStatus(covers)
            }
            items(visible, key = Song::id) { work ->
                if (duet) SongRow(work,m,visible) { TextButton({record(work,true)}) { Text("참여") } }
                else SongRow(work,m,visible)
            }
            if (visible.isEmpty() && !covers.loading && covers.error == null) {
                item { CurrentEmpty(if (duet) "지금 참여 가능한 듀엣이 없어요" else "아직 공개된 커버가 없어요") }
            }
            if(next!=null)item{TextButton({offset=next},enabled=!covers.loading){Text("더 보기")}}
        }
    }
}

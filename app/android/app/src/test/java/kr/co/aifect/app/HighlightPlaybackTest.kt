package kr.co.aifect.app

import org.junit.Assert.*
import org.junit.Test

class HighlightPlaybackTest {
    @Test fun usesFortyPercentOrMovesEarlierToLeaveThirtySeconds() {
        assertEquals(HighlightWindow(72_000, 102_000), HighlightWindow.calculate(180_000))
        assertEquals(HighlightWindow(15_000, 45_000), HighlightWindow.calculate(45_000))
        assertEquals(HighlightWindow(0, 12_000), HighlightWindow.calculate(12_000))
        assertNull(HighlightWindow.calculate(0))
    }

    @Test fun originalsAndFinishedWorksStayInSeparateFeeds() {
        val original = payload("id" to "original", "kind" to "original", "duration" to 180)
        val solo = payload("id" to "solo", "kind" to "cover", "cover_mode" to "solo", "duration" to 42)
        val duet = payload("id" to "duet", "kind" to "cover", "cover_mode" to "duet",
            "original_id" to "original", "duet_parent_id" to "first", "duet_open" to 0, "duration" to 42)
        val open = payload("id" to "open", "kind" to "cover", "cover_mode" to "duet", "duration" to 42)
        val dub = payload("id" to "dubbing", "type" to "dubbing", "state" to "complete",
            "visibility" to "public", "duration" to 42)
        assertNotNull(HighlightEntry.from(original, true))
        assertNull(HighlightEntry.from(original, false))
        assertNull(HighlightEntry.from(solo, true))
        assertNotNull(HighlightEntry.from(solo, false))
        assertNotNull(HighlightEntry.from(duet, false))
        assertNull(HighlightEntry.from(open, false))
        assertNotNull(HighlightEntry.from(dub, false))
        assertNull(HighlightEntry.from(dub.put("visibility", "private"), false))
    }

    @Test fun feedUsesExistingUncountedMediaAndRespectsGuestPreviewLimit() {
        val track = HighlightEntry(payload("id" to "song", "kind" to "original", "duration" to 180))
        assertEquals("/media/song/preview", track.source(false))
        assertEquals("/media/song/stream", track.source(true))
        assertEquals(HighlightWindow(24_000, 54_000), track.window(false))
        assertEquals(HighlightWindow(72_000, 102_000), track.window(true))
    }
}

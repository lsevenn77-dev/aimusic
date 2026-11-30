package kr.co.aifect.app.karaoke;

import static org.junit.Assert.*;
import java.util.HashSet;
import java.util.Set;
import org.junit.Test;

public class SceneTimelineTest {
    @Test public void intervalsLoopWithSevenNonRepeatingEffectsAndSeekReplaysExactly() {
        SceneTimeline timeline = new SceneTimeline();
        int[] intervals = {5100, 4400, 5800, 4700, 5400, 4200, 5600};
        Set<Integer> effects = new HashSet<>();
        int previous = -1;
        long cursor = 0;
        for (int step = 0; step < 70; step++) {
            timeline.seek(cursor);
            assertEquals(step, timeline.step);
            assertEquals(0, timeline.offset);
            assertEquals((step + 2 * (step / 7)) % 7, timeline.effect);
            assertNotEquals(previous, timeline.effect);
            effects.add(timeline.effect);
            previous = timeline.effect;
            int length = intervals[step % 7];
            timeline.seek(cursor + length - 1);
            assertEquals(step, timeline.step);
            assertEquals(length - 1, timeline.offset);
            cursor += length;
        }
        assertEquals(7, effects.size());
        timeline.seek(35500);
        assertEquals(7, timeline.step);
        assertEquals(300, timeline.offset);
        assertEquals(SceneTimeline.ZOOM_OUT, timeline.effect);
        timeline.seek(-15);
        assertEquals(0, timeline.step);
        assertEquals(0, timeline.offset);
    }
}

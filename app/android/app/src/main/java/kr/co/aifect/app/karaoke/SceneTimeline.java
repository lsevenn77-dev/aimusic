package kr.co.aifect.app.karaoke;

final class SceneTimeline {
    private static final int[] INTERVALS = {5100, 4400, 5800, 4700, 5400, 4200, 5600};
    private static final int CYCLE_MS = 35200;
    static final int DURATION_MS = 900;
    static final int FADE = 0, LEFT = 1, ZOOM_OUT = 2, RIGHT = 3, WIPE = 4, UP = 5, ZOOM_IN = 6;

    long step;
    int offset;
    int effect;

    void seek(long millis) {
        long position = Math.max(0, millis);
        long cycle = position / CYCLE_MS;
        offset = (int) (position % CYCLE_MS);
        int index = 0;
        while (offset >= INTERVALS[index]) offset -= INTERVALS[index++];
        step = cycle * INTERVALS.length + index;
        effect = (int) ((index + 2 * (cycle % INTERVALS.length)) % INTERVALS.length);
    }
}

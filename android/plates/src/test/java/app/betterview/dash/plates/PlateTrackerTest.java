package app.betterview.dash.plates;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.List;

import org.junit.Test;

public class PlateTrackerTest {

    private final Frame frame = new ArgbFrame(320, 240, new int[320 * 240]);

    @Test
    public void combinesBlurredSightingsOfOnePlate() {
        PlateTracker tracker = new PlateTracker();
        // A car ahead drifting right; each frame misreads a different character.
        tracker.add(frame, 1.0, new Box(100, 150, 180, 170, 0.8f), Readings.torn("AB12CDE", 1, '8', 0.5f, 'B', 0.4f, "United Kingdom"));
        tracker.add(frame, 1.2, new Box(104, 150, 184, 170, 0.8f), Readings.torn("AB12CDE", 4, 'G', 0.45f, 'C', 0.4f, "United Kingdom"));
        tracker.add(frame, 1.4, new Box(108, 150, 188, 170, 0.8f), Readings.of("AB12CDE", 0.7f, "United Kingdom"));
        List<PlateResult> results = tracker.results();
        assertEquals(1, results.size());
        assertEquals("AB12CDE", results.get(0).text());
        assertEquals("AB12 CDE", results.get(0).display());
        assertEquals(3, results.get(0).sightings());
        assertEquals(1.0, results.get(0).firstSeen(), 1e-9);
    }

    @Test
    public void keepsTwoCarsApart() {
        PlateTracker tracker = new PlateTracker();
        tracker.add(frame, 1.0, new Box(20, 150, 80, 165, 0.8f), Readings.of("AB12CDE", 0.9f, "United Kingdom"));
        tracker.add(frame, 1.0, new Box(220, 150, 280, 165, 0.8f), Readings.of("XY34ZZZ", 0.9f, "United Kingdom"));
        assertEquals(2, tracker.results().size());
    }

    @Test
    public void joinsAPassingCarThatJumpedAcrossTheFrame() {
        PlateTracker tracker = new PlateTracker();
        tracker.add(frame, 2.0, new Box(20, 150, 60, 160, 0.7f), Readings.of("WX51RTK", 0.6f, "United Kingdom"));
        // Next look, it's far to the right (overtaking) but reads nearly the same.
        tracker.add(frame, 2.2, new Box(200, 140, 260, 155, 0.9f), Readings.of("WX51RTH", 0.6f, "United Kingdom"));
        tracker.add(frame, 2.3, new Box(230, 138, 300, 155, 0.9f), Readings.of("WX51RTK", 0.95f, "United Kingdom"));
        List<PlateResult> results = tracker.results();
        assertEquals(1, results.size());
        assertEquals("WX51RTK", results.get(0).text());
    }

    @Test
    public void dropsDetectionsWithNoReadableCharacters() {
        PlateTracker tracker = new PlateTracker();
        tracker.add(frame, 1.0, new Box(20, 150, 80, 165, 0.3f), Readings.of("", 0.9f, "Unknown"));
        assertTrue(tracker.results().isEmpty());
    }

    @Test
    public void keepsThePictureFromTheClearestSighting() {
        PlateTracker tracker = new PlateTracker();
        tracker.add(frame, 1.0, new Box(100, 150, 140, 160, 0.8f), Readings.of("AB12CDE", 0.5f, "United Kingdom"));
        tracker.add(frame, 1.2, new Box(100, 150, 180, 170, 0.8f), Readings.of("AB12CDE", 0.95f, "United Kingdom"));
        PlateResult result = tracker.results().get(0);
        assertEquals(1.2, result.bestTime(), 1e-9);
        assertTrue(result.picture().width > 80); // the plate and a margin around it
        assertEquals(100f / 320, result.box()[0], 1e-6);
    }
}

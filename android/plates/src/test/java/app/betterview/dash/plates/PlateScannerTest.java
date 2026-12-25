package app.betterview.dash.plates;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;

import org.junit.Test;

/** The scanner's sampling, with stand-ins for the models. */
public class PlateScannerTest {

    private static final Frame FRAME = new ArgbFrame(320, 240, new int[320 * 240]);

    /** A 30 fps clip of `seconds`, with a plate visible between `from` and `to`. */
    private static List<Double> scan(double seconds, double from, double to, List<PlateResult> results) throws Exception {
        List<Double> looked = new ArrayList<>();
        final double[] clock = {0};
        PlateScanner scanner = new PlateScanner(new PlateScanner.Detector() {
            @Override
            public List<Box> detect(Frame frame) {
                looked.add(clock[0]);
                return clock[0] >= from && clock[0] <= to ? List.of(new Box(100, 150, 180, 170, 0.9f)) : List.of();
            }

            @Override
            public void close() {}
        }, new PlateScanner.Reader() {
            @Override
            public PlateReader.Reading read(Frame frame, Box plate) {
                return Readings.of("AB12CDE", 0.9f, "United Kingdom");
            }

            @Override
            public void close() {}
        });
        results.addAll(scanner.scan(new PlateScanner.FrameSource() {
            @Override
            public double durationSeconds() {
                return seconds;
            }

            @Override
            public void play(PlateScanner.Visitor visitor) throws Exception {
                for (int i = 0; i < seconds * 30; i++) {
                    clock[0] = i / 30.0;
                    if (visitor.stopped()) return;
                    if (visitor.wants(clock[0])) visitor.frame(FRAME, clock[0]);
                }
            }
        }, new PlateScanner.Progress() {
            @Override
            public void update(double fraction) {}

            @Override
            public boolean cancelled() {
                return false;
            }
        }));
        return looked;
    }

    @Test
    public void looksFiveTimesASecondWhenThereAreNoPlates() throws Exception {
        List<Double> looked = scan(4, 99, 99, new ArrayList<>());
        assertEquals(20, looked.size());
    }

    @Test
    public void looksCloselyForASecondAfterSeeingAPlate() throws Exception {
        List<PlateResult> results = new ArrayList<>();
        List<Double> looked = scan(4, 1.0, 1.3, results);
        long closeLooks = looked.stream().filter(t -> t > 1.0 && t <= 2.3).count();
        // 15 a second for the second after the last sighting (at 1.3 s), rather than 5.
        assertTrue("looked " + closeLooks + " times", closeLooks >= 15);
        assertTrue(looked.size() < 4 * 15);
        assertEquals(1, results.size());
        assertEquals("AB12CDE", results.get(0).text());
        assertTrue(results.get(0).sightings() >= 4);
    }
}

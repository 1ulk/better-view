package app.betterview.dash.plates;

import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import java.io.File;
import java.util.Arrays;
import java.util.List;

import javax.imageio.ImageIO;

import org.junit.Test;

/**
 * Optional whole-pipeline test on locally held footage. Real clips and plate
 * images stay out of the repository. The test deliberately avoids printing or
 * asserting plate text, colours, timestamps, or other incident details.
 */
public class SampleClipTest {

    private static File[] frames(String clip) {
        File folder = new File(System.getProperty("plates.samples"), "frames/" + clip);
        File[] files = folder.listFiles((dir, name) -> name.endsWith(".jpg"));
        assumeTrue("no local sample frames; skipping privacy-sensitive sample test", files != null && files.length > 0);
        Arrays.sort(files);
        return files;
    }

    static List<PlateResult> scan(File[] files) throws Exception {
        double duration = Integer.parseInt(files[files.length - 1].getName().replace(".jpg", "")) / 1000.0;
        long started = System.nanoTime();
        int[] looked = {0};
        try (PlateScanner scanner = Models.scanner()) {
            List<PlateResult> results = scanner.scan(new PlateScanner.FrameSource() {
                @Override
                public double durationSeconds() {
                    return duration;
                }

                @Override
                public void play(PlateScanner.Visitor visitor) throws Exception {
                    for (File file : files) {
                        double seconds = Integer.parseInt(file.getName().replace(".jpg", "")) / 1000.0;
                        if (visitor.stopped()) return;
                        if (!visitor.wants(seconds)) continue;
                        looked[0]++;
                        visitor.frame(Models.frame(ImageIO.read(file)), seconds);
                    }
                }
            }, new PlateScanner.Progress() {
                @Override
                public void update(double fraction) {}

                @Override
                public boolean cancelled() {
                    return false;
                }
            });
            System.out.printf("%d frames looked at in %.1f s%n", looked[0], (System.nanoTime() - started) / 1e9);
            System.out.printf("%d plate(s) detected%n", results.size());
            return results;
        }
    }

    @Test
    public void readsPlatesInLocalClip() throws Exception {
        List<PlateResult> results = scan(frames(System.getProperty("plates.sampleClip", "sample")));
        assertTrue("no plates detected", !results.isEmpty());
        assertTrue(results.stream().allMatch(plate -> plate.text().length() >= 2));
    }
}

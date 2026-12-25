package app.betterview.dash.plates;

import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

import java.util.List;

/**
 * Reads the number plates in a clip, entirely on the phone.
 *
 * Every frame is decoded (that's cheap), but plates are only looked for five
 * times a second, which is the expensive part. Once one turns up, the next
 * second is looked at fifteen times a second, so a passing car is caught in
 * enough frames for the readings to be combined (PlateTracker).
 */
public final class PlateScanner implements AutoCloseable {

    static final double LOOK_EVERY_SECONDS = 1 / 5.0;
    static final double LOOK_CLOSELY_EVERY_SECONDS = 1 / 15.0;
    static final double LOOK_CLOSELY_FOR_SECONDS = 1.0;

    /** A clip's frames, in order. */
    public interface FrameSource {
        /** The clip's length, for progress. */
        double durationSeconds();

        /** Decode the frames in order, handing each one `wanted` to `visitor`. Frames are only valid during the call. */
        void play(Visitor visitor) throws Exception;
    }

    public interface Visitor {
        /** Whether to look at the frame at `seconds` (so unwanted frames needn't be converted). */
        boolean wants(double seconds);

        void frame(Frame frame, double seconds) throws Exception;

        /** True to stop decoding (cancelled). */
        boolean stopped();
    }

    public interface Progress {
        /** 0–1 through the clip. */
        void update(double fraction);

        boolean cancelled();
    }

    /** Finds plates in a frame (the model, or a stand-in in tests). */
    interface Detector extends AutoCloseable {
        List<Box> detect(Frame frame) throws Exception;
    }

    /** Reads one plate (the model, or a stand-in in tests). */
    interface Reader extends AutoCloseable {
        PlateReader.Reading read(Frame frame, Box plate) throws Exception;
    }

    private final Detector detector;
    private final Reader reader;
    private String lastRun = "";

    PlateScanner(Detector detector, Reader reader) {
        this.detector = detector;
        this.reader = reader;
    }

    /** A scanner using the app's models (plate-detector.onnx, plate-reader.onnx). */
    public static PlateScanner withModels(
            OrtEnvironment environment, byte[] detectorModel, byte[] readerModel, OrtSession.SessionOptions options)
            throws OrtException {
        PlateDetector detector = new PlateDetector(environment, detectorModel, options);
        PlateReader reader = new PlateReader(environment, readerModel, options);
        return new PlateScanner(new Detector() {
            @Override
            public String toString() {
                return String.format(java.util.Locale.ROOT, "preparing %d ms, model %d ms in all",
                        detector.preparingNanos / 1_000_000, detector.inferringNanos / 1_000_000);
            }

            @Override
            public List<Box> detect(Frame frame) throws OrtException {
                return detector.detect(frame);
            }

            @Override
            public void close() throws OrtException {
                detector.close();
            }
        }, new Reader() {
            @Override
            public PlateReader.Reading read(Frame frame, Box plate) throws OrtException {
                return reader.read(frame, plate);
            }

            @Override
            public void close() throws OrtException {
                reader.close();
            }
        });
    }

    /** How the last scan spent its time, for the log: e.g. "90 looks, detect 120 ms, read 4 ms each". */
    public String lastRun() {
        return lastRun;
    }

    public List<PlateResult> scan(FrameSource frames, Progress progress) throws Exception {
        PlateTracker tracker = new PlateTracker();
        long[] nanos = new long[2]; // detecting, reading
        int[] counts = new int[2]; // looks, plates read
        long started = System.nanoTime();
        frames.play(new Visitor() {
            double nextLook = 0;
            double lookCloselyUntil = -1;

            @Override
            public boolean wants(double seconds) {
                return seconds >= nextLook;
            }

            @Override
            public void frame(Frame frame, double seconds) throws Exception {
                long before = System.nanoTime();
                List<Box> plates = detector.detect(frame);
                nanos[0] += System.nanoTime() - before;
                counts[0]++;
                for (Box plate : plates) {
                    before = System.nanoTime();
                    PlateReader.Reading reading = reader.read(frame, plate);
                    nanos[1] += System.nanoTime() - before;
                    counts[1]++;
                    tracker.add(frame, seconds, plate, reading);
                }
                if (!plates.isEmpty()) lookCloselyUntil = seconds + LOOK_CLOSELY_FOR_SECONDS;
                // A little early, so a frame a few milliseconds before the mark isn't skipped.
                double interval = seconds < lookCloselyUntil ? LOOK_CLOSELY_EVERY_SECONDS : LOOK_EVERY_SECONDS;
                nextLook = seconds + interval * 0.9;
                progress.update(Math.min(1, seconds / Math.max(0.001, frames.durationSeconds())));
            }

            @Override
            public boolean stopped() {
                return progress.cancelled();
            }
        });
        lastRun = String.format(java.util.Locale.ROOT, "%d looks in %.1f s: detect %d ms each (%s), %d plates read at %d ms each",
                counts[0], (System.nanoTime() - started) / 1e9, counts[0] > 0 ? nanos[0] / counts[0] / 1_000_000 : 0,
                detector, counts[1], counts[1] > 0 ? nanos[1] / counts[1] / 1_000_000 : 0);
        return tracker.results();
    }

    @Override
    public void close() throws Exception {
        detector.close();
        reader.close();
    }
}

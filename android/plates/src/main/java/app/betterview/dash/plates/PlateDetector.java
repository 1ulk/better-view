package app.betterview.dash.plates;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Finds number plates in a frame with open-image-models' YOLOv9 plate
 * detector (MIT licence, github.com/ankandrew/open-image-models). Its output
 * rows are [batch, x1, y1, x2, y2, class, score] in the letterboxed image.
 */
final class PlateDetector implements AutoCloseable {

    /** The model's default: lower finds more far-off plates, and more things that aren't. */
    static final float MIN_SCORE = 0.25f;

    private final OrtEnvironment environment;
    private final OrtSession session;
    private final String input;
    private final int size;
    /** Time spent turning frames into the model's input, and running the model (for the log). */
    long preparingNanos;
    long inferringNanos;

    PlateDetector(OrtEnvironment environment, byte[] model, OrtSession.SessionOptions options) throws OrtException {
        this.environment = environment;
        this.session = environment.createSession(model, options);
        this.input = session.getInputNames().iterator().next();
        long[] shape = ((ai.onnxruntime.TensorInfo) session.getInputInfo().get(input).getInfo()).getShape();
        this.size = (int) shape[2];
    }

    List<Box> detect(Frame frame) throws OrtException {
        long started = System.nanoTime();
        ImageOps.Letterbox letterbox = ImageOps.letterbox(frame.width(), frame.height(), size);
        float[] pixels = ImageOps.letterboxTensor(frame, size, letterbox);
        long[] shape = {1, 3, size, size};
        long prepared = System.nanoTime();
        preparingNanos += prepared - started;
        try (OnnxTensor image = OnnxTensor.createTensor(environment, FloatBuffer.wrap(pixels), shape);
                OrtSession.Result result = session.run(Collections.singletonMap(input, image))) {
            inferringNanos += System.nanoTime() - prepared;
            float[][] rows = (float[][]) result.get(0).getValue();
            List<Box> plates = new ArrayList<>();
            for (float[] row : rows) {
                if (row[6] < MIN_SCORE) continue;
                plates.add(new Box(
                        letterbox.toFrameX(row[1]), letterbox.toFrameY(row[2]),
                        letterbox.toFrameX(row[3]), letterbox.toFrameY(row[4]), row[6]));
            }
            return plates;
        }
    }

    @Override
    public void close() throws OrtException {
        session.close();
    }
}

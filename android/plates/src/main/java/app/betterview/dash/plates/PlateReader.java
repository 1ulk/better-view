package app.betterview.dash.plates;

import ai.onnxruntime.OnnxJavaType;
import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

import java.nio.ByteBuffer;
import java.util.Collections;

/**
 * Reads the characters on a plate with fast-plate-ocr's "cct-s-v2-global"
 * model (MIT licence, github.com/ankandrew/fast-plate-ocr): a 128 × 64 RGB
 * picture of the plate in, a probability for every character in each of 10
 * positions out, plus which country the plate looks like it's from.
 */
final class PlateReader implements AutoCloseable {

    static final String ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_";
    /** Marks an unused position (plates shorter than 10 characters). */
    static final int PAD = ALPHABET.indexOf('_');
    static final int WIDTH = 128;
    static final int HEIGHT = 64;
    /** The model's region labels, in output order (from its config). */
    static final String[] REGIONS = {
        "Albania", "Andorra", "Argentina", "Armenia", "Australia", "Austria", "Azerbaijan", "Bahrain", "Belarus",
        "Belgium", "Bosnia and Herzegovina", "Brazil", "Bulgaria", "Cambodia", "Canada", "Croatia", "Cyprus",
        "Czech Republic", "Denmark", "Estonia", "Finland", "France", "Georgia", "Germany", "Gibraltar", "Greece",
        "Guernsey", "Hungary", "Iceland", "Indonesia", "Ireland", "Israel", "Italy", "Latvia", "Liechtenstein",
        "Lithuania", "Luxembourg", "Malaysia", "Malta", "Mexico", "Moldova", "Monaco", "Montenegro", "Netherlands",
        "New Zealand", "North Macedonia", "Norway", "Poland", "Portugal", "Qatar", "Romania", "San Marino", "Serbia",
        "Singapore", "Slovakia", "Slovenia", "Spain", "Sweden", "Switzerland", "Thailand", "Turkey", "United States",
        "Ukraine", "United Kingdom", "Vietnam", "Unknown",
    };

    /** One look at a plate: per-position character probabilities and per-region probabilities. */
    record Reading(float[][] characters, float[] regions) {}

    private final OrtEnvironment environment;
    private final OrtSession session;

    PlateReader(OrtEnvironment environment, byte[] model, OrtSession.SessionOptions options) throws OrtException {
        this.environment = environment;
        this.session = environment.createSession(model, options);
    }

    Reading read(Frame frame, Box plate) throws OrtException {
        byte[] pixels = ImageOps.plateImage(frame, plate, WIDTH, HEIGHT);
        long[] shape = {1, HEIGHT, WIDTH, 3};
        try (OnnxTensor image = OnnxTensor.createTensor(environment, ByteBuffer.wrap(pixels), shape, OnnxJavaType.UINT8);
                OrtSession.Result result = session.run(Collections.singletonMap("input", image))) {
            float[][][] characters = (float[][][]) result.get("plate").orElseThrow().getValue();
            float[][] regions = (float[][]) result.get("region").orElseThrow().getValue();
            return new Reading(characters[0], regions[0]);
        }
    }

    @Override
    public void close() throws OrtException {
        session.close();
    }
}

package app.betterview.dash.plates;

import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;

import java.io.File;
import java.nio.file.Files;

/** The app's real models, loaded for tests (see plates/build.gradle). */
final class Models {

    private Models() {}

    private static OrtEnvironment environment() throws Exception {
        OrtEnvironment environment = OrtEnvironment.getEnvironment();
        environment.setTelemetry(false);
        return environment;
    }

    static PlateScanner scanner() throws Exception {
        File folder = new File(System.getProperty("plates.models"));
        return PlateScanner.withModels(environment(),
                // -Dplates.detector=<path> tries another detector (for comparing model sizes).
                Files.readAllBytes(new File(System.getProperty("plates.detector", new File(folder, "plate-detector.onnx").getPath())).toPath()),
                Files.readAllBytes(new File(folder, "plate-reader.onnx").toPath()),
                new OrtSession.SessionOptions());
    }

    static PlateReader reader() throws Exception {
        File folder = new File(System.getProperty("plates.models"));
        return new PlateReader(environment(),
                Files.readAllBytes(new File(folder, "plate-reader.onnx").toPath()), new OrtSession.SessionOptions());
    }

    /** A frame from a Java image. */
    static ArgbFrame frame(java.awt.image.BufferedImage image) {
        int[] pixels = image.getRGB(0, 0, image.getWidth(), image.getHeight(), null, 0, image.getWidth());
        return new ArgbFrame(image.getWidth(), image.getHeight(), pixels);
    }
}

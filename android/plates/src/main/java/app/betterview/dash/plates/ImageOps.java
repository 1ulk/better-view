package app.betterview.dash.plates;

/**
 * Resizing and cropping frames into the shapes the models expect. Bilinear
 * sampling with the same pixel-centre convention as OpenCV's INTER_LINEAR,
 * which the models were trained with (open-image-models, fast-plate-ocr).
 */
final class ImageOps {

    /** The grey both libraries pad with. */
    static final int PAD_GREY = 114;

    private ImageOps() {}

    /** How a frame was scaled and padded into a square, to map boxes back. */
    record Letterbox(float scale, float padX, float padY) {
        float toFrameX(float x) {
            return (x - padX) / scale;
        }

        float toFrameY(float y) {
            return (y - padY) / scale;
        }
    }

    /** Where the frame lands inside a size × size square, keeping its shape. */
    static Letterbox letterbox(int width, int height, int size) {
        float scale = Math.min((float) size / height, (float) size / width);
        int scaledWidth = Math.round(width * scale);
        int scaledHeight = Math.round(height * scale);
        return new Letterbox(scale, (size - scaledWidth) / 2f, (size - scaledHeight) / 2f);
    }

    /**
     * The frame letterboxed into a size × size RGB image, as the detector's
     * input: channels first, values 0–1.
     */
    static float[] letterboxTensor(Frame frame, int size, Letterbox box) {
        float[] tensor = new float[3 * size * size];
        java.util.Arrays.fill(tensor, PAD_GREY / 255f);
        int scaledWidth = Math.round(frame.width() * box.scale());
        int scaledHeight = Math.round(frame.height() * box.scale());
        int left = Math.round(box.padX() - 0.1f);
        int top = Math.round(box.padY() - 0.1f);
        float stepX = (float) frame.width() / scaledWidth;
        float stepY = (float) frame.height() / scaledHeight;
        int plane = size * size;
        for (int y = 0; y < scaledHeight && top + y < size; y++) {
            float sourceY = (y + 0.5f) * stepY - 0.5f;
            for (int x = 0; x < scaledWidth && left + x < size; x++) {
                int rgb = sample(frame, 0, 0, frame.width(), frame.height(), (x + 0.5f) * stepX - 0.5f, sourceY);
                int at = (top + y) * size + left + x;
                tensor[at] = ((rgb >> 16) & 0xFF) / 255f;
                tensor[plane + at] = ((rgb >> 8) & 0xFF) / 255f;
                tensor[2 * plane + at] = (rgb & 0xFF) / 255f;
            }
        }
        return tensor;
    }

    /** The plate stretched to width × height, as the reader's input: rows of RGB bytes. */
    static byte[] plateImage(Frame frame, Box plate, int width, int height) {
        int x1 = clamp(Math.round(plate.x1()), 0, frame.width() - 1);
        int y1 = clamp(Math.round(plate.y1()), 0, frame.height() - 1);
        int x2 = clamp(Math.round(plate.x2()), x1 + 1, frame.width());
        int y2 = clamp(Math.round(plate.y2()), y1 + 1, frame.height());
        float stepX = (float) (x2 - x1) / width;
        float stepY = (float) (y2 - y1) / height;
        byte[] image = new byte[width * height * 3];
        for (int y = 0; y < height; y++) {
            float sourceY = (y + 0.5f) * stepY - 0.5f;
            for (int x = 0; x < width; x++) {
                int rgb = sample(frame, x1, y1, x2, y2, (x + 0.5f) * stepX - 0.5f, sourceY);
                int at = (y * width + x) * 3;
                image[at] = (byte) (rgb >> 16);
                image[at + 1] = (byte) (rgb >> 8);
                image[at + 2] = (byte) rgb;
            }
        }
        return image;
    }

    /** A copy of part of the frame (clipped to it), e.g. to keep a plate's picture after the frame is gone. */
    static ArgbFrame crop(Frame frame, int x1, int y1, int x2, int y2) {
        x1 = clamp(x1, 0, frame.width() - 1);
        y1 = clamp(y1, 0, frame.height() - 1);
        x2 = clamp(x2, x1 + 1, frame.width());
        y2 = clamp(y2, y1 + 1, frame.height());
        int width = x2 - x1;
        int height = y2 - y1;
        int[] pixels = new int[width * height];
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) pixels[y * width + x] = 0xFF000000 | frame.rgb(x1 + x, y1 + y);
        }
        return new ArgbFrame(width, height, pixels);
    }

    /** Bilinear sample at (x, y) relative to (left, top) of the region [left, right) × [top, bottom). */
    private static int sample(Frame frame, int left, int top, int right, int bottom, float x, float y) {
        float fx = Math.max(0, Math.min(x, right - left - 1));
        float fy = Math.max(0, Math.min(y, bottom - top - 1));
        int x0 = (int) fx;
        int y0 = (int) fy;
        int xNext = Math.min(x0 + 1, right - left - 1);
        int yNext = Math.min(y0 + 1, bottom - top - 1);
        float ax = fx - x0;
        float ay = fy - y0;
        int a = frame.rgb(left + x0, top + y0);
        int b = frame.rgb(left + xNext, top + y0);
        int c = frame.rgb(left + x0, top + yNext);
        int d = frame.rgb(left + xNext, top + yNext);
        int rgb = 0;
        for (int shift = 16; shift >= 0; shift -= 8) {
            float topRow = ((a >> shift) & 0xFF) * (1 - ax) + ((b >> shift) & 0xFF) * ax;
            float bottomRow = ((c >> shift) & 0xFF) * (1 - ax) + ((d >> shift) & 0xFF) * ax;
            rgb |= Math.round(topRow * (1 - ay) + bottomRow * ay) << shift;
        }
        return rgb;
    }

    static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }
}

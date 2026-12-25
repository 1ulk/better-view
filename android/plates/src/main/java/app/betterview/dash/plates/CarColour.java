package app.betterview.dash.plates;

import java.util.Arrays;

/**
 * Names the colour of the car around a plate, from the bodywork just above it
 * (the boot or bonnet). Brightness is judged against the plate itself, which
 * is always white or yellow, so dull light doesn't turn a white car silver.
 */
final class CarColour {

    private static final String[] HUE_NAMES = {"red", "orange", "yellow", "green", "blue", "purple", "red"};
    private static final float[] HUE_ANGLES = {0, 25, 55, 120, 220, 285, 360};

    private CarColour() {}

    static String name(Frame frame, Box plate) {
        float plateWidth = plate.width();
        float plateHeight = plate.height();
        int x1 = Math.round(plate.x1() - plateWidth);
        int x2 = Math.round(plate.x2() + plateWidth);
        int y1 = Math.round(plate.y1() - 2.5f * plateHeight);
        int y2 = Math.round(plate.y1() - 0.3f * plateHeight);
        if (y2 <= 0 || y1 >= frame.height()) return null;

        float reference = brightness(frame, plate, 0.75f);
        if (reference <= 0) return null;

        float[] values = new float[(x2 - x1) * (y2 - y1) + 1];
        int count = 0;
        int colouredCount = 0;
        double sinSum = 0;
        double cosSum = 0;
        float[] hsv = new float[3];
        for (int y = Math.max(0, y1); y < Math.min(frame.height(), y2); y++) {
            for (int x = Math.max(0, x1); x < Math.min(frame.width(), x2); x++) {
                toHsv(frame.rgb(x, y), hsv);
                // Leave out pure-black shadow and reflections of the sky (a black car is still darker than 0.04).
                if (hsv[2] < 0.04f || hsv[2] > 0.97f) continue;
                values[count++] = hsv[2];
                if (hsv[1] > 0.35f && hsv[2] > 0.2f) {
                    colouredCount++;
                    sinSum += Math.sin(Math.toRadians(hsv[0]));
                    cosSum += Math.cos(Math.toRadians(hsv[0]));
                }
            }
        }
        if (count < 20) return null;
        Arrays.sort(values, 0, count);
        float median = values[count / 2];
        float relative = median / reference;
        if (colouredCount > 0.4f * count) {
            float hue = (float) ((Math.toDegrees(Math.atan2(sinSum, cosSum)) + 360) % 360);
            String name = nearestHue(hue);
            return name.equals("orange") && relative < 0.55f ? "brown" : name;
        }
        // Dark in absolute terms is black, however dim the plate (in shadow, it'd make black look grey).
        if (median < 0.18f) return "black";
        if (relative >= 0.8f) return "white";
        if (relative >= 0.55f) return "silver";
        if (relative >= 0.3f) return "grey";
        return "black";
    }

    /** The brightness at `percentile` within the plate box: its background, not its characters. */
    private static float brightness(Frame frame, Box plate, float percentile) {
        int x1 = ImageOps.clamp(Math.round(plate.x1()), 0, frame.width() - 1);
        int x2 = ImageOps.clamp(Math.round(plate.x2()), x1 + 1, frame.width());
        int y1 = ImageOps.clamp(Math.round(plate.y1()), 0, frame.height() - 1);
        int y2 = ImageOps.clamp(Math.round(plate.y2()), y1 + 1, frame.height());
        float[] values = new float[(x2 - x1) * (y2 - y1)];
        float[] hsv = new float[3];
        int count = 0;
        for (int y = y1; y < y2; y++) {
            for (int x = x1; x < x2; x++) {
                toHsv(frame.rgb(x, y), hsv);
                values[count++] = hsv[2];
            }
        }
        Arrays.sort(values, 0, count);
        return count > 0 ? values[Math.min(count - 1, (int) (count * percentile))] : 0;
    }

    private static String nearestHue(float hue) {
        int best = 0;
        for (int i = 1; i < HUE_ANGLES.length; i++) {
            if (Math.abs(HUE_ANGLES[i] - hue) < Math.abs(HUE_ANGLES[best] - hue)) best = i;
        }
        return HUE_NAMES[best];
    }

    /** 0xRRGGBB → hue (0–360), saturation and value (0–1). */
    static void toHsv(int rgb, float[] hsv) {
        float r = ((rgb >> 16) & 0xFF) / 255f;
        float g = ((rgb >> 8) & 0xFF) / 255f;
        float b = (rgb & 0xFF) / 255f;
        float max = Math.max(r, Math.max(g, b));
        float min = Math.min(r, Math.min(g, b));
        float delta = max - min;
        float hue;
        if (delta == 0) hue = 0;
        else if (max == r) hue = 60 * (((g - b) / delta) % 6);
        else if (max == g) hue = 60 * ((b - r) / delta + 2);
        else hue = 60 * ((r - g) / delta + 4);
        hsv[0] = hue < 0 ? hue + 360 : hue;
        hsv[1] = max == 0 ? 0 : delta / max;
        hsv[2] = max;
    }
}

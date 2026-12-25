package app.betterview.dash.plates;

/** A rectangle in frame pixels, with the detector's confidence that it's a plate. */
public record Box(float x1, float y1, float x2, float y2, float score) {

    public float width() {
        return x2 - x1;
    }

    public float height() {
        return y2 - y1;
    }

    public float centreX() {
        return (x1 + x2) / 2;
    }

    public float centreY() {
        return (y1 + y2) / 2;
    }

    /** Overlap as a share of the combined area (0 = apart, 1 = identical). */
    public float iou(Box other) {
        float ix = Math.max(0, Math.min(x2, other.x2) - Math.max(x1, other.x1));
        float iy = Math.max(0, Math.min(y2, other.y2) - Math.max(y1, other.y1));
        float inter = ix * iy;
        float union = width() * height() + other.width() * other.height() - inter;
        return union > 0 ? inter / union : 0;
    }
}

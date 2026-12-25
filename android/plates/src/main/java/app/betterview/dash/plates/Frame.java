package app.betterview.dash.plates;

/** A video frame, or part of one, to read pixels from. */
public interface Frame {
    int width();

    int height();

    /** The pixel at (x, y) as 0xRRGGBB. */
    int rgb(int x, int y);
}

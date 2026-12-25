package app.betterview.dash.plates;

/** A frame held as packed 0xAARRGGBB pixels, row by row (the layout Android's Bitmap uses). */
public final class ArgbFrame implements Frame {

    public final int width;
    public final int height;
    public final int[] pixels;

    public ArgbFrame(int width, int height, int[] pixels) {
        if (pixels.length < width * height) throw new IllegalArgumentException("not enough pixels");
        this.width = width;
        this.height = height;
        this.pixels = pixels;
    }

    @Override
    public int width() {
        return width;
    }

    @Override
    public int height() {
        return height;
    }

    @Override
    public int rgb(int x, int y) {
        return pixels[y * width + x] & 0xFFFFFF;
    }
}

package app.betterview.dash.plates;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class ImageOpsTest {

    @Test
    public void letterboxesAWideFrameIntoTheMiddleOfTheSquare() {
        ImageOps.Letterbox box = ImageOps.letterbox(1920, 1080, 640);
        assertEquals(1 / 3f, box.scale(), 1e-6);
        assertEquals(0, box.padX(), 1e-6);
        assertEquals(140, box.padY(), 1e-6);
        // A point in the square maps back to the frame.
        assertEquals(960, box.toFrameX(320), 1e-3);
        assertEquals(540, box.toFrameY(320), 1e-3);
    }

    @Test
    public void padsWithGreyAndKeepsColours() {
        int[] red = new int[40 * 20];
        java.util.Arrays.fill(red, 0xFFFF0000);
        Frame frame = new ArgbFrame(40, 20, red);
        ImageOps.Letterbox box = ImageOps.letterbox(40, 20, 40);
        float[] tensor = ImageOps.letterboxTensor(frame, 40, box);
        assertEquals(114 / 255f, tensor[0], 1e-6); // top padding, red channel
        int middle = 20 * 40 + 20;
        assertEquals(1f, tensor[middle], 1e-6); // red
        assertEquals(0f, tensor[40 * 40 + middle], 1e-6); // green
    }

    @Test
    public void stretchesAPlateToTheReadersSize() {
        int[] pixels = new int[100 * 50];
        for (int y = 0; y < 50; y++) for (int x = 0; x < 100; x++) pixels[y * 100 + x] = x < 50 ? 0xFF000000 : 0xFFFFFFFF;
        byte[] image = ImageOps.plateImage(new ArgbFrame(100, 50, pixels), new Box(25, 10, 75, 40, 1), 128, 64);
        assertEquals(128 * 64 * 3, image.length);
        assertEquals(0, image[0] & 0xFF); // left edge: black
        assertEquals(255, image[(64 * 128 - 1) * 3] & 0xFF); // right edge: white
    }
}

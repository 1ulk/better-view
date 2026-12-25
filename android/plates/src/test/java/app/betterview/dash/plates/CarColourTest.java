package app.betterview.dash.plates;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class CarColourTest {

    /** A car of `body` colour filling the frame, with a plate of `plate` colour at (100, 120)–(180, 140). */
    private static Frame car(int body, int plate) {
        int[] pixels = new int[320 * 240];
        java.util.Arrays.fill(pixels, body);
        for (int y = 120; y < 140; y++) for (int x = 100; x < 180; x++) pixels[y * 320 + x] = plate;
        return new ArgbFrame(320, 240, pixels);
    }

    private static final Box PLATE = new Box(100, 120, 180, 140, 0.9f);
    private static final int WHITE_PLATE = 0xF0F0F0;
    private static final int YELLOW_PLATE = 0xF5C800;

    @Test
    public void namesCommonCarColours() {
        assertEquals("red", CarColour.name(car(0xB01818, YELLOW_PLATE), PLATE));
        assertEquals("blue", CarColour.name(car(0x1E3C9A, YELLOW_PLATE), PLATE));
        assertEquals("black", CarColour.name(car(0x161616, YELLOW_PLATE), PLATE));
        assertEquals("silver", CarColour.name(car(0xA0A4A8, WHITE_PLATE), PLATE));
    }

    @Test
    public void aWhiteCarInDullLightIsStillWhite() {
        // Overcast: the car is only light grey, but so is its (white) plate.
        assertEquals("white", CarColour.name(car(0x9C9C9C, 0xA6A6A6), PLATE));
    }

    @Test
    public void saysNothingWhenThePlateIsAtTheTopOfThePicture() {
        assertNull(CarColour.name(car(0xB01818, YELLOW_PLATE), new Box(100, 0, 180, 20, 0.9f)));
    }
}

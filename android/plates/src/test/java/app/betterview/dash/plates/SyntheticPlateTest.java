package app.betterview.dash.plates;

import static org.junit.Assert.assertEquals;

import java.awt.Color;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;

import org.junit.Test;

/**
 * The real reader on a plate drawn here, so the test has no real plate in it.
 * (The detector ignores drawn plates altogether; it's tested on real footage
 * in SampleClipTest, which needs clips that aren't in the repository.)
 */
public class SyntheticPlateTest {

    /** A British rear plate: black characters on yellow, about the shape of the real thing. */
    static BufferedImage plate(String text, int width) {
        int height = Math.round(width * 111f / 520f);
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setColor(new Color(0xF7D117));
        g.fillRect(0, 0, width, height);
        g.setColor(Color.BLACK);
        g.drawRect(1, 1, width - 3, height - 3);
        Font font = new Font(Font.SANS_SERIF, Font.BOLD, Math.round(height * 0.78f))
                .deriveFont(AffineTransform.getScaleInstance(0.82, 1)); // narrow, like the plate font
        g.setFont(font);
        int textWidth = g.getFontMetrics().stringWidth(text);
        g.drawString(text, (width - textWidth) / 2, Math.round(height * 0.8f));
        g.dispose();
        return image;
    }

    @Test
    public void readsADrawnBritishPlate() throws Exception {
        try (PlateReader reader = Models.reader()) {
            ArgbFrame frame = Models.frame(plate("AB12 CDE", 260));
            PlateReader.Reading reading = reader.read(frame, new Box(0, 0, frame.width, frame.height, 1));
            PlateText.Decoded decoded = PlateText.decode(reading.characters(), reading.regions());
            assertEquals("AB12CDE", decoded.text());
        }
    }
}

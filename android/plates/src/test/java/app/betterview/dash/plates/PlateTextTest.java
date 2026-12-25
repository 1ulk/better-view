package app.betterview.dash.plates;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PlateTextTest {

    @Test
    public void readsWhatTheReaderIsSureOf() {
        PlateText.Decoded decoded = PlateText.decode(Readings.of("AB12CDE", 0.95f, "United Kingdom").characters(),
                Readings.of("AB12CDE", 0.95f, "United Kingdom").regions());
        assertEquals("AB12CDE", decoded.text());
        assertEquals("United Kingdom", decoded.region());
        assertTrue(decoded.confidence() > 0.9f);
    }

    @Test
    public void fixesLetterDigitMixUpsOnBritishPlates() {
        // Position 2 must be a digit: an O that's nearly a 0 becomes 0; position 5 must be a letter: 8 becomes B.
        PlateReader.Reading oh = Readings.torn("AB12CDE", 2, 'O', 0.55f, '0', 0.40f, "United Kingdom");
        assertEquals("AB02CDE", PlateText.decode(oh.characters(), oh.regions()).text());
        PlateReader.Reading eight = Readings.torn("AB12CDE", 5, '8', 0.6f, 'B', 0.3f, "United Kingdom");
        assertEquals("AB12CBE", PlateText.decode(eight.characters(), eight.regions()).text());
    }

    @Test
    public void leavesOtherCountriesAndOldBritishPlatesAlone() {
        PlateReader.Reading french = Readings.torn("AB123CD", 2, 'O', 0.55f, '1', 0.40f, "France");
        assertEquals("ABO23CD", PlateText.decode(french.characters(), french.regions()).text());
        // An older "prefix" plate (letter, three digits, three letters) doesn't fit the modern shape.
        PlateReader.Reading prefix = Readings.of("A123BCD", 0.9f, "United Kingdom");
        assertEquals("A123BCD", PlateText.decode(prefix.characters(), prefix.regions()).text());
    }

    @Test
    public void fixesMixUpsOnOlderBritishPlatesToo() {
        // Suffix plate "ABC123D": a shaky 3rd character that's nearly a 0 must be a letter, so O.
        PlateReader.Reading suffix = Readings.torn("ABC123D", 2, '0', 0.5f, 'O', 0.45f, "United Kingdom");
        assertEquals("ABO123D", PlateText.decode(suffix.characters(), suffix.regions()).text());
    }

    @Test
    public void spacesBritishPlatesTheWayTheyArePrinted() {
        assertEquals("AB12 CDE", PlateText.display("AB12CDE", "United Kingdom"));
        assertEquals("A123 BCD", PlateText.display("A123BCD", "United Kingdom"));
        assertEquals("ABC 123D", PlateText.display("ABC123D", "United Kingdom"));
        assertEquals("AB123CD", PlateText.display("AB123CD", "France"));
    }

    @Test
    public void countsCharacterDifferences() {
        assertEquals(0, PlateText.distance("AB12CDE", "AB12CDE"));
        assertEquals(1, PlateText.distance("AB12CDE", "AB12CD"));
        assertEquals(2, PlateText.distance("AB12CDE", "A812C0E"));
    }
}

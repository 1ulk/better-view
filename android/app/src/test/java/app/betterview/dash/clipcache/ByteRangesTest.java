package app.betterview.dash.clipcache;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class ByteRangesTest {

    @Test
    public void mergesOverlappingAndTouchingRanges() {
        ByteRanges ranges = new ByteRanges();
        ranges.add(0, 10);
        ranges.add(20, 30);
        ranges.add(10, 15); // touches the first
        ranges.add(25, 40); // overlaps the second
        assertEquals(15, ranges.availableFrom(0));
        assertEquals(40, ranges.availableFrom(22));
        assertEquals(35, ranges.total());

        ranges.add(12, 22); // bridges the gap
        assertEquals(40, ranges.availableFrom(0));
        assertEquals(40, ranges.total());
    }

    @Test
    public void findsWhatIsMissingAndWhatComesNext() {
        ByteRanges ranges = new ByteRanges();
        ranges.add(0, 100);
        ranges.add(900, 1000); // the MP4 index at the end, fetched first
        assertEquals(100, ranges.firstMissing(0, 1000));
        assertEquals(500, ranges.firstMissing(500, 1000));
        assertEquals(1000, ranges.firstMissing(950, 1000));
        assertEquals(900, ranges.nextPresent(100, 1000));
        assertEquals(1000, ranges.nextPresent(950, 1000));
        assertEquals(100, ranges.availableFrom(50));
        assertEquals(150, ranges.availableFrom(150)); // missing: no bytes available there
    }
}

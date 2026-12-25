package app.betterview.dash.clipcache;

import java.util.Map;
import java.util.TreeMap;

/**
 * Which parts of a file have been downloaded, as merged [start, end) ranges.
 * Thread-safe.
 */
final class ByteRanges {

    /** start → end (exclusive); ranges never overlap or touch. */
    private final TreeMap<Long, Long> ranges = new TreeMap<>();

    synchronized void add(long start, long end) {
        if (end <= start) return;
        long mergedStart = start;
        long mergedEnd = end;
        Map.Entry<Long, Long> before = ranges.floorEntry(start);
        if (before != null && before.getValue() >= start) {
            mergedStart = before.getKey();
            mergedEnd = Math.max(mergedEnd, before.getValue());
            ranges.remove(before.getKey());
        }
        for (Map.Entry<Long, Long> next = ranges.ceilingEntry(mergedStart);
                next != null && next.getKey() <= mergedEnd;
                next = ranges.ceilingEntry(mergedStart)) {
            mergedEnd = Math.max(mergedEnd, next.getValue());
            ranges.remove(next.getKey());
        }
        ranges.put(mergedStart, mergedEnd);
    }

    /** Where the run of downloaded bytes starting at `offset` ends; `offset` itself if that byte is missing. */
    synchronized long availableFrom(long offset) {
        Map.Entry<Long, Long> range = ranges.floorEntry(offset);
        return range != null && range.getValue() > offset ? range.getValue() : offset;
    }

    /** The first missing byte at or after `from`, or `length` if everything from there is downloaded. */
    synchronized long firstMissing(long from, long length) {
        return Math.min(availableFrom(from), length);
    }

    /** Where the next downloaded range after `from` starts, or `length` if there's none. */
    synchronized long nextPresent(long from, long length) {
        Long start = ranges.higherKey(from);
        return start == null ? length : Math.min(start, length);
    }

    /** How many bytes are downloaded in total. */
    synchronized long total() {
        long sum = 0;
        for (Map.Entry<Long, Long> range : ranges.entrySet()) sum += range.getValue() - range.getKey();
        return sum;
    }
}

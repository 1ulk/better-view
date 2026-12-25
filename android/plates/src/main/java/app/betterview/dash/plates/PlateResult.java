package app.betterview.dash.plates;

/**
 * One plate seen in a clip, after combining every sighting of it.
 *
 * @param text       e.g. "AB12CDE"
 * @param display    e.g. "AB12 CDE"
 * @param confidence 0–1: how sure the reader is, averaged over the characters
 * @param region     the country the plate looks like it's from, e.g. "United Kingdom"
 * @param firstSeen  seconds into the clip
 * @param bestTime   when it was clearest (the picture is from then)
 * @param colour     the car's colour ("white", "blue"…), or null if it couldn't tell
 * @param picture    the plate and a little around it, from the clearest sighting
 * @param box        where the plate was at `bestTime`, as fractions of the frame: x1, y1, x2, y2
 */
public record PlateResult(
        String text,
        String display,
        float confidence,
        String region,
        double firstSeen,
        double lastSeen,
        double bestTime,
        int sightings,
        String colour,
        ArgbFrame picture,
        float[] box) {}

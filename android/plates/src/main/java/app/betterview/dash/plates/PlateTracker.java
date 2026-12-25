package app.betterview.dash.plates;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Follows each plate across frames and combines what the reader saw of it.
 *
 * A single frame is often blurred, so instead of trusting any one reading,
 * the character probabilities from every sighting are added up (weighted by
 * how confident the detector was and how big the plate was) and decoded
 * once at the end. Sightings belong to the same plate when they're close
 * together on screen, or read almost the same, a moment apart.
 */
final class PlateTracker {

    /** A plate unseen for longer than this has gone. */
    static final double MAX_GAP_SECONDS = 0.7;
    /** Two tracks reading nearly the same within this long are one car (it was missed for a moment). */
    static final double MERGE_GAP_SECONDS = 2.0;
    /** Plates narrower than this count for less: far off, too few pixels per character. */
    static final float FULL_WEIGHT_WIDTH = 80;

    private final List<Track> tracks = new ArrayList<>();

    private static final class Track {
        float[][] characters;
        float[] regions;
        int sightings;
        double first;
        double last;
        Box lastBox;
        double bestQuality = -1;
        ArgbFrame bestPicture;
        double bestTime;
        float[] bestBox;
        final Map<String, Float> colours = new HashMap<>();

        Track(PlateReader.Reading reading, double time) {
            characters = new float[reading.characters().length][reading.characters()[0].length];
            regions = new float[reading.regions().length];
            first = time;
        }

        String text() {
            return PlateText.decode(characters, regions).text();
        }

        void absorb(Track other) {
            add(characters, other.characters, 1);
            add(regions, other.regions, 1);
            sightings += other.sightings;
            first = Math.min(first, other.first);
            last = Math.max(last, other.last);
            if (other.bestQuality > bestQuality) {
                bestQuality = other.bestQuality;
                bestPicture = other.bestPicture;
                bestTime = other.bestTime;
                bestBox = other.bestBox;
            }
            other.colours.forEach((name, weight) -> colours.merge(name, weight, Float::sum));
        }
    }

    void add(Frame frame, double time, Box box, PlateReader.Reading reading) {
        float weight = box.score() * Math.min(1f, box.width() / FULL_WEIGHT_WIDTH);
        String reads = PlateText.decode(reading.characters(), reading.regions()).text();
        Track track = match(time, box, reads);
        if (track == null) {
            track = new Track(reading, time);
            tracks.add(track);
        }
        add(track.characters, reading.characters(), weight);
        add(track.regions, reading.regions(), weight);
        track.sightings++;
        track.last = time;
        track.lastBox = box;

        // The clearest sighting gives the picture shown to the user: sure of its characters, and big.
        double quality = meanTopProbability(reading) * box.width();
        if (quality > track.bestQuality) {
            track.bestQuality = quality;
            int marginX = Math.round(box.width() * 0.25f);
            int marginY = Math.round(box.height() * 0.6f);
            track.bestPicture = ImageOps.crop(frame,
                    Math.round(box.x1()) - marginX, Math.round(box.y1()) - marginY,
                    Math.round(box.x2()) + marginX, Math.round(box.y2()) + marginY);
            track.bestTime = time;
            track.bestBox = new float[] {
                box.x1() / frame.width(), box.y1() / frame.height(), box.x2() / frame.width(), box.y2() / frame.height(),
            };
        }
        String colour = CarColour.name(frame, box);
        if (colour != null) track.colours.merge(colour, weight, Float::sum);
    }

    /** Every plate seen, in the order they appeared. */
    List<PlateResult> results() {
        List<Track> merged = new ArrayList<>(tracks);
        merged.sort(Comparator.comparingDouble(track -> track.first));
        for (int i = 0; i < merged.size(); i++) {
            for (int j = merged.size() - 1; j > i; j--) {
                Track a = merged.get(i);
                Track b = merged.get(j);
                boolean nearInTime = b.first - a.last <= MERGE_GAP_SECONDS && a.first - b.last <= MERGE_GAP_SECONDS;
                if (nearInTime && similar(a.text(), b.text())) {
                    a.absorb(b);
                    merged.remove(j);
                }
            }
        }
        List<PlateResult> results = new ArrayList<>();
        for (Track track : merged) {
            PlateText.Decoded decoded = PlateText.decode(track.characters, track.regions);
            if (decoded.text().length() < 2) continue; // not a plate's worth of characters
            String colour = track.colours.entrySet().stream()
                    .max(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse(null);
            results.add(new PlateResult(
                    decoded.text(), PlateText.display(decoded.text(), decoded.region()), decoded.confidence(),
                    decoded.region(), track.first, track.last, track.bestTime, track.sightings, colour,
                    track.bestPicture, track.bestBox));
        }
        return results;
    }

    private Track match(double time, Box box, String reads) {
        Track best = null;
        double bestDistance = Double.MAX_VALUE;
        for (Track track : tracks) {
            if (time - track.last > MAX_GAP_SECONDS) continue;
            boolean same = near(track.lastBox, box) || (reads.length() >= 5 && similar(reads, track.text()));
            if (!same) continue;
            double distance = Math.hypot(track.lastBox.centreX() - box.centreX(), track.lastBox.centreY() - box.centreY());
            if (distance < bestDistance) {
                best = track;
                bestDistance = distance;
            }
        }
        return best;
    }

    /** Overlapping, or moved less than a plate-width or so since the last sample. */
    static boolean near(Box a, Box b) {
        if (a.iou(b) > 0.1f) return true;
        float width = Math.max(a.width(), b.width());
        return Math.abs(a.centreX() - b.centreX()) < 1.5f * width && Math.abs(a.centreY() - b.centreY()) < width;
    }

    static boolean similar(String a, String b) {
        return Math.min(a.length(), b.length()) >= 4 && PlateText.distance(a, b) <= 2;
    }

    private static double meanTopProbability(PlateReader.Reading reading) {
        double sum = 0;
        int count = 0;
        for (float[] slot : reading.characters()) {
            int best = PlateText.argmax(slot);
            if (best == PlateReader.PAD) continue;
            sum += slot[best];
            count++;
        }
        return count > 0 ? sum / count : 0;
    }

    private static void add(float[][] into, float[][] values, float weight) {
        for (int i = 0; i < into.length; i++) add(into[i], values[i], weight);
    }

    private static void add(float[] into, float[] values, float weight) {
        for (int i = 0; i < into.length; i++) into[i] += values[i] * weight;
    }
}

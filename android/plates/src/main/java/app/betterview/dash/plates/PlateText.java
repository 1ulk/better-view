package app.betterview.dash.plates;

/**
 * Turning the reader's probabilities into a plate's text.
 *
 * British plates have a fixed shape: since 2001 two letters, two digits,
 * three letters ("AB12 CDE"); before that "A123 BCD" (prefix) or "ABC 123D"
 * (suffix). When the reader says a plate is British, the shape that fits its
 * probabilities best is chosen and each position limited to a letter or a
 * digit, which fixes the classic confusions (O/0, I/1, B/8, S/5).
 */
final class PlateText {

    static final int UNITED_KINGDOM = java.util.Arrays.asList(PlateReader.REGIONS).indexOf("United Kingdom");
    /** The 7-character British shapes, as true = letter, false = digit: current, prefix, suffix. */
    private static final boolean[][] UK_SHAPES = {
        {true, true, false, false, true, true, true},
        {true, false, false, false, true, true, true},
        {true, true, true, false, false, false, true},
    };

    record Decoded(String text, float confidence, String region) {}

    private PlateText() {}

    /** The most likely text, with how sure the reader is (0–1, averaged over the characters). */
    static Decoded decode(float[][] characters, float[] regions) {
        int region = argmax(regions);
        int[] best = new int[characters.length];
        int length = 0;
        for (int slot = 0; slot < characters.length; slot++) {
            best[slot] = argmax(characters[slot]);
            if (best[slot] != PlateReader.PAD) length = slot + 1;
        }
        boolean[] shape = region == UNITED_KINGDOM && length == 7 ? likeliestUkShape(characters, best) : null;
        if (shape != null) {
            for (int slot = 0; slot < shape.length; slot++) best[slot] = bestOfKind(characters[slot], shape[slot]);
        }
        StringBuilder text = new StringBuilder();
        float confidence = 0;
        for (int slot = 0; slot < length; slot++) {
            if (best[slot] == PlateReader.PAD) continue;
            text.append(PlateReader.ALPHABET.charAt(best[slot]));
            confidence += share(characters[slot], best[slot]);
        }
        return new Decoded(text.toString(), text.length() > 0 ? confidence / text.length() : 0, PlateReader.REGIONS[region]);
    }

    /** British plates spaced the way they're printed ("AB12 CDE", "A123 BCD", "ABC 123D"); others as read. */
    static String display(String text, String region) {
        if (!region.equals("United Kingdom")) return text;
        if (text.matches("[A-Z]{2}[0-9]{2}[A-Z]{3}|[A-Z][0-9]{3}[A-Z]{3}")) return text.substring(0, 4) + " " + text.substring(4);
        if (text.matches("[A-Z]{3}[0-9]{3}[A-Z]")) return text.substring(0, 3) + " " + text.substring(3);
        return text;
    }

    /** How many characters differ, counting insertions and deletions (Levenshtein distance). */
    static int distance(String a, String b) {
        int[] previous = new int[b.length() + 1];
        int[] current = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) previous[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            current[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int substitution = previous[j - 1] + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1);
                current[j] = Math.min(substitution, Math.min(previous[j], current[j - 1]) + 1);
            }
            int[] swap = previous;
            previous = current;
            current = swap;
        }
        return previous[b.length()];
    }

    /**
     * The British shape the probabilities favour most (by the product of each
     * position's best letter or digit), among those the plain reading already
     * mostly fits (5 of 7 positions); null if none does.
     */
    private static boolean[] likeliestUkShape(float[][] characters, int[] best) {
        boolean[] likeliest = null;
        double bestScore = Double.NEGATIVE_INFINITY;
        for (boolean[] shape : UK_SHAPES) {
            int fits = 0;
            double score = 0;
            for (int slot = 0; slot < shape.length; slot++) {
                if (best[slot] != PlateReader.PAD && isLetter(best[slot]) == shape[slot]) fits++;
                score += Math.log(Math.max(1e-9, share(characters[slot], bestOfKind(characters[slot], shape[slot]))));
            }
            if (fits >= 5 && score > bestScore) {
                likeliest = shape;
                bestScore = score;
            }
        }
        return likeliest;
    }

    private static int bestOfKind(float[] probabilities, boolean letter) {
        int best = -1;
        for (int i = 0; i < probabilities.length; i++) {
            if (i == PlateReader.PAD || isLetter(i) != letter) continue;
            if (best == -1 || probabilities[i] > probabilities[best]) best = i;
        }
        return best;
    }

    private static boolean isLetter(int index) {
        return Character.isLetter(PlateReader.ALPHABET.charAt(index));
    }

    /** The chosen character's share of the position's total (the totals are sums over several sightings). */
    private static float share(float[] probabilities, int chosen) {
        float total = 0;
        for (float p : probabilities) total += p;
        return total > 0 ? probabilities[chosen] / total : 0;
    }

    static int argmax(float[] values) {
        int best = 0;
        for (int i = 1; i < values.length; i++) if (values[i] > values[best]) best = i;
        return best;
    }
}

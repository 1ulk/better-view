package app.betterview.dash.plates;

/** Made-up reader outputs for tests: probabilities that spell a given plate. */
final class Readings {

    private Readings() {}

    /** A reading of `text` with `certainty` on each character (the rest spread over the alphabet). */
    static PlateReader.Reading of(String text, float certainty, String region) {
        int slots = 10;
        int alphabet = PlateReader.ALPHABET.length();
        float[][] characters = new float[slots][alphabet];
        for (int slot = 0; slot < slots; slot++) {
            int chosen = slot < text.length() ? PlateReader.ALPHABET.indexOf(text.charAt(slot)) : PlateReader.PAD;
            for (int i = 0; i < alphabet; i++) characters[slot][i] = (1 - certainty) / (alphabet - 1);
            characters[slot][chosen] = certainty;
        }
        float[] regions = new float[PlateReader.REGIONS.length];
        regions[java.util.Arrays.asList(PlateReader.REGIONS).indexOf(region)] = 1;
        return new PlateReader.Reading(characters, regions);
    }

    /** Like `of`, but one position split between two characters. */
    static PlateReader.Reading torn(String text, int slot, char a, float pa, char b, float pb, String region) {
        PlateReader.Reading reading = of(text, 0.9f, region);
        float[] probabilities = reading.characters()[slot];
        java.util.Arrays.fill(probabilities, 0.001f);
        probabilities[PlateReader.ALPHABET.indexOf(a)] = pa;
        probabilities[PlateReader.ALPHABET.indexOf(b)] = pb;
        return reading;
    }
}

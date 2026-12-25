package app.betterview.dash;

import android.media.Image;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;

import app.betterview.dash.plates.Frame;
import app.betterview.dash.plates.PlateScanner;

/**
 * A clip's frames, decoded in order with the phone's hardware video decoder.
 * Frames the scanner wants are read straight from the decoder's YUV output;
 * nothing is converted to a bitmap.
 */
final class VideoFrames implements PlateScanner.FrameSource {

    private static final long WAIT_US = 10_000;

    private final File file;
    private final double durationSeconds;

    VideoFrames(File file) throws IOException {
        this.file = file;
        MediaExtractor extractor = open();
        try {
            MediaFormat format = extractor.getTrackFormat(extractor.getSampleTrackIndex());
            durationSeconds = format.containsKey(MediaFormat.KEY_DURATION) ? format.getLong(MediaFormat.KEY_DURATION) / 1e6 : 0;
        } finally {
            extractor.release();
        }
    }

    @Override
    public double durationSeconds() {
        return durationSeconds;
    }

    @Override
    public void play(PlateScanner.Visitor visitor) throws Exception {
        MediaExtractor extractor = open();
        MediaFormat format = extractor.getTrackFormat(extractor.getSampleTrackIndex());
        int width = format.getInteger(MediaFormat.KEY_WIDTH);
        int height = format.getInteger(MediaFormat.KEY_HEIGHT);
        MediaCodec decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
        format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
        decoder.configure(format, null, null, 0);
        decoder.start();
        try {
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean inputDone = false;
            while (!visitor.stopped()) {
                if (!inputDone) {
                    int input = decoder.dequeueInputBuffer(WAIT_US);
                    if (input >= 0) {
                        int size = extractor.readSampleData(decoder.getInputBuffer(input), 0);
                        if (size < 0) {
                            decoder.queueInputBuffer(input, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inputDone = true;
                        } else {
                            decoder.queueInputBuffer(input, 0, size, extractor.getSampleTime(), 0);
                            extractor.advance();
                        }
                    }
                }
                int output = decoder.dequeueOutputBuffer(info, WAIT_US);
                if (output < 0) continue;
                double seconds = info.presentationTimeUs / 1e6;
                if (info.size > 0 && visitor.wants(seconds)) {
                    try (Image image = decoder.getOutputImage(output)) {
                        if (image != null) visitor.frame(new YuvFrame(image, width, height), seconds);
                    }
                }
                decoder.releaseOutputBuffer(output, false);
                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
            }
        } finally {
            decoder.stop();
            decoder.release();
            extractor.release();
        }
    }

    private MediaExtractor open() throws IOException {
        MediaExtractor extractor = new MediaExtractor();
        extractor.setDataSource(file.getAbsolutePath());
        for (int track = 0; track < extractor.getTrackCount(); track++) {
            String mime = extractor.getTrackFormat(track).getString(MediaFormat.KEY_MIME);
            if (mime != null && mime.startsWith("video/")) {
                extractor.selectTrack(track);
                return extractor;
            }
        }
        extractor.release();
        throw new IOException("no video in " + file.getName());
    }

    /**
     * A decoded frame from the decoder's YUV 4:2:0 planes (BT.601, video
     * range). The planes are copied into arrays once (a few milliseconds):
     * reading the decoder's buffers a pixel at a time was a third of the scan.
     */
    private static final class YuvFrame implements Frame {
        private final byte[] y;
        private final byte[] u;
        private final byte[] v;
        private final int yRow;
        private final int uvRow;
        private final int uvPixel;
        private final int width;
        private final int height;

        YuvFrame(Image image, int width, int height) {
            Image.Plane[] planes = image.getPlanes();
            this.y = copy(planes[0].getBuffer());
            this.u = copy(planes[1].getBuffer());
            this.v = copy(planes[2].getBuffer());
            this.yRow = planes[0].getRowStride();
            this.uvRow = planes[1].getRowStride();
            this.uvPixel = planes[1].getPixelStride();
            this.width = Math.min(width, image.getWidth());
            this.height = Math.min(height, image.getHeight());
        }

        private static byte[] copy(ByteBuffer plane) {
            ByteBuffer source = plane.duplicate();
            source.rewind();
            byte[] bytes = new byte[source.remaining()];
            source.get(bytes);
            return bytes;
        }

        @Override
        public int width() {
            return width;
        }

        @Override
        public int height() {
            return height;
        }

        @Override
        public int rgb(int x, int row) {
            int luma = 1192 * Math.max(0, (y[row * yRow + x] & 0xFF) - 16);
            int chroma = (row >> 1) * uvRow + (x >> 1) * uvPixel;
            int cb = (u[chroma] & 0xFF) - 128;
            int cr = (v[chroma] & 0xFF) - 128;
            int r = clamp((luma + 1634 * cr) >> 10);
            int g = clamp((luma - 833 * cr - 400 * cb) >> 10);
            int b = clamp((luma + 2066 * cb) >> 10);
            return (r << 16) | (g << 8) | b;
        }

        private static int clamp(int value) {
            return value < 0 ? 0 : Math.min(255, value);
        }
    }
}

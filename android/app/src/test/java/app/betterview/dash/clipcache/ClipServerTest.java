package app.betterview.dash.clipcache;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/** The clip cache against a fake camera that, like a real one, pads its files and answers slowly. */
public class ClipServerTest {

    private static final int LENGTH = 3 * 1024 * 1024;
    private static final int PADDED = 4 * 1024 * 1024;

    private final byte[] clip = new byte[LENGTH];
    private final List<String> cameraRanges = new CopyOnWriteArrayList<>();
    private ServerSocket camera;
    private File folder;
    private ClipCache cache;
    private ClipServer server;

    @Before
    public void setUp() throws IOException {
        new Random(7).nextBytes(clip);
        camera = new ServerSocket(0, 16, InetAddress.getLoopbackAddress());
        Thread cameraThread = new Thread(() -> {
            while (!camera.isClosed()) {
                try {
                    Socket client = camera.accept();
                    new Thread(() -> answer(client)).start();
                } catch (IOException closed) {
                    return;
                }
            }
        });
        cameraThread.setDaemon(true);
        cameraThread.start();

        folder = Files.createTempDirectory("clips").toFile();
        cache = new ClipCache(folder, 64L * 1024 * 1024);
        server = new ClipServer(cache);
    }

    /** One request to the fake camera: a byte range of the padded file, like nginx on a real one. */
    private void answer(Socket socket) {
        try (Socket client = socket; OutputStream out = client.getOutputStream()) {
            BufferedReader in = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1));
            String path = in.readLine().split(" ")[1];
            String range = null;
            for (String line = in.readLine(); line != null && !line.isEmpty(); line = in.readLine()) {
                if (line.toLowerCase().startsWith("range:")) range = line.substring(6).trim();
            }
            cameraRanges.add(path + " " + range);
            Matcher matcher = Pattern.compile("bytes=(\\d+)-(\\d*)").matcher(range == null ? "" : range);
            long start = 0;
            long end = PADDED - 1;
            if (matcher.matches()) {
                start = Long.parseLong(matcher.group(1));
                if (!matcher.group(2).isEmpty()) end = Long.parseLong(matcher.group(2));
            }
            sleep(20); // the camera is slow to answer
            String head = "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes " + start + "-" + end + "/" + PADDED
                    + "\r\nContent-Length: " + (end - start + 1) + "\r\nConnection: close\r\n\r\n";
            out.write(head.getBytes(StandardCharsets.ISO_8859_1));
            byte[] chunk = new byte[16 * 1024];
            for (long position = start; position <= end; ) {
                int count = (int) Math.min(chunk.length, end - position + 1);
                for (int i = 0; i < count; i++) {
                    long at = position + i;
                    chunk[i] = at < LENGTH ? clip[(int) at] : 0; // padding past the real clip
                }
                out.write(chunk, 0, count);
                position += count;
                sleep(1); // stream at a few MB/s, like the camera, not all at once
            }
        } catch (IOException clientWentAway) {
            // The cache moved on to another part of the file.
        }
    }

    @After
    public void tearDown() throws IOException {
        server.close();
        camera.close();
        for (File file : folder.listFiles()) file.delete();
        folder.delete();
    }

    @Test
    public void playsTheWholeClipAndNotThePadding() throws Exception {
        byte[] body = fetch(clipUrl("GRMN0001.MP4"), null);
        assertArrayEquals(clip, body);
    }

    @Test
    public void jumpsStraightToTheIndexAtTheEnd() throws Exception {
        String tail = "bytes=" + (LENGTH - 1000) + "-";
        byte[] body = fetch(clipUrl("GRMN0002.MP4"), tail);
        assertArrayEquals(Arrays.copyOfRange(clip, LENGTH - 1000, LENGTH), body);
        assertEquals("/DCIM/GRMN0002.MP4 bytes=" + (LENGTH - 1000) + "-", cameraRanges.get(0));
    }

    @Test
    public void servesReplaysFromThePhone() throws Exception {
        String url = clipUrl("GRMN0003.MP4");
        fetch(url, null);
        waitUntilComplete(url);
        int requests = cameraRanges.size();

        byte[] middle = fetch(url, "bytes=1000-1999");
        assertArrayEquals(Arrays.copyOfRange(clip, 1000, 2000), middle);
        assertEquals(requests, cameraRanges.size());
    }

    @Test
    public void opensAnotherClipWithoutTheFirstStillDownloading() throws Exception {
        String first = clipUrl("GRMN0004.MP4");
        fetch(first, "bytes=0-99");
        ClipDownload firstDownload = cache.get(cameraUrl("GRMN0004.MP4"), LENGTH);
        assertFalse(firstDownload.isComplete());

        fetch(clipUrl("GRMN0005.MP4"), "bytes=0-99");
        long requestsForFirst = requestsFor("GRMN0004");
        sleep(200);
        assertEquals(requestsForFirst, requestsFor("GRMN0004"));
        assertFalse(firstDownload.file.exists()); // half a clip isn't worth keeping
    }

    private long requestsFor(String name) {
        return cameraRanges.stream().filter(range -> range.startsWith("/DCIM/" + name)).count();
    }

    @Test
    public void keepsAClipThatIsStillBeingPlayedWhenAnotherIsOpened() throws Exception {
        ClipDownload playing = cache.get(cameraUrl("GRMN0007.MP4"), LENGTH);
        playing.addReader(); // a player is mid-request
        cache.get(cameraUrl("GRMN0008.MP4"), LENGTH);
        assertTrue(cache.get(cameraUrl("GRMN0007.MP4"), LENGTH) == playing);

        // Once that player lets go, and the viewer has moved on, it's set aside.
        cache.get(cameraUrl("GRMN0008.MP4"), LENGTH);
        playing.removeReader();
        cache.readerFinished(playing);
        assertFalse(cache.get(cameraUrl("GRMN0007.MP4"), LENGTH) == playing);
    }

    @Test
    public void knowsWhichClipsAreFullyOnThePhone() throws Exception {
        String url = clipUrl("GRMN0009.MP4");
        assertFalse(cache.isCached(cameraUrl("GRMN0009.MP4"), LENGTH));
        fetch(url, "bytes=0-99");
        assertFalse(cache.isCached(cameraUrl("GRMN0009.MP4"), LENGTH)); // only part of it yet
        fetch(url, null);
        waitUntilComplete(url);
        assertTrue(cache.isCached(cameraUrl("GRMN0009.MP4"), LENGTH));
    }

    @Test
    public void stopsWaitingAtOnceWhenTheCameraGoes() throws Exception {
        ClipDownload download = cache.get(cameraUrl("GRMN0010.MP4"), LENGTH);
        download.prioritize(0);
        Thread goes = new Thread(() -> {
            sleep(30);
            cache.cameraGone();
        });
        goes.start();
        long started = System.currentTimeMillis();
        try {
            download.awaitComplete((bytes, total) -> {});
            org.junit.Assert.fail("should have failed");
        } catch (IOException expected) {
            assertTrue(expected.getMessage().contains("Wi-Fi went off"));
        }
        assertTrue(System.currentTimeMillis() - started < 2000);
        goes.join(); // the half-downloaded copy is deleted as the camera goes
        assertFalse(download.file.exists());
    }

    @Test
    public void forgettingAClipDeletesItsCopy() throws Exception {
        String url = clipUrl("GRMN0006.MP4");
        fetch(url, null);
        waitUntilComplete(url);
        ClipDownload download = cache.get(cameraUrl("GRMN0006.MP4"), LENGTH);
        assertTrue(download.file.exists());

        cache.forget(cameraUrl("GRMN0006.MP4"));
        assertFalse(download.file.exists());
    }

    @Test
    public void forgettingAClipAfterRestartDeletesItsCopy() throws Exception {
        String url = clipUrl("GRMN0011.MP4");
        fetch(url, null);
        waitUntilComplete(url);
        String cameraUrl = cameraUrl("GRMN0011.MP4");
        File copy = cache.get(cameraUrl, LENGTH).file;
        File marker = new File(folder, copy.getName().replace(".mp4", ".done"));
        assertTrue(copy.exists());
        assertTrue(marker.exists());

        ClipCache restarted = new ClipCache(folder, 64L * 1024 * 1024);
        restarted.forget(cameraUrl, LENGTH);
        assertFalse(copy.exists());
        assertFalse(marker.exists());
    }

    @Test
    public void rejectsMissingWrongTokensAndHostileOrigins() throws Exception {
        String valid = clipUrl("GRMN0012.MP4");
        assertEquals(401, responseCode(valid.replaceAll("&token=[^&]*", "")));
        assertEquals(401, responseCode(valid.replaceAll("token=[^&]*", "token=wrong")));
        assertEquals(403, responseCode(valid, "https://example.com", "OPTIONS"));
        assertEquals(204, responseCode(valid, "http://localhost", "OPTIONS"));
        assertTrue(cameraRanges.isEmpty());
    }

    @Test
    public void rejectsMimeHeaderInjectionAndUnsupportedUrls() throws Exception {
        String valid = clipUrl("GRMN0013.MP4");
        assertEquals(400, responseCode(valid + "&type=text%2Fplain%0D%0AX-Evil%3A+yes"));
        String file = "http://127.0.0.1:" + server.port() + "/clip?url="
                + URLEncoder.encode("file:///etc/passwd", "UTF-8") + "&length=" + LENGTH
                + "&token=" + URLEncoder.encode(server.token(), "UTF-8");
        assertEquals(400, responseCode(file));
        assertTrue(cameraRanges.isEmpty());
    }

    private void waitUntilComplete(String proxyUrl) throws Exception {
        String camera = proxyUrl.substring(proxyUrl.indexOf("url=") + 4, proxyUrl.indexOf("&length"));
        ClipDownload download = cache.get(java.net.URLDecoder.decode(camera, "UTF-8"), LENGTH);
        for (int i = 0; i < 200 && !download.isComplete(); i++) sleep(20);
        assertTrue(download.isComplete());
    }

    private String cameraUrl(String name) {
        return "http://127.0.0.1:" + camera.getLocalPort() + "/DCIM/" + name;
    }

    private String clipUrl(String name) throws IOException {
        return "http://127.0.0.1:" + server.port() + "/clip?url=" + URLEncoder.encode(cameraUrl(name), "UTF-8")
                + "&length=" + LENGTH + "&token=" + URLEncoder.encode(server.token(), "UTF-8");
    }

    private static int responseCode(String url) throws IOException {
        return responseCode(url, null, "GET");
    }

    private static int responseCode(String url, String origin, String method) throws IOException {
        URL target = new URL(url);
        try (Socket socket = new Socket(target.getHost(), target.getPort());
                OutputStream out = socket.getOutputStream();
                BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.ISO_8859_1))) {
            StringBuilder request = new StringBuilder()
                    .append(method).append(' ').append(target.getFile()).append(" HTTP/1.1\r\n")
                    .append("Host: ").append(target.getHost()).append("\r\n");
            if (origin != null) request.append("Origin: ").append(origin).append("\r\n");
            request.append("Connection: close\r\n\r\n");
            out.write(request.toString().getBytes(StandardCharsets.ISO_8859_1));
            out.flush();
            String status = in.readLine();
            if (status == null) throw new IOException("no HTTP response");
            return Integer.parseInt(status.split(" ")[1]);
        }
    }

    private static byte[] fetch(String url, String range) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        if (range != null) connection.setRequestProperty("Range", range);
        try (InputStream in = connection.getInputStream()) {
            assertEquals(range == null ? 200 : 206, connection.getResponseCode());
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int read; (read = in.read(buffer)) != -1; ) body.write(buffer, 0, read);
            return body.toByteArray();
        } finally {
            connection.disconnect();
        }
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        }
    }
}

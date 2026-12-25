package app.betterview.dash.clipcache;

import java.io.BufferedReader;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.MalformedURLException;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import android.util.Log;

/**
 * A tiny HTTP server on 127.0.0.1 that plays clips to the WebView's video
 * player out of the ClipCache, answering byte-range requests as the bytes
 * arrive from the camera.
 *
 * Request: GET /clip?url=<camera URL>&length=<real size>&token=<per-process secret>[&type=<MIME>]
 * The token and the WebView's exact origin are both required. This stops other
 * websites and local processes from using the app as an unauthenticated proxy.
 */
public final class ClipServer implements Closeable {

    /** How long a player request may wait for bytes before giving up. */
    private static final long READ_TIMEOUT_MS = 60_000;
    private static final String TAG = "ClipCache";
    private static final String APP_ORIGIN = "http://localhost";
    private static final Pattern MIME = Pattern.compile("[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+");
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");

    private final ClipCache cache;
    private final ServerSocket server;
    private final String token = newToken();
    private final ExecutorService connections = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "ClipServer");
        thread.setDaemon(true);
        return thread;
    });

    public ClipServer(ClipCache cache) throws IOException {
        this.cache = cache;
        // IPv4 explicitly: Android's default loopback is ::1, which refuses the player's 127.0.0.1 connections.
        this.server = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
        Thread acceptor = new Thread(this::accept, "ClipServer-accept");
        acceptor.setDaemon(true);
        acceptor.start();
    }

    public int port() {
        return server.getLocalPort();
    }

    public String token() {
        return token;
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder hex = new StringBuilder(64);
        for (byte value : bytes) hex.append(String.format(java.util.Locale.ROOT, "%02x", value));
        return hex.toString();
    }

    private boolean isAuthorized(String candidate) {
        return candidate != null && MessageDigest.isEqual(
                token.getBytes(StandardCharsets.UTF_8), candidate.getBytes(StandardCharsets.UTF_8));
    }

    private static boolean isHttpUrl(String value) {
        try {
            String protocol = new URL(value).getProtocol();
            return protocol.equals("http") || protocol.equals("https");
        } catch (MalformedURLException invalid) {
            return false;
        }
    }

    @Override
    public void close() throws IOException {
        server.close();
        connections.shutdownNow();
    }

    private void accept() {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                connections.execute(() -> serve(socket));
            } catch (IOException closed) {
                return;
            }
        }
    }

    private void serve(Socket socket) {
        try (Socket client = socket;
                OutputStream out = client.getOutputStream()) {
            client.setSoTimeout(10_000);
            BufferedReader in = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1));
            String requestLine = in.readLine();
            if (requestLine == null) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2 || !parts[1].startsWith("/clip?")) {
                respond(out, "404 Not Found", "text/plain", 0, null);
                return;
            }

            Map<String, String> query;
            try {
                query = parseQuery(parts[1].substring("/clip?".length()));
            } catch (IllegalArgumentException badEncoding) {
                respond(out, "400 Bad Request", "text/plain", 0, null);
                return;
            }
            // Authenticate before reading headers, so unwanted clients cannot hold a thread open.
            if (!isAuthorized(query.get("token"))) {
                respond(out, "401 Unauthorized", "text/plain", 0, null);
                return;
            }

            Map<String, String> headers = new HashMap<>();
            for (int count = 0; ; count++) {
                if (count > 50) {
                    respond(out, "431 Request Header Fields Too Large", "text/plain", 0, null);
                    return;
                }
                String line = in.readLine();
                if (line == null) return;
                if (line.isEmpty()) break;
                if (line.length() > 8192) {
                    respond(out, "431 Request Header Fields Too Large", "text/plain", 0, null);
                    return;
                }
                int colon = line.indexOf(':');
                if (colon > 0) headers.put(line.substring(0, colon).trim().toLowerCase(), line.substring(colon + 1).trim());
            }
            String origin = headers.get("origin");
            if (origin != null && !APP_ORIGIN.equals(origin)) {
                respond(out, "403 Forbidden", "text/plain", 0, null);
                return;
            }
            if (parts[0].equals("OPTIONS")) {
                // The WebView's pre-flight check before a fetch with a Range header.
                respond(out, "204 No Content", "text/plain", 0,
                        "Access-Control-Allow-Headers: Range\r\nAccess-Control-Allow-Methods: GET, HEAD");
                return;
            }
            if (!parts[0].equals("GET") && !parts[0].equals("HEAD")) {
                respond(out, "405 Method Not Allowed", "text/plain", 0, "Allow: GET, HEAD, OPTIONS");
                return;
            }

            String url = query.get("url");
            long length = parseLong(query.get("length"), -1);
            String type = query.containsKey("type") ? query.get("type") : "video/mp4";
            if (url == null || length <= 0 || !MIME.matcher(type).matches() || !isHttpUrl(url)) {
                respond(out, "400 Bad Request", "text/plain", 0, null);
                return;
            }

            long start = 0;
            long end = length - 1;
            boolean partial = false;
            Matcher range = RANGE.matcher(headers.getOrDefault("range", ""));
            if (range.matches()) {
                partial = true;
                if (range.group(1).isEmpty()) {
                    start = Math.max(0, length - parseLong(range.group(2), 0)); // "bytes=-N": the last N bytes
                } else {
                    start = parseLong(range.group(1), 0);
                    if (!range.group(2).isEmpty()) end = Math.min(end, parseLong(range.group(2), end));
                }
            }
            if (start >= length || start > end) {
                respond(out, "416 Range Not Satisfiable", type, 0, "Content-Range: bytes */" + length);
                return;
            }

            ClipDownload download = cache.get(url, length);
            download.addReader();
            long position = start;
            try {
                download.prioritize(start); // the newest request decides what's fetched next
                String status = partial ? "206 Partial Content" : "200 OK";
                String contentRange = partial ? "Content-Range: bytes " + start + "-" + end + "/" + length : null;
                respond(out, status, type, end - start + 1, contentRange);
                if (parts[0].equals("HEAD")) return;

                byte[] buffer = new byte[64 * 1024];
                while (position <= end) {
                    int read = download.read(position, buffer, (int) Math.min(buffer.length, end - position + 1), READ_TIMEOUT_MS);
                    out.write(buffer, 0, read);
                    position += read;
                }
                out.flush();
            } finally {
                download.removeReader();
                cache.readerFinished(download);
                Log.i(TAG, url.substring(url.lastIndexOf('/') + 1) + " " + start + "-" + end + ": served "
                        + (position - start) + " bytes");
            }
        } catch (IOException | InterruptedException playerWentAway) {
            // The player cancels requests all the time (seeking, closing); nothing to do.
            Log.i(TAG, "player request ended: " + playerWentAway.getMessage());
        }
    }

    private static void respond(OutputStream out, String status, String type, long length, String extraHeader)
            throws IOException {
        StringBuilder head = new StringBuilder()
                .append("HTTP/1.1 ").append(status).append("\r\n")
                .append("Content-Type: ").append(type).append("\r\n")
                .append("Content-Length: ").append(length).append("\r\n")
                .append("Accept-Ranges: bytes\r\n")
                .append("Access-Control-Allow-Origin: ").append(APP_ORIGIN).append("\r\n")
                .append("Vary: Origin\r\n")
                .append("Connection: close\r\n");
        if (extraHeader != null) head.append(extraHeader).append("\r\n");
        head.append("\r\n");
        out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
        out.flush();
    }

    private static Map<String, String> parseQuery(String query) {
        Map<String, String> values = new HashMap<>();
        for (String pair : query.split("&")) {
            int equals = pair.indexOf('=');
            if (equals <= 0) continue;
            try {
                values.put(pair.substring(0, equals), URLDecoder.decode(pair.substring(equals + 1), "UTF-8"));
            } catch (java.io.UnsupportedEncodingException impossible) {
                throw new IllegalStateException(impossible);
            }
        }
        return values;
    }

    private static long parseLong(String value, long fallback) {
        try {
            return value == null ? fallback : Long.parseLong(value);
        } catch (NumberFormatException notANumber) {
            return fallback;
        }
    }
}

package com.pedro.dungeontable;

import android.content.Context;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Plugin nativo Capacitor para red LAN real por sockets TCP en Wi-Fi local / hotspot.
 * Registrado en MainActivity para exponer window.Capacitor.Plugins.DungeonLanSocket.
 */
@CapacitorPlugin(name = "DungeonLanSocket")
public class DungeonLanSocketPlugin extends Plugin {

    private static final int DEFAULT_PORT = 7777;
    private static final int DEFAULT_MAX_PLAYERS = 10;
    private static final int CONNECT_TIMEOUT_MS = 6000;
    private static final int IO_BUFFER_SIZE = 65536;

    private final ExecutorService ioExecutor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, ClientSession> hostClients = new ConcurrentHashMap<>();
    private final AtomicBoolean hosting = new AtomicBoolean(false);
    private final AtomicBoolean clientConnected = new AtomicBoolean(false);
    private final AtomicInteger clientIdSeq = new AtomicInteger(1);

    private volatile ServerSocket serverSocket;
    private volatile int activeHostPort = DEFAULT_PORT;
    private volatile int activeMaxPlayers = DEFAULT_MAX_PLAYERS;
    private volatile String activeRoomCode = "";

    private volatile Socket clientSocket;
    private volatile BufferedWriter clientWriter;
    private final Object clientWriteLock = new Object();

    private static final class ClientSession {
        final String id;
        final String address;
        final Socket socket;
        final BufferedWriter writer;
        final Object writeLock = new Object();

        ClientSession(String id, String address, Socket socket, BufferedWriter writer) {
            this.id = id;
            this.address = address;
            this.socket = socket;
            this.writer = writer;
        }

        void closeQuietly() {
            try {
                writer.close();
            } catch (Exception ignored) {}
            try {
                socket.close();
            } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void getLocalIp(PluginCall call) {
        ioExecutor.execute(() -> {
            try {
                JSObject result = buildLocalIpPayload();
                call.resolve(result);
            } catch (Exception ex) {
                call.reject("No se pudo detectar la IP local del dispositivo.", ex);
            }
        });
    }

    @PluginMethod
    public void getLocalIpAddress(PluginCall call) {
        getLocalIp(call);
    }

    @PluginMethod
    public void startHost(PluginCall call) {
        int port = call.getInt("port", DEFAULT_PORT);
        int maxPlayers = Math.max(1, Math.min(10, call.getInt("maxPlayers", DEFAULT_MAX_PLAYERS)));
        String roomCode = call.getString("roomCode", "");

        if (port < 1024 || port > 65535) {
            call.reject("Usa un puerto entre 1024 y 65535.");
            return;
        }

        ioExecutor.execute(() -> {
            try {
                stopHostInternal(false);
                disconnectClientInternal(false);

                ServerSocket ss = new ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new InetSocketAddress("0.0.0.0", port));

                serverSocket = ss;
                activeHostPort = port;
                activeMaxPlayers = maxPlayers;
                activeRoomCode = roomCode != null ? roomCode : "";
                hosting.set(true);

                JSObject ipPayload = buildLocalIpPayload();
                String localIp = ipPayload.getString("ip", "0.0.0.0");

                startAcceptLoop(ss);

                JSObject res = new JSObject();
                res.put("ip", localIp);
                org.json.JSONArray candidates = ipPayload.optJSONArray("candidates");
                res.put("candidates", candidates != null ? candidates : new JSArray());
                res.put("port", port);
                res.put("maxPlayers", maxPlayers);
                res.put("roomCode", activeRoomCode);
                res.put("active", true);
                call.resolve(res);
            } catch (Exception ex) {
                hosting.set(false);
                String msg = "No se pudo iniciar el servidor LAN en el puerto " + port + ": " + safeErrorMessage(ex);
                emitError(msg, "HOST_START_FAILED");
                call.reject(msg, ex);
            }
        });
    }

    @PluginMethod
    public void startServer(PluginCall call) {
        startHost(call);
    }

    @PluginMethod
    public void stopHost(PluginCall call) {
        ioExecutor.execute(() -> {
            stopHostInternal(true);
            JSObject res = new JSObject();
            res.put("stopped", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void stopServer(PluginCall call) {
        stopHost(call);
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String rawHost = call.getString("host");
        if (rawHost == null || rawHost.trim().isEmpty()) {
            rawHost = call.getString("hostIp", "");
        }
        final String host = rawHost.trim();
        final int port = call.getInt("port", DEFAULT_PORT);
        final String roomCode = call.getString("roomCode", "");

        if (host.isEmpty()) {
            call.reject("Introduce la IP local del máster.");
            return;
        }
        if (port < 1024 || port > 65535) {
            call.reject("Usa un puerto entre 1024 y 65535.");
            return;
        }

        ioExecutor.execute(() -> {
            try {
                stopHostInternal(false);
                disconnectClientInternal(false);

                Socket socket = new Socket();
                socket.setTcpNoDelay(true);
                socket.connect(new InetSocketAddress(host, port), CONNECT_TIMEOUT_MS);

                BufferedWriter writer = new BufferedWriter(
                    new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8),
                    IO_BUFFER_SIZE
                );

                clientSocket = socket;
                clientWriter = writer;
                clientConnected.set(true);

                startClientReader(socket, host, port);

                String localIp = socket.getLocalAddress() != null
                    ? socket.getLocalAddress().getHostAddress()
                    : buildLocalIpPayload().getString("ip", "");

                JSObject res = new JSObject();
                res.put("connected", true);
                res.put("host", host);
                res.put("port", port);
                res.put("roomCode", roomCode != null ? roomCode : "");
                res.put("localIp", localIp);
                call.resolve(res);
            } catch (Exception ex) {
                clientConnected.set(false);
                String msg = "No se pudo conectar a " + host + ":" + port + " (" + safeErrorMessage(ex) + ").";
                emitError(msg, "CONNECT_FAILED");
                call.reject(msg, ex);
            }
        });
    }

    @PluginMethod
    public void connectClient(PluginCall call) {
        connect(call);
    }

    @PluginMethod
    public void send(PluginCall call) {
        String payload = call.getString("json");
        if (payload == null) {
            payload = call.getString("message", "");
        }
        final String sanitized = sanitizeLine(payload);
        if (sanitized.isEmpty()) {
            call.reject("El mensaje JSON está vacío.");
            return;
        }

        ioExecutor.execute(() -> {
            if (hosting.get()) {
                int sentCount = broadcastToClients(sanitized);
                JSObject res = new JSObject();
                res.put("sent", true);
                res.put("recipients", sentCount);
                call.resolve(res);
                return;
            }

            if (clientConnected.get() && clientSocket != null && !clientSocket.isClosed() && clientWriter != null) {
                try {
                    synchronized (clientWriteLock) {
                        clientWriter.write(sanitized);
                        clientWriter.write('\n');
                        clientWriter.flush();
                    }
                    JSObject res = new JSObject();
                    res.put("sent", true);
                    res.put("recipients", 1);
                    call.resolve(res);
                } catch (Exception ex) {
                    String msg = "Error enviando datos al máster: " + safeErrorMessage(ex);
                    emitError(msg, "SEND_FAILED");
                    disconnectClientInternal(true);
                    call.reject(msg, ex);
                }
                return;
            }

            call.reject("No hay ninguna conexión LAN activa.");
        });
    }

    @PluginMethod
    public void broadcast(PluginCall call) {
        send(call);
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        ioExecutor.execute(() -> {
            boolean wasHosting = hosting.get();
            boolean wasClient = clientConnected.get();
            if (wasHosting) {
                stopHostInternal(true);
            }
            if (wasClient) {
                disconnectClientInternal(true);
            }
            if (!wasHosting && !wasClient) {
                emitDisconnected("closed", null, "idle");
            }
            JSObject res = new JSObject();
            res.put("disconnected", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void disconnectClient(PluginCall call) {
        disconnect(call);
    }

    private void startAcceptLoop(final ServerSocket ss) {
        ioExecutor.execute(() -> {
            while (hosting.get() && !ss.isClosed()) {
                try {
                    Socket socket = ss.accept();
                    if (!hosting.get()) {
                        socket.close();
                        break;
                    }
                    if (hostClients.size() >= activeMaxPlayers) {
                        emitError("Sala llena (" + activeMaxPlayers + " jugadores). Conexión rechazada.", "ROOM_FULL");
                        try {
                            socket.close();
                        } catch (Exception ignored) {}
                        continue;
                    }

                    socket.setTcpNoDelay(true);
                    String clientId = "client-" + clientIdSeq.getAndIncrement();
                    String address = socket.getInetAddress() != null
                        ? socket.getInetAddress().getHostAddress()
                        : "desconocido";

                    BufferedWriter writer = new BufferedWriter(
                        new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8),
                        IO_BUFFER_SIZE
                    );
                    ClientSession session = new ClientSession(clientId, address, socket, writer);
                    hostClients.put(clientId, session);

                    emitClientConnected(session);
                    startHostClientReader(session);
                } catch (IOException ex) {
                    if (hosting.get() && !ss.isClosed()) {
                        emitError("Error aceptando conexión LAN: " + safeErrorMessage(ex), "ACCEPT_ERROR");
                    }
                    break;
                }
            }
        });
    }

    private void startHostClientReader(final ClientSession session) {
        ioExecutor.execute(() -> {
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(session.socket.getInputStream(), StandardCharsets.UTF_8),
                IO_BUFFER_SIZE
            )) {
                String line;
                while (hosting.get() && (line = reader.readLine()) != null) {
                    if (!line.isEmpty()) {
                        JSObject data = new JSObject();
                        data.put("message", line);
                        data.put("json", line);
                        data.put("clientId", session.id);
                        data.put("from", session.address);
                        data.put("role", "host");
                        notifyListeners("message", data);
                    }
                }
            } catch (IOException ex) {
                if (hosting.get() && hostClients.containsKey(session.id)) {
                    emitError("Cliente desconectado (" + session.address + "): " + safeErrorMessage(ex), "CLIENT_IO_ERROR");
                }
            } finally {
                ClientSession removed = hostClients.remove(session.id);
                session.closeQuietly();
                if (removed != null) {
                    emitDisconnected("client-disconnected", session.id, "host");
                }
            }
        });
    }

    private void startClientReader(final Socket socket, final String host, final int port) {
        ioExecutor.execute(() -> {
            String reason = "server-closed";
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8),
                IO_BUFFER_SIZE
            )) {
                String line;
                while (clientConnected.get() && (line = reader.readLine()) != null) {
                    if (!line.isEmpty()) {
                        JSObject data = new JSObject();
                        data.put("message", line);
                        data.put("json", line);
                        data.put("from", host + ":" + port);
                        data.put("role", "client");
                        notifyListeners("message", data);
                    }
                }
            } catch (IOException ex) {
                if (clientConnected.get()) {
                    reason = "io-error";
                    emitError("Se perdió la conexión con el máster: " + safeErrorMessage(ex), "CLIENT_READ_ERROR");
                }
            } finally {
                boolean wasConnected = clientConnected.getAndSet(false);
                closeClientResources();
                if (wasConnected) {
                    emitDisconnected(reason, null, "client");
                }
            }
        });
    }

    private int broadcastToClients(String line) {
        int sent = 0;
        List<ClientSession> failed = new ArrayList<>();
        for (Map.Entry<String, ClientSession> entry : hostClients.entrySet()) {
            ClientSession session = entry.getValue();
            try {
                synchronized (session.writeLock) {
                    session.writer.write(line);
                    session.writer.write('\n');
                    session.writer.flush();
                }
                sent++;
            } catch (IOException ex) {
                failed.add(session);
            }
        }
        for (ClientSession bad : failed) {
            if (hostClients.remove(bad.id) != null) {
                bad.closeQuietly();
                emitDisconnected("write-failed", bad.id, "host");
            }
        }
        return sent;
    }

    private void stopHostInternal(boolean emitEvent) {
        boolean wasHosting = hosting.getAndSet(false);
        ServerSocket ss = serverSocket;
        serverSocket = null;
        if (ss != null) {
            try {
                ss.close();
            } catch (Exception ignored) {}
        }
        for (ClientSession session : hostClients.values()) {
            session.closeQuietly();
        }
        hostClients.clear();
        if (emitEvent && wasHosting) {
            emitDisconnected("host-stopped", null, "host");
        }
    }

    private void disconnectClientInternal(boolean emitEvent) {
        boolean wasConnected = clientConnected.getAndSet(false);
        closeClientResources();
        if (emitEvent && wasConnected) {
            emitDisconnected("client-closed", null, "client");
        }
    }

    private void closeClientResources() {
        BufferedWriter w = clientWriter;
        clientWriter = null;
        Socket s = clientSocket;
        clientSocket = null;
        if (w != null) {
            try {
                w.close();
            } catch (Exception ignored) {}
        }
        if (s != null) {
            try {
                s.close();
            } catch (Exception ignored) {}
        }
    }

    private void emitClientConnected(ClientSession session) {
        JSObject data = new JSObject();
        data.put("clientId", session.id);
        data.put("address", session.address);
        data.put("connectedCount", hostClients.size());
        data.put("clients", buildClientsArray());
        notifyListeners("clientConnected", data);
    }

    private void emitDisconnected(String reason, String clientId, String role) {
        JSObject data = new JSObject();
        data.put("reason", reason);
        data.put("role", role);
        data.put("connectedCount", hostClients.size());
        if (clientId != null) {
            data.put("clientId", clientId);
        }
        data.put("clients", buildClientsArray());
        notifyListeners("disconnected", data);
    }

    private void emitError(String message, String code) {
        JSObject data = new JSObject();
        data.put("message", message);
        if (code != null) {
            data.put("code", code);
        }
        notifyListeners("error", data);
    }

    private JSArray buildClientsArray() {
        JSArray arr = new JSArray();
        for (ClientSession session : hostClients.values()) {
            JSObject obj = new JSObject();
            obj.put("id", session.id);
            obj.put("address", session.address);
            arr.put(obj);
        }
        return arr;
    }

    private JSObject buildLocalIpPayload() {
        Set<String> hotspotCandidates = new LinkedHashSet<>();
        Set<String> wifiCandidates = new LinkedHashSet<>();
        Set<String> otherPrivate = new LinkedHashSet<>();

        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            if (interfaces != null) {
                for (NetworkInterface nif : Collections.list(interfaces)) {
                    if (nif.isLoopback() || !nif.isUp()) continue;
                    String name = nif.getName() != null ? nif.getName().toLowerCase() : "";
                    boolean isHotspotIf = name.startsWith("ap") || name.startsWith("swlan") || name.startsWith("softap") || name.startsWith("rndis") || name.startsWith("tether");
                    boolean isWifiIf = name.startsWith("wlan") || name.startsWith("eth") || name.startsWith("p2p");

                    for (InetAddress addr : Collections.list(nif.getInetAddresses())) {
                        if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress() || addr.isLinkLocalAddress()) {
                            continue;
                        }
                        String ip = addr.getHostAddress();
                        if (ip == null || ip.isEmpty() || "0.0.0.0".equals(ip)) continue;

                        if (isHotspotIf || ip.startsWith("192.168.43.") || ip.startsWith("192.168.49.")) {
                            hotspotCandidates.add(ip);
                        } else if (isWifiIf && isPrivateIpv4(ip)) {
                            wifiCandidates.add(ip);
                        } else if (isPrivateIpv4(ip)) {
                            otherPrivate.add(ip);
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        // Respaldo con WifiManager si las interfaces aún no listaron la dirección
        try {
            Context ctx = getContext();
            if (ctx != null) {
                WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    WifiInfo info = wm.getConnectionInfo();
                    if (info != null) {
                        int ipInt = info.getIpAddress();
                        if (ipInt != 0) {
                            String wifiIp = String.format(
                                java.util.Locale.US,
                                "%d.%d.%d.%d",
                                (ipInt & 0xff),
                                (ipInt >> 8 & 0xff),
                                (ipInt >> 16 & 0xff),
                                (ipInt >> 24 & 0xff)
                            );
                            if (isPrivateIpv4(wifiIp)) {
                                wifiCandidates.add(wifiIp);
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        Set<String> ordered = new LinkedHashSet<>();
        ordered.addAll(wifiCandidates);
        ordered.addAll(hotspotCandidates);
        ordered.addAll(otherPrivate);

        // Si el dispositivo es quien crea el hotspot (sin IP Wi-Fi cliente), priorizar hotspotCandidates
        String primaryIp = "";
        if (!hotspotCandidates.isEmpty()) {
            primaryIp = hotspotCandidates.iterator().next();
        } else if (!wifiCandidates.isEmpty()) {
            primaryIp = wifiCandidates.iterator().next();
        } else if (!otherPrivate.isEmpty()) {
            primaryIp = otherPrivate.iterator().next();
        }

        // Reordenar colocando primaryIp primero
        JSArray candidatesArr = new JSArray();
        if (!primaryIp.isEmpty()) {
            candidatesArr.put(primaryIp);
        }
        for (String ip : ordered) {
            if (!ip.equals(primaryIp)) {
                candidatesArr.put(ip);
            }
        }

        JSObject payload = new JSObject();
        payload.put("ip", primaryIp);
        payload.put("candidates", candidatesArr);
        payload.put("source", "native");
        return payload;
    }

    private boolean isPrivateIpv4(String ip) {
        if (ip == null) return false;
        if (ip.startsWith("192.168.") || ip.startsWith("10.")) return true;
        if (ip.startsWith("172.")) {
            String[] parts = ip.split("\\.");
            if (parts.length == 4) {
                try {
                    int second = Integer.parseInt(parts[1]);
                    return second >= 16 && second <= 31;
                } catch (NumberFormatException ignored) {}
            }
        }
        return false;
    }

    private String sanitizeLine(String raw) {
        if (raw == null) return "";
        return raw.replace("\r", "").replace("\n", "").trim();
    }

    private String safeErrorMessage(Exception ex) {
        String msg = ex.getMessage();
        return (msg != null && !msg.trim().isEmpty()) ? msg.trim() : ex.getClass().getSimpleName();
    }

    @Override
    protected void handleOnDestroy() {
        stopHostInternal(false);
        disconnectClientInternal(false);
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}

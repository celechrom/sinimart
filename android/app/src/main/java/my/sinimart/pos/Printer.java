package my.sinimart.pos;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;

/**
 * Sends ESC/POS bytes to the receipt printer over Bluetooth (SPP).
 * Built-in printers appear as paired Bluetooth devices:
 *  - Sunmi (V3 Plus, D3 mini, ...): "InnerPrinter"
 *  - iMin (Swan 2 Pro, ...): "BluetoothPrinter"
 * Any other paired Bluetooth receipt printer works too.
 * A receipt printer plugged into the USB port (USB printer class) is used first when one is attached;
 * Android asks once to allow USB access.
 */
class Printer {
    static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    final Context ctx;
    final SharedPreferences prefs;
    BluetoothSocket socket;
    String connectedName = null;

    Printer(Context ctx, SharedPreferences prefs) { this.ctx = ctx; this.prefs = prefs; }

    static final String USB_PERM = "my.sinimart.pos.USB_PERMISSION";

    // ---- USB printer (class 7, bulk OUT endpoint) ----
    private UsbDevice usbDev; private UsbInterface usbIf; private UsbEndpoint usbEp;
    private boolean findUsb(UsbManager um) {
        usbDev = null; usbIf = null; usbEp = null;
        for (UsbDevice d : um.getDeviceList().values()) {
            for (int i = 0; i < d.getInterfaceCount(); i++) {
                UsbInterface it = d.getInterface(i);
                if (it.getInterfaceClass() != UsbConstants.USB_CLASS_PRINTER) continue;
                for (int e = 0; e < it.getEndpointCount(); e++) {
                    UsbEndpoint x = it.getEndpoint(e);
                    if (x.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK && x.getDirection() == UsbConstants.USB_DIR_OUT) { usbDev = d; usbIf = it; usbEp = x; return true; }
                }
            }
        }
        return false;
    }
    private boolean usbPermission(UsbManager um) {
        if (um.hasPermission(usbDev)) return true;
        final CountDownLatch latch = new CountDownLatch(1);
        final boolean[] granted = {false};
        BroadcastReceiver r = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) { granted[0] = i.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false); latch.countDown(); }
        };
        IntentFilter f = new IntentFilter(USB_PERM);
        if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED); else ctx.registerReceiver(r, f);
        try {
            int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
            Intent in = new Intent(USB_PERM); in.setPackage(ctx.getPackageName());
            um.requestPermission(usbDev, PendingIntent.getBroadcast(ctx, 0, in, flags));
            latch.await(30, TimeUnit.SECONDS);
        } catch (Exception ignored) {
        } finally { try { ctx.unregisterReceiver(r); } catch (Exception ignored) { } }
        return granted[0] || um.hasPermission(usbDev);
    }
    /** true = printed over USB; false = no USB printer attached or it failed (Bluetooth is tried next) */
    private boolean printUsb(byte[] data) {
        try {
            UsbManager um = (UsbManager) ctx.getSystemService(Context.USB_SERVICE);
            if (um == null || !findUsb(um) || !usbPermission(um)) return false;
            UsbDeviceConnection c = um.openDevice(usbDev);
            if (c == null) return false;
            try {
                if (!c.claimInterface(usbIf, true)) return false;
                for (int i = 0; i < data.length; i += 4096) {
                    int n = c.bulkTransfer(usbEp, data, i, Math.min(4096, data.length - i), 5000);
                    if (n < 0) return false;
                }
                c.releaseInterface(usbIf);
                return true;
            } finally { c.close(); }
        } catch (Exception e) { return false; }
    }

    synchronized boolean print(byte[] data) {
        if (printUsb(data)) return true;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                connect();
                OutputStream out = socket.getOutputStream();
                for (int i = 0; i < data.length; i += 4096) out.write(data, i, Math.min(4096, data.length - i));
                out.flush();
                return true;
            } catch (Exception e) {
                close();
            }
        }
        return false;
    }

    private void connect() throws IOException {
        if (socket != null && socket.isConnected()) return;
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (a == null) throw new IOException("No Bluetooth");
        BluetoothDevice dev = pick(a);
        if (dev == null) throw new IOException("No printer");
        try { a.cancelDiscovery(); } catch (SecurityException ignored) { }
        socket = dev.createRfcommSocketToServiceRecord(SPP);
        socket.connect();
        connectedName = dev.getName();
    }

    private BluetoothDevice pick(BluetoothAdapter a) {
        String saved = prefs.getString("printer", null);
        BluetoothDevice best = null;
        int bestScore = 0;
        for (BluetoothDevice d : a.getBondedDevices()) {
            if (saved != null && saved.equals(d.getAddress())) return d;
            String n = d.getName() == null ? "" : d.getName().toLowerCase();
            int score = n.equals("innerprinter") ? 10 : n.equals("bluetoothprinter") ? 9 : n.contains("printer") ? 5 : n.contains("pos") || n.contains("rpp") || n.contains("mtp") ? 2 : 0;
            if (score > bestScore) { bestScore = score; best = d; }
        }
        return best;
    }

    // ---- a second (label) printer, chosen by its Bluetooth address ----
    // Connects the way the Clabel app does (classic SPP, insecure first) and keeps a
    // step-by-step log so a failed connection can be shown to the user.
    private final java.util.Map<String, BluetoothSocket> labelSockets = new java.util.HashMap<>();
    private final StringBuilder lblLog = new StringBuilder();
    private long lblT0 = 0;
    private static final String ISSC_DATA = "49535343-8841-43f4-a8d4-ecbe34729bb3";

    private void lg(String s) {
        synchronized (lblLog) {
            if (lblLog.length() > 6000) lblLog.setLength(0);
            lblLog.append(String.format(java.util.Locale.US, "%5.1fs  ", (System.currentTimeMillis() - lblT0) / 1000.0)).append(s).append('\n');
        }
    }
    private void lgStart(String what) { synchronized (lblLog) { lblLog.setLength(0); } lblT0 = System.currentTimeMillis(); lg(what + "  (Android " + Build.VERSION.RELEASE + ", " + Build.MANUFACTURER + " " + Build.MODEL + ")"); }
    String labelLog() { synchronized (lblLog) { return lblLog.toString(); } }
    private static String why(Throwable e) { Throwable c = e; while (c.getCause() != null && c != c.getCause()) c = c.getCause(); String m = c.getMessage(); return c.getClass().getSimpleName() + (m == null ? "" : ": " + m); }
    private static String typeName(int t) { return t == BluetoothDevice.DEVICE_TYPE_CLASSIC ? "classic" : t == BluetoothDevice.DEVICE_TYPE_LE ? "BLE" : t == BluetoothDevice.DEVICE_TYPE_DUAL ? "classic+BLE" : "unknown"; }
    private static String bondName(int b) { return b == BluetoothDevice.BOND_BONDED ? "paired" : b == BluetoothDevice.BOND_BONDING ? "pairing" : "not paired"; }

    String pairedJson() {
        try {
            BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
            if (a == null) return "[]";
            org.json.JSONArray arr = new org.json.JSONArray();
            for (BluetoothDevice d : a.getBondedDevices()) { org.json.JSONObject o = new org.json.JSONObject(); o.put("name", d.getName() == null ? "" : d.getName()); o.put("address", d.getAddress()); o.put("kind", "paired"); arr.put(o); }
            return arr.toString();
        } catch (Exception e) { return "[]"; }
    }

    private boolean btReady(BluetoothAdapter a) {
        if (a == null) { lg("No Bluetooth on this device"); return false; }
        if (Build.VERSION.SDK_INT >= 31 && ctx.checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED) { lg("Bluetooth permission NOT granted to Sini Mart (Settings > Apps > Sini Mart > Permissions > Nearby devices)"); return false; }
        try { if (!a.isEnabled()) { lg("Bluetooth is switched off"); return false; } } catch (SecurityException e) { lg("Bluetooth permission refused: " + why(e)); return false; }
        return true;
    }

    // Pair first if needed (the Clabel app does this too). A pairing prompt may appear.
    private void ensureBonded(BluetoothDevice d) {
        try {
            if (d.getBondState() == BluetoothDevice.BOND_BONDED) return;
            lg("Not paired yet - asking Android to pair (accept the prompt; PIN is often 0000 or 1234)");
            boolean started = d.createBond();
            if (!started) { lg("Android refused to start pairing"); return; }
            for (int i = 0; i < 80 && d.getBondState() != BluetoothDevice.BOND_BONDED; i++) Thread.sleep(250);
            lg("Pairing result: " + bondName(d.getBondState()));
        } catch (Exception e) { lg("Pairing failed: " + why(e)); }
    }

    // Same order as the Clabel app: insecure SPP first (many label printers refuse
    // the secure/encrypted link), then secure SPP, then RFCOMM channel 1 directly.
    private BluetoothSocket openLabelSocket(String address) {
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (!btReady(a)) return null;
        try { if (a.isDiscovering()) a.cancelDiscovery(); } catch (SecurityException ignored) { }
        BluetoothDevice d;
        try { d = a.getRemoteDevice(address); } catch (Exception e) { lg("Bad address " + address + ": " + why(e)); return null; }
        try { lg("Printer " + d.getName() + " " + address + ", type " + typeName(d.getType()) + ", " + bondName(d.getBondState())); } catch (SecurityException e) { lg("Cannot read printer details: " + why(e)); }
        try { if (d.getType() == BluetoothDevice.DEVICE_TYPE_LE) { lg("This address is BLE-only, so classic Bluetooth is skipped"); return null; } } catch (SecurityException ignored) { }
        ensureBonded(d);
        String[] ways = { "insecure SPP", "secure SPP", "RFCOMM channel 1" };
        for (int way = 0; way < 3; way++) {
            BluetoothSocket s = null;
            try {
                if (way == 0) s = d.createInsecureRfcommSocketToServiceRecord(SPP);
                else if (way == 1) s = d.createRfcommSocketToServiceRecord(SPP);
                else { Thread.sleep(500); s = (BluetoothSocket) d.getClass().getMethod("createRfcommSocket", int.class).invoke(d, 1); }
                s.connect();
                lg(ways[way] + ": connected");
                return s;
            } catch (Exception e) {
                lg(ways[way] + ": failed - " + why(e));
                try { if (s != null) s.close(); } catch (IOException ignored) { }
            }
        }
        return null;
    }

    private BluetoothSocket labelSocket(String address) {
        BluetoothSocket s = labelSockets.get(address);
        if (s != null && s.isConnected()) { lg("Using the open connection"); return s; }
        if (s != null) { try { s.close(); } catch (IOException ignored) { } labelSockets.remove(address); }
        s = openLabelSocket(address);
        if (s != null) labelSockets.put(address, s);
        return s;
    }

    synchronized boolean sendTo(String address, byte[] data) {
        lgStart("Print " + data.length + " bytes to " + address);
        for (int attempt = 0; attempt < 2; attempt++) {
            BluetoothSocket s = labelSocket(address);
            if (s == null) break;
            try {
                OutputStream out = s.getOutputStream();
                for (int i = 0; i < data.length; i += 1024) { out.write(data, i, Math.min(1024, data.length - i)); out.flush(); Thread.sleep(8); }
                lg("Sent " + data.length + " bytes over classic Bluetooth");
                return true;
            } catch (Exception e) {
                lg("Sending failed: " + why(e) + (attempt == 0 ? " - reconnecting" : ""));
                try { BluetoothSocket old = labelSockets.remove(address); if (old != null) old.close(); } catch (IOException ignored) { }
            }
        }
        try {
            BluetoothDevice d = BluetoothAdapter.getDefaultAdapter().getRemoteDevice(address);
            if (d.getType() == BluetoothDevice.DEVICE_TYPE_CLASSIC) { lg("Printer is classic-only, so BLE is not tried"); return false; }
        } catch (Exception ignored) { }
        lg("Trying BLE instead");
        return bleSend(address, data);
    }

    // Ask the printer to answer: the Clabel "printer model" query (DD 00 04 02 00 00 crc DD)
    // and the TSPL model query (~!T). Shows whether two-way communication works.
    synchronized String probe(String address) {
        lgStart("Check connection to " + address);
        BluetoothSocket s = labelSocket(address);
        if (s == null) { lg("RESULT: could not open a classic Bluetooth connection"); return labelLog(); }
        try {
            java.io.InputStream in = s.getInputStream();
            while (in.available() > 0) in.read();
            byte[] body = { 0, 4, 2, 0, 0 };
            byte[] q = { (byte) 0xDD, 0, 4, 2, 0, 0, crc8(body), (byte) 0xDD };
            String r1 = ask(s, q, 1500);
            lg("Clabel model query reply: " + (r1.isEmpty() ? "(none)" : r1));
            String r2 = ask(s, "~!T\r\n".getBytes(), 1200);
            lg("TSPL model query reply: " + (r2.isEmpty() ? "(none)" : r2));
            lg(r1.isEmpty() && r2.isEmpty() ? "RESULT: connected, but the printer did not answer (it may still print)" : "RESULT: connected and the printer answered");
        } catch (Exception e) {
            lg("RESULT: connection dropped - " + why(e));
            try { BluetoothSocket old = labelSockets.remove(address); if (old != null) old.close(); } catch (IOException ignored) { }
        }
        return labelLog();
    }
    private static String ask(BluetoothSocket s, byte[] q, int waitMs) throws Exception {
        OutputStream out = s.getOutputStream(); out.write(q); out.flush();
        java.io.InputStream in = s.getInputStream();
        java.io.ByteArrayOutputStream got = new java.io.ByteArrayOutputStream();
        long end = System.currentTimeMillis() + waitMs;
        while (System.currentTimeMillis() < end) {
            int n = in.available();
            if (n > 0) { byte[] b = new byte[n]; int r = in.read(b); if (r > 0) got.write(b, 0, r); end = Math.max(end, System.currentTimeMillis() + 200); }
            else Thread.sleep(40);
        }
        byte[] b = got.toByteArray();
        if (b.length == 0) return "";
        StringBuilder hex = new StringBuilder(), txt = new StringBuilder();
        for (int i = 0; i < Math.min(b.length, 64); i++) { hex.append(String.format("%02X ", b[i])); txt.append(b[i] >= 32 && b[i] < 127 ? (char) b[i] : '.'); }
        return hex.toString().trim() + "  \"" + txt + "\"";
    }
    static byte crc8(byte[] d) {
        int c = 0;
        for (byte x : d) { c ^= x & 0xFF; for (int i = 0; i < 8; i++) c = (c & 0x80) != 0 ? ((c << 1) ^ 7) & 0xFF : (c << 1) & 0xFF; }
        return (byte) c;
    }

    // ---- BLE (GATT) fallback for printers that have no classic Bluetooth ----
    private final java.util.Map<String, android.bluetooth.BluetoothGatt> gatts = new java.util.HashMap<>();
    private final java.util.Map<String, android.bluetooth.BluetoothGattCharacteristic> chars = new java.util.HashMap<>();
    private final java.util.Map<String, Integer> mtus = new java.util.HashMap<>();
    private volatile CountDownLatch bleLatch;
    private volatile boolean bleOk;

    private final android.bluetooth.BluetoothGattCallback gattCb = new android.bluetooth.BluetoothGattCallback() {
        @Override public void onConnectionStateChange(android.bluetooth.BluetoothGatt g, int st, int ns) {
            lg("BLE link state " + ns + " (status " + st + ")");
            if (ns == android.bluetooth.BluetoothProfile.STATE_CONNECTED) {
                try { g.requestMtu(185); } catch (SecurityException e) { fail(); }
            } else { fail(); }
        }
        @Override public void onMtuChanged(android.bluetooth.BluetoothGatt g, int mtu, int st) {
            if (st == android.bluetooth.BluetoothGatt.GATT_SUCCESS) mtus.put(g.getDevice().getAddress(), mtu);
            lg("BLE MTU " + mtu);
            try { g.discoverServices(); } catch (SecurityException e) { fail(); }
        }
        @Override public void onServicesDiscovered(android.bluetooth.BluetoothGatt g, int st) {
            android.bluetooth.BluetoothGattCharacteristic best = null;
            for (android.bluetooth.BluetoothGattService sv : g.getServices()) {
                String u = sv.getUuid().toString();
                lg("BLE service " + u);
                if (u.startsWith("00001800") || u.startsWith("00001801") || u.startsWith("0000180a")) continue;
                for (android.bluetooth.BluetoothGattCharacteristic c : sv.getCharacteristics()) {
                    int pr = c.getProperties();
                    boolean w = (pr & (android.bluetooth.BluetoothGattCharacteristic.PROPERTY_WRITE | android.bluetooth.BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)) != 0;
                    lg("   char " + c.getUuid() + " props " + pr);
                    if (!w) continue;
                    if (ISSC_DATA.equalsIgnoreCase(c.getUuid().toString())) { best = c; break; }
                    if (best == null || (pr & android.bluetooth.BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0 && (best.getProperties() & android.bluetooth.BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) == 0) best = c;
                }
                if (best != null && ISSC_DATA.equalsIgnoreCase(best.getUuid().toString())) break;
            }
            if (best != null) { chars.put(g.getDevice().getAddress(), best); bleOk = true; lg("BLE will write to " + best.getUuid()); }
            else lg("BLE: no writable characteristic found");
            CountDownLatch l = bleLatch; if (l != null) l.countDown();
        }
        @Override public void onCharacteristicWrite(android.bluetooth.BluetoothGatt g, android.bluetooth.BluetoothGattCharacteristic c, int st) {
            bleOk = st == android.bluetooth.BluetoothGatt.GATT_SUCCESS;
            CountDownLatch l = bleLatch; if (l != null) l.countDown();
        }
        void fail() { bleOk = false; CountDownLatch l = bleLatch; if (l != null) l.countDown(); }
    };

    private synchronized boolean bleSend(String address, byte[] data) {
        try {
            android.bluetooth.BluetoothGattCharacteristic ch = chars.get(address);
            android.bluetooth.BluetoothGatt g = gatts.get(address);
            if (ch == null || g == null) {
                if (g != null) { try { g.close(); } catch (Exception ignored) { } }
                BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
                if (a == null) return false;
                bleOk = false; bleLatch = new CountDownLatch(1);
                g = a.getRemoteDevice(address).connectGatt(ctx, false, gattCb, BluetoothDevice.TRANSPORT_LE);
                gatts.put(address, g);
                if (!bleLatch.await(15, TimeUnit.SECONDS) || !bleOk) { lg("BLE: could not connect"); bleDrop(address); return false; }
                ch = chars.get(address);
            }
            Integer m = mtus.get(address);
            int chunk = Math.max(20, (m == null ? 23 : m) - 3);
            boolean noResp = (ch.getProperties() & android.bluetooth.BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0;
            ch.setWriteType(noResp ? android.bluetooth.BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE : android.bluetooth.BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
            for (int i = 0; i < data.length; i += chunk) {
                byte[] part = java.util.Arrays.copyOfRange(data, i, Math.min(data.length, i + chunk));
                ch.setValue(part);
                bleLatch = new CountDownLatch(1); bleOk = false;
                if (!g.writeCharacteristic(ch)) { Thread.sleep(30); if (!g.writeCharacteristic(ch)) { lg("BLE write refused at byte " + i); bleDrop(address); return false; } }
                if (noResp) { Thread.sleep(12); } else if (!bleLatch.await(5, TimeUnit.SECONDS) || !bleOk) { lg("BLE write not confirmed at byte " + i); bleDrop(address); return false; }
            }
            Thread.sleep(150);
            lg("Sent " + data.length + " bytes over BLE");
            return true;
        } catch (Exception e) { lg("BLE failed: " + why(e)); bleDrop(address); return false; }
    }
    private void bleDrop(String address) {
        chars.remove(address);
        android.bluetooth.BluetoothGatt g = gatts.remove(address);
        if (g != null) { try { g.close(); } catch (Exception ignored) { } }
    }

    // Nearby printers: classic Bluetooth search (what the Clabel app uses) plus a BLE scan.
    String bleScanJson() {
        final java.util.Map<String, org.json.JSONObject> found = new java.util.LinkedHashMap<>();
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (a == null) return "[]";
        BroadcastReceiver rx = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                try {
                    BluetoothDevice d = i.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                    if (d == null || d.getName() == null || d.getName().isEmpty()) return;
                    org.json.JSONObject o = new org.json.JSONObject();
                    o.put("name", d.getName()); o.put("address", d.getAddress()); o.put("kind", typeName(d.getType()));
                    synchronized (found) { found.put(d.getAddress(), o); }
                } catch (Exception ignored) { }
            }
        };
        final android.bluetooth.le.ScanCallback cb = new android.bluetooth.le.ScanCallback() {
            @Override public void onScanResult(int t, android.bluetooth.le.ScanResult r) {
                try {
                    String n = r.getDevice().getName();
                    if (n == null || n.isEmpty()) return;
                    synchronized (found) {
                        if (found.containsKey(r.getDevice().getAddress())) return;
                        org.json.JSONObject o = new org.json.JSONObject();
                        o.put("name", n); o.put("address", r.getDevice().getAddress()); o.put("kind", "BLE");
                        found.put(r.getDevice().getAddress(), o);
                    }
                } catch (Exception ignored) { }
            }
        };
        try {
            IntentFilter ff = new IntentFilter(BluetoothDevice.ACTION_FOUND);
            if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(rx, ff, Context.RECEIVER_EXPORTED); else ctx.registerReceiver(rx, ff);
            a.startDiscovery();
            if (a.getBluetoothLeScanner() != null) a.getBluetoothLeScanner().startScan(cb);
            Thread.sleep(9000);
        } catch (Exception ignored) {
        } finally {
            try { a.cancelDiscovery(); } catch (Exception ignored) { }
            try { if (a.getBluetoothLeScanner() != null) a.getBluetoothLeScanner().stopScan(cb); } catch (Exception ignored) { }
            try { ctx.unregisterReceiver(rx); } catch (Exception ignored) { }
        }
        org.json.JSONArray arr = new org.json.JSONArray();
        synchronized (found) { for (org.json.JSONObject o : found.values()) arr.put(o); }
        return arr.toString();
    }

    String name() {
        try {
            UsbManager um = (UsbManager) ctx.getSystemService(Context.USB_SERVICE);
            if (um != null && findUsb(um)) return "USB printer";
        } catch (Exception ignored) { }
        if (connectedName != null) return connectedName;
        try {
            BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
            if (a == null) return "none";
            BluetoothDevice d = pick(a);
            return d == null ? "not found" : d.getName();
        } catch (SecurityException e) { return "needs Bluetooth permission"; }
    }

    synchronized void close() {
        try { if (socket != null) socket.close(); } catch (IOException ignored) { }
        socket = null;
        connectedName = null;
    }

    // ESC p (standard drawer pulse) + Sunmi drawer command
    static byte[] drawer() { return new byte[]{0x1b, 0x70, 0x00, 0x19, (byte) 0xfa, 0x10, 0x14, 0x00, 0x00, 0x00}; }

    static byte[] testPage() {
        String t = "\n      SINI MART\n   Printer test OK\n\n\n\n";
        byte[] body = t.getBytes();
        byte[] out = new byte[body.length + 5];
        out[0] = 0x1b; out[1] = 0x40; // init
        System.arraycopy(body, 0, out, 2, body.length);
        out[out.length - 3] = 0x1d; out[out.length - 2] = 0x56; out[out.length - 1] = 0x00; // cut
        return out;
    }
}

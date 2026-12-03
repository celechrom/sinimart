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
    private final java.util.Map<String, BluetoothSocket> labelSockets = new java.util.HashMap<>();
    String pairedJson() {
        try {
            BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
            if (a == null) return "[]";
            org.json.JSONArray arr = new org.json.JSONArray();
            for (BluetoothDevice d : a.getBondedDevices()) { org.json.JSONObject o = new org.json.JSONObject(); o.put("name", d.getName() == null ? "" : d.getName()); o.put("address", d.getAddress()); arr.put(o); }
            return arr.toString();
        } catch (Exception e) { return "[]"; }
    }
    synchronized boolean sendTo(String address, byte[] data) {
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                BluetoothSocket s = labelSockets.get(address);
                if (s == null || !s.isConnected()) {
                    BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
                    if (a == null) return false;
                    try { a.cancelDiscovery(); } catch (SecurityException ignored) { }
                    s = a.getRemoteDevice(address).createRfcommSocketToServiceRecord(SPP);
                    s.connect();
                    labelSockets.put(address, s);
                }
                java.io.OutputStream out = s.getOutputStream();
                for (int i = 0; i < data.length; i += 1024) { out.write(data, i, Math.min(1024, data.length - i)); out.flush(); Thread.sleep(8); }
                return true;
            } catch (Exception e) {
                try { BluetoothSocket s = labelSockets.remove(address); if (s != null) s.close(); } catch (IOException ignored) { }
            }
        }
        return false;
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

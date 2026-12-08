package ai.axton.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.hardware.input.InputManager;
import android.net.Uri;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.InputStream;
import java.util.List;

public class MainActivity extends Activity {

    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + ASSET_HOST + "/index.html";
    private static final int REQ_WIFI_PERMS = 4041;
    private static final int REQ_MIC_PERMS = 4042;

    private WebView webView;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private InputManager inputManager;
    private InputManager.InputDeviceListener inputDeviceListener;
    private PermissionRequest pendingWebPermission;

    public static String buildCleanChromeUa(String rawUa, boolean desktop) {
        if (desktop) {
            return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
        }
        if (rawUa == null || rawUa.isEmpty()) {
            return "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
        }
        // Strip Android WebView markers ("; wv" and "Version/x.x") so sites treat it as Chrome
        return rawUa
            .replace("; wv)", ")")
            .replaceAll("\\s*Version/\\d+\\.\\d+", "");
    }

    public static boolean launchChromeCustomTab(Activity activity, String url) {
        if (url == null || !url.startsWith("https://")) return false;
        String[] browsers = {"com.android.chrome", "com.chrome.beta", "com.brave.browser", "com.microsoft.emmx"};
        PackageManager pm = activity.getPackageManager();
        String chosenPkg = null;
        for (String pkg : browsers) {
            try {
                pm.getPackageInfo(pkg, 0);
                chosenPkg = pkg;
                break;
            } catch (Exception ignored) {
            }
        }
        if (chosenPkg == null) {
            try {
                Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                probe.addCategory(Intent.CATEGORY_BROWSABLE);
                ResolveInfo ri = pm.resolveActivity(probe, PackageManager.MATCH_DEFAULT_ONLY);
                if (ri != null && ri.activityInfo != null && ri.activityInfo.packageName != null
                        && !ri.activityInfo.packageName.equals(activity.getPackageName())) {
                    chosenPkg = ri.activityInfo.packageName;
                }
            } catch (Exception ignored) {
            }
        }
        if (chosenPkg == null) return false;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.setPackage(chosenPkg);
            intent.addFlags(Intent.FLAG_ACTIVITY_NO_HISTORY);
            Bundle extras = new Bundle();
            extras.putBinder("android.support.customtabs.extra.SESSION", null);
            extras.putInt("android.support.customtabs.extra.TOOLBAR_COLOR", Color.BLACK);
            extras.putInt("android.support.customtabs.extra.SECONDARY_TOOLBAR_COLOR", Color.BLACK);
            extras.putInt("androidx.browser.customtabs.extra.COLOR_SCHEME", 2);
            extras.putBoolean("android.support.customtabs.extra.ENABLE_URLBAR_HIDING", true);
            extras.putBoolean("android.support.customtabs.extra.TITLE_VISIBILITY", true);
            extras.putInt("android.support.customtabs.extra.SHARE_STATE", 2);
            intent.putExtras(extras);
            activity.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window win = getWindow();
        win.setStatusBarColor(Color.BLACK);
        win.setNavigationBarColor(Color.BLACK);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setLoadsImagesAutomatically(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setUserAgentString(buildCleanChromeUa(ws.getUserAgentString(), false));
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ws.setSafeBrowsingEnabled(true);
        }

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new AxtonBridge(), "AxtonBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equalsIgnoreCase(uri.getScheme()) && ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
                    String path = uri.getPath();
                    if (path == null || path.equals("/") || path.isEmpty()) {
                        path = "/index.html";
                    }
                    if (path.contains("..")) {
                        return null;
                    }
                    String assetPath = "web" + path;
                    try {
                        InputStream is = getAssets().open(assetPath);
                        return new WebResourceResponse(guessMime(assetPath), "UTF-8", is);
                    } catch (Exception ignored) {
                        try {
                            InputStream is = getAssets().open("web/index.html");
                            return new WebResourceResponse("text/html", "UTF-8", is);
                        } catch (Exception e2) {
                            return null;
                        }
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if (scheme == null || !"https".equalsIgnoreCase(scheme)) {
                    return true;
                }
                if (ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
                    return false;
                }
                openBuiltInBrowser(uri.toString());
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean needsMic = false;
                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                            needsMic = true;
                            break;
                        }
                    }
                    if (needsMic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        pendingWebPermission = request;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC_PERMS);
                        return;
                    }
                    request.grant(request.getResources());
                });
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                setContentView(view);
                applyImmersive(true);
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                customView = null;
                if (customViewCallback != null) {
                    customViewCallback.onCustomViewHidden();
                    customViewCallback = null;
                }
                setContentView(webView);
                applyImmersive(false);
            }
        });

        setContentView(webView);
        registerGamepadListener();
        webView.loadUrl(START_URL);
    }

    private void registerGamepadListener() {
        inputManager = (InputManager) getSystemService(Context.INPUT_SERVICE);
        if (inputManager == null) return;
        inputDeviceListener = new InputManager.InputDeviceListener() {
            @Override
            public void onInputDeviceAdded(int deviceId) {
                notifyNativeGamepadEvent("connected", deviceId);
            }

            @Override
            public void onInputDeviceRemoved(int deviceId) {
                notifyNativeGamepadEvent("disconnected", deviceId);
            }

            @Override
            public void onInputDeviceChanged(int deviceId) {
                notifyNativeGamepadEvent("changed", deviceId);
            }
        };
        inputManager.registerInputDeviceListener(inputDeviceListener, new Handler(Looper.getMainLooper()));
    }

    private boolean isGamepadDevice(InputDevice dev) {
        if (dev == null || dev.isVirtual()) return false;
        int src = dev.getSources();
        return (src & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
            || (src & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
    }

    private void notifyNativeGamepadEvent(String kind, int deviceId) {
        if (webView == null) return;
        String devName = "";
        if (!"disconnected".equals(kind)) {
            InputDevice d = InputDevice.getDevice(deviceId);
            if (!isGamepadDevice(d)) return;
            devName = d.getName() != null ? d.getName() : "Controller";
        }
        String safeJson = readConnectedGamepadsJson();
        final String jsName = JSONObject.quote(devName);
        final String jsKind = JSONObject.quote(kind);
        runOnUiThread(() -> webView.evaluateJavascript(
            "window.__axtonOnNativeGamepad && window.__axtonOnNativeGamepad(" + jsKind + "," + jsName + "," + safeJson + ");",
            null
        ));
    }

    private String readConnectedGamepadsJson() {
        JSONArray arr = new JSONArray();
        try {
            for (int id : InputDevice.getDeviceIds()) {
                InputDevice d = InputDevice.getDevice(id);
                if (isGamepadDevice(d)) {
                    JSONObject obj = new JSONObject();
                    obj.put("id", id);
                    obj.put("name", d.getName() != null ? d.getName() : "Bluetooth Controller");
                    obj.put("vendorId", d.getVendorId());
                    obj.put("productId", d.getProductId());
                    arr.put(obj);
                }
            }
        } catch (Exception ignored) {
        }
        return arr.toString();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MIC_PERMS) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (pendingWebPermission != null) {
                PermissionRequest req = pendingWebPermission;
                pendingWebPermission = null;
                if (granted) req.grant(req.getResources());
                else req.deny();
            }
            if (webView != null) {
                webView.evaluateJavascript(
                    "window.__axtonOnMicPermission && window.__axtonOnMicPermission(" + granted + ");",
                    null
                );
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (inputManager != null && inputDeviceListener != null) {
            inputManager.unregisterInputDeviceListener(inputDeviceListener);
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
        }
        super.onDestroy();
    }

    private void openBuiltInBrowser(String url) {
        if (url == null || !url.startsWith("https://")) return;
        runOnUiThread(() -> {
            Intent intent = new Intent(MainActivity.this, WebViewActivity.class);
            intent.putExtra("url", url);
            startActivity(intent);
        });
    }

    private String guessMime(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    private void applyImmersive(boolean enabled) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController ctrl = getWindow().getInsetsController();
            if (ctrl != null) {
                if (enabled) {
                    ctrl.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    ctrl.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                } else {
                    ctrl.show(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                }
            }
        } else {
            View decor = getWindow().getDecorView();
            if (enabled) {
                decor.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                );
            } else {
                decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (webView != null && level >= TRIM_MEMORY_RUNNING_LOW) {
            webView.clearCache(false);
        }
    }

    @Override
    public void onBackPressed() {
        if (customView != null && customViewCallback != null) {
            customViewCallback.onCustomViewHidden();
            return;
        }
        if (webView != null) {
            webView.evaluateJavascript(
                "(function(){ return window.__axtonHandleBack ? window.__axtonHandleBack() : 'exit'; })()",
                value -> {
                    if (value == null || value.contains("exit")) {
                        finish();
                    }
                }
            );
            return;
        }
        super.onBackPressed();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_DOWN
                && event.getKeyCode() == KeyEvent.KEYCODE_BUTTON_B) {
            onBackPressed();
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private boolean hasWifiScanPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean nearby = checkSelfPermission(Manifest.permission.NEARBY_WIFI_DEVICES) == PackageManager.PERMISSION_GRANTED;
            boolean fine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            return nearby || fine;
        }
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestWifiPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissions(new String[]{
                Manifest.permission.NEARBY_WIFI_DEVICES,
                Manifest.permission.ACCESS_FINE_LOCATION
            }, REQ_WIFI_PERMS);
        } else {
            requestPermissions(new String[]{
                Manifest.permission.ACCESS_FINE_LOCATION
            }, REQ_WIFI_PERMS);
        }
    }

    public class AxtonBridge {

        @JavascriptInterface
        public void openInApp(String url) {
            openBuiltInBrowser(url);
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(MainActivity.this::finishAffinity);
        }

        @JavascriptInterface
        public String scanWifi() {
            JSONObject out = new JSONObject();
            try {
                if (!hasWifiScanPermission()) {
                    runOnUiThread(MainActivity.this::requestWifiPermissionIfNeeded);
                    out.put("permissionMissing", true);
                    return out.toString();
                }

                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm == null) {
                    out.put("error", "WifiManager unavailable");
                    return out.toString();
                }

                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
                    try {
                        wm.startScan();
                    } catch (Exception ignored) {
                    }
                }

                @SuppressLint("MissingPermission")
                List<ScanResult> results = wm.getScanResults();
                JSONArray arr = new JSONArray();
                if (results != null) {
                    for (ScanResult sr : results) {
                        JSONObject item = new JSONObject();
                        String ssid = sr.SSID != null ? sr.SSID : "";
                        item.put("ssid", ssid);
                        item.put("bssid", sr.BSSID != null ? sr.BSSID : "");
                        item.put("levelDbm", sr.level);
                        item.put("frequencyMhz", sr.frequency);
                        item.put("security", sr.capabilities != null ? sr.capabilities : "");
                        arr.put(item);
                    }
                }
                out.put("networks", arr);
            } catch (Exception e) {
                try {
                    out.put("error", e.getMessage() != null ? e.getMessage() : "Scan error");
                } catch (Exception ignored) {
                }
            }
            return out.toString();
        }

        @JavascriptInterface
        public void setFullscreen(boolean enabled) {
            runOnUiThread(() -> applyImmersive(enabled));
        }

        @JavascriptInterface
        public void setOrientation(String mode) {
            runOnUiThread(() -> {
                if ("landscape".equalsIgnoreCase(mode)) {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                } else if ("portrait".equalsIgnoreCase(mode)) {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                } else {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                }
            });
        }

        @JavascriptInterface
        public boolean hasMicPermission() {
            return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestMicPermission() {
            if (hasMicPermission()) {
                runOnUiThread(() -> webView.evaluateJavascript(
                    "window.__axtonOnMicPermission && window.__axtonOnMicPermission(true);",
                    null
                ));
                return;
            }
            runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC_PERMS));
        }

        @JavascriptInterface
        public String getConnectedGamepads() {
            return readConnectedGamepadsJson();
        }

        @JavascriptInterface
        public String getDeviceInfo() {
            JSONObject info = new JSONObject();
            try {
                ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                long totalMb = 0;
                if (am != null) {
                    am.getMemoryInfo(mi);
                    totalMb = mi.totalMem / (1024L * 1024L);
                }
                UiModeManager umm = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
                boolean isTv = umm != null && umm.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;

                info.put("sdkInt", Build.VERSION.SDK_INT);
                info.put("model", Build.MODEL);
                info.put("totalRamMb", totalMb);
                info.put("isTv", isTv);
            } catch (Exception ignored) {
            }
            return info.toString();
        }
    }
}

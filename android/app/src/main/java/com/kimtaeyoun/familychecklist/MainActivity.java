package com.kimtaeyoun.familychecklist;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 우리집 체크리스트 — 웹앱(https://kimtaeyoun0917.github.io/family-checklist/)을 감싸는 WebView.
 *
 * v1.2.3 (브라우저 없는 아이 폰용 단독 앱)
 *  - 앱 셸(index.html·style.css·app.js·sw.js·manifest.json·아이콘)을 APK assets/ 에 함께 넣었다.
 *  - 사이트 주소 요청은 네트워크를 먼저 시도하고, 실패하거나 오프라인일 때는 assets/ 의 내장 파일로
 *    "같은 https 주소"에 응답한다. 주소가 그대로라서 localStorage 에 저장된 마지막 목록
 *    (fc_cache_v1)·사용자 선택(fc_profile_v1)을 인터넷 없이도 그대로 볼 수 있다.
 *  - 인터넷이 있으면 지금처럼 GitHub Pages 최신 화면 + 구글 시트 Apps Script 동기화가 동작한다.
 *  - 앱 밖 외부 링크(유튜브·구글 시트 등)는 브라우저로 넘기지 않고 앱 안에서 막는다.
 *  - 브라우저 앱(크롬·삼성 인터넷)이 없어도 안드로이드 기본 Android System WebView 로 동작한다.
 */
public class MainActivity extends Activity {

    private static final String SITE_HOST = "kimtaeyoun0917.github.io";
    private static final String SITE_PATH = "/family-checklist/";
    private static final String BASE_URL = "https://" + SITE_HOST + SITE_PATH;
    private static final String APP_VERSION = "1.2.3";
    private static final int REQ_MIC = 1001;
    private static final int CONNECT_TIMEOUT_MS = 3000;
    private static final int READ_TIMEOUT_MS = 5000;

    private WebView web;
    private PermissionRequest pendingRequest;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 서비스워커가 받는 요청도 같은 내장 에셋 폴백을 쓰게 한다(API 24+).
        // (이전에 온라인으로 한 번 열어 서비스워커가 등록된 폰에서도 오프라인 폴백이 유지됨)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                ServiceWorkerController swc = ServiceWorkerController.getInstance();
                swc.setServiceWorkerClient(new ServiceWorkerClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                        return interceptSiteRequest(request);
                    }
                });
            } catch (Exception ignored) {
                // 서비스워커 컨트롤러를 못 쓰는 기기에서도 WebViewClient 쪽 폴백은 동작한다.
            }
        }

        web = new WebView(this);
        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);            // 앱 본체가 JS 로 동작
        s.setDomStorageEnabled(true);            // localStorage: 담당자·오프라인 캐시
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT); // 기본 캐시 정책(서비스워커·내장 에셋이 최신 화면 보장)
        s.setUserAgentString(s.getUserAgentString() + " FamilyChecklistApp/" + APP_VERSION);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        }
        CookieManager.getInstance().setAcceptCookie(true);

        web.setBackgroundColor(Color.parseColor("#FFF7FA"));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        boolean wantsAudio = false;
                        for (String res : request.getResources()) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) wantsAudio = true;
                        }
                        if (!wantsAudio) {
                            request.deny();
                            return;
                        }
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                                == PackageManager.PERMISSION_GRANTED) {
                            request.grant(request.getResources());
                        } else {
                            pendingRequest = request;
                            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                        }
                    }
                });
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }

            /**
             * 앱 셸 파일 요청: 온라인이면 GitHub Pages 에서 최신 파일을 직접 받아 주고,
             * 오프라인이거나 요청이 실패하면 APK assets/ 의 내장 파일로 응답한다.
             */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return interceptSiteRequest(request);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    Toast.makeText(MainActivity.this,
                            "인터넷에 연결되지 않아 저장된 화면을 불러오지 못했어요. 연결되면 새로고침해 주세요.",
                            Toast.LENGTH_LONG).show();
                }
            }
        });

        // 이전 화면(옛 캐시)이 남지 않도록 시작할 때 HTTP 캐시만 비우고 새 주소로 연다.
        // (localStorage 의 체크리스트 캐시는 지우지 않는다)
        web.clearCache(true);
        web.loadUrl(freshUrl());
    }

    /** 주소에 타임스탬프를 붙여 WebView HTTP 캐시의 옛 문서가 재사용되지 않게 한다. */
    private String freshUrl() {
        return BASE_URL + "?app=1&v=" + APP_VERSION + "&t=" + System.currentTimeMillis();
    }

    /**
     * 앱 안에서 열어도 되는 주소인지: https://kimtaeyoun0917.github.io/family-checklist/ 아래만 허용.
     * 외부 링크(유튜브·구글 시트 등)는 브라우저로 넘기지 않고 앱 안에서 조용히 막고 짧은 안내만 띄운다.
     */
    private boolean handleUrl(Uri uri) {
        if (uri == null) return false;
        if (isSiteUri(uri, true)) return false; // 앱 안에서 열기

        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this,
                        "외부 링크는 이 앱에서 열 수 없어요", Toast.LENGTH_SHORT).show();
            }
        });
        return true;
    }

    private boolean isSiteUri(Uri uri, boolean allowBaseWithoutSlash) {
        if (uri == null) return false;
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.US);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.US);
        if (!"https".equals(scheme) || !SITE_HOST.equals(host)) return false;
        String path = uri.getPath() == null ? "" : uri.getPath();
        if (path.startsWith(SITE_PATH)) return true;
        if (allowBaseWithoutSlash && path.equals("/family-checklist")) return true;
        return false;
    }

    /**
     * https://kimtaeyoun0917.github.io/family-checklist/... 요청을 가로채
     * 네트워크 우선 → 실패/오프라인 시 assets/ 내장 파일 순서로 응답한다.
     * 다른 출처(Apps Script API script.google.com 등) 요청은 그대로 통과시킨다.
     */
    private WebResourceResponse interceptSiteRequest(WebResourceRequest request) {
        if (request == null) return null;
        String method = request.getMethod();
        if (method != null && !"GET".equalsIgnoreCase(method)) return null;

        Uri uri = request.getUrl();
        if (uri == null) return null;
        String assetPath = assetPathFor(uri);
        if (assetPath == null) return null;

        // 1) 인터넷이 있으면 GitHub Pages 최신 파일을 직접 받는다.
        if (isNetworkAvailable()) {
            WebResourceResponse live = fetchLive(uri);
            if (live != null) return live;
        }
        // 2) 오프라인/실패 시 APK 안에 넣어 둔 파일로 같은 주소에 응답한다.
        return serveAsset(assetPath);
    }

    /** 사이트 주소 → assets/ 안의 파일 경로. 사이트가 아닌 주소면 null. */
    private String assetPathFor(Uri uri) {
        if (!isSiteUri(uri, true)) return null;
        String path = uri.getPath() == null ? "" : uri.getPath();
        if (path.equals("/family-checklist") || path.equals(SITE_PATH)) return "index.html";
        String rel = path.substring(SITE_PATH.length());
        if (rel.isEmpty()) return "index.html";
        if (rel.endsWith("/")) rel = rel + "index.html";
        if (rel.startsWith("/") || rel.contains("..")) return null;
        // 웹앱 런타임 파일만 허용 (README·소스 등 나머지 저장소 파일은 내장하지 않음)
        switch (rel) {
            case "index.html":
            case "style.css":
            case "app.js":
            case "sw.js":
            case "manifest.json":
            case "icon-192.png":
            case "icon-512.png":
            case "icon-maskable-512.png":
                return rel;
            default:
                return null;
        }
    }

    private boolean isNetworkAvailable() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network network = cm.getActiveNetwork();
            if (network == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(network);
            return caps != null
                    && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        } catch (Exception e) {
            return false;
        }
    }

    /** GitHub Pages 에서 같은 GET 요청을 대신 보내고 WebResourceResponse 로 돌려준다. 실패하면 null. */
    private WebResourceResponse fetchLive(Uri uri) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(uri.toString());
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) FamilyChecklistApp/" + APP_VERSION);

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return null;

            String mime = "application/octet-stream";
            String charset = null;
            String contentType = conn.getContentType();
            if (contentType != null) {
                String[] parts = contentType.split(";");
                if (parts.length > 0 && !parts[0].trim().isEmpty()) mime = parts[0].trim().toLowerCase(Locale.US);
                for (int i = 1; i < parts.length; i++) {
                    String p = parts[i].trim();
                    if (p.toLowerCase(Locale.US).startsWith("charset=")) {
                        charset = p.substring("charset=".length()).trim();
                    }
                }
            }

            byte[] bytes = readAll(conn.getInputStream());
            if (bytes == null) return null;

            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            headers.put("Access-Control-Allow-Origin", "*");
            String reason = conn.getResponseMessage() == null ? "OK" : conn.getResponseMessage();
            return new WebResourceResponse(mime, charset, code, reason, headers,
                    new ByteArrayInputStream(bytes));
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** APK assets/ 에서 파일을 읽어 같은 주소에 응답한다. 파일이 없으면 null. */
    private WebResourceResponse serveAsset(String assetPath) {
        try {
            byte[] bytes = readAll(getAssets().open(assetPath));
            if (bytes == null) return null;

            String mime = "application/octet-stream";
            String charset = null;
            String lower = assetPath.toLowerCase(Locale.US);
            if (lower.endsWith(".html")) {
                mime = "text/html";
                charset = "UTF-8";
            } else if (lower.endsWith(".css")) {
                mime = "text/css";
                charset = "UTF-8";
            } else if (lower.endsWith(".js")) {
                mime = "application/javascript";
                charset = "UTF-8";
            } else if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) {
                mime = assetPath.endsWith(".webmanifest") ? "application/manifest+json" : "application/json";
                charset = "UTF-8";
            } else if (lower.endsWith(".png")) {
                mime = "image/png";
            } else if (lower.endsWith(".svg")) {
                mime = "image/svg+xml";
                charset = "UTF-8";
            }

            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            headers.put("Access-Control-Allow-Origin", "*");
            return new WebResourceResponse(mime, charset, 200, "OK", headers,
                    new ByteArrayInputStream(bytes));
        } catch (IOException e) {
            return null;
        }
    }

    private static byte[] readAll(InputStream in) {
        if (in == null) return null;
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toByteArray();
        } catch (IOException e) {
            return null;
        } finally {
            try { in.close(); } catch (IOException ignored) { /* 무시 */ }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_MIC || pendingRequest == null) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            pendingRequest.grant(pendingRequest.getResources());
        } else {
            pendingRequest.deny();
            Toast.makeText(this, "마이크 권한을 허용해야 말로 등록을 쓸 수 있어요.", Toast.LENGTH_LONG).show();
        }
        pendingRequest = null;
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.setWebChromeClient(null);
            web.destroy();
        }
        super.onDestroy();
    }
}

package com.kimtaeyoun.familychecklist;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * 우리집 체크리스트 — 웹앱(https://kimtaeyoun0917.github.io/family-checklist/)을 감싸는 WebView.
 *
 * 핵심 설정
 *  - JavaScript / DOM Storage 사용 (localStorage 에 담당자·캐시 저장)
 *  - 캐시: LOAD_DEFAULT + 앱을 열 때마다 clearCache(true) + 주소에 타임스탬프를 붙여
 *    이전 화면(옛 index.html / app.js)이 남지 않게 한다.
 *  - 마이크(RECORD_AUDIO): 보이스 등록용. WebChromeClient.onPermissionRequest + 런타임 권한 요청.
 *  - 가로/세로 회전, 뒤로가기(웹 히스토리) 처리.
 */
public class MainActivity extends Activity {

    private static final String BASE_URL = "https://kimtaeyoun0917.github.io/family-checklist/";
    private static final int REQ_MIC = 1001;

    private WebView web;
    private PermissionRequest pendingRequest;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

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
        s.setCacheMode(WebSettings.LOAD_DEFAULT); // 기본 캐시 정책(서비스워커가 최신 화면 보장)
        s.setUserAgentString(s.getUserAgentString() + " FamilyChecklistApp/1.2.2");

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

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    Toast.makeText(MainActivity.this,
                            "인터넷 연결을 확인해 주세요. 연결되면 새로고침해 주세요.",
                            Toast.LENGTH_LONG).show();
                }
            }
        });

        // 이전 화면(옛 캐시)이 남지 않도록 시작할 때 캐시를 비우고 새 주소로 연다.
        web.clearCache(true);
        web.loadUrl(freshUrl());
    }

    /** 주소에 타임스탬프를 붙여 WebView HTTP 캐시의 옛 문서가 재사용되지 않게 한다. */
    private String freshUrl() {
        return BASE_URL + "?app=1&v=1.2.2&t=" + System.currentTimeMillis();
    }

    /** 같은 사이트는 앱 안에서, 외부 링크(구글 시트 등)는 기본 브라우저로 넘긴다. */
    private boolean handleUrl(Uri uri) {
        if (uri == null) return false;
        String host = uri.getHost() == null ? "" : uri.getHost();
        if (host.endsWith("kimtaeyoun0917.github.io")) return false; // 앱 안에서 열기
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
            // 열 수 있는 앱이 없으면 무시
        }
        return true;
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

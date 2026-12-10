package com.pokegacha.app

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.window.OnBackInvokedDispatcher

class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var updater: UpdateManager

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        updater = UpdateManager(this)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true // localStorage (가챠 로그/필터 저장)
            webChromeClient = WebChromeClient() // confirm() 대화상자 지원
            webViewClient = WebViewClient()
            addJavascriptInterface(Bridge(), "AndroidApp")
        }
        setContentView(webView)

        if (savedInstanceState != null) webView.restoreState(savedInstanceState)
        else webView.loadUrl("file:///android_asset/www/index.html")

        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT
            ) { handleBack() }
        }

        // 앱 시작 시 조용히 업데이트 확인 (새 버전 있을 때만 알림)
        updater.check(silent = true)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        // "출처를 알 수 없는 앱 설치" 권한 허용 후 돌아왔을 때 설치 이어서 진행
        updater.onResume()
    }

    // 뒤로가기: 열린 사이드바/필터가 있으면 먼저 닫고, 없으면 앱 종료
    private fun handleBack() {
        webView.evaluateJavascript("!!(window.handleBack && window.handleBack())") { handled ->
            if (handled != "true") finish()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = handleBack() // Android 12 이하

    /** 웹 화면에서 window.AndroidApp 으로 호출 */
    inner class Bridge {
        @JavascriptInterface
        fun getVersion(): String = BuildConfig.VERSION_NAME

        /** 다크/라이트 모드에 맞춰 상태바·내비게이션바 색과 아이콘 색을 바꿈 */
        @JavascriptInterface
        fun setDarkTheme(dark: Boolean) {
            runOnUiThread { applySystemBars(dark) }
        }

        @JavascriptInterface
        fun checkUpdate() {
            runOnUiThread { updater.check(silent = false) }
        }
    }

    @Suppress("DEPRECATION")
    private fun applySystemBars(dark: Boolean) {
        val color = if (dark) Color.parseColor("#0D0F1A") else Color.parseColor("#EEF1F8")
        window.statusBarColor = color
        window.navigationBarColor = color
        webView.setBackgroundColor(color)
        // 밝은 배경에서는 상태바/내비게이션바 아이콘을 어둡게
        var flags = window.decorView.systemUiVisibility
        val light = android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        flags = if (dark) flags and light.inv() else flags or light
        window.decorView.systemUiVisibility = flags
    }

    fun toastWeb(msg: String) {
        val js = "window.showToast && window.showToast(" + org.json.JSONObject.quote(msg) + ")"
        runOnUiThread { webView.evaluateJavascript(js, null) }
    }
}

package com.pokegacha.app

import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * GitHub Releases 의 최신 릴리스를 확인해서, 지금보다 새 버전이면
 * APK 를 내려받아 바로 설치 화면을 띄워줍니다.
 */
class UpdateManager(private val activity: MainActivity) {

    private val main = Handler(Looper.getMainLooper())
    private val repo = BuildConfig.GITHUB_REPO
    private var checking = false
    private var pendingApk: File? = null // 설치 권한 허용을 기다리는 APK

    private data class Release(val version: String, val notes: String, val apkUrl: String, val size: Long)

    fun check(silent: Boolean) {
        if (repo.isBlank()) {
            if (!silent) activity.toastWeb("업데이트 저장소가 설정되지 않은 빌드예요.")
            return
        }
        if (checking) return
        checking = true
        if (!silent) activity.toastWeb("업데이트 확인 중…")

        thread {
            val result = runCatching { fetchLatest() }
            main.post {
                checking = false
                if (activity.isFinishing) return@post
                result.onSuccess { rel ->
                    if (rel == null) {
                        if (!silent) activity.toastWeb("릴리스를 찾을 수 없어요.")
                    } else if (isNewer(rel.version, BuildConfig.VERSION_NAME)) {
                        askUpdate(rel)
                    } else if (!silent) {
                        activity.toastWeb("최신 버전이에요 (v${BuildConfig.VERSION_NAME})")
                    }
                }.onFailure {
                    if (!silent) activity.toastWeb("업데이트 확인 실패: 인터넷 연결을 확인해주세요.")
                }
            }
        }
    }

    private fun fetchLatest(): Release? {
        val conn = URL("https://api.github.com/repos/$repo/releases/latest").openConnection() as HttpURLConnection
        conn.setRequestProperty("Accept", "application/vnd.github+json")
        conn.setRequestProperty("User-Agent", "PokemonGacha-Android")
        conn.connectTimeout = 10_000
        conn.readTimeout = 10_000
        try {
            if (conn.responseCode == 404) return null
            if (conn.responseCode != 200) error("HTTP ${conn.responseCode}")
            val json = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
            val assets = json.getJSONArray("assets")
            for (i in 0 until assets.length()) {
                val a = assets.getJSONObject(i)
                if (a.getString("name").endsWith(".apk", ignoreCase = true)) {
                    return Release(
                        version = json.getString("tag_name").trimStart('v', 'V'),
                        notes = json.optString("body", "").trim(),
                        apkUrl = a.getString("browser_download_url"),
                        size = a.optLong("size", -1),
                    )
                }
            }
            return null
        } finally {
            conn.disconnect()
        }
    }

    private fun askUpdate(rel: Release) {
        val msg = buildString {
            append("현재 v${BuildConfig.VERSION_NAME} → 새 버전 v${rel.version}")
            if (rel.size > 0) append(String.format(" (%.1fMB)", rel.size / 1024.0 / 1024.0))
            if (rel.notes.isNotEmpty()) append("\n\n").append(rel.notes.take(1500))
        }
        AlertDialog.Builder(activity)
            .setTitle("새 업데이트가 있어요")
            .setMessage(msg)
            .setPositiveButton("업데이트") { _, _ -> download(rel) }
            .setNegativeButton("나중에", null)
            .show()
    }

    private fun download(rel: Release) {
        val bar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            isIndeterminate = rel.size <= 0
        }
        val label = TextView(activity).apply { text = "0%" }
        val box = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            val pad = (20 * resources.displayMetrics.density).toInt()
            setPadding(pad, pad / 2, pad, 0)
            addView(bar)
            addView(label)
        }
        val cancelled = AtomicBoolean(false)
        val dialog = AlertDialog.Builder(activity)
            .setTitle("업데이트 내려받는 중")
            .setView(box)
            .setCancelable(false)
            .setNegativeButton("취소") { _, _ -> cancelled.set(true) }
            .show()

        thread {
            val dir = File(activity.cacheDir, "updates").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val apk = File(dir, "pokemon-gacha-${rel.version}.apk")
            val result = runCatching {
                // GitHub 다운로드 URL 은 다른 호스트로 리다이렉트되므로 따라감 (https → https)
                val conn = URL(rel.apkUrl).openConnection() as HttpURLConnection
                conn.instanceFollowRedirects = true
                conn.setRequestProperty("User-Agent", "PokemonGacha-Android")
                conn.connectTimeout = 15_000
                conn.readTimeout = 30_000
                try {
                    if (conn.responseCode != 200) error("HTTP ${conn.responseCode}")
                    val total = conn.contentLengthLong.takeIf { it > 0 } ?: rel.size
                    conn.inputStream.use { input ->
                        apk.outputStream().use { out ->
                            val buf = ByteArray(64 * 1024)
                            var done = 0L
                            var lastPct = -1
                            while (true) {
                                if (cancelled.get()) error("cancelled")
                                val n = input.read(buf)
                                if (n < 0) break
                                out.write(buf, 0, n)
                                done += n
                                if (total > 0) {
                                    val pct = (done * 100 / total).toInt()
                                    if (pct != lastPct) {
                                        lastPct = pct
                                        main.post { bar.isIndeterminate = false; bar.progress = pct; label.text = "$pct%" }
                                    }
                                }
                            }
                        }
                    }
                } finally {
                    conn.disconnect()
                }
            }
            main.post {
                if (dialog.isShowing) dialog.dismiss()
                result.onSuccess { install(apk) }.onFailure {
                    apk.delete()
                    if (!cancelled.get()) activity.toastWeb("다운로드 실패: 잠시 후 다시 시도해주세요.")
                }
            }
        }
    }

    private fun install(apk: File) {
        // Android 8+ : "이 출처의 앱 설치 허용" 권한 필요
        if (!activity.packageManager.canRequestPackageInstalls()) {
            pendingApk = apk
            AlertDialog.Builder(activity)
                .setTitle("설치 권한이 필요해요")
                .setMessage("업데이트를 설치하려면 다음 화면에서 '이 출처 허용'을 켠 뒤 뒤로 돌아와 주세요.")
                .setPositiveButton("설정 열기") { _, _ ->
                    activity.startActivity(
                        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
                    )
                }
                .setNegativeButton("취소") { _, _ -> pendingApk = null }
                .show()
            return
        }
        pendingApk = null
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", apk)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(intent)
    }

    fun onResume() {
        val apk = pendingApk ?: return
        if (activity.packageManager.canRequestPackageInstalls() && apk.exists()) install(apk)
    }

    companion object {
        /** "1.10.0" > "1.9.3" 같은 숫자 비교 */
        fun isNewer(remote: String, current: String): Boolean {
            fun parts(v: String) = v.split("-")[0].split(".").map { it.toIntOrNull() ?: 0 }
            val a = parts(remote)
            val b = parts(current)
            for (i in 0 until maxOf(a.size, b.size)) {
                val x = a.getOrElse(i) { 0 }
                val y = b.getOrElse(i) { 0 }
                if (x != y) return x > y
            }
            return false
        }
    }
}

package com.edusphere.smartschool.data

import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

object ApiClient {

    private fun normalizeBaseUrl(baseUrl: String): String {
        val trimmed = baseUrl.trim().trimEnd('/')
        return if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) trimmed else "https://$trimmed"
    }

    fun fetchDisplay(baseUrl: String, monitorNumber: Int): JSONObject {
        val url = URL("${normalizeBaseUrl(baseUrl)}/api/public/display/$monitorNumber")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8000
            readTimeout = 12000
            setRequestProperty("Accept", "application/json")
        }
        try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code: $body")
            }
            return JSONObject(body)
        } finally {
            conn.disconnect()
        }
    }

    fun pairMonitor(
        baseUrl: String,
        monitorNumber: Int,
        monitorName: String,
        location: String,
        pairingCode: String,
        deviceName: String,
        apkVersion: String,
        androidVersion: String,
        themeMode: String,
        volume: Int
    ): JSONObject {
        val payload = JSONObject().apply {
            put("monitorName", monitorName)
            put("location", location)
            put("pairingCode", pairingCode)
            put("deviceName", deviceName)
            put("apkVersion", apkVersion)
            put("androidVersion", androidVersion)
            put("themeMode", themeMode)
            put("volume", volume)
        }
        return postJson("${normalizeBaseUrl(baseUrl)}/api/public/display/$monitorNumber/pair", payload)
    }

    fun sendHeartbeat(
        baseUrl: String,
        monitorNumber: Int,
        apkVersion: String,
        androidVersion: String,
        deviceName: String
    ): JSONObject {
        val payload = JSONObject().apply {
            put("apkVersion", apkVersion)
            put("androidVersion", androidVersion)
            put("deviceName", deviceName)
        }
        return postJson("${normalizeBaseUrl(baseUrl)}/api/public/display/$monitorNumber/heartbeat", payload)
    }

    fun downloadAudioFile(baseUrl: String, remotePath: String, destFile: File): Boolean {
        if (remotePath.isBlank()) return false
        val fullUrl = if (remotePath.startsWith("http://") || remotePath.startsWith("https://")) {
            remotePath
        } else {
            "${normalizeBaseUrl(baseUrl)}${if (remotePath.startsWith("/")) remotePath else "/$remotePath"}"
        }
        val conn = (URL(fullUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10000
            readTimeout = 20000
        }
        try {
            if (conn.responseCode !in 200..299) return false
            val tmpFile = File(destFile.parentFile, "${destFile.name}.tmp")
            conn.inputStream.use { input ->
                FileOutputStream(tmpFile).use { output ->
                    val buf = ByteArray(8192)
                    var n: Int
                    while (input.read(buf).also { n = it } != -1) {
                        output.write(buf, 0, n)
                    }
                }
            }
            if (destFile.exists()) destFile.delete()
            return tmpFile.renameTo(destFile)
        } finally {
            conn.disconnect()
        }
    }

    private fun postJson(urlString: String, body: JSONObject): JSONObject {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 8000
            readTimeout = 12000
            setRequestProperty("Content-Type", "application/json; charset=UTF-8")
            setRequestProperty("Accept", "application/json")
        }
        try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body.toString()) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code: $text")
            }
            return JSONObject(text)
        } finally {
            conn.disconnect()
        }
    }
}

package `in`.resqnet.self

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.sqrt

/**
 * Android 12-15 Foreground Service for locked-screen pocket/handlebar crash monitoring.
 * Required AndroidManifest permissions:
 *  - FOREGROUND_SERVICE
 *  - FOREGROUND_SERVICE_LOCATION
 *  - HIGH_SAMPLING_RATE_SENSORS
 *  - ACCESS_FINE_LOCATION
 *  - ACCESS_BACKGROUND_LOCATION
 *  - ACTIVITY_RECOGNITION
 */
class CrashMonitorService : Service(), SensorEventListener, LocationListener {

    private lateinit var sensorManager: SensorManager
    private lateinit var locationManager: LocationManager
    private val ioExecutor = Executors.newSingleThreadExecutor()

    private var lastLat = 12.9716
    private var lastLng = 77.5946
    private var lastSpeedKmh = 0.0
    private var lastAccuracyM = 10.0
    private var lastG = 1.0
    private var armed = false
    private var lastGaspSentAtMs = 0L

    private var riderId: String = ""
    private var selfApiBaseUrl: String = "http://10.0.2.2:3001"

    override fun onCreate() {
        super.onCreate()
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        riderId = intent?.getStringExtra("riderId") ?: riderId
        selfApiBaseUrl = intent?.getStringExtra("selfApiBaseUrl") ?: selfApiBaseUrl

        val notification = buildNotification("ResQNet Guardian active — monitoring ride telemetry")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        registerSensors()
        registerLocation()
        return START_STICKY
    }

    private fun registerSensors() {
        val accel = sensorManager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION)
            ?: sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
        val gyro = sensorManager.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
        val baro = sensorManager.getDefaultSensor(Sensor.TYPE_PRESSURE)

        // 100 Hz = 10,000 us sampling period (requires HIGH_SAMPLING_RATE_SENSORS on Android 12+)
        accel?.let { sensorManager.registerListener(this, it, 10_000) }
        gyro?.let { sensorManager.registerListener(this, it, 10_000) }
        baro?.let { sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }
    }

    private fun registerLocation() {
        val fineGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        if (fineGranted) {
            locationManager.requestLocationUpdates(
                LocationManager.GPS_PROVIDER,
                1000L,
                2f,
                this
            )
        }
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type == Sensor.TYPE_LINEAR_ACCELERATION ||
            event.sensor.type == Sensor.TYPE_ACCELEROMETER
        ) {
            val ax = event.values[0] / 9.80665
            val ay = event.values[1] / 9.80665
            val az = event.values[2] / 9.80665
            lastG = sqrt(ax * ax + ay * ay + az * az)

            // Instant Last-Gasp packet if armed >= 25 km/h and peak >= 6.5G
            val now = System.currentTimeMillis()
            if (armed && lastSpeedKmh >= 25.0 && lastG >= 6.5 && now - lastGaspSentAtMs > 15_000) {
                lastGaspSentAtMs = now
                fireLastGaspPacket(lastG)
            }
        }
    }

    override fun onLocationChanged(location: Location) {
        lastLat = location.latitude
        lastLng = location.longitude
        lastSpeedKmh = (location.speed * 3.6).toDouble()
        lastAccuracyM = location.accuracy.toDouble()
        if (lastSpeedKmh >= 20.0) {
            armed = true
        }
    }

    private fun fireLastGaspPacket(peakG: Double) {
        if (riderId.isBlank()) return
        ioExecutor.execute {
            try {
                val url = URL("$selfApiBaseUrl/api/v1/self/crash-candidates")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 3000
                    readTimeout = 3000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }
                val payload = JSONObject().apply {
                    put("riderId", riderId)
                    put("triggerType", "LAST_GASP")
                    put("crashScore", 75)
                    put("location", JSONObject().apply {
                        put("lat", lastLat)
                        put("lng", lastLng)
                        put("accuracyM", lastAccuracyM)
                    })
                    put("telemetrySummary", JSONObject().apply {
                        put("peakG", peakG)
                        put("speedKmh", lastSpeedKmh)
                        put("source", "ANDROID_FGS")
                    })
                }
                OutputStreamWriter(conn.outputStream).use { it.write(payload.toString()) }
                conn.responseCode
                conn.disconnect()
            } catch (_: Exception) {
                // Handled by SMS fallback queue in Capacitor JS/native bridge
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        sensorManager.unregisterListener(this)
        locationManager.removeUpdates(this)
        ioExecutor.shutdown()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "ResQNet Crash Monitoring",
                NotificationManager.IMPORTANCE_LOW
            )
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("ResQNet Self Active")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setOngoing(true)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "resqnet_crash_monitor"
        private const val NOTIFICATION_ID = 4201
    }
}

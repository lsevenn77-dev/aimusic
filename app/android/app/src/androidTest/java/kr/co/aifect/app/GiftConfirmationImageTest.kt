package kr.co.aifect.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.Animatable
import android.graphics.drawable.Drawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.test.platform.app.InstrumentationRegistry
import coil.imageLoader
import coil.request.SuccessResult
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import java.io.File

class GiftConfirmationImageTest {
    @Test fun originalFormatsAnimateEvenWithoutFileExtensions() {
        val device = InstrumentationRegistry.getInstrumentation()
        val context = device.targetContext
        for (format in listOf("gif", "png", "webp")) {
            val file = File.createTempFile("gift-$format", null, context.cacheDir)
            try {
                device.context.assets.open("gift-confirmation/two-frames.$format").use { input ->
                    file.outputStream().use(input::copyTo)
                }
                val request = confirmationImageRequest(context, file.path, true).newBuilder().allowHardware(false).build()
                val drawable = (runBlocking { context.imageLoader.execute(request) } as SuccessResult).drawable
                assertTrue("$format drawable", drawable is Animatable)
                val animation = drawable as Animatable
                val handler = Handler(Looper.getMainLooper())
                val pixels = Bitmap.createBitmap(16, 16, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(pixels)
                val frames = mutableSetOf<String>()
                device.runOnMainSync {
                    drawable.callback = object : Drawable.Callback {
                        override fun invalidateDrawable(who: Drawable) {}
                        override fun scheduleDrawable(who: Drawable, what: Runnable, at: Long) { handler.postAtTime(what, at) }
                        override fun unscheduleDrawable(who: Drawable, what: Runnable) { handler.removeCallbacks(what) }
                    }
                    drawable.setBounds(0, 0, 16, 16)
                    animation.start()
                }
                try {
                    val deadline = SystemClock.elapsedRealtime() + 4000
                    while (frames.size < 2 && SystemClock.elapsedRealtime() < deadline) {
                        device.runOnMainSync {
                            pixels.eraseColor(Color.TRANSPARENT)
                            drawable.draw(canvas)
                            val color = pixels.getPixel(8, 8)
                            if (Color.red(color) > Color.blue(color) + 60) frames.add("red")
                            if (Color.blue(color) > Color.red(color) + 60) frames.add("blue")
                        }
                        SystemClock.sleep(30)
                    }
                    assertEquals(format, setOf("red", "blue"), frames)
                } finally {
                    device.runOnMainSync { animation.stop(); drawable.callback = null }
                }
                val still = runBlocking { context.imageLoader.execute(confirmationImageRequest(context, file.path, false)) }
                assertFalse("$format reduced motion", (still as SuccessResult).drawable is Animatable)
            } finally {
                file.delete()
            }
        }
    }
}

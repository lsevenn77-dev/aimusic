package kr.co.aifect.app

import android.animation.ValueAnimator
import android.os.Build
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.decode.BitmapFactoryDecoder
import coil.decode.DecodeResult
import coil.decode.DecodeUtils
import coil.decode.Decoder
import coil.decode.isAnimatedWebP
import coil.decode.isGif
import coil.request.ImageRequest
import com.github.penfeizhou.animation.apng.APNGDrawable
import com.github.penfeizhou.animation.apng.decode.APNGParser
import com.github.penfeizhou.animation.io.ByteBufferReader
import com.github.penfeizhou.animation.loader.Loader
import com.github.penfeizhou.animation.webp.WebPDrawable
import java.net.URI
import java.nio.ByteBuffer
import okio.ByteString.Companion.decodeHex
import org.json.JSONObject

internal data class GiftConfirmationArt(val sources: List<String>, val effect: String?, val moves: Boolean)

internal fun giftConfirmationArt(gift: JSONObject, allowMotion: Boolean): GiftConfirmationArt {
    val legacySilver = gift.optString("gift_type") == "star" || gift.optString("id") == "star"
    val silverCoin = "/assets/gifts/silver-coin-v1.webp"
    val image = CatalogAssets.giftImage(gift) ?: if (legacySilver) CatalogAssets.url(silverCoin) else null
    val path = image?.let { URI(it).path }.orEmpty()
    val currency = legacySilver || path.startsWith("/assets/currency/") || path == silverCoin
    if (currency) return GiftConfirmationArt(listOfNotNull(image), null, false)
    val artwork = CatalogAssets.fromObject(gift, "artwork", "overlay", "roomMobile", "roomCard")
    val animation = CatalogAssets.fromObject(gift, "animation")
    val sources = if (allowMotion) listOfNotNull(animation, artwork, image) else listOfNotNull(image, artwork, animation)
    val effect = if (allowMotion) CatalogAssets.fromObject(gift, "effect", "mobileEffect") else null
    return GiftConfirmationArt(sources.distinct(), effect, allowMotion)
}

private val pngHeader = "89504e470d0a1a0a".decodeHex()
private val stillDecoder = BitmapFactoryDecoder.Factory()

// Coil handles GIF and modern WebP. APNG and pre-28 animated WebP need a frame decoder.
internal fun confirmationImageRequest(context: android.content.Context, url: String, moves: Boolean): ImageRequest =
    ImageRequest.Builder(context).data(url).memoryCacheKey("gift-confirm:$moves:$url")
        .decoderFactory(Decoder.Factory { result, options, imageLoader ->
            val source = result.source.source()
            val animatedWebP = DecodeUtils.isAnimatedWebP(source)
            if (!moves) {
                if (animatedWebP || DecodeUtils.isGif(source)) stillDecoder.create(result, options, imageLoader) else null
            } else {
                val png = source.rangeEquals(0, pngHeader)
                if (!png && !(Build.VERSION.SDK_INT < 28 && animatedWebP)) return@Factory null
                Decoder {
                    val file = result.source.file().toFile()
                    if (png && !APNGParser.isAPNG(file.absolutePath)) return@Decoder null
                    require(file.length() <= 28L * 1024 * 1024) { "Gift artwork exceeds the catalog upload limit" }
                    // The drawable reads frames after Coil closes the source.
                    val bytes = file.readBytes()
                    val loader = Loader { ByteBufferReader(ByteBuffer.wrap(bytes)) }
                    DecodeResult(if (png) APNGDrawable(loader) else WebPDrawable(loader), isSampled = false)
                }
            }
        }).build()

@Composable internal fun GiftConfirmationTitle(gift: JSONObject, title: String) {
    val context = LocalContext.current
    val art = giftConfirmationArt(gift, ValueAnimator.areAnimatorsEnabled())
    var index by remember(art) { mutableIntStateOf(0) }
    val url = art.sources.getOrNull(index)
    var ready by remember(art, url) { mutableStateOf(false) }
    val arrival = remember(art, url) { Animatable(if (art.moves) 0f else 1f) }
    LaunchedEffect(ready, arrival) {
        if (ready && art.moves) arrival.animateTo(1f, tween(700, easing = CubicBezierEasing(.2f, .7f, .2f, 1f)))
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.size(44.dp).testTag("gift-confirm-art"), contentAlignment = Alignment.Center) {
            if (url == null) {
                Icon(Icons.Rounded.CardGiftcard, null, tint = Muted)
            } else {
                Box(Modifier.fillMaxSize().graphicsLayer {
                    val progress = arrival.value
                    alpha = progress
                    scaleX = .6f + .4f * progress
                    scaleY = scaleX
                    translationY = 15.dp.toPx() * (1f - progress)
                    rotationZ = -15f * (1f - progress)
                }) {
                    val base = remember(context, url, art.moves) { confirmationImageRequest(context, url, art.moves) }
                    AsyncImage(base, null, Modifier.fillMaxSize(), onSuccess = { ready = true }, onError = { index++ })
                    art.effect?.takeIf { ready && it != url }?.let { effect ->
                        val overlay = remember(context, effect) { confirmationImageRequest(context, effect, true) }
                        AsyncImage(overlay, null, Modifier.fillMaxSize())
                    }
                }
            }
        }
        Text(title)
    }
}
